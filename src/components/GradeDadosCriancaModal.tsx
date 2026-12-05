import React, { useState, useEffect, useRef } from 'react';
import { AuthorizedUser, Student, UserRole } from '../types';
import { OFFICIAL_OCTOBER_DAYS } from '../data/mockData';
import { getStudentAttendanceMetrics } from '../utils/attendanceRules';
import {
  getStudentGenderLabel,
  resolveGuardianRelationshipInfo,
} from '../utils/genderDictionary';
import { formatDatesWithWeekdays, formatProfessionalDateRanges } from '../utils/studentDisplayHelpers';
import {
  getStudentCumulativeOccurrences,
  triggerConsecutiveAbsencePushNotification,
} from '../services/pushNotificationService';
import { buildWhatsAppLinksFromPhoneString } from './VisualizarPdfNominalModal';
import { StudentAvatar } from './StudentAvatar';
import {
  findPhotoInDiscoveredCache,
  toEmbeddableDrivePhotoUrl,
  getAccessToken,
  uploadStudentPhotoToDrive,
} from '../services/googleSheetsApi';
import {
  ensurePhotoCachedInIndexedDb,
  getCachedPhotoObjectUrlSync,
  subscribeToPhotoBlobUpdates,
  subscribeToPhotoCacheReady,
} from '../services/photoIndexedDbCache';
import {
  maskSensitiveText,
  addSecurityAuditLog,
  getStoredClasses,
  isStrictSchoolAdmin,
} from '../services/db';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { ModalPortal } from './ui/ModalPortal';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { exportUniversalReport } from '../utils/universalExport';
import { buildStudentIndividualReport } from '../utils/reportBuilders';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  BellRing,
  CalendarCheck2,
  Camera,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Lock,
  MapPin,
  Maximize2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Phone,
  Save,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { findStudentSiblings } from '../utils/siblingDetection';
import { getStudentDisabilityDisplay } from '../utils/studentDisplayHelpers';
import { StudentSiblingsCard } from './StudentSiblingsCard';

interface GradeDadosCriancaModalProps {
  isOpen: boolean;
  onClose: () => void;
  student: Student | null;
  classStudents?: Student[];
  onSelectStudent?: (student: Student) => void;
  className: string;
  diasLetivosMes: number;
  userRole: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  canEdit: boolean;
  onSaveStudent: (updatedStudent: Student) => void;
  onOpenPhotoModal?: (student: Student) => void;
  onOpenStudentPdf?: (student: Student) => void;
  onNavigateToConsecutiveAbsences?: () => void;
  currentUserEmail?: string;
  currentUserName?: string;
}

type GridCategory = 'todos' | 'escolar' | 'pessoal' | 'familia' | 'endereco';

interface SedFieldDef {
  key: keyof Student;
  label: string;
  category: GridCategory;
  placeholder?: string;
}

function isConsecutiveDaysBadgeLabel(
  consecutiveDays: number,
  totalOccurrences: number
): string {
  if (consecutiveDays >= 10) {
    return `Evasão Crítica (10+ dias) · ${consecutiveDays} faltas seguidas`;
  }
  if (consecutiveDays >= 5) {
    return `Busca Ativa (5+ dias) · ${consecutiveDays} faltas seguidas`;
  }
  if (consecutiveDays >= 3) {
    return `Atenção (3+ dias) · ${consecutiveDays} faltas seguidas${
      totalOccurrences > 1 ? ` (${totalOccurrences}ª sequência)` : ''
    }`;
  }
  return '0 faltas seguidas';
}

const UPPERCASE_KEEP_TOKENS = new Set(['SP', 'MG', 'RJ', 'PR', 'SC', 'RS', 'BA', 'PE', 'CE', 'GO', 'DF', 'UF', 'RA', 'SUS', 'NIS', 'CPF', 'RG', 'INEP', 'AEE', 'NEE', 'SED', 'BXTR', 'TEA', 'TDAH']);
const LOWERCASE_PT_WORDS = new Set(['de', 'da', 'do', 'dos', 'das', 'e', 'em', 'na', 'no', 'nas', 'nos', 'para', 'com']);

function formatEditorialFieldValue(raw: string, key: string): string {
  if (!raw || raw === '—' || raw.includes('*') || raw.includes('@')) return raw;
  if (['uf', 'ufRa', 'tipoSanguineo', 'digRa', 'ra', 'cpf', 'rg', 'cartaoSus', 'nis', 'certidao', 'cep', 'telefones', 'codigoMatriculaAluno', 'numeroClasseSed', 'educacenso'].includes(key)) {
    return raw;
  }
  const letters = raw.replace(/[^A-Za-zÀ-ÿ]/g, '');
  if (letters.length < 3 || raw !== raw.toUpperCase()) {
    return raw;
  }
  return raw
    .split(/\s+/)
    .map((word, idx) => {
      const clean = word.replace(/[^A-Za-zÀ-ÿ0-9]/g, '');
      if (UPPERCASE_KEEP_TOKENS.has(clean)) return word;
      const lower = word.toLowerCase();
      if (idx > 0 && LOWERCASE_PT_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

const SED_GRID_FIELDS: SedFieldDef[] = [
  // Escolar & Matrícula
  { key: 'tipoEnsino', label: 'Etapa de Ensino', category: 'escolar', placeholder: 'Educação Infantil / Ensino Fundamental' },
  { key: 'serie', label: 'Série / Ano Escolar', category: 'escolar', placeholder: '1, 2, 3, 4, 5' },
  { key: 'numeroChamada', label: 'Número na Turma', category: 'escolar', placeholder: '1' },
  { key: 'estudante', label: 'Nome Oficial do(a) Estudante', category: 'escolar' },
  { key: 'ra', label: 'Registro do Estudante (RA)', category: 'escolar' },
  { key: 'digRa', label: 'Dígito do RA', category: 'escolar' },
  { key: 'ufRa', label: 'UF do RA', category: 'escolar', placeholder: 'SP' },
  { key: 'situacao', label: 'Situação da Matrícula', category: 'escolar', placeholder: 'ATIVO / TRANSFERIDO (BXTR)' },
  { key: 'dataMovimentacao', label: 'Data de Movimentação', category: 'escolar', placeholder: 'DD/MM/AAAA' },
  { key: 'turma', label: 'Turma Oficial', category: 'escolar' },
  { key: 'periodo', label: 'Turno', category: 'escolar', placeholder: 'MANHÃ / TARDE' },
  { key: 'dataMatriculaSed', label: 'Data de Matrícula', category: 'escolar', placeholder: 'DD/MM/AAAA' },
  { key: 'procedenciaEscolar', label: 'Escola de Origem', category: 'escolar' },
  { key: 'irmaos', label: 'Irmãos na Escola', category: 'escolar' },
  { key: 'codigoMatriculaAluno', label: 'Código da Matrícula', category: 'escolar' },
  { key: 'distanciaEscola', label: 'Distância até a Escola', category: 'escolar' },
  { key: 'rotaOnibus', label: 'Transporte Escolar', category: 'escolar' },
  { key: 'historicoMatriculasResumo', label: 'Histórico Escolar (2017–2027)', category: 'escolar' },

  // Pessoal & Saúde
  { key: 'dataNascimento', label: 'Data de Nascimento', category: 'pessoal', placeholder: 'DD/MM/AAAA' },
  { key: 'deficiencia', label: 'Educação Especial / AEE', category: 'pessoal', placeholder: 'Ex: Transtorno do Espectro Autista' },
  { key: 'idade', label: 'Idade Atual', category: 'pessoal' },
  { key: 'nomeSocial', label: 'Nome Social', category: 'pessoal' },
  { key: 'nomeAfetivo', label: 'Nome Afetivo', category: 'pessoal' },
  { key: 'genero', label: 'Gênero', category: 'pessoal', placeholder: 'FEMININO / MASCULINO' },
  { key: 'tipoSanguineo', label: 'Tipo Sanguíneo', category: 'pessoal', placeholder: 'O+, A+, B+, AB+...' },
  { key: 'racaCor', label: 'Raça / Cor', category: 'pessoal', placeholder: 'BRANCA, PARDA, PRETA...' },
  { key: 'nacionalidade', label: 'Nacionalidade', category: 'pessoal', placeholder: 'BRASILEIRA' },
  { key: 'paisOrigem', label: 'País de Origem', category: 'pessoal', placeholder: 'BRASIL' },
  { key: 'municipioNascimento', label: 'Cidade de Nascimento', category: 'pessoal', placeholder: 'JUNDIAI - SP' },
  { key: 'cpf', label: 'CPF', category: 'pessoal', placeholder: '000.000.000-00' },
  { key: 'rg', label: 'RG', category: 'pessoal' },
  { key: 'dataEmissaoRg', label: 'Emissão do RG', category: 'pessoal' },
  { key: 'cartaoSus', label: 'Cartão SUS', category: 'pessoal' },
  { key: 'nis', label: 'NIS / Bolsa Família', category: 'pessoal' },
  { key: 'certidao', label: 'Certidão de Nascimento', category: 'pessoal' },
  { key: 'dataEmissaoCertidao', label: 'Emissão da Certidão', category: 'pessoal', placeholder: 'DD/MM/AAAA' },
  { key: 'educacenso', label: 'Código INEP / Educacenso', category: 'pessoal' },
  { key: 'nee', label: 'NEE', category: 'pessoal' },
  { key: 'mobilidadeReduzida', label: 'Mobilidade Reduzida', category: 'pessoal' },
  { key: 'cuidador', label: 'Apoio de Cuidador Escolar', category: 'pessoal' },
  { key: 'profissionalSaude', label: 'Profissional de Saúde (Apoio)', category: 'pessoal' },
  { key: 'bolsaFamiliaSed', label: 'Bolsa Família', category: 'pessoal' },
  { key: 'sigilo', label: 'Sigilo Cadastral', category: 'pessoal' },

  // Família & Contatos
  { key: 'filiacao1', label: 'Filiação 1 (Responsável)', category: 'familia' },
  { key: 'filiacao2', label: 'Filiação 2 (Responsável)', category: 'familia' },
  { key: 'irmaosQtd', label: 'Qtd. de Irmãos', category: 'familia' },
  { key: 'telefones', label: 'Telefones e WhatsApp', category: 'familia', placeholder: '(11) 90000-0000' },
  { key: 'emailGoogle', label: 'E-mail Google', category: 'familia' },
  { key: 'emailMicrosoft', label: 'E-mail Microsoft', category: 'familia' },
  { key: 'emailMunicipal', label: 'E-mail Institucional', category: 'familia' },

  // Endereço
  { key: 'cep', label: 'CEP', category: 'endereco', placeholder: '13.214-000' },
  { key: 'logradouro', label: 'Endereço (Rua / Avenida)', category: 'endereco' },
  { key: 'numeroResidencia', label: 'Número da Residência', category: 'endereco' },
  { key: 'complemento', label: 'Complemento', category: 'endereco' },
  { key: 'bairro', label: 'Bairro', category: 'endereco' },
  { key: 'cidade', label: 'Cidade', category: 'endereco', placeholder: 'JUNDIAI' },
  { key: 'uf', label: 'Estado (UF)', category: 'endereco', placeholder: 'SP' },
  { key: 'zonaResidencial', label: 'Zona Residencial', category: 'endereco', placeholder: 'URBANA / RURAL' },
];

export const GradeDadosCriancaModal: React.FC<GradeDadosCriancaModalProps> = ({
  isOpen,
  onClose,
  student,
  classStudents = [],
  onSelectStudent,
  className,
  diasLetivosMes,
  userRole,
  teacherRoleType,
  canEdit,
  onSaveStudent,
  onOpenPhotoModal,
  onOpenStudentPdf,
  onNavigateToConsecutiveAbsences,
  currentUserEmail = 'educador@educacao.jundiai.sp.gov.br',
  currentUserName = 'Educador(a) Institucional',
}) => {
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, currentUserEmail);
  const [draft, setDraft] = useState<Student | null>(student);
  const [activeCategory, setActiveCategory] = useState<GridCategory>('todos');
  const [searchField, setSearchField] = useState('');
  const [editingKey, setEditingKey] = useState<keyof Student | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);
  const [pushAlertSent, setPushAlertSent] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [portraitFallbackIdx, setPortraitFallbackIdx] = useState(0);
  const [portraitImgError, setPortraitImgError] = useState(false);
  const internalPhotoInputRef = useRef<HTMLInputElement>(null);
  const activeStudentThumbRef = useRef<HTMLButtonElement>(null);
  const [isLgpdRevealed, setIsLgpdRevealed] = useState(false);

  useModalScrollLock(isOpen);

  const handleToggleLgpdReveal = () => {
    if (!isStrictAdmin) {
      addSecurityAuditLog({
        userEmail: currentUserEmail,
        userName: currentUserName,
        userRole: userRole,
        eventType: 'UNAUTHORIZED_ACCESS_BLOCKED',
        actionTitle: 'Tentativa de Revelar Dados Sensíveis (LGPD Art. 14)',
        details: `Usuário com perfil "${userRole.toUpperCase()}" tentou revelar dados sensíveis da criança "${draft?.name || ''}". Acesso bloqueado por menor privilégio.`,
        targetResource: draft?.name,
        severity: 'warning',
      });
      return;
    }

    const next = !isLgpdRevealed;
    setIsLgpdRevealed(next);
    if (next && draft) {
      addSecurityAuditLog({
        userEmail: currentUserEmail,
        userName: currentUserName,
        userRole: 'admin',
        eventType: 'DATA_MASKING_TOGGLED',
        actionTitle: 'Visualização de Dados Sensíveis da Criança (Ação Auditada)',
        details: `Administrador solicitou exibição temporária de CPF/NIS/telefones da criança "${draft.name}" (RA ${draft.ra || 'N/A'}). Ação rastreada.`,
        targetResource: `Estudante: ${draft.name}`,
        severity: 'info',
      });
    }
  };


  const handleInternalPhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !draft) return;

    const reader = new FileReader();
    reader.onload = () => {
      const rawDataUrl = reader.result as string;
      const img = new Image();
      img.onload = () => {
        let finalDataUrl = rawDataUrl;
        try {
          const maxDim = 360;
          let width = img.width;
          let height = img.height;
          if (width > height && width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else if (height >= width && height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            finalDataUrl = canvas.toDataURL('image/jpeg', 0.82);
          }
        } catch {
          // fallback to original dataUrl
        }

        const updated: Student = {
          ...draft,
          photo: finalDataUrl,
        };
        setPortraitFallbackIdx(0);
        setPortraitImgError(false);
        setDraft(updated);
        onSaveStudent(updated);
        setSavedBanner(true);
        setTimeout(() => setSavedBanner(false), 2500);

        // Sincroniza silenciosamente em segundo plano se já houver sessão ativa
        getAccessToken()
          .then((token) => {
            if (token) {
              return uploadStudentPhotoToDrive(updated, className, finalDataUrl);
            }
            return null;
          })
          .then((uploaded) => {
            if (uploaded?.webViewLink) {
              onSaveStudent({
                ...updated,
                photoDriveUrl: uploaded.webViewLink,
              });
            }
          })
          .catch(() => {});
      };
      img.onerror = () => {
        const updated: Student = { ...draft, photo: rawDataUrl };
        setDraft(updated);
        onSaveStudent(updated);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const orderedList = React.useMemo(
    () => [...classStudents].sort((a, b) => a.number - b.number),
    [classStudents]
  );

  const currentStudentIdx = React.useMemo(() => {
    if (!draft || orderedList.length === 0) return -1;
    return orderedList.findIndex((s) => s.id === draft.id);
  }, [draft, orderedList]);

  const prevStudent =
    currentStudentIdx > 0 ? orderedList[currentStudentIdx - 1] : null;
  const nextStudent =
    currentStudentIdx >= 0 && currentStudentIdx < orderedList.length - 1
      ? orderedList[currentStudentIdx + 1]
      : null;

  const [portraitCacheRevision, setPortraitCacheRevision] = useState(0);
  const portraitAuthAttemptedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setDraft(student);
    setEditingKey(null);
    setSavedBanner(false);
    setIsLightboxOpen(false);
    setPortraitFallbackIdx(0);
    setPortraitImgError(false);
    setIsLgpdRevealed(false);
    portraitAuthAttemptedRef.current.clear();
  }, [student]);

  useEffect(() => {
    const unsubReady = subscribeToPhotoCacheReady(() => {
      setPortraitCacheRevision((prev) => prev + 1);
    });
    const unsubBlob = subscribeToPhotoBlobUpdates(() => {
      setPortraitCacheRevision((prev) => prev + 1);
    });
    const handleMediaOrAuth = () => {
      portraitAuthAttemptedRef.current.clear();
      setPortraitImgError(false);
      setPortraitFallbackIdx(0);
      setPortraitCacheRevision((prev) => prev + 1);
    };
    window.addEventListener('emeb-drive-media-updated', handleMediaOrAuth);
    window.addEventListener('emeb-drive-auth-updated', handleMediaOrAuth);
    return () => {
      unsubReady();
      unsubBlob();
      window.removeEventListener('emeb-drive-media-updated', handleMediaOrAuth);
      window.removeEventListener('emeb-drive-auth-updated', handleMediaOrAuth);
    };
  }, []);

  useEffect(() => {
    if (activeStudentThumbRef.current) {
      activeStudentThumbRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [draft?.id]);

  useEffect(() => {
    if (!isOpen || !onSelectStudent || editingKey !== null || isLightboxOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft' && prevStudent) {
        e.preventDefault();
        onSelectStudent(prevStudent);
      } else if (e.key === 'ArrowRight' && nextStudent) {
        e.preventDefault();
        onSelectStudent(nextStudent);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onSelectStudent, prevStudent, nextStudent, editingKey, isLightboxOpen]);

  if (!isOpen || !draft) return null;

  const metrics = getStudentAttendanceMetrics(draft, diasLetivosMes, OFFICIAL_OCTOBER_DAYS);
  const cachedDriveHit = findPhotoInDiscoveredCache(
    draft.estudante || draft.name,
    draft.ra,
    draft.turma
  );
  const rawPhotoCandidate = (
    draft.photo ||
    (draft.photoDriveUrl ? toEmbeddableDrivePhotoUrl(draft.photoDriveUrl) : '') ||
    cachedDriveHit?.photoUrl ||
    (cachedDriveHit?.driveLink
      ? toEmbeddableDrivePhotoUrl(cachedDriveHit.driveLink)
      : '') ||
    ''
  ).trim();

  const extractDriveFileId = (url: string): string => {
    if (!url || url.startsWith('data:image/')) return '';
    const m0 = url.match(/\/api\/drive-photo\/([a-zA-Z0-9-_]+)/);
    if (m0 && m0[1]) return m0[1];
    const m1 = url.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
    if (m1 && m1[1]) return m1[1];
    const m2 = url.match(/[?&]id=([a-zA-Z0-9-_]+)/);
    if (m2 && m2[1]) return m2[1];
    const m3 = url.match(/googleusercontent\.com\/d\/([a-zA-Z0-9-_]+)/);
    if (m3 && m3[1]) return m3[1];
    return '';
  };

  const portraitDriveId =
    (draft.photoDriveId && draft.photoDriveId.trim()) ||
    extractDriveFileId(rawPhotoCandidate) ||
    extractDriveFileId(draft.photoDriveUrl || '') ||
    extractDriveFileId(cachedDriveHit?.driveLink || '');
  const cachedPortraitBlobUrl =
    getCachedPhotoObjectUrlSync(rawPhotoCandidate, portraitDriveId || undefined) || '';
  void portraitCacheRevision;

  const portraitCandidates = (() => {
    if (cachedPortraitBlobUrl) {
      return [cachedPortraitBlobUrl];
    }
    if (!rawPhotoCandidate && !portraitDriveId) return [];
    if (rawPhotoCandidate.startsWith('data:image/') || rawPhotoCandidate.startsWith('blob:')) {
      return [rawPhotoCandidate];
    }
    if (portraitDriveId) {
      return [
        `https://lh3.googleusercontent.com/d/${portraitDriveId}=w500`,
        `https://drive.google.com/thumbnail?id=${portraitDriveId}&sz=w500`,
        `https://drive.google.com/uc?export=view&id=${portraitDriveId}`,
      ];
    }
    if (rawPhotoCandidate.startsWith('http://') || rawPhotoCandidate.startsWith('https://')) {
      return [rawPhotoCandidate];
    }
    return [];
  })();

  const effectivePhotoUrl = portraitCandidates[portraitFallbackIdx] || '';
  const hasPhoto = Boolean(effectivePhotoUrl.length > 0 && !portraitImgError);

  const handlePortraitImgError = () => {
    const attemptKey = portraitDriveId ? `drive:${portraitDriveId}` : effectivePhotoUrl;
    if (
      attemptKey &&
      !effectivePhotoUrl.startsWith('blob:') &&
      (Boolean(portraitDriveId) ||
        effectivePhotoUrl.startsWith('/api/photos/') ||
        effectivePhotoUrl.startsWith('/api/drive-photo/')) &&
      !portraitAuthAttemptedRef.current.has(attemptKey)
    ) {
      portraitAuthAttemptedRef.current.add(attemptKey);
      void ensurePhotoCachedInIndexedDb(
        effectivePhotoUrl,
        portraitDriveId || undefined
      ).then((blobUrl) => {
        if (blobUrl) {
          setPortraitImgError(false);
          setPortraitCacheRevision((prev) => prev + 1);
          return;
        }
        if (portraitFallbackIdx + 1 < portraitCandidates.length) {
          setPortraitFallbackIdx((prev) => prev + 1);
        } else {
          setPortraitImgError(true);
        }
      });
      return;
    }
    if (portraitFallbackIdx + 1 < portraitCandidates.length) {
      setPortraitFallbackIdx((prev) => prev + 1);
    } else {
      setPortraitImgError(true);
    }
  };
  const hasPdf = Boolean(
    (draft.fichaPdfDriveUrl && draft.fichaPdfDriveUrl.trim().length > 0) ||
      (draft.fichaPdfDriveId && draft.fichaPdfDriveId.trim().length > 0)
  );

  // Contagem atual de faltas consecutivas do aluno (sequência mais recente e acumulado no ano)
  const cumulativeOccurrences = getStudentCumulativeOccurrences(draft);
  const latestConsecutiveOccurrence =
    cumulativeOccurrences.length > 0
      ? cumulativeOccurrences[cumulativeOccurrences.length - 1]
      : null;
  const currentConsecutiveDaysCount = latestConsecutiveOccurrence
    ? latestConsecutiveOccurrence.selectedDates.length
    : 0;

  const effectiveConsecutiveDays = Math.max(
    currentConsecutiveDaysCount,
    draft.consecutiveAbsenceAlert?.active
      ? Math.max(3, draft.consecutiveAbsenceAlert.selectedDates?.length || 0)
      : (draft.totalAbsencesMonth || 0) >= 3 && (draft.justifiedAbsences || 0) === 0
      ? draft.totalAbsencesMonth || 0
      : 0
  );
  const isConsecutiveRisk = effectiveConsecutiveDays >= 3;
  const exceedsThreeConsecutive = effectiveConsecutiveDays >= 3;

  const datesList =
    latestConsecutiveOccurrence?.selectedDates && latestConsecutiveOccurrence.selectedDates.length > 0
      ? formatDatesWithWeekdays(latestConsecutiveOccurrence.selectedDates)
      : draft.consecutiveAbsenceAlert?.selectedDates && draft.consecutiveAbsenceAlert.selectedDates.length > 0
      ? formatDatesWithWeekdays(draft.consecutiveAbsenceAlert.selectedDates)
      : 'Datas registradas no lançamento mensal';

  const guardian1Info = resolveGuardianRelationshipInfo(
    draft.filiacao1 || draft.guardianName,
    'filiacao1',
    draft.notes
  );

  const hasFamilyFeedback = Boolean(
    latestConsecutiveOccurrence?.familyFeedback?.trim() ||
      draft.consecutiveAbsenceAlert?.familyFeedback?.trim()
  );
  const familyFeedbackText =
    latestConsecutiveOccurrence?.familyFeedback?.trim() ||
    draft.consecutiveAbsenceAlert?.familyFeedback?.trim() ||
    '';

  const buscaAtivaMessage = `Olá${
    guardian1Info.nomeLimpo ? ` ${guardian1Info.nomeLimpo}` : ''
  }! Somos da equipe pedagógica da EMEB Prof. Joaquim Candelário de Freitas. Notamos a ausência do(a) estudante ${draft.name} nas últimas aulas (${effectiveConsecutiveDays} faltas seguidas). Gostaríamos de conversar para saber se está tudo bem com a família e como a escola pode apoiar o retorno seguro aos estudos. Aguardamos seu contato!`;

  const buscaAtivaWaLinks = buildWhatsAppLinksFromPhoneString(
    draft.telefones || draft.guardianPhone,
    draft.name,
    buscaAtivaMessage
  );

  const primaryPhoneDigits = (draft.telefones || draft.guardianPhone || '').replace(/\D/g, '');

  const handleSendPushAlert = async () => {
    if (!draft || !isStrictAdmin) return;
    try {
      await triggerConsecutiveAbsencePushNotification(
        draft,
        className,
        effectiveConsecutiveDays,
        `Contato imediato de Busca Ativa sugerido com ${guardian1Info.parentesco} (${guardian1Info.nomeLimpo || draft.guardianName || 'Responsável'})`,
        {
          userRole,
          teacherRoleType,
          userEmail: currentUserEmail,
        }
      );
      setPushAlertSent(true);
      setTimeout(() => setPushAlertSent(false), 4500);
    } catch {
      // ignore
    }
  };

  const handleFieldChange = (key: keyof Student, value: string) => {
    if (!canEdit) return;
    const updated: Student = {
      ...draft,
      [key]: key === 'numeroChamada' ? Number(value) || draft.number : value,
    };
    if (key === 'estudante') {
      updated.name = value;
    }
    if (key === 'filiacao1') {
      updated.guardianName = value;
    }
    if (key === 'telefones') {
      updated.guardianPhone = value;
    }
    setDraft(updated);
  };

  const handleSaveAll = () => {
    if (!canEdit) return;
    onSaveStudent(draft);
    setSavedBanner(true);
    setEditingKey(null);
    setTimeout(() => {
      setSavedBanner(false);
    }, 2500);
  };

  // Cruzamento automático de dados de filiação (Mãe, Pai ou Ambos) em toda a escola
  const detectedSiblings = React.useMemo(() => {
    if (!draft) return [];
    return findStudentSiblings(draft);
  }, [draft]);

  const effectiveIrmaosText = React.useMemo(() => {
    const manual = (draft?.irmaos || '').trim();
    if (detectedSiblings.length === 0) return manual;
    const autoText = detectedSiblings
      .map((s) => `${s.student.name} [Turma ${s.className} · ${s.relationLabel}]`)
      .join(' | ');
    if (!manual || manual === '—') return autoText;
    const manualUpper = manual.toUpperCase();
    const missingAuto = detectedSiblings.filter(
      (s) => !manualUpper.includes(s.student.name.toUpperCase())
    );
    if (missingAuto.length === 0) return manual;
    return `${manual} | ${missingAuto
      .map((s) => `${s.student.name} [Turma ${s.className} · ${s.relationLabel}]`)
      .join(' | ')}`;
  }, [draft?.irmaos, detectedSiblings]);

  const getFieldDisplayRawValue = (key: keyof Student): string => {
    if (key === 'irmaos') return effectiveIrmaosText;
    const v = draft[key];
    return v !== undefined && v !== null ? String(v).trim() : '';
  };

  const hasPopulatedText = (val: string): boolean => {
    const t = val.trim();
    return t !== '' && t !== '—' && t.toLowerCase() !== 'null' && t.toLowerCase() !== 'undefined';
  };

  const populatedFieldsCount = SED_GRID_FIELDS.filter((f) =>
    hasPopulatedText(getFieldDisplayRawValue(f.key))
  ).length;

  const filteredFields = SED_GRID_FIELDS.filter((f) => {
    const matchesCat = activeCategory === 'todos' || f.category === activeCategory;
    const rawStr = getFieldDisplayRawValue(f.key);
    const hasText = hasPopulatedText(rawStr);
    const valStr = rawStr.toLowerCase();
    const matchesSearch =
      searchField.trim() === '' ||
      f.label.toLowerCase().includes(searchField.toLowerCase()) ||
      valStr.includes(searchField.toLowerCase());

    return matchesCat && matchesSearch && hasText;
  });

  const whatsappLinks = buildWhatsAppLinksFromPhoneString(
    draft.telefones || draft.guardianPhone,
    draft.name
  );

  const fullAddress = [
    draft.logradouro,
    draft.numeroResidencia ? `nº ${draft.numeroResidencia}` : '',
    draft.complemento,
    draft.bairro ? `— ${draft.bairro}` : '',
    draft.cidade ? `${draft.cidade}/${draft.uf || 'SP'}` : '',
    draft.cep ? `· CEP ${draft.cep}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <ModalPortal onClose={() => (isLightboxOpen ? setIsLightboxOpen(false) : onClose())}>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-2 sm:p-4 bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha do estudante — ${draft.name}`}
          onClick={(e) => e.stopPropagation()}
          className="modal-shell w-full max-w-4xl rounded-2xl sm:rounded-3xl overflow-hidden flex flex-col max-h-[88dvh] min-w-0 animate-apple-pop"
        >
        {/* Top Clean Header + Navegação */}
        <div className="modal-header-surface px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums shrink-0">
              Nº {draft.number.toString().padStart(2, '0')}
            </span>
            <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
            <span className="text-xs font-medium text-[var(--text-secondary)] break-words">
              {className}
            </span>
            {orderedList.length > 1 && currentStudentIdx >= 0 && (
              <>
                <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
                <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                  {currentStudentIdx + 1} de {orderedList.length}
                </span>
              </>
            )}
            {savedBanner && (
              <span className="text-[var(--feedback-success-fg)] text-xs font-semibold pl-1">
                ✓ Atualizado
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onSelectStudent && orderedList.length > 1 && (
              <div className="flex items-center gap-1 mr-1">
                <button
                  type="button"
                  disabled={!prevStudent}
                  onClick={() => prevStudent && onSelectStudent(prevStudent)}
                  title={
                    prevStudent
                      ? `Anterior: Nº ${prevStudent.number.toString().padStart(2, '0')} ${prevStudent.name}`
                      : 'Primeiro estudante da turma'
                  }
                  className="h-8 px-2.5 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-30 disabled:pointer-events-none tabular-nums shadow-2xs"
                >
                  <ArrowLeft className="w-[18px] h-[18px]" />
                  <span className="hidden sm:inline">
                    {prevStudent
                      ? `Nº ${prevStudent.number.toString().padStart(2, '0')}`
                      : 'Anterior'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!nextStudent}
                  onClick={() => nextStudent && onSelectStudent(nextStudent)}
                  title={
                    nextStudent
                      ? `Próximo: Nº ${nextStudent.number.toString().padStart(2, '0')} ${nextStudent.name}`
                      : 'Último estudante da turma'
                  }
                  className="h-8 px-2.5 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-30 disabled:pointer-events-none tabular-nums shadow-2xs"
                >
                  <span className="hidden sm:inline">
                    {nextStudent
                      ? `Nº ${nextStudent.number.toString().padStart(2, '0')}`
                      : 'Próximo'}
                  </span>
                  <ArrowRight className="w-[18px] h-[18px]" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shadow-2xs"
              aria-label="Fechar ficha do estudante"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Carousel / Switcher dos Estudantes da Turma com Efeito Tátil Suave */}
        {orderedList.length > 1 && onSelectStudent && (
          <div className="px-4 sm:px-6 py-2.5 bg-[var(--surface-sunken)] overflow-x-auto modal-scroll-body flex items-center gap-2 shrink-0 select-none">
            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider shrink-0 mr-1 hidden sm:inline">
              Estudantes:
            </span>
            {orderedList.map((st) => {
              const isSelected = st.id === draft.id;
              return (
                <button
                  key={st.id}
                  ref={isSelected ? activeStudentThumbRef : undefined}
                  type="button"
                  onClick={() => onSelectStudent(st)}
                  className={`shrink-0 px-3 py-1.5 rounded-2xl flex items-center gap-2 transition-all duration-150 ease-out cursor-pointer text-left min-w-[130px] sm:min-w-[155px] max-w-[200px] ${
                    isSelected
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs opacity-100 scale-[1.02]'
                      : 'bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] opacity-90 hover:opacity-100 hover:scale-[1.02] active:scale-[0.98] text-[var(--text-secondary)] hover:text-[var(--text-primary)] shadow-2xs'
                  }`}
                  title={`Nº ${st.number.toString().padStart(2, '0')} · ${st.name}`}
                >
                  <StudentAvatar
                    student={st}
                    size="xs"
                    className="shrink-0"
                    expandableOnClick={false}
                  />
                  <div className="min-w-0 flex-1 leading-tight">
                    <span className={`text-[11px] font-bold tabular-nums block ${isSelected ? 'text-[var(--text-on-primary)] opacity-85' : 'text-[var(--text-muted)]'}`}>
                      Nº {st.number.toString().padStart(2, '0')}
                    </span>
                    <span className={`text-xs font-semibold truncate block ${isSelected ? 'text-[var(--text-on-primary)]' : 'text-[var(--text-primary)]'}`}>
                      {st.name}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Main Organic & Visual Profile Layout */}
        <div className="modal-scroll-body flex-1 p-4 sm:p-7 space-y-3">
          {/* BANNER DE ALERTA NO TOPO DA GRADE DE DADOS — EXCEDEU 3 FALTAS CONSECUTIVAS */}
          {exceedsThreeConsecutive && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-3xl p-3.5 bg-[var(--feedback-danger-bg)] shadow-sm flex flex-col gap-3.5 animate-gentle-fade"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0 shadow-xs mt-0.5">
                    <BellRing className="w-[22px] h-[22px]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-[var(--status-absent-solid)] text-[var(--text-on-primary)] text-[11px] font-bold uppercase tracking-wider">
                        ⚠️ ALERTA DE FREQUÊNCIA · EXCEDEU 3 FALTAS CONSECUTIVAS
                      </span>
                      <span className="px-3 py-1 rounded-full bg-[var(--surface-base)] font-bold text-xs text-[var(--feedback-danger-fg)] tabular-nums shadow-2xs">
                        {effectiveConsecutiveDays} DIAS SEGUIDOS
                      </span>
                    </div>
                    <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight leading-snug mt-1">
                      Ação Sugerida: Contato de Busca Ativa com a Família
                    </h2>
                    <p className="text-xs sm:text-sm text-[var(--text-secondary)] font-medium leading-relaxed mt-0.5">
                      O(A) estudante acumulou <strong className="font-bold text-[var(--feedback-danger-fg)]">{effectiveConsecutiveDays} faltas consecutivas</strong> sem justificativa legal. Pelo protocolo de Busca Ativa da SME Jundiaí, é prioritário o acolhimento imediato com os responsáveis para averiguar motivos e restabelecer o vínculo escolar.
                    </p>
                  </div>
                </div>
              </div>

              {/* Informações Resumidas do Contato */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs min-w-0">
                <div className="bg-[var(--surface-base)] rounded-2xl p-3 shadow-2xs min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] hover:opacity-95">
                  <span className="text-[11px] font-bold uppercase text-[var(--text-muted)] block">Datas de Ausência</span>
                  <span className="font-semibold text-[var(--text-primary)] block mt-0.5 break-words tabular-nums" title={datesList}>
                    {datesList}
                  </span>
                </div>
                <div className="bg-[var(--surface-base)] rounded-2xl p-3 shadow-2xs min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] hover:opacity-95">
                  <span className="text-[11px] font-bold uppercase text-[var(--text-muted)] block">Responsável Principal</span>
                  <span className="font-semibold text-[var(--text-primary)] block mt-0.5 break-words" title={`${guardian1Info.parentesco}: ${guardian1Info.nomeLimpo || draft.guardianName || 'Não informado'}`}>
                    {guardian1Info.parentesco}: {guardian1Info.nomeLimpo || draft.guardianName || 'Não informado'}
                  </span>
                </div>
                <div className="bg-[var(--surface-base)] rounded-2xl p-3 shadow-2xs min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] hover:opacity-95">
                  <span className="text-[11px] font-bold uppercase text-[var(--text-muted)] block">Status do Acompanhamento</span>
                  <span className={`font-semibold block mt-0.5 break-words ${hasFamilyFeedback ? 'text-[var(--feedback-success-fg)]' : 'text-[var(--feedback-warning-fg)]'}`}>
                    {hasFamilyFeedback ? `Feedback: "${familyFeedbackText}"` : 'Pendente de contato'}
                  </span>
                </div>
              </div>

              {/* Barra de Ações Rápidas de Busca Ativa */}
              <div className="flex flex-wrap items-center gap-2 pt-1 min-w-0">
                {buscaAtivaWaLinks.length > 0 ? (
                  buscaAtivaWaLinks.map((link, idx) => (
                    <a
                      key={`wa-btn-${idx}`}
                      href={link.waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-bold text-xs flex items-center justify-center text-center whitespace-normal gap-1.5 shadow-xs transition-all cursor-pointer"
                      title={`Abrir WhatsApp com mensagem preenchida de Busca Ativa para ${link.display}`}
                    >
                      <MessageCircle className="w-[18px] h-[18px] shrink-0" />
                      <span>Contato de Busca Ativa ({link.display})</span>
                    </a>
                  ))
                ) : (
                  <span className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[var(--surface-elevated)] text-[var(--text-muted)] font-bold text-xs flex items-center justify-center text-center whitespace-normal gap-1.5 opacity-80">
                    <MessageCircle className="w-[18px] h-[18px] shrink-0" />
                    <span>Sem Telefone Cadastrado</span>
                  </span>
                )}

                {primaryPhoneDigits && (
                  <a
                    href={`tel:${primaryPhoneDigits}`}
                    className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs flex items-center justify-center text-center whitespace-normal gap-1 transition-all cursor-pointer shadow-xs"
                    title="Realizar ligação telefônica para o responsável"
                  >
                    <Phone className="w-[18px] h-[18px] text-[var(--status-present-fg)] shrink-0" />
                    <span>Ligar</span>
                  </a>
                )}

                {isStrictAdmin && (
                  <button
                    type="button"
                    onClick={handleSendPushAlert}
                    className={`w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center text-center whitespace-normal gap-1.5 transition-all cursor-pointer shadow-xs ${
                      pushAlertSent
                        ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                        : 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--feedback-danger-fg)]'
                    }`}
                    title="Disparar notificação push imediata para a equipe escolar e coordenação"
                  >
                    {pushAlertSent ? (
                      <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
                    ) : (
                      <BellRing className="w-[18px] h-[18px] shrink-0" />
                    )}
                    <span>
                      {pushAlertSent
                        ? '✓ Notificação Push Enviada à Equipe!'
                        : 'Disparar Notificação Push'}
                    </span>
                  </button>
                )}

                {onNavigateToConsecutiveAbsences && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToConsecutiveAbsences();
                    }}
                    className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs flex items-center justify-center text-center whitespace-normal gap-1 transition-all cursor-pointer sm:ml-auto shadow-xs"
                    title="Ir para a aba de Faltas Seguidas para registrar ocorrência ou feedback oficial"
                  >
                    <ClipboardList className="w-[18px] h-[18px] text-[var(--text-primary)] shrink-0" />
                    <span>Ficha de Faltas Seguidas</span>
                    <ArrowRight className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-stretch">
            {/* COLUNA ESQUERDA (5 cols): RETRATO GIGANTE DO ESTUDANTE */}
            <div className="md:col-span-5 flex flex-col">
              <input
                ref={internalPhotoInputRef}
                type="file"
                accept="image/*"
                onChange={handleInternalPhotoSelected}
                className="hidden"
              />
              <div
                onClick={() => {
                  if (hasPhoto) setIsLightboxOpen(true);
                  else if (onOpenPhotoModal && student) onOpenPhotoModal(student);
                  else internalPhotoInputRef.current?.click();
                }}
                className="relative w-full h-[280px] sm:h-[380px] md:h-[460px] rounded-[28px] overflow-hidden bg-gradient-to-br from-[#1B2D41] to-[#243B53] shadow-md flex items-center justify-center group cursor-pointer transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] hover:opacity-95"
              >
                {hasPhoto ? (
                  <>
                    <img loading="lazy" decoding="async"
                      src={effectivePhotoUrl}
                      alt={draft.name}
                      onError={handlePortraitImgError}
                      className="w-full h-full object-cover transition-transform duration-100 group-hover:scale-103"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-slate-950/80 via-slate-950/35 to-transparent flex items-center justify-between text-white">
                      <span className="text-xs font-semibold flex items-center gap-1.5">
                        <Maximize2 className="w-[18px] h-[18px]" />
                        Ampliar foto
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenPhotoModal && student) {
                            onOpenPhotoModal(student);
                          } else {
                            internalPhotoInputRef.current?.click();
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-slate-950/75 hover:bg-slate-950/90 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Camera className="w-4 h-4" />
                        Trocar Foto
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center p-8 text-center text-white">
                    <span className="font-display text-[4.8rem] font-semibold tracking-tight leading-none opacity-90 select-none text-[var(--accent-gold-bg)]">
                      {draft.initials ||
                        (draft.name || '')
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean)
                          .map((p) => p[0])
                          .slice(0, 2)
                          .join('')
                          .toUpperCase() ||
                        'AL'}
                    </span>
                    <span className="mt-3 text-sm text-white/75 font-medium">
                      Estudante sem foto cadastrada
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenPhotoModal && student) {
                          onOpenPhotoModal(student);
                        } else {
                          internalPhotoInputRef.current?.click();
                        }
                      }}
                      className="mt-5 px-4 py-2.5 rounded-2xl bg-[var(--surface-elevated)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)] font-bold text-sm flex items-center gap-1.5 shadow-sm cursor-pointer transition-colors"
                    >
                      <Camera className="w-[18px] h-[18px] text-[var(--action-primary)]" />
                      <span>Subir Foto do Dispositivo</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* COLUNA DIREITA (7 cols): COMPOSIÇÃO ORGÂNICA E VISUAL */}
            <div className="md:col-span-7 flex flex-col justify-between space-y-2.5 min-w-0">
              {/* 1. Identidade Principal + Pílulas Numéricas Ultra-Legíveis */}
              <div className="bg-[var(--surface-base)] rounded-[24px] p-3.5 shadow-xs space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="px-3 py-1 rounded-full bg-[var(--status-present-bg)] text-[var(--status-present-fg)] font-bold text-xs uppercase tracking-wider">
                      {draft.situacao || 'MATRÍCULA ATIVA'}
                    </span>
                    {(() => {
                      const gInfo = getStudentGenderLabel(draft);
                      return (
                        <span
                          className={`px-3 py-1 rounded-full font-bold text-xs ${
                            gInfo.code === 'F'
                              ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                              : 'bg-[var(--surface-sunken)] text-[var(--text-primary)]'
                          }`}
                        >
                          {gInfo.estudanteTitle} · {gInfo.label} ({gInfo.code})
                        </span>
                      );
                    })()}
                    {(() => {
                      const disabilityLabel = getStudentDisabilityDisplay(draft);
                      if (!disabilityLabel) return null;
                      return (
                        <span className="px-3 py-1 rounded-full bg-[var(--accent-gold-bg)] text-[var(--accent-gold-fg)] font-bold text-xs break-words">
                          {disabilityLabel}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Badge Visual de Risco / Faltas Consecutivas Imediatamente Visível no Topo do Card (3, 5 e 10 dias) */}
                  <span
                    role="status"
                    aria-live="polite"
                    className={`px-3.5 py-1 rounded-full font-bold text-xs tabular-nums flex items-center gap-1.5 shadow-2xs ${
                      currentConsecutiveDaysCount >= 10
                        ? 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                        : currentConsecutiveDaysCount >= 5
                        ? 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)]'
                        : isConsecutiveRisk
                        ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                        : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {currentConsecutiveDaysCount >= 10 ? (
                      <ShieldAlert className="w-4 h-4 shrink-0" />
                    ) : isConsecutiveRisk ? (
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                    ) : (
                      <BadgeCheck className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isConsecutiveDaysBadgeLabel(
                        currentConsecutiveDaysCount,
                        cumulativeOccurrences.length
                      )}
                    </span>
                  </span>
                </div>

                <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight leading-tight break-words">
                  {draft.name}
                </h1>

                {/* Cartões Visuais de Números-Chave (RA, Nascimento, Frequência e Faltas Seguidas) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1 min-w-0">
                  <div className="rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] p-3 min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] cursor-default shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Registro (RA)
                    </span>
                    <span className="font-display text-base font-bold text-[var(--text-primary)] tabular-nums block mt-0.5 break-all">
                      {draft.ra ? (draft.digRa ? `${draft.ra}-${draft.digRa}` : draft.ra) : '—'}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] p-3 min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] cursor-default shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Nascimento
                    </span>
                    <span className="font-display text-base font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
                      {draft.dataNascimento || '—'}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] p-3 min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] cursor-default shadow-2xs">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Frequência no Mês
                    </span>
                    <div className="flex flex-wrap items-baseline gap-1 mt-0.5">
                      <span className="font-display text-base font-bold text-[var(--status-present-fg)] tabular-nums">
                        {metrics.frequenciaPercent}%
                      </span>
                      <span className="text-xs font-semibold text-[var(--text-muted)] tabular-nums">
                        ({metrics.faltas} {metrics.faltas === 1 ? 'falta' : 'faltas'})
                      </span>
                    </div>
                  </div>

                  {/* Card Dedicado de Faltas Consecutivas (Marcas de 3, 5 e 10 dias) */}
                  <div
                    className={`rounded-2xl p-3 min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.02] active:scale-[0.98] cursor-default shadow-2xs ${
                      currentConsecutiveDaysCount >= 10
                        ? 'bg-[var(--risk-high-bg)] text-[var(--risk-high-fg)]'
                        : currentConsecutiveDaysCount >= 5 || isConsecutiveRisk
                        ? 'bg-[var(--risk-medium-bg)] text-[var(--risk-medium-fg)]'
                        : 'bg-[var(--surface-sunken)] text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                        currentConsecutiveDaysCount >= 10
                          ? 'text-[var(--risk-high-fg)]'
                          : currentConsecutiveDaysCount >= 5 || isConsecutiveRisk
                          ? 'text-[var(--risk-medium-fg)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {isConsecutiveRisk ? (
                        <BellRing className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <CalendarCheck2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>Faltas Seguidas</span>
                    </span>
                    <div className="flex flex-wrap items-baseline gap-1 mt-0.5">
                      <span
                        className={`font-display text-base font-bold tabular-nums ${
                          currentConsecutiveDaysCount >= 10
                            ? 'text-[var(--risk-high-fg)]'
                            : currentConsecutiveDaysCount >= 5 || isConsecutiveRisk
                            ? 'text-[var(--risk-medium-fg)]'
                            : 'text-[var(--text-primary)]'
                        }`}
                      >
                        {currentConsecutiveDaysCount} {currentConsecutiveDaysCount === 1 ? 'dia' : 'dias'}
                      </span>
                      <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums break-words">
                        {currentConsecutiveDaysCount >= 10
                          ? 'crítico 10+d'
                          : currentConsecutiveDaysCount >= 5
                          ? 'alerta 5+d'
                          : isConsecutiveRisk
                          ? 'atenção 3+d'
                          : 'em dia'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Alerta Contextual de Datas Faltosas e Retorno da Família se houver Faltas Seguidas */}
                {isConsecutiveRisk && latestConsecutiveOccurrence && (
                  <div
                    className={`rounded-2xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] ${
                      latestConsecutiveOccurrence.familyFeedback
                        ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                        : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      {latestConsecutiveOccurrence.familyFeedback ? (
                        <MessageSquare className="w-5 h-5 shrink-0 mt-0.5 text-[var(--feedback-success-fg)]" />
                      ) : (
                        <ClipboardList className="w-5 h-5 shrink-0 mt-0.5 text-[var(--feedback-danger-fg)]" />
                      )}
                      <div className="min-w-0">
                        <span className="font-bold block">
                          Datas seguidas ({latestConsecutiveOccurrence.sequenceNumber}ª ocorrência):{' '}
                          <span className="tabular-nums font-bold">
                            {formatProfessionalDateRanges(latestConsecutiveOccurrence.selectedDates)}
                          </span>
                        </span>
                        <span className="text-xs text-[var(--text-secondary)] font-medium block mt-0.5">
                          {latestConsecutiveOccurrence.familyFeedback
                            ? `Retorno da família: "${latestConsecutiveOccurrence.familyFeedback}"`
                            : 'Aguardando retorno / justificativa da família na Busca Ativa.'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. BOTÃO DE DESTAQUE MODERNO: ABRIR PDF DA FICHA INFORMATIVA */}
              {onOpenStudentPdf && (
                <button
                  type="button"
                  onClick={() => onOpenStudentPdf(draft)}
                  className={`w-full min-w-0 p-4 rounded-2xl text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] cursor-pointer shadow-xs ${
                    hasPdf
                      ? 'bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)]'
                      : 'bg-[var(--feedback-danger-bg)] hover:opacity-95 text-[var(--feedback-danger-fg)]'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1 w-full">
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                        hasPdf ? 'bg-[var(--surface-card)]/15 text-[var(--text-on-primary)]' : 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                      }`}
                    >
                      {hasPdf ? (
                        <FileText className="w-[26px] h-[26px]" />
                      ) : (
                        <BellRing className="w-[26px] h-[26px]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider block break-words ${
                          hasPdf ? 'text-[var(--accent-gold-bg)]' : 'text-[var(--feedback-danger-fg)]'
                        }`}
                      >
                        {hasPdf
                          ? 'Ficha Informativa Digitalizada · Documento Oficial'
                          : 'Documento Pendente na Pasta da Turma'}
                      </span>
                      <span className="font-display text-base sm:text-lg font-bold block break-words leading-snug mt-0.5">
                        {hasPdf
                          ? 'Abrir Ficha Informativa do Estudante'
                          : 'Sem Ficha Informativa · Solicitar à Família'}
                      </span>
                    </div>
                  </div>

                  <div
                    className={`px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 self-end sm:self-center shadow-xs ${
                      hasPdf
                        ? 'bg-[var(--accent-gold-bg)] text-[var(--accent-gold-fg)]'
                        : 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]'
                    }`}
                  >
                    <span>{hasPdf ? 'Abrir Ficha' : 'Ver Aviso'}</span>
                    <ExternalLink className="w-4 h-4" />
                  </div>
                </button>
              )}

              {/* 3. Cartão Orgânico da Família, WhatsApp e Endereço */}
              <div className="bg-[var(--surface-base)] rounded-[24px] p-3.5 shadow-xs space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {(() => {
                    const g1 = resolveGuardianRelationshipInfo(
                      draft.filiacao1 || draft.guardianName,
                      'filiacao1',
                      draft.notes
                    );
                    const g2 = resolveGuardianRelationshipInfo(
                      draft.filiacao2,
                      'filiacao2',
                      draft.notes
                    );
                    return (
                      <>
                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0 mt-0.5">
                            <User className="w-[18px] h-[18px]" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-[var(--text-muted)] block">
                              {g1.shortRoleLabel || 'Mãe / Responsável 1'}
                            </span>
                            <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug mt-0.5 break-words">
                              {g1.cleanName || 'Não informado'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-start gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0 mt-0.5">
                            <User className="w-[18px] h-[18px]" />
                          </div>
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-[var(--text-muted)] block">
                              {g2.shortRoleLabel || 'Pai / Responsável 2'}
                            </span>
                            <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug mt-0.5 break-words">
                              {g2.cleanName || 'Não informado'}
                            </p>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Bloco Visual: Vínculos Familiares (Cruzamento de Mãe, Pai ou Ambos) */}
                {detectedSiblings.length > 0 && (
                  <div className="pt-2">
                    <StudentSiblingsCard
                      title="Vínculos Familiares"
                      siblings={detectedSiblings}
                      onSelectSibling={(sibSt) => onSelectStudent?.(sibSt)}
                    />
                  </div>
                )}

                {/* Linha de Telefones com Botões Diretos de WhatsApp */}
                <div className="pt-2 flex flex-wrap min-w-0 items-center justify-between gap-2.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-[var(--status-present-bg)] text-[var(--status-present-fg)] flex items-center justify-center shrink-0">
                      <Phone className="w-[18px] h-[18px]" />
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-[var(--text-muted)] block">
                        Telefone da família
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                        {!isLgpdRevealed && (draft.telefones || draft.guardianPhone)
                          ? maskSensitiveText(draft.telefones || draft.guardianPhone, 'phone')
                          : draft.telefones || draft.guardianPhone || 'Sem telefone cadastrado'}
                      </span>
                    </div>
                  </div>

                  {whatsappLinks.length > 0 && isLgpdRevealed && (
                    <div className="flex flex-wrap min-w-0 items-center gap-1.5 w-full sm:w-auto">
                      {whatsappLinks.map((ph, idx) => (
                        <a
                          key={idx}
                          href={ph.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full sm:w-auto min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-semibold text-xs tabular-nums flex min-w-0 items-center justify-center text-center whitespace-normal gap-1.5 transition-opacity cursor-pointer shadow-2xs"
                        >
                          <MessageCircle className="w-4 h-4 shrink-0" />
                          <span>WhatsApp {ph.display}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                {/* Endereço onde mora */}
                {fullAddress && (
                  <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex items-start gap-3 min-w-0 shadow-2xs">
                    <div className="w-8 h-8 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0 mt-0.5">
                      <MapPin className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                        Endereço onde mora
                      </span>
                      <p className="text-sm font-semibold text-[var(--text-primary)] leading-snug mt-0.5 break-words">
                        {!isLgpdRevealed
                          ? maskSensitiveText(fullAddress, 'address')
                          : fullAddress || '—'}
                      </p>
                    </div>
                  </div>
                )}

              </div>
            </div>
          </div>

          {/* FICHA CADASTRAL COMPLETA */}
          <section className="bg-[var(--surface-base)] rounded-3xl p-4 sm:p-3.5 shadow-xs space-y-2.5 min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0 shadow-xs">
                  <CreditCard className="w-[18px] h-[18px]" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)] break-words">
                    Dados Cadastrais ({populatedFieldsCount} campos)
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] font-medium break-words">
                    Exibindo apenas informações preenchidas
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
                <input
                  type="text"
                  value={searchField}
                  onChange={(e) => setSearchField(e.target.value)}
                  placeholder="Procurar dado (ex: CPF, SUS, CEP)..."
                  className="min-h-[40px] px-3.5 bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] rounded-xl text-xs font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all flex-1 min-w-0 sm:w-60 shadow-2xs"
                />
              </div>
            </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'todos', label: `Todos (${populatedFieldsCount})` },
                  { id: 'escolar', label: 'Escola e Turma' },
                  { id: 'pessoal', label: 'Documentos e Saúde' },
                  { id: 'familia', label: 'Família e Telefones' },
                  { id: 'endereco', label: 'Endereço' },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategory(cat.id as GridCategory)}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-xl font-semibold text-xs cursor-pointer transition-all whitespace-normal text-center shadow-2xs ${
                      activeCategory === cat.id
                        ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs'
                        : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* Barra de Privacidade dos Dados (Proteção LGPD) */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[var(--surface-sunken)]">
                <div className="flex items-center gap-2 text-xs">
                  <ShieldCheck className="w-[18px] h-[18px] text-[var(--status-present-fg)] shrink-0" />
                  <span className="font-semibold text-[var(--text-primary)]">
                    Privacidade:
                  </span>
                  <span className="text-[var(--text-secondary)]">
                    {isLgpdRevealed
                      ? 'Documentos e endereço completos estão visíveis agora'
                      : 'CPF, NIS, RG, endereço e telefones ficam protegidos com asteriscos'}
                  </span>
                </div>

                {userRole === 'admin' ? (
                  <button
                    type="button"
                    onClick={handleToggleLgpdReveal}
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs ${
                      isLgpdRevealed
                        ? 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                        : 'bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)]'
                    }`}
                  >
                    {isLgpdRevealed ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                    <span>{isLgpdRevealed ? 'Ocultar Dados Protegidos' : 'Mostrar Todos os Dados'}</span>
                  </button>
                ) : (
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Visível apenas para a direção
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5 pt-1">
                {filteredFields.map((field) => {
                  const rawVal = getFieldDisplayRawValue(field.key);
                  let displayVal = rawVal || '—';

                  // Mascaramento Automático LGPD uniforme para todos os campos sensíveis quando não revelado
                  const isSensitiveField = [
                    'cpf',
                    'nis',
                    'rg',
                    'cartaoSus',
                    'certidao',
                    'telefones',
                    'logradouro',
                    'numeroResidencia',
                    'complemento',
                    'cep',
                    'latitude',
                    'longitude',
                  ].includes(String(field.key));

                  if (isSensitiveField && !isLgpdRevealed && rawVal) {
                    if (field.key === 'cpf') displayVal = maskSensitiveText(rawVal, 'cpf');
                    else if (field.key === 'nis') displayVal = maskSensitiveText(rawVal, 'nis');
                    else if (field.key === 'cartaoSus') displayVal = maskSensitiveText(rawVal, 'sus');
                    else if (field.key === 'certidao') displayVal = maskSensitiveText(rawVal, 'certidao');
                    else if (field.key === 'telefones') displayVal = maskSensitiveText(rawVal, 'phone');
                    else if (field.key === 'rg') displayVal = maskSensitiveText(rawVal, 'rg');
                    else if (field.key === 'cep') displayVal = maskSensitiveText(rawVal, 'cep');
                    else if (field.key === 'logradouro') displayVal = maskSensitiveText(rawVal, 'address');
                    else displayVal = '***';
                  }

                  const isEditingThis = editingKey === field.key && canEdit;
                  const isNumericTabularField = [
                    'ra', 'digRa', 'numeroChamada', 'cpf', 'rg', 'dataEmissaoRg',
                    'cartaoSus', 'nis', 'certidao', 'dataEmissaoCertidao', 'cep',
                    'telefones', 'dataNascimento', 'dataMatriculaSed', 'dataMovimentacao',
                    'codigoMatriculaAluno', 'educacenso'
                  ].includes(String(field.key));

                  const isSituacaoAtiva = field.key === 'situacao' && displayVal.toUpperCase().includes('ATIV');

                  const formattedDisplay = formatEditorialFieldValue(displayVal, String(field.key));

                  return (
                    <div
                      key={String(field.key)}
                      onClick={() => {
                        if (canEdit && editingKey !== field.key) {
                          setEditingKey(field.key);
                        }
                      }}
                      className={`p-3 rounded-2xl min-h-[72px] flex flex-col justify-between transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] shadow-2xs ${
                        isEditingThis
                          ? 'bg-[var(--surface-elevated)] shadow-[var(--shadow-elevated)] scale-[1.01] opacity-100'
                          : canEdit
                          ? 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] cursor-pointer opacity-100'
                          : 'bg-[var(--surface-sunken)] opacity-100'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-1 break-words leading-snug">
                          {isSensitiveField && (
                            <span title="Dado Pessoal Sensível (LGPD Art. 14)" className="inline-flex shrink-0">
                              <Lock className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                            </span>
                          )}
                          <span>{field.label}</span>
                        </span>
                        {canEdit && (
                          <Pencil className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                        )}
                      </div>

                      {isEditingThis ? (
                        <input
                          type="text"
                          autoFocus
                          value={String(draft[field.key] ?? '')}
                          placeholder={field.placeholder || 'Digite...'}
                          onChange={(e) => handleFieldChange(field.key, e.target.value)}
                          onBlur={() => setEditingKey(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setEditingKey(null);
                          }}
                          className="w-full mt-1.5 px-2.5 py-1 bg-[var(--surface-base)] text-[var(--text-primary)] font-semibold text-sm rounded-lg shadow-[var(--shadow-card)]"
                        />
                      ) : isSituacaoAtiva ? (
                        <div className="mt-1.5">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-[var(--status-present-bg)] text-[var(--status-present-fg)]">
                            {formattedDisplay}
                          </span>
                        </div>
                      ) : (
                        <p className={`text-sm font-semibold mt-1.5 break-words text-[var(--text-primary)] leading-snug ${isNumericTabularField ? 'tabular-nums' : 'font-sans'}`}>
                          {formattedDisplay}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Campos Complementares vindos do Arquivo JSON (quando houver propriedades extras) */}
              {(() => {
                const knownSedKeys = new Set<string>(SED_GRID_FIELDS.map((f) => String(f.key)));
                const internalSkipKeys = new Set<string>([
                  'id',
                  'number',
                  'name',
                  'initials',
                  'status',
                  'active',
                  'classesHeld',
                  'classesAttended',
                  'absences',
                  'totalAbsencesMonth',
                  'justifiedAbsences',
                  'attendanceRate',
                  'consecutiveAbsences',
                  'consecutiveDays',
                  'consecutiveTier',
                  'consecutiveSelectedDates',
                  'consecutiveAbsenceAlert',
                  'consecutiveOccurrences',
                  'presenceDates',
                  'absentDates',
                  'justifiedAbsenceDates',
                  'schoolDaysCount',
                  'diasLetivosRecorte',
                  'hasPhoto',
                  'photo',
                  'photoDriveUrl',
                  'hasScannedPdf',
                  'fichaPdfDriveId',
                  'fichaPdfDriveUrl',
                  'fichaPdfSubfolder',
                  'fichaPdfManualLink',
                  'updatedAtMs',
                  'isDeleted',
                  'deletedAtISO',
                  'alert',
                  'guardianName',
                  'guardianPhone',
                  'lat',
                  'lng',
                  'latitude',
                  'longitude',
                  'localizacaoDiferenciada',
                  'categoriaProfissionalCenso',
                  'posDataCenso',
                  'tipoAlocacao',
                  'sucessaoEscolar',
                  'arquivo',
                  'numeroClasseSed',
                  'barreira',
                  'estrangeiro',
                  'refugiado',
                  'quilombola',
                  'internetEmCasa',
                  'smartphonePessoal',
                  'comprovanteResidencial',
                  'transporteHomologado',
                  'executorTransporte',
                  'statusTransporte',
                  'dataAlteracaoSed',
                  'ultimaAtualizacaoSed',
                  'dadosMatriculasAnoLetivo',
                  'codigoAlunoSed',
                ]);
                const extraEntries = Object.entries(draft as Record<string, any>).filter(
                  ([k, v]) => {
                    if (knownSedKeys.has(k) || internalSkipKeys.has(k)) return false;
                    if (v === undefined || v === null || typeof v === 'object') return false;
                    const strVal = String(v).trim();
                    if (!hasPopulatedText(strVal)) return false;
                    if (searchField.trim() !== '') {
                      const q = searchField.toLowerCase();
                      return k.toLowerCase().includes(q) || strVal.toLowerCase().includes(q);
                    }
                    return activeCategory === 'todos';
                  }
                );
                if (extraEntries.length === 0) return null;
                return (
                  <div className="pt-3 space-y-2.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-[var(--action-primary)]">
                      Dados Complementares Importados do JSON ({extraEntries.length})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5">
                      {extraEntries.map(([extraKey, extraVal]) => {
                        const rawStr = String(extraVal).trim();
                        const keyLow = extraKey.toLowerCase();
                        let displayExtra = rawStr;
                        let isExtraSensitive = false;
                        if (!isLgpdRevealed) {
                          if (keyLow.includes('cpf')) {
                            displayExtra = maskSensitiveText(rawStr, 'cpf');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('nis')) {
                            displayExtra = maskSensitiveText(rawStr, 'nis');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('sus')) {
                            displayExtra = maskSensitiveText(rawStr, 'sus');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('tel') || keyLow.includes('cel') || keyLow.includes('fone') || keyLow.includes('whats')) {
                            displayExtra = maskSensitiveText(rawStr, 'phone');
                            isExtraSensitive = true;
                          } else if (keyLow === 'rg' || keyLow.includes('_rg') || keyLow.includes('identidade')) {
                            displayExtra = maskSensitiveText(rawStr, 'rg');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('cep')) {
                            displayExtra = maskSensitiveText(rawStr, 'cep');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('certid')) {
                            displayExtra = maskSensitiveText(rawStr, 'certidao');
                            isExtraSensitive = true;
                          } else if (keyLow.includes('latitude') || keyLow.includes('longitude')) {
                            displayExtra = '***';
                            isExtraSensitive = true;
                          } else if (keyLow.includes('ender') || keyLow.includes('lograd') || keyLow.includes('rua')) {
                            displayExtra = maskSensitiveText(rawStr, 'address');
                            isExtraSensitive = true;
                          }
                        }
                        return (
                          <div
                            key={`extra-${extraKey}`}
                            className="p-3 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] min-h-[72px] flex flex-col justify-between min-w-0 break-words transition-all duration-150 ease-out hover:scale-[1.01] active:scale-[0.99] shadow-2xs"
                          >
                            <span className="text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider flex items-center gap-1 break-words leading-snug">
                              {isExtraSensitive && (
                                <span title="Dado Pessoal Sensível (LGPD Art. 14)" className="inline-flex shrink-0">
                                  <Lock className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                                </span>
                              )}
                              <span>{extraKey}</span>
                            </span>
                            <p className="text-sm font-semibold text-[var(--text-primary)] mt-1.5 break-words leading-snug">
                              {formatEditorialFieldValue(displayExtra, extraKey)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}
            </section>
        </div>

        {/* Sticky Action Footer — Sempre visível sem scroll */}
        <footer className="modal-footer-surface shrink-0 sticky bottom-0 px-4 sm:px-6 py-2.5 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 z-20 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] min-w-0 break-words">
            {savedBanner ? (
              <span className="text-[var(--feedback-success-fg)] font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Alterações salvas com sucesso!
              </span>
            ) : (
              <span className="tabular-nums break-words">Nº {draft.number.toString().padStart(2, '0')} · RA {draft.ra || '—'} · {className}</span>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto sm:ml-auto">
            <ExportFormatButton
              label="Baixar Ficha"
              variant="secondary"
              onExport={async (format) => {
                const storedClasses = getStoredClasses();
                const matchedCls =
                  storedClasses.find(
                    (c) =>
                      c.name === className ||
                      c.name === draft.turma ||
                      c.students.some((s) => s.id === draft.id)
                  ) || {
                    id: 'turma-individual',
                    name: className,
                    grade: className.startsWith('GRUPO') ? 'Ed. Infantil' : 'Ens. Fundamental',
                    shift: 'Turno Manhã',
                    room: '',
                    teacherName: '',
                    totalStudents: 1,
                    classesHeld: diasLetivosMes,
                    classesPlanned: 200,
                    presenceRate: 100,
                    statusText: 'Ativa',
                    isPending: false,
                    monthlyAbsences: draft.totalAbsencesMonth || 0,
                    lastUpdate: '',
                    weeklyPerformance: [],
                    pedagogicalNotes: '',
                    students: [draft],
                  };
                const report = buildStudentIndividualReport({
                  student: draft,
                  classGroup: matchedCls,
                  diasLetivosMes,
                });
                const fileName = await exportUniversalReport(report, format);
                toast.success(`Ficha ${fileName} baixada com sucesso!`);
              }}
            />
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial min-h-[40px] py-2 px-4 text-xs sm:text-sm font-semibold bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] rounded-xl flex items-center justify-center text-center whitespace-normal cursor-pointer transition-colors shadow-2xs"
            >
              Fechar
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={handleSaveAll}
                className="flex-1 sm:flex-initial min-h-[40px] py-2 px-5 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-xs sm:text-sm flex items-center justify-center text-center whitespace-normal gap-2 cursor-pointer transition-colors shadow-xs"
              >
                <Save className="w-[18px] h-[18px] shrink-0" />
                <span>Salvar Alterações</span>
              </button>
            )}
          </div>
        </footer>
      </div>

      {/* Lightbox em Tela Cheia ao Clicar na Foto Gigante */}
      {isLightboxOpen && hasPhoto && (
        <div
          onClick={() => setIsLightboxOpen(false)}
          className="fixed inset-0 z-[140] bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-4 animate-backdrop-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-2xl w-full flex flex-col items-center animate-apple-pop"
          >
            <img loading="lazy" decoding="async"
              src={effectivePhotoUrl}
              alt={draft.name}
              className="max-h-[78vh] w-auto rounded-3xl shadow-2xl object-contain"
              referrerPolicy="no-referrer"
            />
            <div className="mt-4 flex items-center gap-3">
              <span className="font-display text-white font-bold text-[1rem]">{draft.name}</span>
              <button
                type="button"
                onClick={() => setIsLightboxOpen(false)}
                className="px-4 py-1.5 rounded-full bg-[var(--surface-card)]/15 hover:bg-[var(--surface-card)]/25 text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                Fechar Foto
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </ModalPortal>
  );
};
