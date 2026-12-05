import React, { useState, useRef, useMemo, useEffect, Suspense, lazy } from 'react';
import { ClassGroup, Student } from '../types';
import {
  uploadBatchStudentPhotosViaApi,
  clearAllStudentPhotosViaApi,
  BinaryPhotoUploadInput,
  BatchUploadProgress,
} from '../services/db';
import { isBackendApiAvailable } from '../services/apiEnvironment';
import {
  isSupportedImageFile,
  collectFilesFromDataTransfer,
} from '../utils/photoCompressor';
import {
  compressAndCachePhotoBatch,
  cacheUploadedStudentPhotosBatchToIndexedDb,
  MAX_BATCH_PHOTO_FILES_LIMIT,
  UploadedPhotoCacheEntry,
} from '../services/photoIndexedDbCache';
const IndexedDbPhotoStorageModal = lazy(() =>
  import('./IndexedDbPhotoStorageModal').then((m) => ({
    default: m.IndexedDbPhotoStorageModal,
  }))
);
import { SyncQueueManager } from '../services/syncQueueManager';
import { computeMd5Hex } from '../services/driveLosslessStorage';
import { ModalPortal } from './ui/ModalPortal';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { CustomSelect } from './CustomSelect';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  FolderUp,
  HardDrive,
  Image as ImageIcon,
  ImagePlus,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';

interface AdminArrasteFotosModalProps {
  isOpen: boolean;
  onClose: () => void;
  classes: ClassGroup[];
  onBatchPhotosSaved: (updatedClasses: ClassGroup[]) => void;
  onOpenStorageManager?: () => void;
  embedded?: boolean;
}

interface DroppedPhotoItem {
  id: string;
  file: File;
  filename: string;
  relativePath: string;
  fileSizeBytes: number;
  matchedStudent?: Student;
  matchedClass?: ClassGroup;
  matchReason?: string;
  status: 'ready' | 'skipped_identical' | 'error' | 'uploaded';
  errorMsg?: string;
  optimizedResult?: {
    blob: Blob;
    bytes: Uint8Array;
    sha256: string;
    md5Checksum?: string;
    mimeType: string;
    ext: string;
    originalBytes: number;
    compressedBytes: number;
  };
}

const PAGE_SIZE = 40;
const WORKER_CONCURRENCY = 4;
const HEIC_LIKE_REGEX = /\.(heic|heif|tiff?)$/i;

const formatBytesCompact = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatEtaRemaining = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const rounded = Math.ceil(seconds);
  if (rounded < 60) return `~${rounded}s restantes`;
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `~${mins}m ${secs.toString().padStart(2, '0')}s restantes`;
};

const LazyPhotoThumbnail: React.FC<{ file: File; filename: string }> = ({ file, filename }) => {
  const [thumbUrl, setThumbUrl] = useState<string>('');
  const [imgError, setImgError] = useState(false);
  const isNativeBrowserUnrenderable = HEIC_LIKE_REGEX.test(filename || file.name);

  useEffect(() => {
    if (isNativeBrowserUnrenderable) {
      setThumbUrl('');
      return;
    }
    const objUrl = URL.createObjectURL(file);
    setThumbUrl(objUrl);
    setImgError(false);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [file, isNativeBrowserUnrenderable]);

  if (!thumbUrl || imgError) {
    return (
      <div className="w-12 h-12 rounded-xl bg-[var(--surface-sunken)] text-[var(--text-muted)] flex flex-col items-center justify-center shrink-0">
        <ImageIcon className="w-[18px] h-[18px]" strokeWidth={2} />
        <span className="text-[9px] font-bold uppercase tracking-tight font-mono">
          {(filename.split('.').pop() || 'IMG').slice(0, 4)}
        </span>
      </div>
    );
  }

  return (
    <img
      src={thumbUrl}
      alt={filename}
      loading="lazy"
      onError={() => setImgError(true)}
      className="w-12 h-12 rounded-xl object-cover bg-[var(--surface-sunken)] shrink-0 shadow-xs"
    />
  );
};

export const AdminArrasteFotosModal: React.FC<AdminArrasteFotosModalProps> = ({
  isOpen,
  onClose,
  classes,
  onBatchPhotosSaved,
  onOpenStorageManager,
  embedded = false,
}) => {
  const [internalStorageOpen, setInternalStorageOpen] = useState(false);
  const [items, setItems] = useState<DroppedPhotoItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'matched' | 'unmatched' | 'errors'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTargetClassId, setSelectedTargetClassId] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pickerItemId, setPickerItemId] = useState<string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  useModalScrollLock((isOpen && !embedded) || Boolean(pickerItemId));

  const [pipelinePhase, setPipelinePhase] = useState<'idle' | 'optimizing' | 'uploading' | 'done'>('idle');
  const [optimizeProgress, setOptimizeProgress] = useState({ done: 0, total: 0, savedBytes: 0, skippedIdentical: 0, failed: 0 });
  const [uploadProgress, setUploadProgress] = useState<BatchUploadProgress | null>(null);
  const [syncGuaranteeStatus, setSyncGuaranteeStatus] = useState<
    'idle' | 'flushing' | 'guaranteed' | 'partial_or_pending'
  >('idle');
  const [isPaused, setIsPaused] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isPausedRef = useRef(false);
  const pauseWaitersRef = useRef<Array<() => void>>([]);
  const batchStartMsRef = useRef<number>(0);
  const pausedAccumMsRef = useRef<number>(0);
  const pauseStartedMsRef = useRef<number | null>(null);

  const resumePausedWorkers = () => {
    if (pauseStartedMsRef.current !== null) {
      pausedAccumMsRef.current += Date.now() - pauseStartedMsRef.current;
      pauseStartedMsRef.current = null;
    }
    isPausedRef.current = false;
    setIsPaused(false);
    const waiters = pauseWaitersRef.current.splice(0, pauseWaitersRef.current.length);
    waiters.forEach((resolve) => resolve());
  };

  const waitIfPaused = () => {
    if (!isPausedRef.current || abortControllerRef.current?.signal.aborted) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      pauseWaitersRef.current.push(resolve);
    });
  };

  const handleTogglePause = () => {
    if (isPausedRef.current) {
      resumePausedWorkers();
    } else {
      isPausedRef.current = true;
      pauseStartedMsRef.current = Date.now();
      setIsPaused(true);
    }
  };

  useEffect(() => {
    if (folderInputRef.current) {
      folderInputRef.current.setAttribute('webkitdirectory', '');
      folderInputRef.current.setAttribute('directory', '');
    }
  }, [isOpen, embedded]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      resumePausedWorkers();
    };
  }, []);

  const allStudentsWithClass = useMemo(() => {
    const list: { student: Student; classGroup: ClassGroup; normName: string; raDigits: string; clsAbrev: string }[] = [];
    classes.forEach((cls) => {
      const clsAbrev = (cls.turmaAbrev || cls.name || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      cls.students.forEach((st) => {
        const normName = (st.name || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toUpperCase()
          .replace(/[^A-Z0-9\s]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        list.push({
          student: st,
          classGroup: cls,
          normName,
          raDigits: (st.ra || '').replace(/\D/g, ''),
          clsAbrev,
        });
      });
    });
    return list;
  }, [classes]);

  const normalize = (str: string): string =>
    (str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const CORE_STOP_WORDS = useMemo(() => new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']), []);

  const matchStudentFromFilename = (
    filename: string,
    relativePath?: string
  ): { student?: Student; classGroup?: ClassGroup; reason?: string } => {
    const baseName = filename.replace(/\.[^/.]+$/, '');
    const pathUpper = normalize(relativePath || '');
    const cleanDigits = (baseName.match(/\d{5,12}/) || [])[0];

    // Hint opcional de turma a partir da pasta/caminho relativo ou seletor ativo
    const pathClassMatch = (relativePath || '').match(/(?:^|[\\/_\s-])([1-5][A-Z]|G0?[45][A-Z]|INF[A-Z])(?:[\\/_\s-]|$)/i);
    const targetClass = selectedTargetClassId !== 'all' ? classes.find((c) => c.id === selectedTargetClassId) : undefined;
    const preferredClassAbrev = pathClassMatch
      ? pathClassMatch[1].toUpperCase().replace('G04', 'G4').replace('G05', 'G5')
      : targetClass?.turmaAbrev?.toUpperCase() || '';

    const prioritizePool = preferredClassAbrev
      ? [
          ...allStudentsWithClass.filter((x) => x.clsAbrev.includes(preferredClassAbrev)),
          ...allStudentsWithClass.filter((x) => !x.clsAbrev.includes(preferredClassAbrev)),
        ]
      : allStudentsWithClass;

    // 1. RA Oficial
    if (cleanDigits) {
      for (const item of prioritizePool) {
        if (item.raDigits && item.raDigits.includes(cleanDigits)) {
          return {
            student: item.student,
            classGroup: item.classGroup,
            reason: `RA Oficial (${cleanDigits})`,
          };
        }
      }
    }

    // 2. Turma + Nº Chamada (no nome ou pasta)
    const numCallMatch = baseName.match(/(?:N[ºo]?\s*|chamada\s*|[-_\s]|^)(\d{1,2})(?:[-_\s.]|$)/i);
    const classAbrevMatch = baseName.match(/([1-5][A-Z]|G0?[45][A-Z]|INF[A-Z])/i);
    const resolvedAbrev = (classAbrevMatch?.[1] || preferredClassAbrev || '').toUpperCase().replace('G04', 'G4').replace('G05', 'G5');

    if (numCallMatch && resolvedAbrev) {
      const callNum = parseInt(numCallMatch[1], 10);
      for (const item of prioritizePool) {
        if (item.clsAbrev.includes(resolvedAbrev) && item.student.number === callNum) {
          return {
            student: item.student,
            classGroup: item.classGroup,
            reason: `Turma ${resolvedAbrev} + Nº ${callNum}`,
          };
        }
      }
    }

    // 3. Nome Completo Normalizado
    const normFile = normalize(baseName)
      .replace(/^(IMG|FOTO|ALUNO|ALUNA|ESTUDANTE|DOC|DSC|DSCN|SCAN|WHATSAPP IMAGE)\s*[-_]?\s*/i, '')
      .replace(/\s*\(\d+\)$/, '')
      .replace(/^[0-9]{1,3}\s*[-_]\s*/, '')
      .trim();

    if (normFile.length >= 4) {
      for (const item of prioritizePool) {
        if (item.normName === normFile) {
          return {
            student: item.student,
            classGroup: item.classGroup,
            reason: preferredClassAbrev && pathUpper.includes(preferredClassAbrev)
              ? `Nome Exato (${preferredClassAbrev})`
              : 'Nome Completo Exato',
          };
        }
      }

      const fileTokens = normFile.split(' ').filter((t) => !CORE_STOP_WORDS.has(t) && t.length > 1);
      if (fileTokens.length >= 2) {
        for (const item of prioritizePool) {
          const studentTokens = item.normName
            .split(' ')
            .filter((t) => !CORE_STOP_WORDS.has(t) && t.length > 1);

          if (studentTokens.length >= 2) {
            const sameFirst = studentTokens[0] === fileTokens[0];
            const sameLast = studentTokens[studentTokens.length - 1] === fileTokens[fileTokens.length - 1];
            if (sameFirst && sameLast) {
              return {
                student: item.student,
                classGroup: item.classGroup,
                reason: 'Primeiro e Último Nome',
              };
            }
            const allMatch = studentTokens.every((st) => fileTokens.includes(st));
            if (allMatch) {
              return {
                student: item.student,
                classGroup: item.classGroup,
                reason: 'Tokens Semânticos Coincidentes',
              };
            }
          }
        }
      }
    }

    return {};
  };

  // Adição imediata de 2.000+ arquivos sem travar o navegador (sem FileReader/canvas no drop)
  const addCollectedFiles = (collected: Array<{ file: File; relativePath: string }>) => {
    const valid = collected.filter((c) => isSupportedImageFile(c.file));
    if (valid.length === 0) {
      setStatusMessage('Nenhuma imagem válida encontrada (aceita JPG, PNG, WebP, HEIC/HEIF, AVIF, BMP, GIF, SVG, TIFF).');
      return;
    }

    setIsProcessing(true);
    setItems((prev) => {
      const existingSignatures = new Set(
        prev.map((p) => `${p.filename.toLowerCase()}::${p.fileSizeBytes}::${p.relativePath}`)
      );

      let skippedDuplicates = 0;
      const added: DroppedPhotoItem[] = [];

      for (let i = 0; i < valid.length; i++) {
        const { file, relativePath } = valid[i];
        const sig = `${file.name.toLowerCase()}::${file.size}::${relativePath}`;
        if (existingSignatures.has(sig)) {
          skippedDuplicates++;
          continue;
        }
        existingSignatures.add(sig);

        const match = matchStudentFromFilename(file.name, relativePath);
        added.push({
          id: `photo-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          file,
          filename: file.name,
          relativePath,
          fileSizeBytes: file.size,
          matchedStudent: match.student,
          matchedClass: match.classGroup,
          matchReason: match.reason,
          status: 'ready',
        });
      }

      setStatusMessage(
        `✓ ${added.length} foto(s) enfileirada(s) em modo leve${
          skippedDuplicates > 0 ? ` (${skippedDuplicates} duplicado(s) ignorado(s))` : ''
        }. Otimização lossless WebP + deduplicação SHA-256 ocorre automaticamente ao sincronizar.`
      );
      return [...prev, ...added];
    });
    setCurrentPage(1);
    setPipelinePhase('idle');
    setIsProcessing(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setIsProcessing(true);
    setStatusMessage('Lendo estrutura de arquivos e pastas...');
    try {
      const collected = await collectFilesFromDataTransfer(e.dataTransfer, isSupportedImageFile);
      addCollectedFiles(collected);
    } catch {
      setIsProcessing(false);
      setStatusMessage('Erro ao ler os arquivos soltos.');
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const list = Array.from(e.target.files).map((file) => ({
        file,
        relativePath: (file as any).webkitRelativePath || file.name,
      }));
      addCollectedFiles(list);
    }
    if (e.target) e.target.value = '';
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const handleManualStudentChange = (itemId: string, studentId: string) => {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== itemId) return it;
        if (!studentId) {
          return {
            ...it,
            matchedStudent: undefined,
            matchedClass: undefined,
            matchReason: undefined,
            status: 'ready',
            errorMsg: undefined,
          };
        }
        const found = allStudentsWithClass.find((x) => x.student.id === studentId);
        return {
          ...it,
          matchedStudent: found?.student,
          matchedClass: found?.classGroup,
          matchReason: 'Associação Manual pelo Admin',
          status: 'ready',
          errorMsg: undefined,
        };
      })
    );
    setPickerItemId(null);
    setPickerSearch('');
  };

  const totalCount = items.length;
  const matchedCount = useMemo(() => items.filter((it) => it.matchedStudent).length, [items]);
  const unmatchedCount = totalCount - matchedCount;
  const errorCount = useMemo(() => items.filter((it) => it.status === 'error').length, [items]);

  const filteredItems = useMemo(() => {
    const q = normalize(searchQuery);
    return items.filter((it) => {
      if (filterMode === 'matched' && !it.matchedStudent) return false;
      if (filterMode === 'unmatched' && it.matchedStudent) return false;
      if (filterMode === 'errors' && it.status !== 'error') return false;
      if (q) {
        const matchesFile = normalize(it.filename).includes(q) || normalize(it.relativePath).includes(q);
        const matchesStudent = it.matchedStudent && normalize(it.matchedStudent.name).includes(q);
        const matchesRa = it.matchedStudent?.ra && it.matchedStudent.ra.includes(searchQuery.trim());
        return Boolean(matchesFile || matchesStudent || matchesRa);
      }
      return true;
    });
  }, [items, filterMode, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredItems.slice(start, start + PAGE_SIZE);
  }, [filteredItems, safePage]);

  const pickerResults = useMemo(() => {
    if (!pickerItemId) return [];
    const q = normalize(pickerSearch);
    const qDigits = pickerSearch.replace(/\D/g, '');
    const results = q || qDigits
      ? allStudentsWithClass.filter(
          (x) =>
            (q && (x.normName.includes(q) || x.clsAbrev.includes(q) || normalize(x.classGroup.name).includes(q))) ||
            (qDigits && x.raDigits.includes(qDigits))
        )
      : allStudentsWithClass;
    return results.slice(0, 60);
  }, [pickerItemId, pickerSearch, allStudentsWithClass]);

  const handleConfirmBatch = async (onlyFailed = false) => {
    const targetItems = items.filter(
      (it) => it.matchedStudent && (!onlyFailed || it.status === 'error')
    );

    if (targetItems.length === 0) {
      setStatusMessage('Nenhum estudante identificado para vincular fotos.');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    batchStartMsRef.current = Date.now();
    pausedAccumMsRef.current = 0;
    pauseStartedMsRef.current = null;
    isPausedRef.current = false;
    setIsPaused(false);

    setIsSaving(true);
    setPipelinePhase('optimizing');
    setUploadProgress(null);
    setSyncGuaranteeStatus('idle');
    setOptimizeProgress({
      done: 0,
      total: targetItems.length,
      savedBytes: 0,
      skippedIdentical: 0,
      failed: 0,
    });
    setStatusMessage(
      `Otimizando ${targetItems.length} foto(s) em WebP visualmente lossless + verificando duplicidades SHA-256...`
    );

    try {
      // Último arquivo vence caso haja múltiplas fotos para o mesmo estudante
      const dedupByStudent = new Map<string, DroppedPhotoItem>();
      for (const it of targetItems) {
        dedupByStudent.set(it.matchedStudent!.id, it);
      }
      const uniqueTargets = Array.from(dedupByStudent.values());

      if (uniqueTargets.length > MAX_BATCH_PHOTO_FILES_LIMIT) {
        setStatusMessage(
          `Quantidade (${uniqueTargets.length}) excede o limite de segurança de ${MAX_BATCH_PHOTO_FILES_LIMIT} arquivos por lote.`
        );
        setIsSaving(false);
        setPipelinePhase('idle');
        return;
      }

      const targetById = new Map(uniqueTargets.map((t) => [t.id, t]));
      const preOptimizedMap = new Map<string, NonNullable<DroppedPhotoItem['optimizedResult']>>();
      const toCompressInputs = [];

      for (const it of uniqueTargets) {
        if (it.optimizedResult) {
          preOptimizedMap.set(it.id, it.optimizedResult);
        } else {
          toCompressInputs.push({
            id: it.id,
            file: it.file,
            studentId: it.matchedStudent!.id,
            ra: it.matchedStudent!.ra,
            studentName: it.matchedStudent!.estudante || it.matchedStudent!.name,
            existingSha256: it.matchedStudent!.photoSha256,
            existingPhotoUrl: it.matchedStudent!.photo,
          });
        }
      }

      const batchSummary = await compressAndCachePhotoBatch(toCompressInputs, {
        maxDimension: 440,
        initialQuality: 0.9,
        minQuality: 0.72,
        targetMaxBytes: 48 * 1024,
        concurrency: WORKER_CONCURRENCY,
        persistToIndexedDb: false,
        signal: controller.signal,
        waitIfPaused,
        onProgress: (p) => {
          setOptimizeProgress({
            done: p.processed + preOptimizedMap.size,
            total: uniqueTargets.length,
            savedBytes: p.savedBytes,
            skippedIdentical: p.skippedIdentical,
            failed: p.failed,
          });
        },
      });

      const readyPayloads: BinaryPhotoUploadInput[] = [];
      const itemUpdates = new Map<string, Partial<DroppedPhotoItem>>();
      const blobByStudentId = new Map<string, Blob>();

      let savedBytes = batchSummary.savedBytes;
      let skippedIdentical = batchSummary.skippedIdentical;
      let failedOptimize = batchSummary.failed;

      // Incluir itens que já tinham sido pré-otimizados anteriormente
      for (const [id, preOpt] of preOptimizedMap.entries()) {
        const it = targetById.get(id);
        if (!it || !it.matchedStudent) continue;
        const student = it.matchedStudent;
        savedBytes += Math.max(0, preOpt.originalBytes - preOpt.compressedBytes);
        if (student.photoSha256 && student.photoSha256 === preOpt.sha256 && student.photo) {
          skippedIdentical++;
          itemUpdates.set(id, { status: 'skipped_identical', errorMsg: undefined, optimizedResult: preOpt });
        } else {
          const preMd5 = preOpt.md5Checksum || (await computeMd5Hex(preOpt.bytes));
          blobByStudentId.set(student.id, preOpt.blob);
          readyPayloads.push({
            studentId: student.id,
            bytes: preOpt.bytes,
            sha256: preOpt.sha256,
            md5Checksum: preMd5,
            mimeType: preOpt.mimeType,
            ext: preOpt.ext,
          });
          itemUpdates.set(id, {
            status: 'ready',
            errorMsg: undefined,
            optimizedResult: { ...preOpt, md5Checksum: preMd5 },
          });
        }
      }

      for (const resItem of batchSummary.results) {
        const it = targetById.get(resItem.id);
        if (!it || !it.matchedStudent) continue;
        const student = it.matchedStudent;

        if (resItem.status === 'error' || !resItem.result) {
          itemUpdates.set(it.id, {
            status: 'error',
            errorMsg: resItem.errorMsg || 'Imagem corrompida ou formato não decodificável.',
          });
          continue;
        }

        const opt: NonNullable<DroppedPhotoItem['optimizedResult']> = {
          blob: resItem.result.blob,
          bytes: resItem.result.bytes,
          sha256: resItem.result.sha256,
          md5Checksum: await computeMd5Hex(resItem.result.bytes),
          mimeType: resItem.result.mimeType,
          ext: resItem.result.extension,
          originalBytes: resItem.result.originalBytes,
          compressedBytes: resItem.result.compressedBytes,
        };

        if (resItem.status === 'skipped_identical') {
          itemUpdates.set(it.id, {
            status: 'skipped_identical',
            errorMsg: undefined,
            optimizedResult: opt,
          });
        } else {
          blobByStudentId.set(student.id, opt.blob);
          readyPayloads.push({
            studentId: student.id,
            bytes: opt.bytes,
            sha256: opt.sha256,
            md5Checksum: opt.md5Checksum,
            mimeType: opt.mimeType,
            ext: opt.ext,
          });
          itemUpdates.set(it.id, {
            status: 'ready',
            errorMsg: undefined,
            optimizedResult: opt,
          });
        }
      }

      if (controller.signal.aborted) {
        setStatusMessage('Envio cancelado pelo usuário.');
        setIsSaving(false);
        setPipelinePhase('idle');
        return;
      }

      if (readyPayloads.length === 0) {
        setItems((prev) =>
          prev.map((p) => (itemUpdates.has(p.id) ? { ...p, ...itemUpdates.get(p.id)! } : p))
        );
        setIsSaving(false);
        setPipelinePhase('done');
        setStatusMessage(
          skippedIdentical > 0
            ? `✓ Nenhuma alteração necessária: ${skippedIdentical} foto(s) já estavam atualizadas com o mesmo SHA-256.`
            : 'Nenhuma foto válida pronta para envio. Verifique os arquivos marcados com erro.'
        );
        return;
      }

      // Fase 2: Upload binário em chunks
      setPipelinePhase('uploading');
      batchStartMsRef.current = Date.now();
      pausedAccumMsRef.current = 0;
      pauseStartedMsRef.current = isPausedRef.current ? Date.now() : null;
      setStatusMessage(
        `Enviando ${readyPayloads.length} foto(s) otimizada(s) em pacotes binários... (Economia local: ${formatBytesCompact(savedBytes)})`
      );

      const res = await uploadBatchStudentPhotosViaApi(readyPayloads, {
        signal: controller.signal,
        waitIfPaused,
        onProgress: (p) => setUploadProgress(p),
      });

      const now = Date.now();
      const resultMap = new Map(res.results.map((r) => [r.studentId, r]));
      const failedSet = new Set(res.failedStudentIds);

      // Atualizar status dos itens na lista
      setItems((prev) =>
        prev.map((p) => {
          const patch = itemUpdates.get(p.id) || {};
          const stId = p.matchedStudent?.id;
          if (!stId) return { ...p, ...patch };
          if (failedSet.has(stId)) {
            return { ...p, ...patch, status: 'error', errorMsg: 'Falha de envio ao servidor neste pacote.' };
          }
          if (resultMap.has(stId) || patch.status === 'ready') {
            return { ...p, ...patch, status: 'uploaded', errorMsg: undefined };
          }
          return { ...p, ...patch };
        })
      );

      const cacheEntriesToPersist: UploadedPhotoCacheEntry[] = [];

      // Atualizar estado das turmas somente para fotos que obtiveram sucesso
      const updatedClasses = classes.map((cls) => {
        const hasAny = cls.students.some(
          (s) => resultMap.has(s.id) || (readyPayloads.some((rp) => rp.studentId === s.id) && !failedSet.has(s.id))
        );
        if (!hasAny) return cls;

        return {
          ...cls,
          updatedAtMs: now,
          students: cls.students.map((s) => {
            if (failedSet.has(s.id)) return s;
            const r = resultMap.get(s.id);
            const payload = readyPayloads.find((rp) => rp.studentId === s.id);
            if (!r && !payload) return s;
            const cleanId = s.id.replace(/[^a-zA-Z0-9-_]/g, '_');
            const ext = payload?.ext || 'webp';
            const finalPhotoUrl =
              r?.photoUrl ||
              (isBackendApiAvailable() ? `/api/photos/${cleanId}.${ext}?v=${now}` : s.photo || '');
            const finalSha = r?.sha256 || payload?.sha256 || s.photoSha256;
            const compressedBlob = blobByStudentId.get(s.id);

            const resolvedDriveFileId =
              (r as { driveFileId?: string } | undefined)?.driveFileId ?? s.photoDriveId;
            const resolvedDriveLink =
              (r as { driveLink?: string } | undefined)?.driveLink ?? s.photoDriveUrl;

            if (compressedBlob) {
              cacheEntriesToPersist.push({
                studentId: s.id,
                ra: s.ra,
                name: s.estudante || s.name,
                photoUrl: finalPhotoUrl,
                photoDriveUrl: resolvedDriveLink,
                driveFileId: resolvedDriveFileId,
                isManualLink: true,
                sha256: finalSha,
                blob: compressedBlob,
                updatedAtMs: now,
              });
            }

            return {
              ...s,
              photo: finalPhotoUrl,
              photoDriveId: resolvedDriveFileId,
              photoDriveUrl: resolvedDriveLink,
              photoSha256: finalSha,
              photoMd5: r?.md5Checksum || payload?.md5Checksum || s.photoMd5,
              photoManualLink: true,
              updatedAtMs: now,
            };
          }),
        };
      });

      // Grava Blobs + URLs compactadas no IndexedDB em transações batched para carregamento instantâneo
      if (cacheEntriesToPersist.length > 0) {
        void cacheUploadedStudentPhotosBatchToIndexedDb(cacheEntriesToPersist);
      }

      onBatchPhotosSaved(updatedClasses);
      setSyncGuaranteeStatus('flushing');
      setStatusMessage('Confirmando sincronização na nuvem para todos os usuários...');
      const flushOk = await SyncQueueManager.flushNow();
      const stillPending = SyncQueueManager.hasPendingTasks();

      setPipelinePhase('done');

      const totalSkippedAll = skippedIdentical + (res.skippedCount || 0);
      const totalFailedAll = failedOptimize + res.failedStudentIds.length;

      if (totalFailedAll > 0) {
        setSyncGuaranteeStatus('partial_or_pending');
        setStatusMessage(
          `⚠ Envio concluído com falhas: ${res.updatedCount} salva(s), ${totalSkippedAll} idêntica(s), ${totalFailedAll} COM FALHA. Clique em Reenviar Falhas.`
        );
      } else if (flushOk && !stillPending) {
        setSyncGuaranteeStatus('guaranteed');
        setStatusMessage(
          `✓ Concluído e sincronizado para todos os usuários: ${res.updatedCount} foto(s) salva(s) com integridade SHA-256 · ${totalSkippedAll} idêntica(s) economizada(s) · ${formatBytesCompact(
            savedBytes
          )} economizados.`
        );
      } else {
        setSyncGuaranteeStatus('partial_or_pending');
        setStatusMessage(
          `Fotos salvas (${res.updatedCount}). A confirmação global continuará automaticamente pela fila segura.`
        );
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setStatusMessage('Sincronização interrompida pelo usuário.');
      } else {
        setStatusMessage('Falha ao sincronizar lote de fotos. Você pode clicar em Reenviar.');
      }
      setPipelinePhase('idle');
    } finally {
      abortControllerRef.current = null;
      resumePausedWorkers();
      setIsSaving(false);
    }
  };

  const handleCancelSync = () => {
    abortControllerRef.current?.abort();
    resumePausedWorkers();
  };

  const handleClearAllPhotos = async () => {
    setIsClearingAll(true);
    setConfirmClearAll(false);
    setStatusMessage('Limpando todas as fotos atuais do sistema...');
    try {
      const res = await clearAllStudentPhotosViaApi();
      const now = Date.now();
      const resetClasses = classes.map((cls) => ({
        ...cls,
        updatedAtMs: now,
        students: cls.students.map((s) => ({
          ...s,
          photo: '',
          photoDriveId: '',
          photoDriveUrl: '',
          photoSha256: '',
          photoManualLink: false,
          updatedAtMs: now,
        })),
      }));
      onBatchPhotosSaved(resetClasses);
      setItems([]);
      setStatusMessage(`✓ Todas as fotos foram limpas (${res.clearedCount} fotos removidas).`);
    } catch {
      setStatusMessage('Falha ao limpar fotos atuais.');
    } finally {
      setIsClearingAll(false);
    }
  };

  if (!isOpen && !embedded) return null;

  const pctOptimize =
    optimizeProgress.total > 0 ? Math.round((optimizeProgress.done / optimizeProgress.total) * 100) : 0;
  const pctUpload =
    uploadProgress && uploadProgress.totalBytes && uploadProgress.totalBytes > 0
      ? Math.min(100, Math.round(((uploadProgress.bytesTransferred || 0) / uploadProgress.totalBytes) * 100))
      : uploadProgress && uploadProgress.totalItems > 0
      ? Math.round((uploadProgress.processedItems / uploadProgress.totalItems) * 100)
      : 0;

  const activeElapsedMs =
    batchStartMsRef.current > 0
      ? Math.max(
          0,
          Date.now() -
            batchStartMsRef.current -
            pausedAccumMsRef.current -
            (pauseStartedMsRef.current ? Date.now() - pauseStartedMsRef.current : 0)
        )
      : 0;

  let etaLabel = '';
  if (isPaused && isSaving) {
    etaLabel = 'Pausado';
  } else if (
    pipelinePhase === 'optimizing' &&
    optimizeProgress.done >= 2 &&
    optimizeProgress.done < optimizeProgress.total &&
    activeElapsedMs > 0
  ) {
    const ratePerMs = optimizeProgress.done / activeElapsedMs;
    const remainingSec = (optimizeProgress.total - optimizeProgress.done) / ratePerMs / 1000;
    etaLabel = formatEtaRemaining(remainingSec);
  } else if (
    pipelinePhase === 'uploading' &&
    uploadProgress &&
    uploadProgress.processedItems >= 1 &&
    uploadProgress.processedItems < uploadProgress.totalItems &&
    activeElapsedMs > 0
  ) {
    const ratePerMs = uploadProgress.processedItems / activeElapsedMs;
    const remainingSec = (uploadProgress.totalItems - uploadProgress.processedItems) / ratePerMs / 1000;
    etaLabel = formatEtaRemaining(remainingSec);
  }

  const contentNode = (
    <div
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
      className={
        embedded
          ? 'glass-surface-strong w-full rounded-3xl overflow-hidden flex flex-col min-w-0'
          : 'modal-shell w-full max-w-4xl rounded-3xl overflow-hidden flex flex-col my-auto max-h-[min(92vh,calc(100dvh-1rem))] sm:max-h-[88vh]'
      }
    >
      {/* Cabeçalho */}
      <div
        className={`flex items-start sm:items-center justify-between gap-3 p-4 sm:p-3.5 shrink-0 ${
          embedded ? 'bg-[var(--surface-sunken)]' : 'modal-header-surface'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-2xl bg-[var(--feedback-info-bg)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
            <FolderUp className="w-[22px] h-[22px] shrink-0" strokeWidth={2} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] break-words leading-snug">
              Importar Fotos dos Estudantes em Lote (2.000+)
            </h3>
            <p className="text-xs text-[var(--text-muted)] break-words leading-relaxed font-medium mt-0.5">
              Aceita pastas e todos os formatos (JPG, PNG, WebP, HEIC/iPhone, AVIF, BMP, GIF, SVG, TIFF) com WebP lossless e deduplicação SHA-256
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (onOpenStorageManager) {
                onOpenStorageManager();
              } else {
                setInternalStorageOpen(true);
              }
            }}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-2xs"
          >
            <HardDrive className="w-4 h-4 shrink-0" strokeWidth={2} />
            <span>Cache IndexedDB</span>
          </button>

          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-colors duration-100 shrink-0"
              aria-label="Fechar modal"
            >
              <X className="w-5 h-5 shrink-0" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>

      {!onOpenStorageManager && internalStorageOpen && (
        <Suspense fallback={null}>
          <IndexedDbPhotoStorageModal
            isOpen={internalStorageOpen}
            onClose={() => setInternalStorageOpen(false)}
            classes={classes}
            onCacheUpdated={(msg) => setStatusMessage(msg)}
          />
        </Suspense>
      )}

      {/* Corpo */}
      <div className={embedded ? 'p-4 sm:p-3.5 space-y-2.5' : 'modal-scroll-body flex-1 p-4 sm:p-3.5 space-y-2.5'}>
        {statusMessage && (
          <div className="p-3.5 rounded-2xl bg-[var(--feedback-info-bg)] text-xs font-semibold text-[var(--feedback-info-fg)] flex items-center justify-between gap-2 shadow-2xs">
            <span className="break-words">{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-[var(--feedback-info-fg)] hover:text-[var(--text-primary)] text-xs font-bold shrink-0 cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}

        {/* Progresso em tempo real (Otimização + Envio Binário + Garantia de Sync) */}
        {(isSaving || pipelinePhase === 'done') && optimizeProgress.total > 0 && (
          <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5 animate-fade-in">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
              <span>
                {pipelinePhase === 'optimizing'
                  ? `Fase 1/2 · Otimizando e calculando SHA-256/MD5 (${optimizeProgress.done}/${optimizeProgress.total}) · ${pctOptimize}%`
                  : pipelinePhase === 'uploading'
                  ? syncGuaranteeStatus === 'flushing'
                    ? 'Sincronizando metadados para todos os usuários...'
                    : `Fase 2/2 · Transferindo arquivos (${uploadProgress?.completedChunks || 0}/${uploadProgress?.totalChunks || 1} lotes) · ${pctUpload}%`
                  : 'Processamento Concluído'}
              </span>
              <div className="flex items-center gap-3">
                {etaLabel && (
                  <span className={`tabular-nums font-bold ${isPaused ? 'text-[var(--feedback-warning-fg)]' : 'text-[var(--action-primary)]'}`}>
                    {etaLabel}
                  </span>
                )}
                <span className="tabular-nums font-bold text-[var(--feedback-success-fg)]">
                  Economia: {formatBytesCompact(optimizeProgress.savedBytes)}
                </span>
                {isSaving && (
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    className={`min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                      isPaused
                        ? 'bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)]'
                        : 'bg-[var(--feedback-warning-bg)] hover:opacity-90 text-[var(--feedback-warning-fg)]'
                    }`}
                  >
                    {isPaused ? (
                      <>
                        <Play className="w-3 h-3" strokeWidth={2.5} />
                        <span>Retomar</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3" strokeWidth={2.5} />
                        <span>Pausar</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-2.5 bg-[var(--surface-base)] rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-200 rounded-full ${
                  isPaused
                    ? 'bg-[var(--status-justified-solid)]'
                    : syncGuaranteeStatus === 'guaranteed' && pipelinePhase === 'done'
                    ? 'bg-[var(--status-present-solid)]'
                    : 'bg-[var(--action-primary)]'
                }`}
                style={{
                  width: `${pipelinePhase === 'optimizing' ? pctOptimize : pipelinePhase === 'uploading' ? pctUpload : 100}%`,
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
              {uploadProgress && typeof uploadProgress.totalBytes === 'number' && uploadProgress.totalBytes > 0 && (
                <span className="text-[var(--text-primary)]">
                  Transferência: {formatBytesCompact(uploadProgress.bytesTransferred || 0)} /{' '}
                  {formatBytesCompact(uploadProgress.totalBytes)}
                </span>
              )}
              {uploadProgress && typeof uploadProgress.verifiedCount === 'number' && (
                <span className="text-[var(--feedback-success-fg)]">
                  Verificados SHA-256: {uploadProgress.verifiedCount}
                </span>
              )}
              <span>Idênticas ignoradas: {optimizeProgress.skippedIdentical + (uploadProgress?.skippedCount || 0)}</span>
              {uploadProgress && <span>Gravadas no servidor: {uploadProgress.updatedCount}</span>}
              {(optimizeProgress.failed > 0 || (uploadProgress?.failedCount || 0) > 0) && (
                <span className="text-[var(--feedback-danger-fg)] font-bold">
                  Erros: {optimizeProgress.failed + (uploadProgress?.failedCount || 0)}
                </span>
              )}
            </div>

            {syncGuaranteeStatus === 'guaranteed' && (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-xs font-semibold">
                <ShieldCheck className="w-4 h-4 text-[var(--feedback-success-fg)] shrink-0" />
                <span>Sincronização garantida para todos os usuários (servidor e nuvem confirmados).</span>
              </div>
            )}

            {syncGuaranteeStatus === 'partial_or_pending' && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] text-xs font-semibold">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[var(--feedback-warning-fg)] shrink-0" />
                  <span>Há alterações ou falhas pendentes de confirmação global.</span>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Dropzone */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-3xl p-3.5 sm:p-8 text-center cursor-pointer transition-all duration-200 ${
            isDragging
              ? 'bg-[var(--action-primary-soft)] scale-[0.99] shadow-[var(--shadow-elevated)]'
              : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*, .jpg, .jpeg, .png, .webp, .heic, .heif, .avif, .bmp, .gif, .tiff, .svg"
            onChange={handleFileInputChange}
            className="hidden"
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            onChange={handleFileInputChange}
            className="hidden"
          />
          <div className="flex flex-col items-center justify-center gap-2">
            <div className="w-14 h-14 rounded-2xl bg-[var(--surface-elevated)] shadow-xs flex items-center justify-center text-[var(--action-primary)]">
              {isDragging ? (
                <Download className="w-8 h-8 animate-bounce" strokeWidth={2} />
              ) : (
                <ImagePlus className="w-8 h-8" strokeWidth={2} />
              )}
            </div>
            <h4 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)] mt-1">
              Arraste arquivos ou pastas inteiras com fotos dos alunos e solte aqui
            </h4>
            <p className="text-xs text-[var(--text-muted)] max-w-lg font-medium leading-relaxed break-words">
              Suporta lotes de <strong>2.000+ fotos</strong> sem travar o navegador. Identifica automaticamente pelo{' '}
              <strong>RA</strong>, <strong>Nome</strong>, <strong>Turma_Nº</strong> ou nome da subpasta (ex:{' '}
              <code className="bg-[var(--surface-elevated)] px-1.5 py-0.5 rounded text-xs font-mono font-bold text-[var(--text-primary)] shadow-2xs">1F/01.heic</code>).
            </p>

            {/* Seletor de Turma Alvo para associação por número de chamada */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-wrap items-center justify-center gap-2 pt-1 pb-1"
            >
              <div className="text-xs text-[var(--text-secondary)] font-semibold flex flex-wrap items-center gap-2">
                <span>Vincular Nº na Turma:</span>
                <CustomSelect
                  value={selectedTargetClassId}
                  onChange={(val) => setSelectedTargetClassId(val)}
                  options={[
                    { value: 'all', label: 'Automático (por subpasta ou código da turma)' },
                    ...classes.map((c) => ({
                      value: c.id,
                      label: c.name,
                    })),
                  ]}
                  variant="pill"
                  size="sm"
                  ariaLabel="Vincular turma"
                  className="min-h-[34px] sm:min-w-[220px]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-bold cursor-pointer shadow-sm transition-all flex items-center gap-2"
                title="Selecione múltiplos arquivos de fotos (segure Ctrl ou Shift)"
              >
                <ImageIcon className="w-[18px] h-[18px] shrink-0" strokeWidth={2} />
                <span>Selecionar Fotos (Múltiplas)</span>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  folderInputRef.current?.click();
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-bold cursor-pointer shadow-xs transition-all flex items-center gap-2"
                title="Selecione uma pasta com fotos no computador"
              >
                <FolderUp className="w-[18px] h-[18px] shrink-0 text-[var(--action-primary)]" strokeWidth={2} />
                <span>Selecionar Pasta Completa</span>
              </button>
            </div>
          </div>
        </div>

        {/* Lista Paginada + Pesquisa */}
        {items.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-1">
              <div className="ios-segmented text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('all');
                    setCurrentPage(1);
                  }}
                  className={`ios-segmented-item cursor-pointer ${
                    filterMode === 'all' ? 'ios-segmented-item-active-light' : ''
                  }`}
                >
                  Todas ({totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMode('matched');
                    setCurrentPage(1);
                  }}
                  className={`ios-segmented-item cursor-pointer ${
                    filterMode === 'matched' ? '!bg-[var(--status-present-solid)] !text-[var(--text-on-primary)] shadow-xs' : '!text-[var(--feedback-success-fg)]'
                  }`}
                >
                  Identificados ({matchedCount})
                </button>
                {unmatchedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMode('unmatched');
                      setCurrentPage(1);
                    }}
                    className={`ios-segmented-item cursor-pointer ${
                      filterMode === 'unmatched' ? '!bg-[var(--status-justified-solid)] !text-[var(--text-on-primary)] shadow-xs' : '!text-[var(--feedback-warning-fg)]'
                    }`}
                  >
                    Pendentes ({unmatchedCount})
                  </button>
                )}
                {errorCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterMode('errors');
                      setCurrentPage(1);
                    }}
                    className={`ios-segmented-item cursor-pointer ${
                      filterMode === 'errors' ? '!bg-[var(--status-absent-solid)] !text-[var(--text-on-primary)] shadow-xs' : '!text-[var(--feedback-danger-fg)]'
                    }`}
                  >
                    Erros ({errorCount})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Filtrar por nome, arquivo ou RA..."
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] w-full sm:w-56 transition-all"
                />
                <button
                  type="button"
                  onClick={() => {
                    setItems([]);
                    setPipelinePhase('idle');
                  }}
                  disabled={isSaving}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs cursor-pointer disabled:opacity-40 transition-colors"
                >
                  Limpar Lista
                </button>
              </div>
            </div>

            {/* Itens da página atual */}
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {pagedItems.map((item) => {
                const isMatched = Boolean(item.matchedStudent);
                return (
                  <div
                    key={item.id}
                    className={`p-3 rounded-2xl flex items-start sm:items-center justify-between gap-3 transition-colors ${
                      item.status === 'error'
                        ? 'bg-[var(--feedback-danger-bg)]'
                        : item.status === 'uploaded' || item.status === 'skipped_identical'
                        ? 'bg-[var(--feedback-success-bg)]'
                        : isMatched
                        ? 'bg-[var(--feedback-success-bg)]'
                        : 'bg-[var(--feedback-warning-bg)]'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                      <LazyPhotoThumbnail file={item.file} filename={item.filename} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs font-bold text-[var(--text-primary)] break-all leading-snug">
                            {item.relativePath !== item.filename ? item.relativePath : item.filename}
                          </p>
                          <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                            {formatBytesCompact(item.fileSizeBytes)}
                          </span>
                        </div>

                        {item.status === 'error' && item.errorMsg && (
                          <p className="text-xs font-semibold text-[var(--feedback-danger-fg)] mt-1">{item.errorMsg}</p>
                        )}

                        {item.status === 'skipped_identical' && (
                          <p className="text-[11px] font-semibold text-[var(--feedback-success-fg)] mt-0.5">
                            ✓ Foto idêntica (SHA-256) já armazenada — economizada sem reenvio
                          </p>
                        )}

                        {isMatched ? (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs leading-snug">
                            <span className="font-bold text-[var(--text-primary)] break-words">
                              ✓ {item.matchedStudent?.name}
                            </span>
                            <span className="text-[var(--text-muted)]">·</span>
                            <span className="text-[var(--feedback-success-fg)] font-semibold tabular-nums">
                              {item.matchedClass?.name} (Nº{' '}
                              {item.matchedStudent?.number.toString().padStart(2, '0')})
                            </span>
                            {item.matchReason && (
                              <span className="text-xs text-[var(--text-muted)] font-medium">· {item.matchReason}</span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPickerItemId(item.id);
                                setPickerSearch('');
                              }}
                              className="ml-1 text-[11px] font-bold text-[var(--action-primary)] hover:underline cursor-pointer"
                            >
                              Alterar
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            <span className="text-xs font-bold text-[var(--feedback-warning-fg)]">
                              Aluno não identificado automaticamente
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPickerItemId(item.id);
                                setPickerSearch('');
                              }}
                              className="min-h-[32px] px-3 py-1 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] shadow-xs text-xs font-bold text-[var(--text-primary)] cursor-pointer transition-colors"
                            >
                              Escolher estudante...
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleRemoveItem(item.id)}
                      disabled={isSaving}
                      className="w-9 h-9 rounded-lg text-[var(--text-muted)] hover:text-[var(--feedback-danger-fg)] hover:bg-[var(--feedback-danger-bg)] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40 transition-colors"
                      title="Remover da lista"
                    >
                      <Trash2 className="w-[18px] h-[18px]" strokeWidth={2} />
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Paginação */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs text-[var(--text-muted)] font-semibold">
                <span className="tabular-nums">
                  Mostrando {(safePage - 1) * PAGE_SIZE + 1}–
                  {Math.min(safePage * PAGE_SIZE, filteredItems.length)} de {filteredItems.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-3 rounded-lg bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    Anterior
                  </button>
                  <span className="px-2 tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="h-8 px-3 rounded-lg bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] disabled:opacity-40 cursor-pointer transition-colors"
                  >
                    Próxima
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Reset Total das Fotos Atuais */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--surface-sunken)] p-4 rounded-2xl">
          <div className="min-w-0 flex-1">
            <h5 className="font-display text-xs font-bold text-[var(--text-primary)]">Limpeza Total de Fotos Atuais</h5>
            <p className="text-xs text-[var(--text-muted)] font-medium break-words leading-relaxed mt-0.5">
              Remove todas as fotos armazenadas de todas as turmas da escola para recomeçar do zero.
            </p>
          </div>
          {confirmClearAll ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleClearAllPhotos}
                disabled={isClearingAll}
                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[var(--status-absent-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-bold cursor-pointer transition-opacity"
              >
                {isClearingAll ? 'Limpando...' : 'Confirmar Limpeza'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearAll(false)}
                className="min-h-[38px] px-3 py-2 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-bold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={isClearingAll || isSaving}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] text-xs font-bold cursor-pointer shrink-0 flex items-center gap-1.5 transition-opacity"
            >
              <Trash2 className="w-4 h-4 text-[var(--feedback-danger-fg)] shrink-0" strokeWidth={2} />
              <span>Limpar Todas as Fotos Atuais</span>
            </button>
          )}
        </div>
      </div>

      {/* Rodapé */}
      <div className="modal-header-surface p-4 sm:p-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="text-xs text-[var(--text-muted)] font-semibold">
          {matchedCount > 0 ? (
            <span>
              <strong className="tabular-nums font-bold text-[var(--text-primary)]">{matchedCount} foto(s)</strong> identificadas para otimização e envio econômico.
            </span>
          ) : (
            <span>Solte pastas ou arquivos de foto para iniciar.</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!embedded && (
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="h-10 px-4 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors shadow-2xs"
            >
              Fechar
            </button>
          )}

          {isSaving && (
            <>
              <button
                type="button"
                onClick={handleTogglePause}
                className="h-10 px-4 rounded-xl bg-[var(--feedback-warning-bg)] hover:opacity-90 text-[var(--feedback-warning-fg)] font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition-opacity"
              >
                {isPaused ? (
                  <>
                    <Play className="w-4 h-4" strokeWidth={2.2} />
                    <span>Retomar</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-4 h-4" strokeWidth={2.2} />
                    <span>Pausar</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleCancelSync}
                className="h-10 px-4 rounded-xl bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] font-bold text-xs cursor-pointer transition-opacity"
              >
                Cancelar Envio
              </button>
            </>
          )}

          {errorCount > 0 && !isSaving && (
            <button
              type="button"
              onClick={() => void handleConfirmBatch(true)}
              className="h-10 px-4 rounded-xl bg-[var(--status-justified-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-bold text-xs cursor-pointer flex items-center gap-1.5 transition-opacity"
            >
              <RefreshCw className="w-[17px] h-[17px]" strokeWidth={2} />
              <span>Reenviar Falhas ({errorCount})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleConfirmBatch(false)}
            disabled={isSaving || isProcessing || matchedCount === 0}
            className={`h-10 px-5 rounded-xl font-bold text-xs flex items-center gap-2 shadow-xs transition-all cursor-pointer ${
              matchedCount > 0 && !isSaving
                ? 'bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)]'
                : 'bg-[var(--surface-sunken)] text-[var(--text-muted)] cursor-not-allowed'
            }`}
          >
            {isSaving ? (
              <RefreshCw className="w-[18px] h-[18px] animate-spin" strokeWidth={2} />
            ) : (
              <UploadCloud className="w-[18px] h-[18px]" strokeWidth={2} />
            )}
            <span>
              {isSaving
                ? isPaused
                  ? 'Envio Pausado...'
                  : 'Sincronizando...'
                : `Otimizar e Sincronizar Fotos (${matchedCount})`}
            </span>
          </button>
        </div>
      </div>

      {/* Modal leve sob demanda para seleção manual de estudante (evita 2.4M nós DOM) */}
      {pickerItemId && (
        <ModalPortal onClose={() => setPickerItemId(null)}>
          <div
            onClick={() => setPickerItemId(null)}
            className="fixed inset-0 z-[calc(var(--z-modal)+5)] overflow-hidden bg-slate-950/40 backdrop-blur-xs flex items-center justify-center p-4 animate-backdrop-in"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Vincular estudante manualmente"
              onClick={(e) => e.stopPropagation()}
              className="modal-shell w-full max-w-md rounded-3xl overflow-hidden flex flex-col max-h-[82dvh] animate-apple-pop"
            >
              <div className="p-4 modal-header-surface flex items-center justify-between gap-2">
                <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">Vincular Estudante Manualmente</h4>
                <button
                  type="button"
                  onClick={() => setPickerItemId(null)}
                  className="w-8 h-8 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-colors"
                  aria-label="Fechar seleção"
                >
                  <X className="w-[18px] h-[18px]" strokeWidth={2} />
                </button>
              </div>
              <div className="p-3 bg-[var(--surface-sunken)]">
                <input
                  type="search"
                  autoFocus
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Buscar por nome, turma ou RA..."
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[var(--surface-elevated)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
                />
              </div>
              <div className="flex-1 min-h-0 modal-scroll-body p-2 space-y-1">
                {pickerResults.map(({ student, classGroup }) => (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => handleManualStudentChange(pickerItemId, student.id)}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl even:bg-[var(--surface-sunken)] hover:bg-[var(--action-primary-soft)] transition-colors cursor-pointer flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[var(--text-primary)] truncate">{student.name}</p>
                      <p className="text-[11px] font-medium tabular-nums text-[var(--text-muted)]">
                        {classGroup.name} · Nº {student.number.toString().padStart(2, '0')} · RA{' '}
                        {student.ra || '—'}
                      </p>
                    </div>
                    <ArrowRight className="w-[18px] h-[18px] text-[var(--text-muted)] shrink-0" strokeWidth={2} />
                  </button>
                ))}
                {pickerResults.length === 0 && (
                  <p className="p-3.5 text-center text-xs font-medium text-[var(--text-muted)]">Nenhum estudante encontrado.</p>
                )}
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );

  if (embedded) return contentNode;

  return (
    <ModalPortal onClose={() => (pickerItemId ? setPickerItemId(null) : onClose())}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Importação em lote de fotos de estudantes"
        onClick={onClose}
        className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-2 sm:p-4 bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
      >
        {contentNode}
      </div>
    </ModalPortal>
  );
};
