import React, { useEffect, useRef, useState } from 'react';
import { ClassGroup, Student, UserRole } from '../types';
import { StudentAvatar } from './StudentAvatar';
import { getActiveUserAuthHeadersAsync } from '../services/db';
import { isBackendApiAvailable } from '../services/apiEnvironment';
import {
  extractDriveFileOrFolderId,
  getAccessToken,
  getDriveAuthState,
  markDriveTokenExpiredOrForbidden,
  requestDriveAndSheetsPermission,
  subscribeToDriveAuthChange,
} from '../services/googleSheetsApi';
import {
  CORE_FICHA_FIELD_DEFS,
  extractFichaInformativaFromPdfBytes,
  ExtractedFichaField,
  FichaOcrExtractionResult,
  formatFichaFieldInput,
} from '../utils/fichaPdfOcrExtractor';
import { ModalPortal } from './ui/ModalPortal';
import { PdfCanvasViewer } from './ui/PdfCanvasViewer';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { toast } from 'sonner';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileArchive,
  FileText,
  FileUp,
  KeyRound,
  Loader2,
  MessageCircle,
  ScanText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface VisualizarPdfNominalModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: Student | null;
  className: string;
  userRole?: UserRole;
  canEditStudent?: boolean;
  allClasses?: ClassGroup[];
  onUpdateAllClasses?: (updated: ClassGroup[]) => void;
  onSaveStudentData?: (updatedStudent: Student) => void;
  onSaveStudentPdfLink?: (
    studentId: string,
    pdfId: string,
    pdfUrl: string,
    subfolder: string,
    isManualLink?: boolean
  ) => void;
  onOpenAdminPdfsModal?: () => void;
}

/**
 * Extrai todos os números de telefone válidos de uma string (ex: "(11) 99876-5432 / 11 91234-5678")
 * e gera o link direto para abrir conversa no WhatsApp.
 */
export function buildWhatsAppLinksFromPhoneString(
  rawPhones?: string,
  studentName?: string,
  customMessage?: string
): Array<{ display: string; waUrl: string; digits: string }> {
  if (!rawPhones || !rawPhones.trim()) return [];
  const parts = rawPhones
    .split(/[\/|;•,\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const results: Array<{ display: string; waUrl: string; digits: string }> = [];
  const seen = new Set<string>();

  const toWaNormalized = (digits: string): string | null => {
    if (digits.length < 8 || digits.length > 13) return null;
    let normalized = digits;
    if (normalized.length === 8 || normalized.length === 9) {
      normalized = `5511${normalized}`;
    } else if (normalized.length === 10 || normalized.length === 11) {
      normalized = `55${normalized}`;
    } else if (!normalized.startsWith('55')) {
      normalized = `55${normalized}`;
    }
    return normalized;
  };

  const textMsg = customMessage
    ? encodeURIComponent(customMessage)
    : studentName
    ? encodeURIComponent(
        `Olá! Contato referente ao(à) estudante ${studentName} (EMEB Prof. Joaquim Candelário de Freitas).`
      )
    : '';

  for (const part of parts) {
    // Separa telefone principal da anotação entre parênteses (ex: "11944564750 (961954519)" ou "11957850753 (Irmão - Hebert)")
    const parenIdx = part.indexOf('(');
    // Se começar com DDD entre parênteses ex: "(11) 953077190 (Celular Principal)"
    const leadingDddMatch = part.match(/^(\(\d{2,3}\)\s*[\d\s.-]+)(?:\s*\(([^)]*)\))?/);
    let primaryPart = part;
    let extraNote = '';
    if (leadingDddMatch) {
      primaryPart = leadingDddMatch[1].trim();
      extraNote = (leadingDddMatch[2] || '').trim();
    } else if (parenIdx > 0) {
      primaryPart = part.slice(0, parenIdx).trim();
      extraNote = part.slice(parenIdx).replace(/[()]/g, '').trim();
    }

    const candidates: Array<{ digits: string; display: string }> = [];
    const primaryDigits = primaryPart.replace(/\D/g, '');
    if (primaryDigits.length >= 8) {
      const labelSuffix =
        extraNote && !/^\d{8,11}$/.test(extraNote.replace(/\D/g, ''))
          ? ` (${extraNote})`
          : '';
      candidates.push({ digits: primaryDigits, display: `${primaryPart}${labelSuffix}` });
    }

    // Se houver outro telefone numérico dentro dos parênteses (ex: "(961954519)")
    if (extraNote) {
      const noteDigits = extraNote.replace(/\D/g, '');
      if (noteDigits.length >= 8 && noteDigits.length <= 11 && noteDigits !== primaryDigits) {
        candidates.push({ digits: noteDigits, display: extraNote });
      }
    }

    if (candidates.length === 0) {
      const fallbackDigits = part.replace(/\D/g, '');
      if (fallbackDigits.length >= 8 && fallbackDigits.length <= 13) {
        candidates.push({ digits: fallbackDigits, display: part });
      }
    }

    for (const cand of candidates) {
      const normalized = toWaNormalized(cand.digits);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);

      const waUrl = textMsg
        ? `https://wa.me/${normalized}?text=${textMsg}`
        : `https://wa.me/${normalized}`;

      results.push({
        display: cand.display,
        waUrl,
        digits: cand.digits,
      });
    }
  }

  return results;
}

export const VisualizarPdfNominalModal: React.FC<VisualizarPdfNominalModalProps> = ({
  isOpen,
  onClose,
  student,
  className,
  userRole = 'admin',
  canEditStudent = false,
  allClasses = [],
  onUpdateAllClasses,
  onSaveStudentData,
  onSaveStudentPdfLink,
  onOpenAdminPdfsModal,
}) => {
  const [resolvedBlobUrl, setResolvedBlobUrl] = useState<string>('');
  const [loadedPdfBytes, setLoadedPdfBytes] = useState<Uint8Array | null>(null);
  const [pdfLoading, setPdfLoading] = useState<boolean>(false);
  const [pdfLoadError, setPdfLoadError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<boolean>(false);
  const [driveHasValidToken, setDriveHasValidToken] = useState<boolean>(() =>
    getDriveAuthState().hasValidToken
  );
  const [isAuthorizingDrive, setIsAuthorizingDrive] = useState<boolean>(false);
  const [driveReloadCounter, setDriveReloadCounter] = useState<number>(0);

  // Estado da extração local (PDF texto nativo + OCR local sem consumo de tokens)
  const pdfBytesRef = useRef<Uint8Array | null>(null);
  const localOcrFileInputRef = useRef<HTMLInputElement | null>(null);
  const [ocrPanelOpen, setOcrPanelOpen] = useState<boolean>(false);
  const [ocrRunning, setOcrRunning] = useState<boolean>(false);
  const [ocrStage, setOcrStage] = useState<string>('');
  const [ocrProgressPct, setOcrProgressPct] = useState<number>(0);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrDriveAuthNeeded, setOcrDriveAuthNeeded] = useState<boolean>(false);
  const [showAllEditableFields, setShowAllEditableFields] = useState<boolean>(false);
  const [ocrResult, setOcrResult] = useState<FichaOcrExtractionResult | null>(null);
  const [ocrEditedValues, setOcrEditedValues] = useState<Record<string, string>>({});
  const [ocrSelectedKeys, setOcrSelectedKeys] = useState<Record<string, boolean>>({});
  const [ocrSavedSuccess, setOcrSavedSuccess] = useState<boolean>(false);

  useModalScrollLock(isOpen && Boolean(student));

  const rawUrl = (student?.fichaPdfDriveUrl || '').trim();
  const rawId = (student?.fichaPdfDriveId || '').trim();

  const isRealDriveId = (val: string): boolean => /^[a-zA-Z0-9-_]{18,}$/.test(val.trim());

  const drivePdfId = (() => {
    if (isRealDriveId(rawId)) return rawId;
    if (rawUrl.includes('drive.google.com') || rawUrl.includes('googleusercontent.com')) {
      const extracted = extractDriveFileOrFolderId(rawUrl);
      if (isRealDriveId(extracted)) return extracted;
    }
    return '';
  })();

  const hasPdf = Boolean(drivePdfId || rawUrl || rawId);

  let embedUrl = '';
  if (drivePdfId) {
    embedUrl = `https://drive.google.com/file/d/${drivePdfId}/preview`;
  } else if (rawUrl) {
    if (
      rawUrl.startsWith('/api/pdfs/') ||
      rawUrl.startsWith('data:application/pdf') ||
      rawUrl.startsWith('blob:')
    ) {
      embedUrl = rawUrl;
    } else if (rawUrl.includes('drive.google.com')) {
      embedUrl = rawUrl.replace(/\/view(\?.*)?$/, '/preview');
    } else {
      embedUrl = rawUrl;
    }
  } else if (rawId && isBackendApiAvailable()) {
    embedUrl = `/api/pdfs/${rawId}.pdf`;
  }

  const isProtectedApiPdf = isBackendApiAvailable() && embedUrl.startsWith('/api/pdfs/');
  const isUnreachableLocalApiPdf = !isBackendApiAvailable() && embedUrl.startsWith('/api/pdfs/');
  const driveExternalViewUrl = drivePdfId
    ? `https://drive.google.com/file/d/${drivePdfId}/view`
    : rawUrl && !rawUrl.startsWith('/api/pdfs/')
    ? rawUrl
    : '';
  const driveDirectDownloadUrl = drivePdfId
    ? `https://drive.google.com/uc?export=download&id=${drivePdfId}`
    : '';

  useEffect(() => {
    setConfirmRemove(false);
    setDriveHasValidToken(getDriveAuthState().hasValidToken);
    pdfBytesRef.current = null;
    setLoadedPdfBytes(null);
    setOcrPanelOpen(false);
    setOcrRunning(false);
    setOcrStage('');
    setOcrProgressPct(0);
    setOcrError(null);
    setOcrDriveAuthNeeded(false);
    setShowAllEditableFields(false);
    setOcrResult(null);
    setOcrEditedValues({});
    setOcrSelectedKeys({});
    setOcrSavedSuccess(false);
  }, [isOpen, student?.id]);

  useEffect(() => {
    return subscribeToDriveAuthChange((hasToken) => {
      setDriveHasValidToken(hasToken);
      if (hasToken) {
        setDriveReloadCounter((prev) => prev + 1);
      }
    });
  }, []);

  // Busca autenticada com Bearer Token (Google Drive API v3 ou /api/pdfs no Express) para renderização direta em Canvas sem bloqueios de iframe
  useEffect(() => {
    if (!isOpen || !student) {
      setResolvedBlobUrl('');
      setLoadedPdfBytes(null);
      setPdfLoadError(null);
      setPdfLoading(false);
      return;
    }

    if (isUnreachableLocalApiPdf) {
      setResolvedBlobUrl('');
      setLoadedPdfBytes(null);
      setPdfLoading(false);
      setPdfLoadError(
        'Esta ficha está apontando para um arquivo local do servidor antigo (/api/pdfs). Sincronize com a pasta do Google Drive ou re-vincule em lote.'
      );
      return;
    }

    const isInlineDataOrBlob =
      rawUrl.startsWith('data:application/pdf') || rawUrl.startsWith('blob:');

    if (!isProtectedApiPdf && !drivePdfId && !isInlineDataOrBlob) {
      setResolvedBlobUrl('');
      setLoadedPdfBytes(null);
      setPdfLoadError(null);
      setPdfLoading(false);
      return;
    }

    let cancelled = false;
    let createdObjectUrl = '';
    setPdfLoading(true);
    setPdfLoadError(null);

    const loadAuthenticatedPdf = async () => {
      try {
        if (isInlineDataOrBlob && !isProtectedApiPdf && !drivePdfId) {
          const res = await fetch(rawUrl);
          if (!res.ok) throw new Error('Não foi possível abrir o PDF local vinculado.');
          const buffer = await res.arrayBuffer();
          if (cancelled) return;
          const bytes = new Uint8Array(buffer);
          pdfBytesRef.current = bytes;
          setLoadedPdfBytes(bytes);
          return;
        }

        if (isProtectedApiPdf) {
          const headers = await getActiveUserAuthHeadersAsync();
          const res = await fetch(embedUrl, {
            headers,
            credentials: 'include',
            cache: 'no-store',
          });
          if (!res.ok) {
            throw new Error(
              res.status === 401 || res.status === 403
                ? 'Sessão institucional necessária para visualizar este PDF.'
                : `Ficha PDF não disponível (HTTP ${res.status}).`
            );
          }
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) {
            throw new Error('O arquivo PDF não está disponível neste endereço estático.');
          }
          const buffer = await res.arrayBuffer();
          if (cancelled) return;
          const bytes = new Uint8Array(buffer);
          pdfBytesRef.current = bytes;
          setLoadedPdfBytes(bytes);
          const blob = new Blob([buffer], { type: 'application/pdf' });
          createdObjectUrl = URL.createObjectURL(blob);
          setResolvedBlobUrl(createdObjectUrl);
          return;
        }

        if (drivePdfId) {
          const token = await getAccessToken();
          if (!token) {
            if (!cancelled) {
              setResolvedBlobUrl('');
              setLoadedPdfBytes(null);
              setDriveHasValidToken(false);
            }
            return;
          }

          const res = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
              drivePdfId
            )}?alt=media&supportsAllDrives=true`,
            {
              headers: { Authorization: `Bearer ${token}` },
              cache: 'no-store',
            }
          );

          if (!res.ok) {
            markDriveTokenExpiredOrForbidden(res.status);
            if (!cancelled) {
              setResolvedBlobUrl('');
              setLoadedPdfBytes(null);
              if (res.status === 404) {
                setPdfLoadError(
                  'Arquivo PDF não encontrado no Google Drive (pode ter sido movido ou excluído). Use "Substituir em Lote" ou abra no Google Drive.'
                );
              }
            }
            return;
          }

          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html') || ct.includes('application/json')) {
            if (!cancelled) {
              setResolvedBlobUrl('');
              setLoadedPdfBytes(null);
            }
            return;
          }

          const buffer = await res.arrayBuffer();
          if (cancelled) return;
          if (!buffer || buffer.byteLength === 0) {
            pdfBytesRef.current = null;
            setLoadedPdfBytes(null);
            setResolvedBlobUrl('');
            return;
          }

          const bytes = new Uint8Array(buffer);
          pdfBytesRef.current = bytes;
          setLoadedPdfBytes(bytes);
          const pdfBlob = new Blob([buffer], { type: 'application/pdf' });
          createdObjectUrl = URL.createObjectURL(pdfBlob);
          setResolvedBlobUrl(createdObjectUrl);
        }
      } catch (err: any) {
        if (!cancelled) {
          if (isProtectedApiPdf || isInlineDataOrBlob) {
            setPdfLoadError(err?.message || 'Não foi possível carregar a Ficha Informativa.');
          } else {
            // Para Google Drive, mantém fallback do /preview quando download direto falhar
            setResolvedBlobUrl('');
            setLoadedPdfBytes(null);
          }
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    };

    void loadAuthenticatedPdf();

    return () => {
      cancelled = true;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
  }, [
    isOpen,
    student?.id,
    rawUrl,
    embedUrl,
    isProtectedApiPdf,
    isUnreachableLocalApiPdf,
    drivePdfId,
    driveReloadCounter,
  ]);

  // Fecha com ESC
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !student) return null;

  const displaySrc = resolvedBlobUrl || (isProtectedApiPdf || isUnreachableLocalApiPdf ? '' : embedUrl);
  const downloadHref = resolvedBlobUrl || driveDirectDownloadUrl || displaySrc;
  const isBlobDownload = Boolean(
    resolvedBlobUrl || downloadHref.startsWith('blob:') || downloadHref.startsWith('data:')
  );

  const handleConnectDriveForPdf = async () => {
    setIsAuthorizingDrive(true);
    try {
      const res = await requestDriveAndSheetsPermission();
      if (res.success) {
        setDriveHasValidToken(true);
        setPdfLoadError(null);
        setDriveReloadCounter((prev) => prev + 1);
      }
    } catch {
      // usuário fechou ou bloqueou popup
    } finally {
      setIsAuthorizingDrive(false);
    }
  };

  const applyExtractionResultToState = (result: FichaOcrExtractionResult) => {
    setOcrResult(result);
    // Em fichas escaneadas (ocr_local) ou com poucos campos digitais, já exibe os campos vazios para digitação rápida lado a lado
    const newMissingDetectedCount = result.fields.filter(
      (f) => !f.alreadyMatches && !f.currentValue
    ).length;
    setShowAllEditableFields(result.method === 'ocr_local' || newMissingDetectedCount < 3);

    const initialValues: Record<string, string> = {};
    const initialSelected: Record<string, boolean> = {};
    result.fields.forEach((f: ExtractedFichaField) => {
      // Se o campo já tem valor válido na planilha e o OCR local (cursivo) extraiu algo de baixa confiança diferente,
      // mantemos no input a sugestão mas deixamos desmarcado para nunca sobrescrever dados válidos sem revisão.
      initialValues[String(f.key)] = f.extractedValue;
      initialSelected[String(f.key)] = !f.alreadyMatches && !f.currentValue;
    });
    setOcrEditedValues(initialValues);
    setOcrSelectedKeys(initialSelected);
  };

  const runLocalOcrExtraction = async (customBytes?: Uint8Array, forceAuthIfMissing = true) => {
    if (!student || ocrRunning) return;
    setOcrPanelOpen(true);
    setOcrRunning(true);
    setOcrError(null);
    setOcrDriveAuthNeeded(false);
    setOcrSavedSuccess(false);
    setOcrProgressPct(4);
    setOcrStage('Preparando arquivo PDF para leitura local...');

    try {
      let targetBytes = customBytes || pdfBytesRef.current;

      if (!targetBytes && (resolvedBlobUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:'))) {
        const fetchUrl = resolvedBlobUrl || rawUrl;
        const r = await fetch(fetchUrl);
        if (r.ok) {
          targetBytes = new Uint8Array(await r.arrayBuffer());
          pdfBytesRef.current = targetBytes;
        }
      }

      if (!targetBytes && drivePdfId) {
        setOcrStage('Verificando acesso ao Google Drive...');
        let token = await getAccessToken();

        if (!token && forceAuthIfMissing) {
          setOcrStage('Solicitando autorização do Google Drive...');
          setIsAuthorizingDrive(true);
          try {
            const authRes = await requestDriveAndSheetsPermission();
            if (authRes.success) {
              setDriveHasValidToken(true);
              setPdfLoadError(null);
              setDriveReloadCounter((prev) => prev + 1);
              token = await getAccessToken();
            }
          } catch {
            // usuário cancelou ou popup bloqueado
          } finally {
            setIsAuthorizingDrive(false);
          }
        }

        if (!token) {
          setOcrDriveAuthNeeded(true);
          return;
        }

        setOcrStage('Baixando PDF do Google Drive para leitura local...');
        setOcrProgressPct(10);
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
            drivePdfId
          )}?alt=media&supportsAllDrives=true`,
          {
            headers: { Authorization: `Bearer ${token}` },
            cache: 'no-store',
          }
        );
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 0) {
            targetBytes = new Uint8Array(buf);
            pdfBytesRef.current = targetBytes;
          }
        } else {
          markDriveTokenExpiredOrForbidden(res.status);
          if (res.status === 401 || res.status === 403) {
            setOcrDriveAuthNeeded(true);
            return;
          }
        }
      }

      if (!targetBytes || targetBytes.byteLength === 0) {
        if (drivePdfId) {
          setOcrDriveAuthNeeded(true);
        } else {
          setOcrError(
            'Não foi possível acessar os bytes deste PDF pelo navegador. Selecione o PDF do computador abaixo para extrair os dados localmente.'
          );
        }
        return;
      }

      const extraction = await extractFichaInformativaFromPdfBytes(
        targetBytes,
        student,
        (prog) => {
          setOcrStage(prog.stage);
          setOcrProgressPct(prog.progressPct);
        }
      );

      applyExtractionResultToState(extraction);
      if (extraction.fields.length === 0) {
        toast.info(
          'Texto lido localmente. Fichas manuscritas à caneta podem precisar de preenchimento/ajuste nos campos ao lado.'
        );
      } else {
        toast.success(`${extraction.fields.length} campo(s) captado(s) sem consumo de tokens!`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Erro ao executar OCR local no PDF.';
      setOcrError(
        /network|fetch|import|failed/i.test(msg)
          ? 'Não foi possível carregar o pacote de idioma (por) do OCR local. Verifique a internet na primeira execução ou tente novamente.'
          : msg
      );
    } finally {
      setOcrRunning(false);
    }
  };

  const handleConnectDriveAndRunOcr = async () => {
    await runLocalOcrExtraction(undefined, true);
  };

  const handleLocalOcrFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      pdfBytesRef.current = bytes;
      setLoadedPdfBytes(bytes);
      setPdfLoadError(null);
      await runLocalOcrExtraction(bytes, false);
    } catch {
      setOcrError('Não foi possível ler o arquivo PDF selecionado.');
    }
  };

  const getCurrentStudentFieldVal = (key: keyof Student): string => {
    if (key === 'filiacao1') return String(student.filiacao1 || student.guardianName || '').trim();
    if (key === 'telefones') return String(student.telefones || student.guardianPhone || '').trim();
    const raw = student[key];
    return raw === undefined || raw === null ? '' : String(raw).trim();
  };

  const displayedOcrFields: ExtractedFichaField[] = (() => {
    if (!ocrResult) return [];
    const byKey = new Map<keyof Student, ExtractedFichaField>();
    ocrResult.fields.forEach((f) => byKey.set(f.key, f));
    const list: ExtractedFichaField[] = [...ocrResult.fields];
    if (showAllEditableFields) {
      for (const def of CORE_FICHA_FIELD_DEFS) {
        if (!byKey.has(def.key)) {
          list.push({
            key: def.key,
            label: def.label,
            extractedValue: '',
            currentValue: getCurrentStudentFieldVal(def.key),
            confidence: 'media',
            alreadyMatches: false,
          });
        }
      }
    }
    // Prioriza: 1) Vazio na planilha com valor captado, 2) Vazio na planilha para digitar olhando a ficha,
    // 3) Já preenchido na planilha mas divergente, 4) Já igual na planilha.
    const score = (f: ExtractedFichaField) => {
      if (!f.currentValue && f.extractedValue) return 0;
      if (!f.currentValue && !f.extractedValue) return 1;
      if (f.currentValue && !f.alreadyMatches) return 2;
      return 3;
    };
    return list.sort((a, b) => score(a) - score(b));
  })();

  const handleApplySelectedOcrFields = () => {
    if (!student || !onSaveStudentData || !ocrResult || !canEditStudent) return;
    const selectedEntries = displayedOcrFields.filter(
      (f) => ocrSelectedKeys[String(f.key)] && (ocrEditedValues[String(f.key)] || '').trim()
    );
    if (selectedEntries.length === 0) {
      toast.warning('Selecione ao menos um campo com valor válido para aplicar.');
      return;
    }

    const updated: Student = { ...student, updatedAtMs: Date.now() };
    for (const field of selectedEntries) {
      const val = (ocrEditedValues[String(field.key)] || '').trim();
      (updated as unknown as Record<string, unknown>)[String(field.key)] = val;
      if (field.key === 'filiacao1') {
        updated.guardianName = val;
      } else if (field.key === 'telefones') {
        updated.guardianPhone = val;
      }
    }

    onSaveStudentData(updated);
    setOcrSavedSuccess(true);
    toast.success(`${selectedEntries.length} campo(s) salvos nos Dados Cadastrais!`);
  };

  const rawPhoneText = student.telefones || student.guardianPhone || '';
  const whatsappRequestFichaLinks = buildWhatsAppLinksFromPhoneString(
    rawPhoneText,
    student.name,
    `Olá, família de ${student.name}! Por gentileza, pedimos que enviem a Ficha Informativa do Estudante atualizada para a secretaria da EMEB Prof. Joaquim Candelário de Freitas. Muito obrigado(a)!`
  );

  const handleRemovePdf = () => {
    if (onUpdateAllClasses && allClasses.length > 0) {
      const updated = allClasses.map((cls) => {
        const sIdx = cls.students.findIndex((s) => s.id === student.id);
        if (sIdx === -1) return cls;
        const nextStudents = [...cls.students];
        nextStudents[sIdx] = {
          ...nextStudents[sIdx],
          fichaPdfDriveUrl: '',
          fichaPdfDriveId: '',
          fichaPdfSubfolder: '',
          fichaPdfSha256: '',
          fichaPdfManualLink: false,
          updatedAtMs: Date.now(),
        };
        return { ...cls, students: nextStudents, updatedAtMs: Date.now() };
      });
      onUpdateAllClasses(updated);
    } else if (onSaveStudentPdfLink) {
      onSaveStudentPdfLink(student.id, '', '', '', false);
    }
    onClose();
  };

  if (!hasPdf) {
    return (
      <ModalPortal onClose={onClose}>
        <div
          onClick={onClose}
          className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-3 sm:p-3.5 bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Ficha informativa pendente — ${student.name}`}
            onClick={(e) => e.stopPropagation()}
            className="modal-shell w-full max-w-lg rounded-3xl p-3.5 sm:p-3.5 space-y-2.5 max-h-[88dvh] modal-scroll-body animate-apple-pop"
          >
          <div className="flex items-start justify-between gap-3 pb-2">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] flex items-center justify-center shrink-0">
                <FileText className="w-6 h-6" strokeWidth={2} />
              </div>
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--feedback-danger-fg)] block">
                  Ficha Informativa do Estudante · Pendente · {className}
                </span>
                <h3 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] break-words leading-snug">
                  {student.name}
                </h3>
                <p className="text-xs text-[var(--text-muted)] tabular-nums font-medium break-words">
                  Nº {student.number.toString().padStart(2, '0')} · RA {student.ra || '—'}-{student.digRa || ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="w-9 h-9 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-5 h-5" strokeWidth={2} />
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-3">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <FileArchive className="w-5 h-5 text-[var(--feedback-danger-fg)] shrink-0" strokeWidth={2} />
              <h4 className="font-display text-sm font-bold">Nenhuma Ficha Informativa do Estudante vinculada</h4>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed font-normal">
              As Fichas Informativas dos Estudantes em PDF são vinculadas exclusivamente por meio do{' '}
              <strong className="font-bold text-[var(--text-primary)]">Arraste &amp; Solte em Lote</strong> (por RA, Nome Completo ou Turma + Nº na Turma).
            </p>

            {userRole === 'admin' && onOpenAdminPdfsModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminPdfsModal();
                }}
                className="w-full h-11 px-4 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all duration-200 active:scale-[0.97] shadow-xs"
              >
                <FileUp className="w-[18px] h-[18px]" strokeWidth={2} />
                <span>Abrir Arraste &amp; Solte de Fichas Informativas</span>
              </button>
            )}
          </div>

          {whatsappRequestFichaLinks.length > 0 && (
            <div className="p-4 rounded-2xl bg-[var(--feedback-success-bg)] space-y-2.5">
              <p className="text-xs font-bold text-[var(--feedback-success-fg)]">
                Solicitar Ficha Informativa do Estudante à família:
              </p>
              <div className="flex flex-wrap gap-2">
                {whatsappRequestFichaLinks.map((ph, idx) => (
                  <a
                    key={idx}
                    href={ph.waUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-2 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-bold text-xs tabular-nums inline-flex items-center justify-center gap-1.5 transition-all duration-200 active:scale-[0.97] cursor-pointer whitespace-normal text-center shadow-xs"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" strokeWidth={2} />
                    <span className="break-words">Pedir no WhatsApp ({ph.display})</span>
                  </a>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
      </ModalPortal>
    );
  }

  return (
    <ModalPortal onClose={onClose}>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-2 sm:p-4 bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha informativa — ${student.name}`}
          onClick={(e) => e.stopPropagation()}
          className={`modal-shell w-full ${
            ocrPanelOpen ? 'max-w-6xl' : 'max-w-5xl'
          } rounded-3xl overflow-hidden flex flex-col max-h-[90dvh] animate-apple-pop transition-all`}
        >
        <input
          ref={localOcrFileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          onChange={handleLocalOcrFileSelected}
          className="hidden"
        />

        {/* Cabeçalho */}
        <div className="modal-header-surface px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <StudentAvatar student={student} size="md" className="shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider tabular-nums">
                  {className} · Nº {student.number.toString().padStart(2, '0')}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]">
                  Ficha Informativa do Estudante
                </span>
              </div>
              <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)] break-words leading-snug mt-0.5">
                {student.name}
              </h3>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={ocrRunning}
              onClick={() => {
                if (ocrPanelOpen && ocrResult && !ocrRunning) {
                  setOcrPanelOpen(false);
                } else {
                  void runLocalOcrExtraction();
                }
              }}
              className={`h-10 px-3.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                ocrPanelOpen
                  ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                  : 'bg-[var(--feedback-success-bg)] hover:opacity-90 text-[var(--feedback-success-fg)]'
              }`}
              title="Extrair texto e dados da Ficha Informativa localmente no navegador (zero tokens)"
            >
              {ocrRunning ? (
                <Loader2 className="w-[16px] h-[16px] animate-spin" />
              ) : (
                <ScanText className="w-[16px] h-[16px]" strokeWidth={2} />
              )}
              <span>
                {ocrRunning
                  ? 'Lendo (OCR)...'
                  : ocrPanelOpen
                  ? 'Ocultar OCR'
                  : 'Captar Dados (OCR)'}
              </span>
            </button>

            {drivePdfId && !driveHasValidToken && !resolvedBlobUrl && (
              <button
                type="button"
                disabled={isAuthorizingDrive}
                onClick={handleConnectDriveForPdf}
                className="h-10 px-3.5 rounded-xl bg-[var(--status-justified-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                title="Autorizar acesso direto ao Google Drive para exibir o PDF protegido"
              >
                <KeyRound className="w-[15px] h-[15px]" strokeWidth={2} />
                <span>{isAuthorizingDrive ? 'Conectando...' : 'Conectar Google Drive'}</span>
              </button>
            )}

            {downloadHref && (
              <a
                href={downloadHref}
                download={isBlobDownload ? `Ficha_${student.name.replace(/\s+/g, '_')}.pdf` : undefined}
                target={isBlobDownload ? undefined : '_blank'}
                rel={isBlobDownload ? undefined : 'noopener noreferrer'}
                className="h-10 px-3.5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-bold text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Baixar Ficha Informativa em PDF"
              >
                <Download className="w-[17px] h-[17px]" strokeWidth={2} />
                <span>Baixar PDF</span>
              </a>
            )}

            {userRole === 'admin' && onOpenAdminPdfsModal && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAdminPdfsModal();
                }}
                className="h-10 px-3 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                title="Atualizar via Arraste & Solte em Lote"
              >
                <FileUp className="w-[17px] h-[17px] text-[var(--feedback-danger-fg)]" strokeWidth={2} />
                <span className="hidden sm:inline">Substituir em Lote</span>
              </button>
            )}

            {userRole === 'admin' &&
              (confirmRemove ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleRemovePdf}
                    className="h-10 px-3 rounded-xl bg-[var(--status-absent-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-bold text-xs cursor-pointer transition-colors"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRemove(false)}
                    className="h-10 px-2.5 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs cursor-pointer transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRemove(true)}
                  className="h-10 px-3 rounded-xl bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] font-bold text-xs flex items-center gap-1 cursor-pointer transition-colors"
                  title="Desvincular Ficha Informativa"
                >
                  <Trash2 className="w-[17px] h-[17px]" strokeWidth={2} />
                  <span className="hidden sm:inline">Desvincular</span>
                </button>
              ))}

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar"
              className="h-10 px-4 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all shrink-0"
            >
              <X className="w-[17px] h-[17px]" strokeWidth={2} />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Visualização Direta da Ficha Informativa do Estudante + Painel OCR Lado a Lado */}
        <div className="flex-1 overflow-y-auto bg-[var(--surface-sunken)] p-2.5 sm:p-3.5 flex flex-col gap-2.5">
          <div className={`grid gap-3 ${ocrPanelOpen ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'}`}>
            <div
              className={`${
                ocrPanelOpen ? 'lg:col-span-7 h-[46vh] lg:h-[66vh]' : 'h-[62vh] sm:h-[68vh]'
              } bg-[var(--surface-elevated)] rounded-2xl overflow-hidden flex flex-col shadow-xs`}
            >
              {pdfLoading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-3 text-[var(--text-muted)] p-3.5">
                  <Loader2 className="w-8 h-8 text-[var(--action-primary)] animate-spin" />
                  <span className="text-xs font-semibold">Carregando Ficha Informativa segura...</span>
                </div>
              ) : pdfLoadError ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-3.5 space-y-3 max-w-md mx-auto">
                  <AlertCircle className="w-9 h-9 text-[var(--feedback-danger-fg)]" strokeWidth={2} />
                  <p className="font-display text-sm font-bold text-[var(--text-primary)]">Não foi possível exibir o PDF</p>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{pdfLoadError}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {driveExternalViewUrl && (
                      <a
                        href={driveExternalViewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-9 px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                      >
                        <span>Abrir no Google Drive</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => localOcrFileInputRef.current?.click()}
                      className="h-9 px-4 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Upload className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                      <span>Abrir PDF do Computador</span>
                    </button>
                  </div>
                </div>
              ) : loadedPdfBytes && loadedPdfBytes.byteLength > 0 ? (
                <PdfCanvasViewer
                  pdfBytes={loadedPdfBytes}
                  title={`Ficha Informativa do Estudante — ${student.name}`}
                  externalFallbackUrl={driveExternalViewUrl || downloadHref}
                  className="flex-1"
                />
              ) : displaySrc && !displaySrc.startsWith('blob:') ? (
                <div className="flex-1 flex flex-col w-full h-full">
                  {drivePdfId && !driveHasValidToken && (
                    <div className="px-3.5 py-2 bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] text-[11.5px] font-medium flex flex-wrap items-center justify-between gap-2 shrink-0">
                      <span>
                        Visualização externa do Google Drive. Se aparecer bloqueada pelo navegador, conecte sua conta institucional.
                      </span>
                      <button
                        type="button"
                        disabled={isAuthorizingDrive}
                        onClick={handleConnectDriveForPdf}
                        className="h-7 px-3 rounded-full bg-[var(--status-justified-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>{isAuthorizingDrive ? 'Conectando...' : 'Conectar Google Drive'}</span>
                      </button>
                    </div>
                  )}
                  <iframe
                    src={displaySrc}
                    title={`Ficha Informativa do Estudante — ${student.name}`}
                    className="w-full flex-1"
                    allow="autoplay"
                  />
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center p-3.5 space-y-3 max-w-md mx-auto">
                  <FileText className="w-9 h-9 text-[var(--action-primary)]" strokeWidth={1.8} />
                  <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Autorize ou selecione o PDF para exibir aqui
                  </p>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Conecte o Google Drive para renderizar o PDF diretamente sem bloqueios do navegador.
                  </p>
                  {drivePdfId && (
                    <button
                      type="button"
                      disabled={isAuthorizingDrive}
                      onClick={handleConnectDriveForPdf}
                      className="h-9 px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{isAuthorizingDrive ? 'Conectando...' : 'Conectar Google Drive'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {ocrPanelOpen && (
              <aside className="lg:col-span-5 bg-[var(--surface-elevated)] rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3 lg:h-[66vh] overflow-y-auto shadow-xs">
                <div className="flex items-start justify-between gap-2 pb-2">
                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h4 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Leitura Local da Ficha (OCR)
                      </h4>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-[10px] font-bold uppercase tabular-nums">
                        0 Tokens
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Processado 100% no seu navegador. Confira antes de salvar na planilha.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => localOcrFileInputRef.current?.click()}
                    disabled={ocrRunning}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50 transition-colors shadow-2xs"
                    title="Ler um arquivo PDF salvo no seu computador via OCR local"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                    <span>PDF Local</span>
                  </button>
                </div>

                {ocrRunning && (
                  <div className="p-3.5 rounded-xl bg-[var(--surface-sunken)] space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[var(--text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        <Loader2 className="w-4 h-4 text-[var(--action-primary)] animate-spin shrink-0" />
                        <span>{ocrStage || 'Processando...'}</span>
                      </span>
                      <span className="tabular-nums font-semibold text-[var(--action-primary)]">{ocrProgressPct}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[var(--surface-base)] overflow-hidden">
                      <div
                        className="h-full bg-[var(--action-primary)] transition-all duration-200"
                        style={{ width: `${Math.max(4, ocrProgressPct)}%` }}
                      />
                    </div>
                  </div>
                )}

                {ocrDriveAuthNeeded && !ocrRunning && (
                  <div className="p-3.5 rounded-xl bg-[var(--feedback-info-bg)] text-xs text-[var(--text-primary)] space-y-2.5">
                    <p className="font-bold text-[var(--feedback-info-fg)]">
                      Autorize o Google Drive para ler os bytes desta Ficha
                    </p>
                    <p className="text-[var(--text-secondary)] leading-relaxed">
                      O navegador bloqueia a leitura direta do visor externo do Drive por segurança (CORS). Conecte sua conta Google institucional para baixar e processar este PDF localmente (0 tokens), ou escolha o arquivo do computador.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isAuthorizingDrive}
                        onClick={() => void handleConnectDriveAndRunOcr()}
                        className="px-3.5 py-2 rounded-lg bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-bold text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>
                          {isAuthorizingDrive
                            ? 'Conectando Google Drive...'
                            : 'Conectar Google Drive e Ler Ficha'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => localOcrFileInputRef.current?.click()}
                        className="px-3 py-2 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[11px] cursor-pointer shadow-2xs transition-colors"
                      >
                        Escolher PDF do Computador
                      </button>
                    </div>
                  </div>
                )}

                {ocrError && !ocrRunning && (
                  <div className="p-3.5 rounded-xl bg-[var(--feedback-danger-bg)] text-xs text-[var(--feedback-danger-fg)] space-y-2">
                    <p className="font-semibold">{ocrError}</p>
                    <div className="flex flex-wrap gap-2">
                      {drivePdfId && (
                        <button
                          type="button"
                          disabled={isAuthorizingDrive}
                          onClick={() => void handleConnectDriveAndRunOcr()}
                          className="px-3 py-1.5 rounded-lg bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-[11px] cursor-pointer transition-colors"
                        >
                          Conectar Google Drive
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void runLocalOcrExtraction()}
                        className="px-3 py-1.5 rounded-lg bg-[var(--status-absent-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-semibold text-[11px] cursor-pointer transition-colors"
                      >
                        Tentar Novamente
                      </button>
                      <button
                        type="button"
                        onClick={() => localOcrFileInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[11px] cursor-pointer shadow-2xs transition-colors"
                      >
                        Escolher PDF do Computador
                      </button>
                    </div>
                  </div>
                )}

                {ocrResult && !ocrRunning && (
                  <>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)] bg-[var(--surface-sunken)] px-3 py-2 rounded-lg">
                      <span>
                        Método:{' '}
                        <strong className="text-[var(--text-primary)]">
                          {ocrResult.method === 'pdf_text'
                            ? 'Texto Nativo do PDF'
                            : 'OCR Local (Português)'}
                        </strong>
                      </span>
                      <span className="tabular-nums">
                        {ocrResult.pagesProcessed}/{ocrResult.totalPages} pág. ·{' '}
                        {(ocrResult.elapsedMs / 1000).toFixed(1)}s
                      </span>
                    </div>

                    {ocrResult.method === 'ocr_local' && (
                      <div className="p-2.5 rounded-xl bg-[var(--feedback-warning-bg)] text-[11px] text-[var(--feedback-warning-fg)] leading-snug space-y-1">
                        <p>
                          <strong>Ficha escaneada (0 Tokens):</strong> o leitor local lê com precisão números/textos digitados, mas escrita à mão (cursiva) pode sair distorcida.
                        </p>
                        <p>
                          Campos que já estão preenchidos na planilha ficam <strong>desmarcados por segurança</strong>. Digite ou ajuste os campos vazios olhando a ficha ao lado e clique em <strong>Aplicar</strong> abaixo.
                        </p>
                      </div>
                    )}

                    {ocrSavedSuccess && (
                      <div className="p-2.5 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-xs font-semibold flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Dados atualizados na Ficha Cadastral e na fila do Google Sheets!</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums">
                        {ocrResult.fields.length} campo(s) lido(s) ·{' '}
                        {displayedOcrFields.filter((f) => !f.currentValue).length} vazio(s) na planilha
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllEditableFields((prev) => !prev)}
                        className="text-[11px] font-bold text-[var(--action-primary)] hover:underline bg-transparent cursor-pointer p-0"
                      >
                        {showAllEditableFields
                          ? 'Mostrar só captados'
                          : `Exibir todos (${CORE_FICHA_FIELD_DEFS.length})`}
                      </button>
                    </div>

                    {displayedOcrFields.length === 0 ? (
                      <div className="p-4 rounded-xl bg-[var(--feedback-warning-bg)] text-xs text-[var(--feedback-warning-fg)] space-y-2">
                        <p className="font-bold">Nenhum campo padronizado identificado automaticamente.</p>
                        <p>
                          Fichas manuscritas à caneta podem gerar texto parcial. Clique em "Exibir todos" acima para digitar/conferir lado a lado com a ficha aberta.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2 flex-1">
                        {displayedOcrFields.map((field) => {
                          const keyStr = String(field.key);
                          const isChecked = Boolean(ocrSelectedKeys[keyStr]);
                          const editedVal = ocrEditedValues[keyStr] ?? field.extractedValue;
                          const hasExistingPlanilha = Boolean(field.currentValue);

                          return (
                            <div
                              key={keyStr}
                              className={`p-2.5 rounded-xl transition-all ${
                                isChecked
                                  ? 'bg-[var(--action-primary-soft)] shadow-xs'
                                  : 'bg-[var(--surface-sunken)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1.5">
                                <label className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)] cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    disabled={!canEditStudent}
                                    onChange={(e) => {
                                      setOcrSavedSuccess(false);
                                      setOcrSelectedKeys((prev) => ({
                                        ...prev,
                                        [keyStr]: e.target.checked,
                                      }));
                                    }}
                                    className="w-4 h-4 rounded accent-[var(--action-primary)] cursor-pointer"
                                  />
                                  <span>{field.label}</span>
                                </label>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    field.alreadyMatches
                                      ? 'bg-[var(--surface-base)] text-[var(--text-muted)] shadow-2xs'
                                      : !field.extractedValue && !hasExistingPlanilha
                                      ? 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]'
                                      : !field.extractedValue
                                      ? 'bg-[var(--surface-base)] text-[var(--text-muted)] shadow-2xs'
                                      : field.confidence === 'alta'
                                      ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                                      : 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                                  }`}
                                >
                                  {field.alreadyMatches
                                    ? 'Já igual'
                                    : !field.extractedValue && !hasExistingPlanilha
                                    ? 'Vazio · preencher'
                                    : !field.extractedValue
                                    ? 'Já preenchido'
                                    : field.confidence === 'alta'
                                    ? 'Alta confiança'
                                    : hasExistingPlanilha
                                    ? 'Manter ou conferir'
                                    : 'Conferir'}
                                </span>
                              </div>

                              <input
                                type="text"
                                value={editedVal}
                                disabled={!canEditStudent}
                                placeholder={
                                  hasExistingPlanilha
                                    ? `Manter "${field.currentValue}" ou digitar novo valor...`
                                    : field.key === 'dataNascimento'
                                    ? 'dd/mm/aaaa (digite só os números)'
                                    : field.key === 'cartaoSus'
                                    ? '000 0000 0000 0000 (15 dígitos)'
                                    : field.key === 'cep'
                                    ? '00000-000 (digite só os números)'
                                    : field.key === 'cpf'
                                    ? '000.000.000-00 (digite só os números)'
                                    : field.key === 'telefones'
                                    ? '(11) 99999-9999 / (11) ...'
                                    : field.key === 'racaCor'
                                    ? 'BRANCA, PARDA, PRETA, AMARELA, INDÍGENA'
                                    : 'Digite ou ajuste olhando a ficha ao lado...'
                                }
                                onChange={(e) => {
                                  const nextVal = formatFichaFieldInput(
                                    field.key,
                                    e.target.value,
                                    editedVal
                                  );
                                  setOcrSavedSuccess(false);
                                  setOcrEditedValues((prev) => ({
                                    ...prev,
                                    [keyStr]: nextVal,
                                  }));
                                  setOcrSelectedKeys((prev) => ({
                                    ...prev,
                                    [keyStr]: Boolean(nextVal.trim()),
                                  }));
                                }}
                                aria-label={field.label}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--surface-base)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs font-medium text-[var(--text-primary)] shadow-2xs transition-all"
                              />

                              <div className="flex items-center justify-between gap-2 mt-1">
                                <p className="text-[10.5px] text-[var(--text-muted)] truncate">
                                  Atual na planilha:{' '}
                                  <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                                    {field.currentValue || '(vazio)'}
                                  </span>
                                </p>
                                {hasExistingPlanilha &&
                                  editedVal !== field.currentValue &&
                                  canEditStudent && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOcrSavedSuccess(false);
                                        setOcrEditedValues((prev) => ({
                                          ...prev,
                                          [keyStr]: field.currentValue,
                                        }));
                                        setOcrSelectedKeys((prev) => ({
                                          ...prev,
                                          [keyStr]: false,
                                        }));
                                      }}
                                      className="text-[10.5px] font-semibold text-[var(--action-primary)] hover:underline bg-transparent cursor-pointer shrink-0 p-0"
                                    >
                                      Usar planilha
                                    </button>
                                  )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {ocrResult.rawText && (
                      <details className="rounded-xl bg-[var(--surface-sunken)] p-2.5 text-xs">
                        <summary className="font-semibold text-[var(--text-primary)] cursor-pointer select-none">
                          Ver texto bruto lido do PDF ({ocrResult.rawText.length} caract.)
                        </summary>
                        <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-[11px] font-mono text-[var(--text-secondary)] bg-[var(--surface-base)] p-2.5 rounded-lg shadow-2xs">
                          {ocrResult.rawText}
                        </pre>
                      </details>
                    )}

                    {displayedOcrFields.length > 0 && canEditStudent && onSaveStudentData && (
                      <button
                        type="button"
                        onClick={handleApplySelectedOcrFields}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0"
                      >
                        <Check className="w-4 h-4" strokeWidth={2.5} />
                        <span>Aplicar Selecionados nos Dados Cadastrais</span>
                      </button>
                    )}
                  </>
                )}
              </aside>
            )}
          </div>
          <div className="pt-1 px-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] font-medium">
            <span>Ficha Informativa do Estudante · SME Jundiaí</span>
            <div className="flex flex-wrap items-center gap-3">
              {driveExternalViewUrl && (
                <a
                  href={driveExternalViewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--text-muted)] hover:text-[var(--action-primary)] font-semibold flex items-center gap-1 transition-colors"
                >
                  <span>Abrir no Google Drive</span>
                  <ExternalLink className="w-3.5 h-3.5" strokeWidth={2} />
                </a>
              )}
              {downloadHref && (
                <a
                  href={downloadHref}
                  download={isBlobDownload ? `Ficha_${student.name.replace(/\s+/g, '_')}.pdf` : undefined}
                  target={isBlobDownload ? undefined : '_blank'}
                  rel={isBlobDownload ? undefined : 'noopener noreferrer'}
                  className="text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] font-bold flex items-center gap-1 transition-colors"
                >
                  <span>Download / Imprimir</span>
                  <Download className="w-3.5 h-3.5" strokeWidth={2} />
                </a>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
