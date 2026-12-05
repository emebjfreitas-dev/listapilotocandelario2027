import React, { useState, useMemo, useEffect, Suspense, lazy } from 'react';
import {
  AuthorizedUser,
  ClassGroup,
  ScreenType,
  UserRole,
} from '../types';
import {
  DiagnosticCategory,
  DiagnosticIssue,
  DiagnosticSeverity,
  computeCadastralCompleteness,
  runSchoolDataDiagnostics,
} from '../utils/dataDiagnostics';
import {
  SyncStatusSnapshot,
  getFirestoreIntegrityReport,
  subscribeToFirestoreIntegrity,
  FirestoreIntegrityReport,
} from '../services/firebaseSync';
import { SyncQueueManager, SyncQueueManagerSnapshot, SyncQueueTaskItem } from '../services/syncQueueManager';
import {
  addSecurityAuditLog,
  flushPendingOfflineQueue,
  pushClassesToServer,
  saveStoredClasses,
  getLocalClassesUpdatedAtMs,
  mergeClassesWithConcurrencyControl,
  setLocalClassesUpdatedAtMs,
  isStrictSchoolAdmin,
  resetLocalDataAndSyncFromBaseSources,
  type ResetAndSyncFromBaseResult,
} from '../services/db';
import { runFullGoogleWorkspaceSync } from '../services/googleSheetsApi';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  Database,
  Download,
  FileCode2,
  FileSpreadsheet,
  HardDrive,
  Info,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Table,
  Wrench,
  X,
} from 'lucide-react';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { CustomSelect } from './CustomSelect';
import { exportUniversalReport } from '../utils/universalExport';
import { buildDiagnosticsReport } from '../utils/reportBuilders';
import type { WorkspaceDriveRootKey } from './admin/WorkspaceBrowserModal';

const IndexedDbPhotoStorageModal = lazy(() =>
  import('./IndexedDbPhotoStorageModal').then((m) => ({
    default: m.IndexedDbPhotoStorageModal,
  }))
);
const WorkspaceBrowserModal = lazy(() =>
  import('./admin/WorkspaceBrowserModal').then((m) => ({
    default: m.WorkspaceBrowserModal,
  }))
);

interface DiagnosticoBancoDadosScreenProps {
  classes: ClassGroup[];
  authorizedUsers: AuthorizedUser[];
  syncSnapshot: SyncStatusSnapshot;
  userRole: UserRole;
  userEmail: string;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  onUpdateClasses: (updatedClasses: ClassGroup[]) => void;
  onResetAndSyncFromBase?: () => Promise<ResetAndSyncFromBaseResult>;
  onOpenClassDetails: (cls: ClassGroup) => void;
  onNavigateScreen: (screen: ScreenType) => void;
  onOpenHtmUpload?: () => void;
  onOpenCadastralUpload?: () => void;
  onOpenPhotoCacheModal?: () => void;
  onOpenWorkspaceBrowser?: (
    section: 'sheets' | 'drive',
    driveTarget?: WorkspaceDriveRootKey
  ) => void;
  onBack: () => void;
  embedded?: boolean;
}

type CategoryFilter = 'all' | DiagnosticCategory | 'estrutural' | 'sync_queue';
type SeverityFilter = 'all' | DiagnosticSeverity;

interface StructuralCheckIssue {
  id: string;
  severity: DiagnosticSeverity;
  category: 'estrutural';
  categoryLabel: string;
  classId?: string;
  className?: string;
  studentId?: string;
  studentNumber?: number;
  studentName?: string;
  affectedField: string;
  currentValue: string;
  expectedValue: string;
  description: string;
  suggestedAction: string;
  firebaseStatus: 'synced' | 'pending' | 'alinhado';
}

type CombinedIssue = DiagnosticIssue | StructuralCheckIssue;

const INVALID_DISABILITY_PLACEHOLDERS = new Set([
  'NÃO',
  'NAO',
  'NÃO POSSUI',
  'NAO POSSUI',
  'NENHUM',
  'NENHUMA',
  'SEM DEFICIÊNCIA',
  'SEM DEFICIENCIA',
  '-',
  '--',
  '---',
  'N/A',
]);

export const DiagnosticoBancoDadosScreen: React.FC<DiagnosticoBancoDadosScreenProps> = ({
  classes,
  authorizedUsers,
  syncSnapshot,
  userRole,
  userEmail,
  teacherRoleType,
  onUpdateClasses,
  onResetAndSyncFromBase,
  onOpenClassDetails,
  onNavigateScreen,
  onOpenHtmUpload,
  onOpenCadastralUpload,
  onOpenPhotoCacheModal,
  onOpenWorkspaceBrowser,
  onBack,
  embedded = false,
}) => {
  const [internalPhotoCacheOpen, setInternalPhotoCacheOpen] = useState(false);
  const [internalWorkspaceOpen, setInternalWorkspaceOpen] = useState(false);
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, userEmail);

  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(40);
  const [lastAuditAt, setLastAuditAt] = useState<string>(() =>
    new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isResetSyncing, setIsResetSyncing] = useState(false);
  const [confirmResetSyncOpen, setConfirmResetSyncOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [queueSnapshot, setQueueSnapshot] = useState<SyncQueueManagerSnapshot>(() =>
    SyncQueueManager.getSnapshot()
  );

  const [integrityReport, setIntegrityReport] = useState<FirestoreIntegrityReport>(() => getFirestoreIntegrityReport());
  const localClassesTs = getLocalClassesUpdatedAtMs();

  useEffect(() => {
    const unsubQueue = SyncQueueManager.subscribe((snap) => {
      setQueueSnapshot(snap);
    });
    const unsubIntegrity = subscribeToFirestoreIntegrity((rep) => {
      setIntegrityReport(rep);
    });
    return () => {
      unsubQueue();
      unsubIntegrity();
    };
  }, []);

  const remoteTs = integrityReport.remoteClassesUpdatedAtMs || integrityReport.remoteEpochUpdatedAtMs || 0;
  const localTs = Math.max(integrityReport.localClassesUpdatedAtMs, localClassesTs);
  const diffMs = remoteTs - localTs;
  const absDiffSec = Math.abs(Math.round(diffMs / 1000));
  const diffMinutes = Math.floor(absDiffSec / 60);
  const diffHours = Math.floor(diffMinutes / 60);

  const localFormatted = localTs > 0 ? new Date(localTs).toLocaleString('pt-BR') : 'Sem registro local';
  const remoteFormatted = remoteTs > 0 ? new Date(remoteTs).toLocaleString('pt-BR') : 'Não sincronizado / Sem dados remotos';

  let cacheFreshnessLabel = 'Sincronizado com Google Sheets (Cache Atualizado)';
  let cacheFreshnessVariant = 'success';
  if (diffMs > 30000) {
    cacheFreshnessLabel = `Cache Obsoleto: Planilha está ${diffHours > 0 ? `${diffHours}h ` : ''}${diffMinutes % 60}m mais recente`;
    cacheFreshnessVariant = 'warning';
  } else if (diffMs < -30000) {
    cacheFreshnessLabel = 'Local mais recente que a nuvem (Pendente de upload)';
    cacheFreshnessVariant = 'info';
  }

  const baseReport = useMemo(
    () =>
      runSchoolDataDiagnostics(classes, authorizedUsers, {
        status: syncSnapshot.status,
        pendingCount: syncSnapshot.pendingCount,
        lastError: syncSnapshot.lastError,
      }),
    [classes, authorizedUsers, syncSnapshot.status, syncSnapshot.pendingCount, syncSnapshot.lastError]
  );

  const cadastralCompleteness = useMemo(() => computeCadastralCompleteness(classes), [classes]);

  // Verificações estruturais extras do banco de dados
  const structuralAnalysis = useMemo(() => {
    const extraIssues: StructuralCheckIssue[] = [];
    const raMap = new Map<string, Array<{ cls: ClassGroup; stName: string; stId: string; stNum: number }>>();
    const classIdSet = new Set<string>();

    let totalStudents = 0;
    let activeStudents = 0;
    let aeeCount = 0;
    let noisyAeeCount = 0;
    let duplicateRaCount = 0;
    let attendanceMismatchCount = 0;

    for (const cls of classes) {
      if (classIdSet.has(cls.id)) {
        extraIssues.push({
          id: `struct_dup_class_${cls.id}`,
          severity: 'critical',
          category: 'estrutural',
          categoryLabel: 'Integridade Estrutural BD',
          classId: cls.id,
          className: cls.name,
          affectedField: 'ID de Turma Duplicado',
          currentValue: cls.id,
          expectedValue: 'Identificador único por turma',
          description: `O identificador de turma "${cls.id}" aparece duplicado no banco.`,
          suggestedAction: 'Unificar ou restaurar a matriz oficial de turmas.',
          firebaseStatus: 'alinhado',
        });
      }
      classIdSet.add(cls.id);

      const diasLetivos = cls.classesHeld || 20;

      for (const st of cls.students || []) {
        totalStudents++;
        const sit = (st.situacao || 'ATIVO').toUpperCase().trim();
        const isMoved =
          sit.includes('BXTR') || sit.includes('TRANSF') || sit.includes('REMAN') || sit.includes('RM');
        if (!isMoved) activeStudents++;

        if (!st.id || !st.name?.trim()) {
          extraIssues.push({
            id: `struct_missing_identity_${cls.id}_${st.number}`,
            severity: 'critical',
            category: 'estrutural',
            categoryLabel: 'Integridade Estrutural BD',
            classId: cls.id,
            className: cls.name,
            studentId: st.id,
            studentNumber: st.number,
            studentName: st.name || 'Sem nome',
            affectedField: 'Identificação de Registro (ID/Nome)',
            currentValue: `ID: ${st.id || 'vazio'}`,
            expectedValue: 'ID e Nome válidos',
            description: `Registro de estudante nº ${st.number} na turma ${cls.name} sem ID ou nome completo.`,
            suggestedAction: 'Corrigir o registro cadastral na ficha da turma.',
            firebaseStatus: 'alinhado',
          });
        }

        // Checagem de RA duplicado entre alunos ativos
        const cleanRa = (st.ra || '').replace(/\D/g, '').replace(/^0+/, '');
        if (!isMoved && cleanRa.length >= 5) {
          const list = raMap.get(cleanRa) || [];
          list.push({ cls, stName: st.name, stId: st.id, stNum: st.number });
          raMap.set(cleanRa, list);
        }

        // Checagem de coerência de faltas mensais, histórico mensal e atestados
        const totalFaltas = st.totalAbsencesMonth || 0;
        const justified = st.justifiedAbsences || 0;
        const recorteLetivo = st.diasLetivosRecorte ?? diasLetivos;

        if (justified > totalFaltas) {
          attendanceMismatchCount++;
          extraIssues.push({
            id: `struct_just_${cls.id}_${st.id}`,
            severity: 'warning',
            category: 'estrutural',
            categoryLabel: 'Integridade Estrutural BD',
            classId: cls.id,
            className: cls.name,
            studentId: st.id,
            studentNumber: st.number,
            studentName: st.name,
            affectedField: 'Faltas Justificadas > Total de Faltas',
            currentValue: `${justified} atestado(s) / ${totalFaltas} falta(s)`,
            expectedValue: 'Justificadas ≤ Total de Faltas',
            description: `Estudante ${st.name} (${cls.name}) possui mais faltas justificadas (${justified}) que faltas no mês (${totalFaltas}).`,
            suggestedAction: 'Revisar lançamento na tela Faltas do Mês.',
            firebaseStatus: 'alinhado',
          });
        }

        if (totalFaltas > recorteLetivo) {
          attendanceMismatchCount++;
          extraIssues.push({
            id: `struct_days_overflow_${cls.id}_${st.id}`,
            severity: 'warning',
            category: 'estrutural',
            categoryLabel: 'Integridade Estrutural BD',
            classId: cls.id,
            className: cls.name,
            studentId: st.id,
            studentNumber: st.number,
            studentName: st.name,
            affectedField: 'Faltas Acima dos Dias Letivos',
            currentValue: `${totalFaltas} faltas / ${recorteLetivo} dias`,
            expectedValue: `≤ ${recorteLetivo} dias letivos`,
            description: `Total de faltas (${totalFaltas}) excede os dias letivos do recorte (${recorteLetivo}) em ${cls.name}.`,
            suggestedAction: 'Conferir total de dias letivos e marcações no diário mensal.',
            firebaseStatus: 'alinhado',
          });
        }

        if (st.monthlyAttendanceByMonth) {
          for (const [monthName, mEntry] of Object.entries(st.monthlyAttendanceByMonth)) {
            if (!mEntry) continue;
            if ((mEntry.atestados || 0) > (mEntry.faltas || 0) || (mEntry.faltas || 0) > (mEntry.diasLetivosRecorte || diasLetivos)) {
              attendanceMismatchCount++;
              extraIssues.push({
                id: `struct_month_hist_${cls.id}_${st.id}_${monthName}`,
                severity: 'info',
                category: 'estrutural',
                categoryLabel: 'Integridade Estrutural BD',
                classId: cls.id,
                className: cls.name,
                studentId: st.id,
                studentNumber: st.number,
                studentName: st.name,
                affectedField: `Coerência Mensal (${monthName})`,
                currentValue: `${mEntry.faltas} faltas / ${mEntry.atestados} atestados / ${mEntry.diasLetivosRecorte} dias letivos`,
                expectedValue: 'Atestados ≤ Faltas ≤ Dias Letivos',
                description: `Registro histórico de ${monthName} de ${st.name} apresenta contagem inconsistente entre faltas, atestados e dias letivos.`,
                suggestedAction: 'Abrir o diário mensal da turma no referido mês e salvar novamente.',
                firebaseStatus: 'alinhado',
              });
            }
          }
        }

        // Checagem de campo Deficiência / AEE
        const rawDef = (st.deficiencia || '').trim();
        if (rawDef) {
          const upperDef = rawDef.toUpperCase();
          if (INVALID_DISABILITY_PLACEHOLDERS.has(upperDef)) {
            noisyAeeCount++;
            extraIssues.push({
              id: `struct_aee_noise_${cls.id}_${st.id}`,
              severity: 'info',
              category: 'estrutural',
              categoryLabel: 'Integridade Estrutural BD',
              classId: cls.id,
              className: cls.name,
              studentId: st.id,
              studentNumber: st.number,
              studentName: st.name,
              affectedField: 'Campo Deficiência / AEE com texto genérico',
              currentValue: `"${rawDef}"`,
              expectedValue: 'Vazio ou nome da deficiência/CID',
              description: `Estudante ${st.name} tem marcador genérico "${rawDef}" no campo AEE em vez de estar vazio.`,
              suggestedAction: 'Usar a limpeza automática ou subir o arquivo .htm oficial da SED.',
              firebaseStatus: 'alinhado',
            });
          } else {
            aeeCount++;
          }
        }
      }
    }

    raMap.forEach((occurrences, raDigits) => {
      if (occurrences.length > 1) {
        duplicateRaCount++;
        const first = occurrences[0];
        extraIssues.push({
          id: `struct_dup_ra_${raDigits}`,
          severity: 'critical',
          category: 'estrutural',
          categoryLabel: 'Integridade Estrutural BD',
          classId: first.cls.id,
          className: occurrences.map((o) => o.cls.name).join(' / '),
          studentId: first.stId,
          studentNumber: first.stNum,
          studentName: occurrences.map((o) => o.stName).join(' • '),
          affectedField: 'RA Duplicado em Estudantes Ativos',
          currentValue: `RA ${raDigits} (${occurrences.length}x)`,
          expectedValue: '1 registro ativo por RA',
          description: `O RA ${raDigits} aparece ativo em ${occurrences.length} turmas/registros: ${occurrences
            .map((o) => `${o.stName} (${o.cls.name})`)
            .join('; ')}.`,
          suggestedAction: 'Atualizar situação (BXTR/REMAN) no registro antigo.',
          firebaseStatus: 'alinhado',
        });
      }
    });

    return {
      extraIssues,
      totalStudents,
      activeStudents,
      aeeCount,
      noisyAeeCount,
      duplicateRaCount,
      attendanceMismatchCount,
    };
  }, [classes]);

  const allIssues: CombinedIssue[] = useMemo(() => {
    const severityOrder: Record<DiagnosticSeverity, number> = {
      critical: 0,
      warning: 1,
      info: 2,
    };
    return [...baseReport.issues, ...structuralAnalysis.extraIssues].sort(
      (a, b) => severityOrder[a.severity] - severityOrder[b.severity]
    );
  }, [baseReport.issues, structuralAnalysis.extraIssues]);

  const totalCritical = allIssues.filter((i) => i.severity === 'critical').length;
  const totalWarning = allIssues.filter((i) => i.severity === 'warning').length;
  const totalInfo = allIssues.filter((i) => i.severity === 'info').length;

  const filteredIssues = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return allIssues.filter((issue) => {
      if (severityFilter !== 'all' && issue.severity !== severityFilter) return false;
      if (categoryFilter !== 'all' && issue.category !== categoryFilter) return false;
      if (classFilter !== 'all' && issue.classId !== classFilter) return false;
      if (!q) return true;
      return (
        (issue.studentName || '').toLowerCase().includes(q) ||
        (issue.className || '').toLowerCase().includes(q) ||
        issue.affectedField.toLowerCase().includes(q) ||
        issue.description.toLowerCase().includes(q) ||
        issue.currentValue.toLowerCase().includes(q)
      );
    });
  }, [allIssues, severityFilter, categoryFilter, classFilter, searchTerm]);

  const visibleIssues = filteredIssues.slice(0, visibleLimit);

  const handleRerunCheck = () => {
    setLastAuditAt(
      new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    );
    setFeedback({
      type: 'success',
      text: `Verificação concluída: ${allIssues.length} apontamento(s) analisado(s) em ${classes.length} turmas.`,
    });
  };

  const handleForceCloudSync = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      await SyncQueueManager.flushNow();
      await flushPendingOfflineQueue();
      const workspaceRes = await runFullGoogleWorkspaceSync(classes, {
        force: true,
        currentUsers: authorizedUsers,
      });
      if (workspaceRes.updatedClasses && workspaceRes.updatedClasses.length > 0) {
        const merged = mergeClassesWithConcurrencyControl(
          workspaceRes.updatedClasses,
          classes,
          workspaceRes.syncedAtMs,
          getLocalClassesUpdatedAtMs()
        );
        onUpdateClasses(merged);
        saveStoredClasses(merged, true);
        setLocalClassesUpdatedAtMs(workspaceRes.syncedAtMs);
      }
      setFeedback({
        type: workspaceRes.ok ? 'success' : 'error',
        text: workspaceRes.ok
          ? 'Base sincronizada com sucesso com a planilha LISTA PILOTO 2027 e pastas do Google Drive.'
          : workspaceRes.error || 'Sincronização parcial concluída com a planilha Google Sheets.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Falha ao sincronizar com Google Sheets: ${err?.message || 'Erro de conexão'}`,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleResetAndSyncFromBase = async () => {
    if (!isStrictAdmin || isResetSyncing) return;
    setIsResetSyncing(true);
    try {
      const res = onResetAndSyncFromBase
        ? await onResetAndSyncFromBase()
        : await resetLocalDataAndSyncFromBaseSources(userEmail);

      if (res.ok) {
        if (!onResetAndSyncFromBase) {
          onUpdateClasses(res.classes);
        }
        setConfirmResetSyncOpen(false);
        setLastAuditAt(
          new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        );
        setFeedback({
          type: 'success',
          text: `Base resetada e ressincronizada do zero (${res.classes.length} turmas, ${res.totalStudents} estudante(s), ${res.matchedPhotosCount} foto(s) e ${res.matchedPdfsCount} PDF(s)) diretamente de ${res.sheetTitle || 'LISTA PILOTO 2027'}.`,
        });
      } else {
        setFeedback({
          type: 'error',
          text:
            res.error ||
            'Não foi possível completar o reset e a ressincronização com Google Sheets e Drive.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Falha ao resetar e sincronizar do zero: ${err?.message || 'Erro de conexão'}`,
      });
    } finally {
      setIsResetSyncing(false);
    }
  };

  const handleCleanNoisyAeeMarkers = async () => {
    const nowMs = Date.now();
    let cleanedCount = 0;
    const updated = classes.map((cls) => {
      let clsChanged = false;
      const nextStudents = cls.students.map((st) => {
        const rawDef = (st.deficiencia || '').trim();
        if (rawDef && INVALID_DISABILITY_PLACEHOLDERS.has(rawDef.toUpperCase())) {
          cleanedCount++;
          clsChanged = true;
          return { ...st, deficiencia: '', updatedAtMs: nowMs };
        }
        return st;
      });
      return clsChanged ? { ...cls, students: nextStudents, updatedAtMs: nowMs } : cls;
    });

    if (cleanedCount === 0) return;

    onUpdateClasses(updated);
    saveStoredClasses(updated);
    try {
      await pushClassesToServer(updated);
    } catch {
      // offline queue handles retry
    }
    addSecurityAuditLog({
      userEmail,
      userName: 'Equipe Administrativa',
      userRole: 'admin',
      eventType: 'SYSTEM_CONFIG_UPDATED',
      actionTitle: 'Limpeza de marcadores genéricos AEE',
      details: `${cleanedCount} registro(s) com texto genérico ("NÃO"/"—") limpos no campo Deficiência.`,
      severity: 'info',
    });
    setFeedback({
      type: 'success',
      text: `${cleanedCount} marcador(es) genérico(s) limpo(s) e salvo(s) na base.`,
    });
  };

  const handleExportCsv = () => {
    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const headers = [
      'Gravidade',
      'Categoria',
      'Turma',
      'Nº na Turma',
      'Estudante',
      'Campo',
      'Valor Atual',
      'Valor Esperado',
      'Diagnostico',
      'Acao Sugerida',
    ];
    const rows = filteredIssues.map((i) => [
      i.severity.toUpperCase(),
      i.categoryLabel,
      i.className || 'Geral',
      i.studentNumber ? String(i.studentNumber) : '—',
      i.studentName || '—',
      i.affectedField,
      i.currentValue,
      i.expectedValue,
      i.description,
      i.suggestedAction,
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(escapeCsv).join(';')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diagnostico-bd-candelario-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCadastralPendenciesCsv = () => {
    if (cadastralCompleteness.pendingStudents.length === 0) {
      setFeedback({
        type: 'success',
        text: 'Todos os estudantes ativos estão com os 6 campos cadastrais SED preenchidos.',
      });
      return;
    }
    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const headers = ['Turma', 'Nº na Turma', 'RA', 'Estudante', 'Campos_Pendentes'];
    const rows = cadastralCompleteness.pendingStudents.map((st) => [
      st.className,
      String(st.number),
      st.ra || '—',
      st.name,
      st.missingFields.join(' | '),
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((r) => r.map(escapeCsv).join(';')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pendencias-cadastrais-sed-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({
      type: 'success',
      text: `Exportadas ${cadastralCompleteness.pendingStudents.length} pendência(s) cadastrais SED em .CSV.`,
    });
  };

  const categoryCards: Array<{
    id: CategoryFilter;
    label: string;
    count: number;
  }> = [
    { id: 'all', label: 'Todos', count: allIssues.length },
    { id: 'estrutural', label: 'Integridade BD', count: structuralAnalysis.extraIssues.length },
    { id: 'cadastral_sed', label: 'Cadastro SED', count: baseReport.byCategory.cadastral_sed.length },
    { id: 'busca_ativa', label: 'Busca Ativa', count: baseReport.byCategory.busca_ativa.length },
    { id: 'frequencia_legal', label: 'Frequência Legal', count: baseReport.byCategory.frequencia_legal.length },
    { id: 'docencia', label: 'Docência', count: baseReport.byCategory.docencia.length },
    { id: 'sincronia_cloud', label: 'Google Sheets / Drive', count: baseReport.byCategory.sincronia_cloud.length },
    { id: 'sync_queue', label: 'Fila Sync (QueueManager)', count: queueSnapshot.pendingTasksCount },
  ];

  if (!isStrictAdmin) {
    return (
      <div className="max-w-lg mx-auto my-12 p-8 glass-surface-strong rounded-3xl text-center space-y-2.5">
        <div className="w-14 h-14 rounded-2xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <h1 className="font-display text-lg font-bold text-[var(--text-primary)]">
          Acesso Exclusivo da Equipe Administrativa
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
          O Diagnóstico de Consistência do Banco de Dados é restrito à Equipe Administrativa e não fica disponível para docentes PEB I, PEB II ou AEE.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[42px] px-5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs sm:text-sm font-semibold cursor-pointer shadow-sm transition-all"
        >
          Voltar
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'w-full min-w-0 space-y-2.5 text-[var(--text-primary)] animate-gentle-fade'
          : 'w-full min-w-0 max-w-[1600px] mx-auto space-y-2.5 pb-20 text-[var(--text-primary)] animate-gentle-fade'
      }
    >
      {feedback && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 shadow-sm ${
            feedback.type === 'success'
              ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
              : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1.5 rounded-xl hover:bg-[var(--surface-hover)] cursor-pointer shrink-0 transition-colors"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cabeçalho Administrativo */}
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="space-y-1 min-w-0 flex-1">
            {!embedded && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] cursor-pointer transition-colors duration-150"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
            )}

            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)] break-words">
              Diagnóstico de Consistência do Banco
            </h1>

            <p className="text-xs sm:text-sm text-[var(--text-muted)] break-words leading-relaxed tabular-nums">
              Auditoria técnica de {classes.length} turmas, {structuralAnalysis.activeStudents} estudantes ativos ({structuralAnalysis.aeeCount} AEE) e sincronia Google Sheets / Drive · Atualizado às {lastAuditAt}
            </p>
          </div>

          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => {
                if (onOpenWorkspaceBrowser) {
                  onOpenWorkspaceBrowser('sheets');
                } else {
                  setInternalWorkspaceOpen(true);
                }
              }}
              className="min-w-0 min-h-[40px] px-4 py-2 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 whitespace-nowrap text-center shadow-sm"
            >
              <Table className="w-3.5 h-3.5 shrink-0" />
              <span>Planilhas &amp; Drive</span>
            </button>

            <button
              type="button"
              onClick={handleRerunCheck}
              className="min-w-0 min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 whitespace-normal text-center"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0 text-[var(--action-primary)]" />
              <span>Reverificar</span>
            </button>

            <button
              type="button"
              onClick={handleForceCloudSync}
              disabled={isSyncing || isResetSyncing}
              className="min-w-0 min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--feedback-success-bg)] hover:opacity-90 text-[var(--feedback-success-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 disabled:opacity-60 whitespace-normal text-center"
            >
              {isSyncing ? (
                <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Cloud className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{isSyncing ? 'Sincronizando...' : 'Sincronizar Nuvem'}</span>
            </button>

            {isStrictAdmin && (
              <button
                type="button"
                onClick={() => setConfirmResetSyncOpen((prev) => !prev)}
                disabled={isSyncing || isResetSyncing}
                className="min-w-0 min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--feedback-warning-bg)] hover:opacity-90 text-[var(--feedback-warning-fg)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 disabled:opacity-60 whitespace-normal text-center"
              >
                <RotateCcw className={`w-3.5 h-3.5 shrink-0 ${isResetSyncing ? 'animate-spin' : ''}`} />
                <span>{isResetSyncing ? 'Resetando & Baixando...' : 'Resetar & Baixar do Zero'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                onOpenHtmUpload
                  ? onOpenHtmUpload()
                  : onNavigateScreen('importar_deficiencias_htm')
              }
              className="min-w-0 min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 whitespace-normal text-center"
            >
              <FileCode2 className="w-3.5 h-3.5 shrink-0 text-[var(--action-primary)]" />
              <span>Subir .HTM (AEE)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (onOpenPhotoCacheModal) {
                  onOpenPhotoCacheModal();
                } else {
                  setInternalPhotoCacheOpen(true);
                }
              }}
              className="min-w-0 min-h-[40px] px-3.5 py-2 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 whitespace-nowrap text-center"
            >
              <HardDrive className="w-3.5 h-3.5 shrink-0 text-[var(--action-primary)]" />
              <span>Cache Fotos (IndexedDB)</span>
            </button>

            <ExportFormatButton
              label="Exportar Relatório"
              variant="primary"
              includeCsv
              onExport={async (format) => {
                if (format === 'csv') {
                  handleExportCsv();
                  setFeedback({
                    type: 'success',
                    text: 'Relatório técnico de diagnóstico exportado em .CSV.',
                  });
                  return;
                }
                const report = buildDiagnosticsReport({
                  issues: filteredIssues,
                  healthScore: baseReport.scorePercentage,
                  classesCount: classes.length,
                  activeStudentsCount: structuralAnalysis.activeStudents,
                  aeeCount: structuralAnalysis.aeeCount,
                });
                const fileName = await exportUniversalReport(report, format);
                setFeedback({
                  type: 'success',
                  text: `Relatório de diagnóstico ${fileName} baixado com sucesso.`,
                });
              }}
            />
          </div>
        </div>

        {isStrictAdmin && confirmResetSyncOpen && (
          <div className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[var(--feedback-warning-fg)] min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">
                  Reset Completo Local &amp; Ressincronização pela Fonte Oficial (Google Sheets + Drive)
                </p>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  Limpa caches do navegador, fotos IndexedDB, filas pendentes e timestamps locais, restaurando tudo do zero diretamente de LISTA PILOTO 2027 e pastas do Drive sem apagar dados na nuvem.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmResetSyncOpen(false)}
                disabled={isResetSyncing}
                className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleResetAndSyncFromBase}
                disabled={isResetSyncing}
                className="min-h-[36px] px-4 rounded-full bg-[var(--status-absent-solid)] hover:opacity-90 disabled:opacity-60 text-[var(--text-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-opacity"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${isResetSyncing ? 'animate-spin' : ''}`} />
                <span>{isResetSyncing ? 'Resetando & Sincronizando...' : 'Confirmar Reset & Sync'}</span>
              </button>
            </div>
          </div>
        )}

        {!onOpenPhotoCacheModal && internalPhotoCacheOpen && (
          <Suspense fallback={null}>
            <IndexedDbPhotoStorageModal
              isOpen={internalPhotoCacheOpen}
              onClose={() => setInternalPhotoCacheOpen(false)}
              classes={classes}
              currentUserEmail={userEmail}
              onCacheUpdated={(msg) => setFeedback({ type: 'success', text: msg })}
            />
          </Suspense>
        )}

        {!onOpenWorkspaceBrowser && internalWorkspaceOpen && (
          <Suspense fallback={null}>
            <WorkspaceBrowserModal
              isOpen={internalWorkspaceOpen}
              onClose={() => setInternalWorkspaceOpen(false)}
              initialSection="sheets"
            />
          </Suspense>
        )}

        {/* KPIs Estruturais e de Consistência */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
          <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0 break-words">
            <span className="text-xs font-medium text-[var(--text-muted)] block">Índice de Saúde</span>
            <span
              className={`font-display text-2xl sm:text-3xl font-bold tabular-nums block mt-0.5 ${
                baseReport.scorePercentage >= 90
                  ? 'text-[var(--feedback-success-fg)]'
                  : baseReport.scorePercentage >= 70
                  ? 'text-[var(--feedback-warning-fg)]'
                  : 'text-[var(--feedback-danger-fg)]'
              }`}
            >
              {baseReport.scorePercentage}%
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">Base SED + Diário</span>
          </div>

          <button
            type="button"
            onClick={() => setSeverityFilter(severityFilter === 'critical' ? 'all' : 'critical')}
            className={`text-left p-3.5 sm:p-4 rounded-2xl cursor-pointer transition-all duration-150 min-w-0 break-words ${
              severityFilter === 'critical'
                ? 'bg-[var(--feedback-danger-bg)] shadow-[var(--shadow-card)]'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span className="text-xs font-medium text-[var(--feedback-danger-fg)] block">Críticas</span>
            <span className="font-display text-2xl sm:text-3xl font-bold text-[var(--feedback-danger-fg)] tabular-nums block mt-0.5">
              {totalCritical}
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">Ação imediata</span>
          </button>

          <button
            type="button"
            onClick={() => setSeverityFilter(severityFilter === 'warning' ? 'all' : 'warning')}
            className={`text-left p-3.5 sm:p-4 rounded-2xl cursor-pointer transition-all duration-150 min-w-0 break-words ${
              severityFilter === 'warning'
                ? 'bg-[var(--feedback-warning-bg)] shadow-[var(--shadow-card)]'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span className="text-xs font-medium text-[var(--feedback-warning-fg)] block">Alertas</span>
            <span className="font-display text-2xl sm:text-3xl font-bold text-[var(--feedback-warning-fg)] tabular-nums block mt-0.5">
              {totalWarning}
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">Revisar cadastro</span>
          </button>

          <button
            type="button"
            onClick={() => setSeverityFilter(severityFilter === 'info' ? 'all' : 'info')}
            className={`text-left p-3.5 sm:p-4 rounded-2xl cursor-pointer transition-all duration-150 min-w-0 break-words ${
              severityFilter === 'info'
                ? 'bg-[var(--feedback-info-bg)] shadow-[var(--shadow-card)]'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <span className="text-xs font-medium text-[var(--feedback-info-fg)] block">Informativas</span>
            <span className="font-display text-2xl sm:text-3xl font-bold text-[var(--feedback-info-fg)] tabular-nums block mt-0.5">
              {totalInfo}
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">Melhorias</span>
          </button>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0 break-words">
            <span className="text-xs font-medium text-[var(--text-muted)] block">Registros Duplicados</span>
            <span className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
              {structuralAnalysis.duplicateRaCount}
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">
              {structuralAnalysis.attendanceMismatchCount} divergências de faltas
            </span>
          </div>

          <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0 break-words">
            <span className="text-xs font-medium text-[var(--text-muted)] block">
              Google Sheets / Drive
            </span>
            <span className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] block mt-1 break-words">
              {syncSnapshot.pendingCount > 0
                ? `${syncSnapshot.pendingCount} pendente(s)`
                : syncSnapshot.status === 'error'
                ? 'Atenção'
                : 'Sincronizado'}
            </span>
            <span className="text-xs text-[var(--text-muted)] block mt-0.5">
              {structuralAnalysis.aeeCount} estudantes com Atendimento Educacional Especializado
            </span>
          </div>
        </div>

        {/* Painel Completude Cadastral SED */}
        <div className="p-4 sm:p-3.5 rounded-3xl bg-[var(--surface-sunken)] space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
                  Completude Cadastral SED
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                    cadastralCompleteness.overallCompletenessPercent >= 90
                      ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      : cadastralCompleteness.overallCompletenessPercent >= 70
                      ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                      : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                  }`}
                >
                  {cadastralCompleteness.overallCompletenessPercent}% preenchido
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                {cadastralCompleteness.fullyCompleteStudents} de {cadastralCompleteness.totalActiveStudents} estudantes ativos com os 6 campos essenciais preenchidos ({cadastralCompleteness.pendingStudents.length} com pendência cadastral).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCadastralPendenciesCsv}
                className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-all"
              >
                <Download className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                <span>Exportar Pendências (.CSV)</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onOpenCadastralUpload
                    ? onOpenCadastralUpload()
                    : onNavigateScreen('importar_deficiencias_htm')
                }
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm transition-all"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Importar Dados SED (.CSV)</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {cadastralCompleteness.fields.map((field) => {
              const barColor =
                field.percent >= 90
                  ? 'bg-[var(--status-present-solid)]'
                  : field.percent >= 70
                  ? 'bg-[var(--status-justified-solid)]'
                  : 'bg-[var(--status-absent-solid)]';
              const textColor =
                field.percent >= 90
                  ? 'text-[var(--feedback-success-fg)]'
                  : field.percent >= 70
                  ? 'text-[var(--feedback-warning-fg)]'
                  : 'text-[var(--feedback-danger-fg)]';

              return (
                <div
                  key={field.key}
                  className="p-3 rounded-2xl bg-[var(--surface-elevated)] space-y-2 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                      {field.label}
                    </span>
                    <span className={`text-xs font-bold tabular-nums shrink-0 ${textColor}`}>
                      {field.percent}%
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--surface-sunken)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${field.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                    <span>{field.filledCount} preenchido(s)</span>
                    <span>{field.missingCount} pendente(s)</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Painel de Comparação de Timestamps e Frescor de Cache */}
        <div className="p-4 sm:p-3.5 rounded-3xl bg-[var(--surface-elevated)] text-[var(--text-primary)] space-y-3.5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-display text-sm font-bold tracking-tight text-[var(--text-primary)]">
                  Painel de Sincronização &amp; Frescor de Cache (Timestamps)
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Compara a última modificação gravada nesta máquina com o carimbo temporal do servidor em nuvem.
                </p>
              </div>
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 text-[var(--text-on-primary)] ${
                cacheFreshnessVariant === 'success'
                  ? 'bg-[var(--status-present-solid)]'
                  : cacheFreshnessVariant === 'warning'
                  ? 'bg-[var(--status-justified-solid)]'
                  : 'bg-[var(--action-primary)]'
              }`}
            >
              <span>{cacheFreshnessLabel}</span>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div className="p-3 rounded-2xl bg-[var(--surface-sunken)] space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)] block">
                Timestamp Local (Máquina Atual)
              </span>
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] tabular-nums truncate">
                {localFormatted}
              </p>
              <span className="text-[11px] text-[var(--text-muted)] block">
                Última alteração salva no navegador
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--surface-sunken)] space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)] block">
                Timestamp Remoto (Servidor / Nuvem)
              </span>
              <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] tabular-nums truncate">
                {remoteFormatted}
              </p>
              <span className="text-[11px] text-[var(--text-muted)] block">
                Última sincronização com LISTA PILOTO 2027
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-[var(--surface-sunken)] space-y-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)] block">
                Diferença (Delta) &amp; Status
              </span>
              <p className="text-xs sm:text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {diffMs === 0 ? 'Exatamente Sincronizado (0s)' : `${Math.abs(diffMinutes)} min (${diffMs > 0 ? 'Servidor Mais Recente' : 'Local Mais Recente'})`}
              </p>
              <span className="text-[11px] text-[var(--text-muted)] block">
                {diffMs > 30000 ? 'Alerta: Esta máquina pode estar usando cache obsoleto.' : 'Base alinhada sem desvios de versão.'}
              </span>
            </div>
          </div>
        </div>

        {/* Ação Rápida de Limpeza se houver marcadores genéricos no campo AEE */}
        {structuralAnalysis.noisyAeeCount > 0 && (
          <div className="p-3.5 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-xs text-[var(--feedback-warning-fg)]">
              <Wrench className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                Detectados <strong>{structuralAnalysis.noisyAeeCount}</strong> estudante(s) com texto genérico (ex: &ldquo;NÃO&rdquo;, &ldquo;—&rdquo;) no campo Deficiência/AEE.
              </span>
            </div>
            <button
              type="button"
              onClick={handleCleanNoisyAeeMarkers}
              className="min-h-[38px] px-4 rounded-full bg-[var(--status-justified-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-semibold shrink-0 cursor-pointer transition-opacity"
            >
              Limpar marcadores agora
            </button>
          </div>
        )}
      </section>

      {/* Filtros e Lista de Apontamentos */}
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5">
        {/* Categorias */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1 min-w-0">
          {categoryCards.map((cat) => {
            const active = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat.id);
                  setVisibleLimit(40);
                }}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 whitespace-normal text-center cursor-pointer transition-all duration-150 ${
                  active
                    ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold shadow-sm'
                    : 'bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-xs tabular-nums font-semibold ${
                    active ? 'bg-white/20 text-[var(--text-on-primary)]' : 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  }`}
                >
                  {cat.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Busca + Filtro por Turma */}
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setVisibleLimit(40);
              }}
              placeholder="Buscar por estudante, turma, campo afetado ou descrição..."
              className="w-full min-h-[44px] pl-10 pr-9 rounded-full bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer transition-colors"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <CustomSelect
            value={classFilter}
            onChange={(val) => {
              setClassFilter(val);
              setVisibleLimit(40);
            }}
            options={[
              { value: 'all', label: `Todas as turmas (${classes.length})` },
              ...classes.map((cls) => ({
                value: cls.id,
                label: `${cls.name} (${cls.shift.replace('Turno ', '')})`,
              })),
            ]}
            variant="pill"
            size="md"
            ariaLabel="Filtrar por turma"
            className="min-h-[42px]"
          />

          <CustomSelect
            value={severityFilter}
            onChange={(val) => {
              setSeverityFilter(val as SeverityFilter);
              setVisibleLimit(40);
            }}
            options={[
              { value: 'all', label: 'Todas gravidades' },
              { value: 'critical', label: `Críticas (${totalCritical})` },
              { value: 'warning', label: `Alertas (${totalWarning})` },
              { value: 'info', label: `Informativas (${totalInfo})` },
            ]}
            variant="pill"
            size="md"
            ariaLabel="Filtrar por gravidade"
            className="min-h-[42px]"
          />
        </div>

        {categoryFilter === 'sync_queue' ? (
          <div className="space-y-2.5">
            <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-[var(--text-muted)]">
                  SyncQueueManager &amp; Fila Offline Local
                </span>
                <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                  {queueSnapshot.isProcessing
                    ? 'Processando fila...'
                    : Math.max(syncSnapshot.pendingCount, queueSnapshot.pendingTasksCount) > 0
                    ? `${Math.max(syncSnapshot.pendingCount, queueSnapshot.pendingTasksCount)} tarefa(s) pendente(s) na fila`
                    : 'Fila de sincronização totalmente sincronizada'}
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  {queueSnapshot.lastCompletedAtISO ? `Última sincronização concluída: ${new Date(queueSnapshot.lastCompletedAtISO).toLocaleTimeString('pt-BR')}` : 'Nenhuma sincronização executada nesta sessão ainda'}
                  {(queueSnapshot.lastError || syncSnapshot.lastError) && (
                    <span className="block text-[var(--feedback-danger-fg)] mt-0.5">
                      Último erro: {queueSnapshot.lastError || syncSnapshot.lastError}
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  setIsSyncing(true);
                  try {
                    await Promise.all([
                      SyncQueueManager.flushNow(),
                      flushPendingOfflineQueue(),
                    ]);
                    setFeedback({ type: 'success', text: 'Fila de sincronização processada com sucesso.' });
                  } catch (err: any) {
                    setFeedback({ type: 'error', text: `Erro ao processar fila: ${err?.message || 'Erro desconhecido'}` });
                  } finally {
                    setIsSyncing(false);
                  }
                }}
                disabled={isSyncing || (queueSnapshot.tasks.length === 0 && syncSnapshot.queue.length === 0)}
                className="min-h-[42px] px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 shadow-sm transition-all"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>Forçar Processamento (Flush Now)</span>
              </button>
            </div>

            {queueSnapshot.tasks.length === 0 && syncSnapshot.queue.length === 0 ? (
              <div className="p-10 rounded-2xl bg-[var(--feedback-success-bg)] text-center space-y-2">
                <CheckCircle2 className="w-7 h-7 text-[var(--feedback-success-fg)] mx-auto" />
                <p className="font-display text-sm font-bold text-[var(--feedback-success-fg)]">Nenhuma falha ou tarefa pendente na fila</p>
                <p className="text-xs text-[var(--text-secondary)]">Todas as operações do SyncQueueManager e da fila offline foram concluídas e persistidas.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {queueSnapshot.tasks.map((task: SyncQueueTaskItem) => (
                  <article key={task.taskId} className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-status={
                          task.status === 'processing'
                            ? 'info'
                            : task.status === 'failed'
                            ? 'danger'
                            : task.status === 'retrying'
                            ? 'warning'
                            : 'neutral'
                        }
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium text-[var(--text-on-primary)] ${
                          task.status === 'processing'
                            ? 'bg-[var(--action-primary)]'
                            : task.status === 'failed'
                            ? 'bg-[var(--status-absent-solid)]'
                            : task.status === 'retrying'
                            ? 'bg-[var(--status-justified-solid)]'
                            : 'bg-[var(--text-muted)]'
                        }`}
                      >
                        {task.status === 'processing'
                          ? 'Processando'
                          : task.status === 'failed'
                          ? `Falha (${task.attempts}x)`
                          : task.status === 'retrying'
                          ? `Retentando (Tentativa ${task.attempts})`
                          : 'Na Fila'}
                      </span>
                      <span className="text-xs font-medium text-[var(--text-muted)] font-mono">
                        {task.dedupeKey}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">{task.description}</h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">Criada em: {new Date(task.createdAtMs).toLocaleTimeString('pt-BR')} · Coalesced: {task.coalescedCount || 1}x</p>
                    </div>
                    {task.lastError && (
                      <div className="p-3 rounded-xl bg-[var(--feedback-danger-bg)] text-xs text-[var(--feedback-danger-fg)] font-mono break-all">
                        <strong>Erro Registrado:</strong> {task.lastError}
                      </div>
                    )}
                  </article>
                ))}
                {syncSnapshot.queue.map((op) => (
                  <article key={op.opId} className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        data-status="warning"
                        className="px-2.5 py-0.5 rounded-full text-xs font-medium text-[var(--text-on-primary)] bg-[var(--status-justified-solid)]"
                      >
                        Fila Offline ({op.attempts}x)
                      </span>
                      <span className="text-xs font-medium text-[var(--text-muted)] font-mono">
                        {op.type}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        {op.payloadSummary || op.type}
                      </h3>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                        Registrada em: {new Date(op.createdAtMs).toLocaleTimeString('pt-BR')}
                      </p>
                    </div>
                    {op.lastError && (
                      <div className="p-3 rounded-xl bg-[var(--feedback-danger-bg)] text-xs text-[var(--feedback-danger-fg)] font-mono break-all">
                        <strong>Motivo:</strong> {op.lastError}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : filteredIssues.length === 0 ? (
          <div className="p-10 rounded-2xl bg-[var(--feedback-success-bg)] text-center space-y-2">
            <Sparkles className="w-7 h-7 text-[var(--feedback-success-fg)] mx-auto" />
            <p className="font-display text-sm font-bold text-[var(--feedback-success-fg)]">
              Nenhuma inconsistência encontrada neste filtro
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Todos os registros verificados para os critérios atuais estão consistentes.
            </p>
          </div>
        ) : (
          <>
            {/* Cards Mobile / Tablet */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:hidden">
              {visibleIssues.map((issue) => {
                const isCrit = issue.severity === 'critical';
                const isWarn = issue.severity === 'warning';
                const targetCls = issue.classId
                  ? classes.find((c) => c.id === issue.classId)
                  : undefined;

                return (
                  <article
                    key={issue.id}
                    className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5 flex flex-col justify-between min-w-0 break-words"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 shrink-0 ${
                            isCrit
                              ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                              : isWarn
                              ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                              : 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]'
                          }`}
                        >
                          {isCrit ? (
                            <AlertCircle className="w-3.5 h-3.5" />
                          ) : isWarn ? (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          ) : (
                            <Info className="w-3.5 h-3.5" />
                          )}
                          <span>{isCrit ? 'Crítica' : isWarn ? 'Alerta' : 'Info'}</span>
                        </span>
                        <span className="text-xs font-semibold text-[var(--text-muted)] break-words text-right min-w-0">
                          {issue.categoryLabel}
                        </span>
                      </div>

                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold text-[var(--text-primary)] break-words">
                          {issue.affectedField}
                        </h3>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5 break-words">
                          {issue.className ? `${issue.className} · ` : ''}
                          {issue.studentName
                            ? `${issue.studentNumber ? `Nº ${issue.studentNumber} ` : ''}${issue.studentName}`
                            : 'Escopo Escolar'}
                        </p>
                      </div>

                      <div className="bg-[var(--surface-elevated)] rounded-xl p-2.5 text-xs space-y-1 min-w-0 break-words">
                        <p className="text-[var(--feedback-danger-fg)] break-words">
                          <strong className="font-semibold">Atual:</strong> {issue.currentValue}
                        </p>
                        <p className="text-[var(--feedback-success-fg)] break-words">
                          <strong className="font-semibold">Esperado:</strong> {issue.expectedValue}
                        </p>
                      </div>

                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
                        {issue.description}
                      </p>
                    </div>

                    {targetCls && (
                      <button
                        type="button"
                        onClick={() => onOpenClassDetails(targetCls)}
                        className="w-full min-h-[40px] px-3 py-2 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer transition-all duration-150 whitespace-normal text-center shadow-xs"
                      >
                        Abrir Turma {targetCls.turmaAbrev || targetCls.name}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>

            {/* Tabela Desktop com Zebra Striping */}
            <div className="hidden lg:block overflow-x-auto rounded-2xl bg-[var(--surface-sunken)] no-scrollbar">
              <table className="w-full text-left text-xs sm:text-[13px]">
                <thead className="bg-[var(--surface-elevated)] text-[var(--text-secondary)] shadow-2xs font-semibold text-xs">
                  <tr>
                    <th className="py-3 px-3 rounded-tl-xl">Gravidade</th>
                    <th className="py-3 px-3">Categoria</th>
                    <th className="py-3 px-3">Turma / Estudante</th>
                    <th className="py-3 px-3">Campo Afetado</th>
                    <th className="py-3 px-3">Atual vs Esperado</th>
                    <th className="py-3 px-3">Diagnóstico e Ação</th>
                    <th className="py-3 px-3 text-right rounded-tr-xl">Acesso</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleIssues.map((issue) => {
                    const isCrit = issue.severity === 'critical';
                    const isWarn = issue.severity === 'warning';
                    const targetCls = issue.classId
                      ? classes.find((c) => c.id === issue.classId)
                      : undefined;

                    return (
                      <tr
                        key={issue.id}
                        className="glass-table-row transition-colors duration-100"
                      >
                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-semibold inline-flex items-center gap-1 ${
                              isCrit
                                ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                                : isWarn
                                ? 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                                : 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]'
                            }`}
                          >
                            {isCrit ? 'Crítica' : isWarn ? 'Alerta' : 'Informativa'}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top text-[var(--text-muted)] font-medium whitespace-nowrap">
                          {issue.categoryLabel}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <span className="font-semibold text-[var(--text-primary)] block">
                            {issue.className || 'EMEB Geral'}
                          </span>
                          {issue.studentName && (
                            <span className="text-xs text-[var(--text-muted)] block break-words">
                              {issue.studentNumber ? `Nº ${issue.studentNumber} · ` : ''}
                              {issue.studentName}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 align-top font-semibold text-[var(--text-primary)] break-words">
                          {issue.affectedField}
                        </td>
                        <td className="py-3 px-3 align-top text-xs break-words">
                          <span className="text-[var(--feedback-danger-fg)] block">
                            Atual: <strong>{issue.currentValue}</strong>
                          </span>
                          <span className="text-[var(--feedback-success-fg)] block mt-0.5">
                            Esperado: {issue.expectedValue}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top text-[var(--text-primary)] max-w-md break-words">
                          <span className="block">{issue.description}</span>
                          <span className="text-xs text-[var(--text-muted)] block mt-0.5">
                            Sugestão: {issue.suggestedAction}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top text-right whitespace-nowrap">
                          {targetCls ? (
                            <button
                              type="button"
                              onClick={() => onOpenClassDetails(targetCls)}
                              className="min-h-[34px] px-3.5 py-1.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer shadow-xs transition-all"
                            >
                              Abrir Turma
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {filteredIssues.length > visibleLimit && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 60)}
                  className="min-h-[40px] px-4 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs sm:text-[13px] font-semibold cursor-pointer transition-all"
                >
                  Carregar mais (+60 de {filteredIssues.length - visibleLimit} restantes)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibleLimit(filteredIssues.length)}
                  className="min-h-[40px] px-4 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs sm:text-[13px] font-semibold cursor-pointer shadow-xs transition-all"
                >
                  Exibir todos ({filteredIssues.length})
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 px-2 text-xs text-[var(--text-muted)] font-medium">
        <span className="inline-flex items-center gap-1.5">
          <Database className="w-4 h-4 shrink-0 text-[var(--action-primary)]" />
          <span>Auditoria local + Google Sheets (LISTA PILOTO 2027) e Drive</span>
        </span>
        <span className="inline-flex items-center gap-1.5 tabular-nums">
          <Activity className="w-4 h-4 shrink-0 text-[var(--feedback-success-fg)]" />
          <span>{allIssues.length} apontamento(s) totais</span>
        </span>
      </div>
    </div>
  );
};
