import React, { useState, useEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { Loader2, ShieldCheck, AlertTriangle, KeyRound, RefreshCw } from 'lucide-react';
import {
  ScreenType,
  ClassGroup,
  Student,
  UserRole,
  AuthorizedUser,
  AttendanceWindowConfig,
  UserAccessSessionLog,
  SchoolNotice,
} from './types';
import {
  getStoredClasses,
  saveStoredClasses,
  getStoredAuthorizedUsers,
  saveStoredAuthorizedUsers,
  getStoredAttendanceWindowConfig,
  saveStoredAttendanceWindowConfig,
  getStoredSchoolNotices,
  saveStoredSchoolNotices,
  pushSchoolNoticesToServer,
  markSchoolNoticesReadOnServer,
  clearSensitiveStudentPiiCacheOnLogout,
  syncAuthorizedTeachersOntoClasses,
  evaluateAttendanceLaunchWindow,
  getStoredAccessSessionLogs,
  saveStoredAccessSessionLogs,
  pushAuthorizedUsersToServer,
  pushSessionLogsToServer,
  pushAttendanceWindowToServer,
  pushClassesToServer,
  mergeClassesWithConcurrencyControl,
  getLocalClassesUpdatedAtMs,
  addSecurityAuditLog,
  isOfficialSchoolAdminEmail,
  isStrictSchoolAdmin,
  isValidInstitutionalEmail,
  findAuthorizedUserByEmail,
  isUserAccessExpired,
  isUserAccessEffectivelyActive,
  formatAccessExpirationDateBR,
  syncExpiredAuthorizedUsers,
  establishServerAuthSessionCookie,
  clearServerAuthSessionCookie,
  setLocalClassesUpdatedAtMs,
  flushPendingOfflineQueue,
  mergeDriveJsonPayloadWithCurrentClasses,
  getClassesDataSource,
  setClassesDataSource,
  resetLocalDataAndSyncFromBaseSources,
  type ResetAndSyncFromBaseResult,
} from './services/db';
import { logClassesGroupDebug } from './utils/debugClassesLogger';
import { getAuth, onAuthStateChanged } from 'firebase/auth';
import {
  subscribeToSyncStatus,
  SyncStatusSnapshot,
  beginBootIntegrityCheck,
  monitorFirestoreIntegrityOnBoot,
  shouldAllowRemoteClassesOverwrite,
} from './services/firebaseSync';
import { persistSingleStudentPhotoToIndexedDb } from './services/photoIndexedDbCache';
import {
  SyncQueueManager,
  SyncQueueTaskCategory,
} from './services/syncQueueManager';
import { OFFICIAL_OCTOBER_DAYS, INITIAL_CLASSES, INITIAL_AUTHORIZED_USERS } from './data/mockData';
import { getClassAttendanceMetrics, haveClassesChanged } from './utils/attendanceRules';
import {
  syncPhotosFromDriveFolder,
  attachPhotosFromDiscoveredCache,
  attachNominalPdfsFromDiscoveredCache,
  logoutGoogle,
  checkAndFetchLatestDriveJsonFile,
  saveLastDriveJsonSyncMeta,
  DRIVE_JSON_AUTO_SYNC_INTERVAL_MS,
  runFullGoogleWorkspaceSync,
  FullWorkspaceSyncResult,
  readAuthorizedUsersFromGoogleSheet,
  getGoogleSheetsSyncFrequency,
  getSavedSpreadsheetInfo,
  requestDriveAndSheetsPermission,
  subscribeToDriveAuthChange,
  getDriveAuthState,
  requestInteractiveWorkspaceToken,
} from './services/googleSheetsApi';
import { setupCompulsoryFcmAutoActivation } from './services/fcmService';
import { Header } from './components/Header';
import { SidebarNav } from './components/SidebarNav';
import { Breadcrumbs } from './components/Breadcrumbs';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { BottomNav } from './components/BottomNav';
import { LoginScreen } from './components/LoginScreen';
import { HomeScreen } from './components/HomeScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SavingIndicator } from './components/SavingIndicator';
import { SafeAreaView } from './components/ui/SafeAreaView';
import { LazyErrorBoundary } from './components/ui/LazyErrorBoundary';
import { Button, Badge, SkeletonCard } from './components/ui';
import { lazyWithRetry } from './utils/lazyWithRetry';
import { clearServiceWorkerCachesAndUpdate } from './utils/serviceWorkerCache';
import {
  ADMIN_ONLY_SCREENS,
  getBreadcrumbsForScreen,
  getNavigationConfigForRole,
  getScreenMetaTitle,
  NavHistoryEntry,
  normalizeScreenForRole,
  parseHashRoute,
  recordRecentNavEntry,
  screenToHash,
} from './utils/navigation';
import { useThemePreference } from './hooks/useThemePreference';
import { Toaster, toast } from 'sonner';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';

const MinhasTurmasScreen = lazyWithRetry(
  () => import('./components/MinhasTurmasScreen').then((m) => ({ default: m.MinhasTurmasScreen })),
  'MinhasTurmasScreen'
);
const DetalhesTurmaScreen = lazyWithRetry(
  () => import('./components/DetalhesTurmaScreen').then((m) => ({ default: m.DetalhesTurmaScreen })),
  'DetalhesTurmaScreen'
);
const RegistroFrequenciaMensalScreen = lazyWithRetry(
  () =>
    import('./components/RegistroFrequenciaMensalScreen').then((m) => ({
      default: m.RegistroFrequenciaMensalScreen,
    })),
  'RegistroFrequenciaMensalScreen'
);
const FaltasConsecutivasScreen = lazyWithRetry(
  () =>
    import('./components/FaltasConsecutivasScreen').then((m) => ({
      default: m.FaltasConsecutivasScreen,
    })),
  'FaltasConsecutivasScreen'
);
const UsuariosAcessoScreen = lazyWithRetry(
  () => import('./components/UsuariosAcessoScreen').then((m) => ({ default: m.UsuariosAcessoScreen })),
  'UsuariosAcessoScreen'
);
const ListasNominaisScreen = lazyWithRetry(
  () => import('./components/ListasNominaisScreen').then((m) => ({ default: m.ListasNominaisScreen })),
  'ListasNominaisScreen'
);
const AlunosModal = lazyWithRetry(
  () => import('./components/AlunosModal').then((m) => ({ default: m.AlunosModal })),
  'AlunosModal'
);
const AnotacoesModal = lazyWithRetry(
  () => import('./components/AnotacoesModal').then((m) => ({ default: m.AnotacoesModal })),
  'AnotacoesModal'
);
const UploadFotoModal = lazyWithRetry(
  () => import('./components/UploadFotoModal').then((m) => ({ default: m.UploadFotoModal })),
  'UploadFotoModal'
);
const GradeDadosCriancaModal = lazyWithRetry(
  () => import('./components/GradeDadosCriancaModal').then((m) => ({ default: m.GradeDadosCriancaModal })),
  'GradeDadosCriancaModal'
);
const VisualizarPdfNominalModal = lazyWithRetry(
  () =>
    import('./components/VisualizarPdfNominalModal').then((m) => ({
      default: m.VisualizarPdfNominalModal,
    })),
  'VisualizarPdfNominalModal'
);

const AdminArrastePdfsModal = lazyWithRetry(
  () => import('./components/AdminArrastePdfsModal').then((m) => ({ default: m.AdminArrastePdfsModal })),
  'AdminArrastePdfsModal'
);

const screenSlideVariants = {
  enter: (direction: number = 1) => ({
    opacity: 0,
    x: direction >= 0 ? 10 : -10,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: {
      opacity: { duration: 0.14, ease: 'easeOut' as const },
      x: { duration: 0.17, ease: [0.22, 1, 0.36, 1] as const },
    },
  },
  exit: (direction: number = 1) => ({
    opacity: 0,
    x: direction >= 0 ? -8 : 8,
    transition: {
      opacity: { duration: 0.08, ease: 'easeIn' as const },
      x: { duration: 0.09, ease: 'easeIn' as const },
    },
  }),
};

const ACTIVE_AUTH_SESSION_STORAGE_KEY = 'emeb_candelario_tab_session_2027_v2';
const LEGACY_AUTH_SESSION_STORAGE_KEY = 'emeb_candelario_active_session_2027_v1';

interface PersistedAuthSession {
  email: string;
  name: string;
  role: UserRole;
  assignedClassId: string;
  assignedClassIds?: string[];
  selectedClassId: string;
  screen: ScreenType;
  sessionId: string | null;
  simulatedTeacherEmail?: string | null;
}

const getSavedActiveAuthSession = (): PersistedAuthSession | null => {
  try {
    // Limpa chave legada persistente em localStorage para evitar login automático indesejado ao abrir o app
    localStorage.removeItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
    const raw = sessionStorage.getItem(ACTIVE_AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.email === 'string' && parsed.email.includes('@')) {
      return parsed;
    }
  } catch {
    // ignore storage read error
  }
  return null;
};

const WORKSPACE_SYNC_TIMEOUT_MS = 45_000;
let workspaceSyncAttemptSeq = 0;

/**
 * Executa o runFullGoogleWorkspaceSync com timeout de segurança (45s) e logs detalhados no console,
 * registrando o status de cada tentativa (início, sucesso, falha, contagem de turmas/alunos)
 * e garantindo que sincronizações travadas sejam abortadas sem bloquear as próximas.
 */
const runWorkspaceSyncWithTimeoutAndLogging = async (
  currentClasses: ClassGroup[],
  options?: { force?: boolean; currentUsers?: AuthorizedUser[] },
  triggerSource = 'automático'
): Promise<FullWorkspaceSyncResult> => {
  const attemptId = ++workspaceSyncAttemptSeq;
  const startTime = Date.now();
  const initialClassCount = currentClasses.length;
  const initialStudentCount = currentClasses.reduce(
    (acc, c) => acc + (c.students?.length || c.totalStudents || 0),
    0
  );

  const isDev = Boolean(import.meta.env?.DEV);
  if (isDev) {
    console.groupCollapsed(
      `%c[Google Workspace Sync #${attemptId}]%c Iniciando sincronização (${triggerSource})`,
      'color: #0057B8; font-weight: bold;',
      'color: inherit;'
    );
    console.log('Horário:', new Date().toLocaleTimeString('pt-BR'));
    console.log('Origem / Modo:', {
      triggerSource,
      force: Boolean(options?.force),
      timeoutMs: WORKSPACE_SYNC_TIMEOUT_MS,
    });
    console.log('Estado local pré-sync:', {
      turmas: initialClassCount,
      alunos: initialStudentCount,
      usuariosAutorizados: options?.currentUsers?.length ?? 0,
    });
  }

  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(
        new Error(
          `Timeout de sincronização: tempo limite de ${WORKSPACE_SYNC_TIMEOUT_MS / 1000}s excedido sem resposta do Google Workspace.`
        )
      );
    }, WORKSPACE_SYNC_TIMEOUT_MS);
  });

  try {
    const syncPromise = runFullGoogleWorkspaceSync(currentClasses, options);
    const result = await Promise.race([syncPromise, timeoutPromise]);

    if (timeoutId) clearTimeout(timeoutId);
    const durationMs = Date.now() - startTime;

    if (result.ok) {
      if (isDev) {
        const finalClassCount = result.updatedClasses?.length || 0;
        const finalStudentCount = (result.updatedClasses || []).reduce(
          (acc, c) => acc + (c.students?.length || c.totalStudents || 0),
          0
        );
        const userCount = result.authorizedUsers?.length || 0;

        console.log(
          `%c✓ Sincronização #${attemptId} concluída com SUCESSO em ${durationMs}ms`,
          'color: #00843D; font-weight: bold;'
        );
        console.log('Detalhes do resultado:', {
          duracaoMs: durationMs,
          planilha: result.sheetTitle,
          linhasLidas: result.rowsRead,
          turmasSincronizadas: finalClassCount,
          alunosSincronizados: finalStudentCount,
          deltaAlunos: finalStudentCount - initialStudentCount,
          fotosDriveMapeadas: result.matchedPhotosCount,
          usuariosAutorizados: userCount,
        });
        console.groupEnd();
      }
      return result;
    } else {
      console.warn(
        `%c⚠ Sincronização #${attemptId} retornou status INCOMPLETO/FALHA em ${durationMs}ms`,
        'color: #AC4A13; font-weight: bold;'
      );
      console.warn('Motivo retornado:', result.error || 'Erro desconhecido');
      if (isDev) console.groupEnd();
      return result;
    }
  } catch (err: unknown) {
    if (timeoutId) clearTimeout(timeoutId);
    const durationMs = Date.now() - startTime;
    const isTimeout =
      err instanceof Error && err.message.toLowerCase().includes('timeout');

    console.warn(
      `%c⚠ Sincronização #${attemptId} FALHOU (${isTimeout ? 'TIMEOUT' : 'ERRO'}) em ${durationMs}ms`,
      'color: #AC4A13; font-weight: bold;'
    );
    console.warn('Detalhes do erro:', err);
    if (isTimeout) {
      console.warn(
        `%c[Watchdog] Bloqueio liberado: o timeout foi acionado e a flag de sincronização em voo será destravada para não impedir as próximas tentativas.`,
        'color: #AC4A13; font-style: italic;'
      );
    }
    if (isDev) console.groupEnd();

    return {
      ok: false,
      updatedClasses: currentClasses,
      rowsRead: 0,
      matchedPhotosCount: 0,
      authorizedUsers: null,
      sheetTitle: '',
      syncedAtMs: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

export default function App() {
  const initialClasses = getStoredClasses();
  const initialAuthorizedUsers = getStoredAuthorizedUsers();
  const initialSavedSession = getSavedActiveAuthSession();

  // Always resolve the latest role & assignedClassId from the master authorizedUsers list so any Admin change in '5. Acessos' immediately takes effect!
  const matchedInitialUser = initialSavedSession
    ? initialAuthorizedUsers.find(
        (u) =>
          u.email.trim().toLowerCase() ===
          initialSavedSession.email.trim().toLowerCase()
      )
    : undefined;

  const rawResolvedRole: UserRole =
    matchedInitialUser?.role || initialSavedSession?.role || 'usuario';
  const effectiveInitialRole: UserRole = isOfficialSchoolAdminEmail(initialSavedSession?.email)
    ? 'admin'
    : rawResolvedRole === 'admin'
    ? 'usuario'
    : rawResolvedRole;
  const effectiveInitialAssignedClassIds: string[] =
    matchedInitialUser &&
    matchedInitialUser.role === 'usuario' &&
    matchedInitialUser.assignedClassIds &&
    matchedInitialUser.assignedClassIds.length > 0
      ? matchedInitialUser.assignedClassIds
      : matchedInitialUser &&
        matchedInitialUser.role === 'usuario' &&
        matchedInitialUser.assignedClassId !== 'all'
      ? [matchedInitialUser.assignedClassId]
      : initialSavedSession?.assignedClassIds && initialSavedSession.assignedClassIds.length > 0
      ? initialSavedSession.assignedClassIds
      : [initialSavedSession?.assignedClassId || initialClasses[0]?.id || 'g04a'];

  const effectiveInitialAssignedClassId: string =
    effectiveInitialAssignedClassIds[0] || initialClasses[0]?.id || 'g04a';

  const effectiveInitialIsStrictAdmin =
    effectiveInitialRole === 'admin' &&
    isOfficialSchoolAdminEmail(initialSavedSession?.email) &&
    matchedInitialUser?.teacherRoleType !== 'apoio' &&
    matchedInitialUser?.teacherRoleType !== 'aee';

  const initialUrlParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialHashParsed =
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { screen: null };
  const requestedScreenParam =
    (initialUrlParams?.get('screen') as ScreenType | null) || initialHashParsed.screen;
  const requestedClassIdParam =
    initialUrlParams?.get('classId') || initialHashParsed.classId || null;

  const [isAuthVerified, setIsAuthVerified] = useState<boolean>(false);
  const [isAuthChecking, setIsAuthChecking] = useState<boolean>(() => Boolean(initialSavedSession));
  const [authLoginError, setAuthLoginError] = useState<string | null>(null);

  const [currentScreen, setCurrentScreen] = useState<ScreenType>(() => {
    if (
      !initialSavedSession ||
      (matchedInitialUser && !isUserAccessEffectivelyActive(matchedInitialUser))
    ) {
      return 'login';
    }
    if (requestedScreenParam && requestedScreenParam !== 'login') {
      const canAccessRequested =
        (effectiveInitialIsStrictAdmin || !ADMIN_ONLY_SCREENS.includes(requestedScreenParam)) &&
        !(effectiveInitialRole === 'peb2' && requestedScreenParam === 'frequencia_mensal');
      if (canAccessRequested) {
        if (effectiveInitialRole === 'usuario' && requestedScreenParam === 'turmas') {
          return 'detalhes';
        }
        return requestedScreenParam;
      }
    }
    const savedScreen = initialSavedSession.screen as string | undefined;
    if (savedScreen && savedScreen !== 'login') {
      const typedScreen = savedScreen as ScreenType;
      if (!effectiveInitialIsStrictAdmin && ADMIN_ONLY_SCREENS.includes(typedScreen)) {
        return 'home';
      }
      if (effectiveInitialRole === 'usuario' && typedScreen === 'turmas') {
        return 'detalhes';
      }
      return typedScreen;
    }
    return 'home';
  });

  const [richHistory, setRichHistory] = useState<NavHistoryEntry[]>([]);
  const [navDirection, setNavDirection] = useState<1 | -1>(1);

  const [classes, setClasses] = useState<ClassGroup[]>(() => initialClasses);
  const [selectedClass, setSelectedClass] = useState<ClassGroup>(() => {
    if (requestedClassIdParam) {
      const deepLinked = initialClasses.find((c) => c.id === requestedClassIdParam);
      if (
        deepLinked &&
        (effectiveInitialRole !== 'usuario' ||
          effectiveInitialAssignedClassIds.includes(deepLinked.id) ||
          effectiveInitialAssignedClassId === deepLinked.id)
      ) {
        return deepLinked;
      }
    }
    const targetId =
      effectiveInitialRole === 'usuario'
        ? effectiveInitialAssignedClassId
        : initialSavedSession?.selectedClassId;
    if (targetId) {
      const found = initialClasses.find((c) => c.id === targetId);
      if (found) return found;
    }
    return initialClasses[0];
  });

  const redirectParam = initialUrlParams?.get('p');
  useEffect(() => {
    if (typeof window !== 'undefined' && (initialUrlParams?.get('screen') || initialUrlParams?.get('classId') || redirectParam)) {
      try {
        const preservedHash = window.location.hash || '';
        window.history.replaceState({}, '', `${window.location.pathname}${preservedHash}`);
      } catch {
        // ignore history API restriction
      }
    }
  }, [redirectParam]);
  const [instantSheetSyncStatus, setInstantSheetSyncStatus] = useState<'idle' | 'syncing' | 'synced'>('idle');
  const [workspaceSyncError, setWorkspaceSyncError] = useState<string | null>(null);
  const [isWorkspaceSyncing, setIsWorkspaceSyncing] = useState<boolean>(false);
  const [isAuthorizingGoogleBanner, setIsAuthorizingGoogleBanner] = useState<boolean>(false);
  const workspaceSyncErrorRef = useRef<string | null>(null);
  workspaceSyncErrorRef.current = workspaceSyncError;

  // Role-Based Access Control (ADMIN, USUÁRIO - Sua Turma, PEB II - Só Visualização) & Registered Institutional Users (@educacao.jundiai.sp.gov.br)
  const [authorizedUsers, setAuthorizedUsers] = useState<AuthorizedUser[]>(() =>
    initialAuthorizedUsers
  );
  const [accessSessionLogs, setAccessSessionLogs] = useState<UserAccessSessionLog[]>(() =>
    getStoredAccessSessionLogs()
  );
  const activeSessionIdRef = React.useRef<string | null>(
    initialSavedSession?.sessionId || null
  );
  const [currentUserEmail, setCurrentUserEmail] = useState<string>(
    initialSavedSession?.email || ''
  );
  const [currentUserName, setCurrentUserName] = useState<string>(() => {
    const email = initialSavedSession?.email || '';
    if (!email) return '';
    if (email.trim().toLowerCase().startsWith('emebjfreitas')) {
      return 'Equipe Administrativa';
    }
    const raw = matchedInitialUser?.name || initialSavedSession?.name || '';
    return raw.replace(/\s*\(.*?\)\s*/g, '').trim();
  });

  useEffect(() => {
    if (currentUserEmail && currentUserEmail.trim().toLowerCase().startsWith('emebjfreitas')) {
      setCurrentUserName('Equipe Administrativa');
    }
  }, [currentUserEmail]);
  const [userRole, setUserRole] = useState<UserRole>(effectiveInitialRole);
  const [assignedClassId, setAssignedClassId] = useState<string>(
    effectiveInitialAssignedClassId
  );
  const [assignedClassIds, setAssignedClassIds] = useState<string[]>(
    effectiveInitialAssignedClassIds
  );
  const [simulatedTeacherEmail, setSimulatedTeacherEmail] = useState<string | null>(
    initialSavedSession?.simulatedTeacherEmail || null
  );

  const {
    highContrast,
    toggleHighContrast,
  } = useThemePreference();
  const [sidebarPinned, setSidebarPinned] = useState<boolean>(() => {
    try {
      return localStorage.getItem('emeb_sidebar_pinned') === '1';
    } catch {
      return false;
    }
  });
  const [isSidebarExpanded, setIsSidebarExpanded] = useState<boolean>(sidebarPinned);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [commandPaletteMode, setCommandPaletteMode] = useState<'all' | 'students'>('all');

  useEffect(() => {
    try {
      localStorage.setItem('emeb_sidebar_pinned', sidebarPinned ? '1' : '0');
    } catch {}
  }, [sidebarPinned]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteMode('all');
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Notificação de Menor Privilégio / Bloqueio Preventivo
  const [securityBlockNotice, setSecurityBlockNotice] = useState<{
    targetScreen: ScreenType;
    requiredRole: string;
    message: string;
  } | null>(null);

  const activeAccountEmail = (simulatedTeacherEmail || currentUserEmail).trim().toLowerCase();
  const activeAuthorizedUser = authorizedUsers.find(
    (u) => u.email.trim().toLowerCase() === activeAccountEmail
  );
  const activeTeacherRoleType = activeAuthorizedUser?.teacherRoleType;
  const isStrictAdmin = isStrictSchoolAdmin(userRole, activeTeacherRoleType, activeAccountEmail);

  const [detalhesInitialStatusFilter, setDetalhesInitialStatusFilter] = useState<
    'all' | 'sem_ficha_pdf'
  >('all');
  const [adminUploadTool, setAdminUploadTool] = useState<'fotos' | 'pdfs' | 'htm' | 'cadastral'>('fotos');

  const navigateToScreen = (rawNextScreen: ScreenType, opts?: { preserveFilter?: boolean }) => {
    const targetScreen = rawNextScreen;
    if (userRole === 'peb2' && targetScreen === 'frequencia_mensal') {
      return;
    }
    const nextScreen =
      userRole === 'usuario' && targetScreen === 'turmas' ? 'detalhes' : targetScreen;
    if (nextScreen === currentScreen) return;

    // Princípio do Menor Privilégio (PoLP): Telas administrativas restritas exclusivamente ao Admin (nunca PEB I, PEB II ou AEE)
    if (!isStrictAdmin && ADMIN_ONLY_SCREENS.includes(nextScreen)) {
      const roleDesc =
        activeTeacherRoleType === 'aee'
          ? 'Professora de AEE'
          : activeTeacherRoleType === 'apoio'
          ? 'Apoio Pedagógico'
          : userRole === 'usuario'
          ? 'PEB I (Professor Regente)'
          : 'PEB II (Professor Especialista)';
      addSecurityAuditLog({
        userEmail: currentUserEmail,
        userName: currentUserName,
        userRole: userRole,
        eventType: 'UNAUTHORIZED_ACCESS_BLOCKED',
        actionTitle: 'Tentativa de Acesso Bloqueada (Menor Privilégio)',
        details: `Servidor com perfil "${roleDesc}" tentou navegar para o módulo restrito "${nextScreen}". Bloqueio preventivo automático conforme política RBAC/LGPD.`,
        targetResource: nextScreen,
        severity: 'security_alert',
      });
      setSecurityBlockNotice({
        targetScreen: nextScreen,
        requiredRole: 'EQUIPE ADMINISTRATIVA',
        message: `O módulo "${nextScreen.toUpperCase().replace(/_/g, ' ')}" é exclusivo da Equipe Administrativa. Seu perfil atual é "${roleDesc}".`,
      });
      return;
    }

    const currentScroll = typeof window !== 'undefined' ? window.scrollY : 0;
    setRichHistory((prev) => [
      ...prev.slice(-24),
      {
        screen: currentScreen,
        classId: selectedClass?.id || '',
        scrollY: currentScroll,
        detalhesFilter: detalhesInitialStatusFilter,
      },
    ]);

    setNavDirection(1);
    if (!opts?.preserveFilter) {
      setDetalhesInitialStatusFilter('all');
    }
    setCurrentScreen(nextScreen);

    if (nextScreen !== 'login') {
      const screenLabelMap: Record<ScreenType, string> = {
        login: 'Entrar',
        home: 'Início & Painel Escolar',
        turmas: 'Turmas',
        detalhes: selectedClass?.name || 'Minha Turma',
        frequencia_mensal: `Faltas do Mês · ${selectedClass?.name || 'Turma'}`,
        faltas_consecutivas: 'Alertas & Busca Ativa',
        bolsa_familia: 'Listas Nominais & Bolsa Família',
        dias_letivos: 'Calendário 200 Dias',
        usuarios_acesso: 'Acessos, Docentes & LGPD',
        diagnostico_bd: 'Diagnóstico BD & Nuvem',
        importar_deficiencias_htm: 'Importações em Lote',
      };
      recordRecentNavEntry({
        id:
          nextScreen === 'detalhes' || nextScreen === 'frequencia_mensal'
            ? `${nextScreen}:${selectedClass?.id || 'default'}`
            : nextScreen,
        kind: nextScreen === 'detalhes' ? 'class' : 'screen',
        label: screenLabelMap[nextScreen] || nextScreen,
        subtitle:
          nextScreen === 'detalhes' || nextScreen === 'frequencia_mensal'
            ? selectedClass?.shift || 'Turma ativa'
            : 'Tela acessada recentemente',
        screen: nextScreen,
        classId:
          nextScreen === 'detalhes' || nextScreen === 'frequencia_mensal'
            ? selectedClass?.id
            : undefined,
        symbolName:
          nextScreen === 'frequencia_mensal'
            ? 'event_available'
            : nextScreen === 'detalhes' || nextScreen === 'turmas'
            ? 'groups'
            : nextScreen === 'faltas_consecutivas'
            ? 'gpp_maybe'
            : 'home',
      });
    }

    window.scrollTo(0, 0);
  };

  const [attendanceWindowConfig, setAttendanceWindowConfig] =
    useState<AttendanceWindowConfig>(() => getStoredAttendanceWindowConfig());
  const [schoolNotices, setSchoolNotices] = useState<SchoolNotice[]>(() =>
    getStoredSchoolNotices()
  );

  // Automatically save current screen, selected class, and user session only while genuinely authenticated
  useEffect(() => {
    if (currentScreen === 'login' || !isAuthVerified || !currentUserEmail) return;
    try {
      const payload: PersistedAuthSession = {
        email: currentUserEmail,
        name: currentUserName,
        role: userRole,
        assignedClassId,
        assignedClassIds,
        selectedClassId: selectedClass?.id || initialClasses[0]?.id || 'g04a',
        screen: currentScreen,
        sessionId: activeSessionIdRef.current,
        simulatedTeacherEmail,
      };
      sessionStorage.setItem(ACTIVE_AUTH_SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage write error
    }
  }, [
    isAuthVerified,
    currentScreen,
    currentUserEmail,
    currentUserName,
    userRole,
    assignedClassId,
    assignedClassIds,
    selectedClass,
    simulatedTeacherEmail,
  ]);

  // Padronização Única e Confortável em toda a aplicação (sem alternadores)
  useEffect(() => {
    try {
      document.documentElement.removeAttribute('data-density');
      localStorage.removeItem('emeb_candelario_layout_density_mode');
    } catch {
      // fallback
    }
  }, []);

  const handleUpdateAttendanceWindowConfig = (nextConfig: AttendanceWindowConfig) => {
    setAttendanceWindowConfig(nextConfig);
    saveStoredAttendanceWindowConfig(nextConfig);
    pushAttendanceWindowToServer(nextConfig);
  };

  const handleSaveSchoolNotices = (updatedNotices: SchoolNotice[]) => {
    if (!isStrictAdmin) return;
    setSchoolNotices(updatedNotices);
    saveStoredSchoolNotices(updatedNotices);
    pushSchoolNoticesToServer(updatedNotices);
  };

  const handleMarkNoticeRead = (
    noticeIds: string[],
    reader: { userEmail: string; userName: string; userRole?: string }
  ) => {
    const cleanEmail = reader.userEmail.trim().toLowerCase();
    if (!cleanEmail || noticeIds.length === 0) return;
    const nowISO = new Date().toISOString();
    const idSet = new Set(noticeIds);

    setSchoolNotices((prev) => {
      let changed = false;
      const next = prev.map((notice) => {
        if (!idSet.has(notice.id)) return notice;
        const existingReaders = Array.isArray(notice.readBy) ? notice.readBy : [];
        const alreadyRecorded = existingReaders.some(
          (r) => r.userEmail.trim().toLowerCase() === cleanEmail
        );
        if (alreadyRecorded) return notice;
        changed = true;
        return {
          ...notice,
          readBy: [
            {
              userEmail: cleanEmail,
              userName: reader.userName.trim() || cleanEmail,
              userRole: reader.userRole,
              readAtISO: nowISO,
            },
            ...existingReaders,
          ],
        };
      });
      if (!changed) return prev;
      saveStoredSchoolNotices(next);
      return next;
    });

    void markSchoolNoticesReadOnServer(noticeIds).then((serverNotices) => {
      if (serverNotices) {
        setSchoolNotices(serverNotices);
      }
    });
  };

  const [cloudSyncSnapshot, setCloudSyncSnapshot] = useState<SyncStatusSnapshot>({
    status: 'synced',
    pendingCount: 0,
    lastSyncedAtISO: null,
    lastError: null,
    queue: [],
  });

  useEffect(() => {
    const unsubCloud = subscribeToSyncStatus((snap) => {
      setCloudSyncSnapshot(snap);
    });
    return () => unsubCloud();
  }, []);

  // Subscribe to centralized SyncQueueManager
  useEffect(() => {
    const unsubQueue = SyncQueueManager.subscribe((snapshot) => {
      if (snapshot.isProcessing) {
        setInstantSheetSyncStatus('syncing');
      } else if (snapshot.pendingTasksCount === 0 && snapshot.lastCompletedAtISO) {
        setInstantSheetSyncStatus('synced');
      } else if (snapshot.pendingTasksCount > 0) {
        setInstantSheetSyncStatus('idle');
      }
    });
    return () => unsubQueue();
  }, []);

  // Resume persisted queue tasks only after Firebase Auth session is verified
  useEffect(() => {
    if (!isAuthVerified) return;
    // Drena as duas filas no boot autenticado. Isso recupera alterações feitas
    // antes do deploy/reload sem exigir botão ou ação manual do usuário.
    void (async () => {
      if (SyncQueueManager.hasDueTasks()) {
        await SyncQueueManager.processQueue();
      }
      await flushPendingOfflineQueue();
    })();
  }, [isAuthVerified]);

  // Hook de monitoramento e depuração visual do carregamento de turmas
  // Exibe a origem (memória, Cache IDB ou API) e o ano letivo de cada registro via console.group
  useEffect(() => {
    logClassesGroupDebug(classes, getClassesDataSource());
  }, [classes]);

  const prevSheetSyncStatusRef = React.useRef(instantSheetSyncStatus);
  useEffect(() => {
    if (prevSheetSyncStatusRef.current !== 'synced' && instantSheetSyncStatus === 'synced') {
      toast.success('Sincronização com a Nuvem Concluída!', {
        description: 'Alterações salvas com segurança no banco de dados da escola.',
        duration: 3500,
      });
    }
    prevSheetSyncStatusRef.current = instantSheetSyncStatus;
  }, [instantSheetSyncStatus]);

  const handleSaveAuthorizedUsers = (updatedUsers: AuthorizedUser[]) => {
    setAuthorizedUsers(updatedUsers);
    saveStoredAuthorizedUsers(updatedUsers);
    pushAuthorizedUsersToServer(updatedUsers).then((merged) => {
      if (merged) setAuthorizedUsers(merged);
    });
    SyncQueueManager.enqueueUsersAccessWrite({
      users: updatedUsers,
      description: 'Atualização de Permissões e E-mails Autorizados',
    });

    const syncedTeachers = syncAuthorizedTeachersOntoClasses(updatedUsers, classes);
    if (syncedTeachers.changed) {
      setClasses(syncedTeachers.classes);
      saveStoredClasses(syncedTeachers.classes, true);
      void pushClassesToServer(syncedTeachers.classes);
    }

    // Keep current logged user OR simulated teacher profile in sync whenever their entry is modified in '5. Acessos'
    const targetLookupEmail = (simulatedTeacherEmail || currentUserEmail).trim().toLowerCase();
    const currentMatched = updatedUsers.find(
      (u) => u.email.trim().toLowerCase() === targetLookupEmail
    );
    if (currentMatched) {
      if (!simulatedTeacherEmail) {
        setUserRole(currentMatched.role);
        setCurrentUserName(currentMatched.name);
      }
      if (currentMatched.role === 'usuario') {
        const nextIds =
          currentMatched.assignedClassIds && currentMatched.assignedClassIds.length > 0
            ? currentMatched.assignedClassIds.filter((id) => id !== 'all')
            : currentMatched.assignedClassId !== 'all'
            ? [currentMatched.assignedClassId]
            : [classes[0]?.id || 'g04a'];
        const primaryId = nextIds[0] || classes[0]?.id || 'g04a';
        setAssignedClassIds(nextIds);
        setAssignedClassId(primaryId);
        const targetCls = classes.find((c) => c.id === primaryId);
        if (targetCls) setSelectedClass(targetCls);
      }
    }
  };

  // Refs estáveis para que callbacks de Firestore/Storage/Intervalos leiam o estado atual sem recriar assinaturas nem gerar loops
  const classesRef = useRef<ClassGroup[]>(classes);
  classesRef.current = classes;
  const selectedClassRef = useRef<ClassGroup>(selectedClass);
  selectedClassRef.current = selectedClass;
  const currentScreenRef = useRef<ScreenType>(currentScreen);
  currentScreenRef.current = currentScreen;
  const authorizedUsersRef = useRef<AuthorizedUser[]>(authorizedUsers);
  authorizedUsersRef.current = authorizedUsers;
  const accessSessionLogsRef = useRef<UserAccessSessionLog[]>(accessSessionLogs);
  accessSessionLogsRef.current = accessSessionLogs;
  const userRoleRef = useRef<UserRole>(userRole);
  userRoleRef.current = userRole;
  const assignedClassIdRef = useRef<string>(assignedClassId);
  assignedClassIdRef.current = assignedClassId;
  const assignedClassIdsRef = useRef<string[]>(assignedClassIds);
  assignedClassIdsRef.current = assignedClassIds;
  const currentUserEmailRef = useRef<string>(currentUserEmail);
  currentUserEmailRef.current = currentUserEmail;

  const skipNextClassesSaveRef = useRef<boolean>(false);
  const lastFocusSyncAtRef = useRef<number>(0);
  const lastMetaSignatureRef = useRef<{
    users?: string;
    window?: string;
    notices?: string;
    logs?: string;
  }>({});

  const applyRemoteClassesSafely = useCallback(
    (incomingClasses: ClassGroup[], hydratePhotos: boolean = true) => {
      if (!Array.isArray(incomingClasses) || incomingClasses.length === 0) return;
      const hydrated = hydratePhotos
        ? attachNominalPdfsFromDiscoveredCache(attachPhotosFromDiscoveredCache(incomingClasses))
        : incomingClasses;

      if (!haveClassesChanged(classesRef.current, hydrated)) {
        return;
      }

      setClassesDataSource('API');
      skipNextClassesSaveRef.current = true;
      saveStoredClasses(hydrated, true);
      setClasses(hydrated);

      const currentSel = selectedClassRef.current;
      const matchedSelected = hydrated.find((c) => c.id === currentSel.id);
      if (matchedSelected && haveClassesChanged([currentSel], [matchedSelected])) {
        setSelectedClass(matchedSelected);
      }
    },
    []
  );

  const applyAuthorizedUsersIfChanged = useCallback(
    (incomingUsers: AuthorizedUser[], persistLocal: boolean = true) => {
      if (!Array.isArray(incomingUsers) || incomingUsers.length === 0) return;
      const sig = incomingUsers
        .map(
          (u) =>
            `${u.id}:${u.email}:${u.role}:${u.teacherRoleType || ''}:${u.active}:${u.accessExpiresAt || ''}:${u.assignedClassId}:${(u.assignedClassIds || []).join(',')}:${u.totalAccessCount || 0}:${u.totalDurationSeconds || 0}`
        )
        .join('|');
      if (lastMetaSignatureRef.current.users === sig) return;
      lastMetaSignatureRef.current.users = sig;
      if (persistLocal) saveStoredAuthorizedUsers(incomingUsers);
      setAuthorizedUsers(incomingUsers);
    },
    []
  );

  // Real-time synchronization of the logged-in teacher's profile whenever authorizedUsers changes (sem depender de classes)
  useEffect(() => {
    if (!isAuthVerified || currentScreenRef.current === 'login' || !currentUserEmail) return;
    const lookupEmail = (simulatedTeacherEmail || currentUserEmail).trim().toLowerCase();
    const matched = authorizedUsers.find(
      (u) => u.email.trim().toLowerCase() === lookupEmail
    );
    if (!matched) return;
    if ((!matched.active || isUserAccessExpired(matched)) && !simulatedTeacherEmail) {
      if (isUserAccessExpired(matched)) {
        setAuthLoginError(
          `Acesso expirado: o prazo de utilização (${formatAccessExpirationDateBR(
            matched.accessExpiresAt
          )}) foi encerrado e seu acesso foi revogado automaticamente.`
        );
      }
      setCurrentScreen('login');
      return;
    }

    const isMainAdminAccount =
      currentUserEmail.trim().toLowerCase().startsWith('emebjfreitas@') &&
      !simulatedTeacherEmail;

    if (!isMainAdminAccount && matched.role !== userRoleRef.current) {
      setUserRole(matched.role);
      if (matched.role === 'usuario') {
        setCurrentScreen('detalhes');
      }
    }

    if (!simulatedTeacherEmail && matched.name && matched.name !== currentUserName) {
      setCurrentUserName(matched.name);
    }

    if (matched.role === 'usuario') {
      const nextIds =
        matched.assignedClassIds && matched.assignedClassIds.length > 0
          ? matched.assignedClassIds.filter((id) => id !== 'all')
          : matched.assignedClassId && matched.assignedClassId !== 'all'
          ? [matched.assignedClassId]
          : [];
      if (nextIds.length > 0) {
        const joinedCurrent = assignedClassIdsRef.current.join(',');
        const joinedNext = nextIds.join(',');
        if (joinedCurrent !== joinedNext || assignedClassIdRef.current !== nextIds[0]) {
          setAssignedClassIds(nextIds);
          setAssignedClassId(nextIds[0]);
          if (!nextIds.includes(selectedClassRef.current.id)) {
            const targetCls = classesRef.current.find((c) => c.id === nextIds[0]);
            if (targetCls) {
              setSelectedClass(targetCls);
            }
          }
        }
      }
    }
  }, [isAuthVerified, authorizedUsers, currentUserEmail, simulatedTeacherEmail, currentUserName]);

  // Revogação automática de contas temporárias expiradas (executa ao carregar e a cada 60s quando logado como Administrador)
  const lastAutoRevokeCheckSigRef = useRef<string>('');
  useEffect(() => {
    if (!isAuthVerified || userRole !== 'admin' || simulatedTeacherEmail) return;

    const runExpirationRevocation = () => {
      const currentList = authorizedUsersRef.current;
      if (!Array.isArray(currentList) || currentList.length === 0) return;

      const { updatedUsers, expiredUsers, changed } = syncExpiredAuthorizedUsers(currentList);
      if (!changed) return;

      const revokeSig = expiredUsers.map((u) => `${u.id}:${u.accessExpiresAt || ''}`).join('|');
      if (lastAutoRevokeCheckSigRef.current === revokeSig) return;
      lastAutoRevokeCheckSigRef.current = revokeSig;

      expiredUsers.forEach((expUser) => {
        addSecurityAuditLog({
          userEmail: currentUserEmail || 'sistema@educacao.jundiai.sp.gov.br',
          userName: 'Revogação Automática por Validade',
          userRole: 'admin',
          eventType: 'ROLE_PERMISSION_CHANGED',
          actionTitle: 'Acesso temporário expirado e revogado',
          details: `O acesso de ${expUser.name} (${expUser.email}) expirou após ${formatAccessExpirationDateBR(
            expUser.accessExpiresAt
          )} e foi desativado automaticamente.`,
          targetResource: expUser.email,
          severity: 'warning',
        });
      });

      setAuthorizedUsers(updatedUsers);
      saveStoredAuthorizedUsers(updatedUsers);
      void pushAuthorizedUsersToServer(updatedUsers);
      SyncQueueManager.enqueueUsersAccessWrite({
        users: updatedUsers,
        description: `Revogação automática de ${expiredUsers.length} acesso(s) temporário(s) expirado(s)`,
      });
    };

    runExpirationRevocation();
    const intervalId = window.setInterval(runExpirationRevocation, 60000);
    return () => window.clearInterval(intervalId);
  }, [isAuthVerified, userRole, simulatedTeacherEmail, currentUserEmail]);

  const isAuthVerifiedRef = useRef<boolean>(false);
  useEffect(() => {
    isAuthVerifiedRef.current = isAuthVerified;
  }, [isAuthVerified]);

  // Restore ONLY explicit tab session on reload AND verify cryptographic Firebase Auth state
  useEffect(() => {
    let active = true;
    const clearUnauthenticatedSession = (errorMessage?: string) => {
      try {
        sessionStorage.removeItem(ACTIVE_AUTH_SESSION_STORAGE_KEY);
        localStorage.removeItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
        localStorage.removeItem('emeb_candelario_last_remembered_email_2027');
      } catch {
        // ignore storage cleanup error
      }
      if (!active) return;
      setIsAuthVerified(false);
      setIsAuthChecking(false);
      setSimulatedTeacherEmail(null);
      setCurrentUserEmail('');
      setCurrentUserName('');
      setUserRole('usuario');
      if (errorMessage) setAuthLoginError(errorMessage);
      setCurrentScreen('login');
    };

    const restoreSavedTabSession = async () => {
      const saved = getSavedActiveAuthSession();
      if (!saved || !saved.email) {
        clearUnauthenticatedSession();
        return;
      }

      const authEmail = saved.email.trim().toLowerCase();
      if (!isValidInstitutionalEmail(authEmail)) {
        clearUnauthenticatedSession(
          `Acesso negado: o e-mail "${authEmail}" não pertence ao domínio institucional autorizado (@educacao.jundiai.sp.gov.br).`
        );
        return;
      }

      // Garante que existe uma sessão Firebase real com e-mail verificado idêntico (bloqueia adulteração de sessionStorage)
      try {
        const auth = getAuth();
        if (typeof auth.authStateReady === 'function') {
          await auth.authStateReady();
        }
        const fbUser = auth.currentUser;
        if (
          !fbUser ||
          !fbUser.email ||
          !fbUser.emailVerified ||
          fbUser.email.trim().toLowerCase() !== authEmail
        ) {
          clearUnauthenticatedSession();
          return;
        }
      } catch {
        clearUnauthenticatedSession();
        return;
      }

      let currentPool = [...getStoredAuthorizedUsers(), ...INITIAL_AUTHORIZED_USERS];
      let matched = findAuthorizedUserByEmail(authEmail, currentPool);

      if (!matched) {
        try {
          const sheetId = getSavedSpreadsheetInfo().spreadsheetId;
          if (sheetId) {
            const sheetUsers = await readAuthorizedUsersFromGoogleSheet(
              currentPool,
              classesRef.current
            );
            if (sheetUsers && sheetUsers.length > 0) {
              saveStoredAuthorizedUsers(sheetUsers);
              setAuthorizedUsers(sheetUsers);
              currentPool = [...sheetUsers, ...INITIAL_AUTHORIZED_USERS];
              matched = findAuthorizedUserByEmail(authEmail, currentPool);
            }
          }
        } catch {
          // fallback to local list
        }
      }

      if (!active) return;

      if (!matched || !isUserAccessEffectivelyActive(matched)) {
        clearUnauthenticatedSession(
          !matched
            ? `Acesso restrito: a conta "${authEmail}" não está cadastrada como usuária autorizada pela Equipe Administrativa.`
            : isUserAccessExpired(matched)
            ? `Acesso expirado: a conta temporária "${authEmail}" venceu após ${formatAccessExpirationDateBR(
                matched.accessExpiresAt
              )} e foi revogada automaticamente.`
            : `Acesso bloqueado: o usuário "${authEmail}" está desativado no sistema.`
        );
        return;
      }

      const safeRole: UserRole = isOfficialSchoolAdminEmail(matched.email)
        ? 'admin'
        : matched.role === 'admin'
        ? 'usuario'
        : matched.role;

      // Restaura/renova cookie HttpOnly assinado com HMAC no servidor Express
      void establishServerAuthSessionCookie();

      setAuthLoginError(null);
      setCurrentUserEmail(matched.email);
      setCurrentUserName(
        isOfficialSchoolAdminEmail(matched.email) ? 'Equipe Administrativa' : matched.name
      );
      setUserRole(safeRole);
      if (safeRole === 'usuario') {
        const nextIds =
          matched.assignedClassIds && matched.assignedClassIds.length > 0
            ? matched.assignedClassIds.filter((id) => id !== 'all')
            : matched.assignedClassId && matched.assignedClassId !== 'all'
            ? [matched.assignedClassId]
            : [classes[0]?.id || 'g04a'];
        const primaryId = nextIds[0] || classes[0]?.id || 'g04a';
        setAssignedClassIds(nextIds);
        setAssignedClassId(primaryId);
      }

      const localClassesTs = getLocalClassesUpdatedAtMs();
      const hasLocalStudents = classesRef.current.some(
        (c) => Array.isArray(c.students) && c.students.length > 0
      );
      beginBootIntegrityCheck(localClassesTs);

      setIsAuthVerified(true);
      setIsAuthChecking(false);
      setCurrentScreen((prev) => (prev === 'login' ? 'home' : prev));

      void monitorFirestoreIntegrityOnBoot({
        baseClasses: INITIAL_CLASSES,
        localClassesUpdatedAtMs: localClassesTs,
        hasLocalStudents,
      }).then((report) => {
        if (!active) return;
        if (report.status === 'local_newer_preserved') {
          void pushClassesToServer(classesRef.current);
        }
      });
    };

    void restoreSavedTabSession();

    // Monitora revogação/desconexão da conta Firebase Auth em tempo real sem permitir auto-login passivo
    let unsubAuth: (() => void) | undefined;
    try {
      const auth = getAuth();
      unsubAuth = onAuthStateChanged(auth, (fbUser) => {
        if (isAuthVerifiedRef.current && (!fbUser || !fbUser.emailVerified)) {
          void clearServerAuthSessionCookie();
          clearUnauthenticatedSession('Sua sessão Google foi encerrada ou expirou. Faça login novamente.');
        }
      });
    } catch {
      // ignore Firebase Auth init edge cases
    }

    return () => {
      active = false;
      if (unsubAuth) unsubAuth();
    };
  }, []);

  // Sincronização contínua com Google Sheets (LISTA PILOTO 2027) + Google Drive
  useEffect(() => {
    if (!isAuthVerified) return;
    let active = true;

    let sheetPollId: number | null = null;
    let isSheetSyncInFlight = false;
    let lastSheetSyncStartedAtMs = 0;

    const runWorkspaceSync = async (force = false) => {
      if (!active) return;
      if (isSheetSyncInFlight) {
        if (Date.now() - lastSheetSyncStartedAtMs > 50_000) {
          console.warn(
            '[Watchdog] Sincronização anterior travada há mais de 50s. Destravando forçadamente para liberar nova execução.'
          );
          isSheetSyncInFlight = false;
        } else {
          if (import.meta.env?.DEV) {
            console.log(
              '[Google Workspace Sync] Ignorando chamada: sincronização anterior ainda em andamento.'
            );
          }
          return;
        }
      }
      if (!force && document.visibilityState !== 'visible') return;

      isSheetSyncInFlight = true;
      lastSheetSyncStartedAtMs = Date.now();
      if (active) setIsWorkspaceSyncing(true);
      try {
        const result = await runWorkspaceSyncWithTimeoutAndLogging(
          classesRef.current,
          {
            force,
            currentUsers: authorizedUsersRef.current,
          },
          force ? 'manual/imediato' : 'periódico'
        );
        if (!active) return;
        if (!result.ok) {
          setWorkspaceSyncError(
            result.error ||
              'Não foi possível carregar os dados do Google Sheets (LISTA PILOTO 2027).'
          );
        } else {
          setWorkspaceSyncError(null);
        }
        if (result.authorizedUsers && result.authorizedUsers.length > 0) {
          applyAuthorizedUsersIfChanged(result.authorizedUsers, true);
        }
        if (result.updatedClasses && result.updatedClasses.length > 0) {
          const localUpdatedAtMs = getLocalClassesUpdatedAtMs();
          const merged = mergeClassesWithConcurrencyControl(
            result.updatedClasses,
            classesRef.current,
            result.syncedAtMs,
            localUpdatedAtMs
          );
          applyRemoteClassesSafely(merged, true);
          setLocalClassesUpdatedAtMs(Math.max(localUpdatedAtMs, result.syncedAtMs));
        }
      } catch (err) {
        console.warn('Sincronização periódica Google Sheets / Drive:', err);
        if (active) {
          setWorkspaceSyncError(
            err instanceof Error ? err.message : 'Falha na sincronização com Google Sheets / Drive.'
          );
        }
      } finally {
        isSheetSyncInFlight = false;
        if (active) setIsWorkspaceSyncing(false);
      }
    };

    const getSyncFrequencyMs = (): number => {
      const freqMinutes = getGoogleSheetsSyncFrequency();
      return Math.max(5, Number(freqMinutes) || 60) * 60_000;
    };

    const startSheetPolling = () => {
      if (sheetPollId !== null) {
        window.clearInterval(sheetPollId);
        sheetPollId = null;
      }
      const intervalMs = getSyncFrequencyMs();
      sheetPollId = window.setInterval(() => {
        void runWorkspaceSync(false);
      }, intervalMs);
    };

    void runWorkspaceSync(true);
    startSheetPolling();
    const unsubDriveAuth = subscribeToDriveAuthChange((hasToken) => {
      if (!active || !hasToken) return;
      const hasPopulatedStudents = classesRef.current.some(
        (c) => Array.isArray(c.students) && c.students.length > 0
      );
      if (workspaceSyncErrorRef.current || !hasPopulatedStudents) {
        void runWorkspaceSync(true);
      }
    });

    const handleIntervalSettingChanged = () => {
      startSheetPolling();
    };

    const handleResumeSync = () => {
      if (document.visibilityState !== 'visible') return;
      const nowMs = Date.now();
      if (nowMs - lastFocusSyncAtRef.current < 15000) return;
      lastFocusSyncAtRef.current = nowMs;
      void runWorkspaceSync(false);
    };
    window.addEventListener('focus', handleResumeSync);
    window.addEventListener('online', handleResumeSync);
    window.addEventListener('emeb_sheets_sync_interval_changed', handleIntervalSettingChanged);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      active = false;
      if (sheetPollId !== null) window.clearInterval(sheetPollId);
      unsubDriveAuth();
      window.removeEventListener('focus', handleResumeSync);
      window.removeEventListener('online', handleResumeSync);
      window.removeEventListener('emeb_sheets_sync_interval_changed', handleIntervalSettingChanged);
      document.removeEventListener('visibilitychange', handleResumeSync);
    };
  }, [isAuthVerified, applyRemoteClassesSafely, applyAuthorizedUsersIfChanged]);

  // Recarregamento periódico automático (a cada 5 minutos) do arquivo JSON salvo na pasta do Google Drive
  useEffect(() => {
    if (!isAuthVerified) return;
    let active = true;
    let lastCheckedAtMs = 0;
    let inFlight = false;

    const runDriveJsonFolderCheck = async (options?: {
      force?: boolean;
      notifyUnchanged?: boolean;
      folderIdOrUrl?: string;
    }) => {
      if (!active || inFlight) return;
      if (!options?.force && document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!options?.force && now - lastCheckedAtMs < 120000) return;

      inFlight = true;
      lastCheckedAtMs = now;
      try {
        const result = await checkAndFetchLatestDriveJsonFile({
          folderIdOrUrl: options?.folderIdOrUrl,
          forceRefresh: options?.force,
        });

        if (!active) return;

        if (result.status === 'updated' && result.rawJson && result.file) {
          const merged = mergeDriveJsonPayloadWithCurrentClasses(
            result.rawJson,
            classesRef.current
          );
          if (merged.ok && merged.classes) {
            setClassesDataSource('API');
            setClasses(merged.classes);
            saveStoredClasses(merged.classes);
            saveLastDriveJsonSyncMeta({
              fileId: result.file.id,
              fileName: result.file.name,
              folderId: result.folderId || '',
              modifiedTime: result.file.modifiedTime,
              md5Checksum: result.file.md5Checksum,
              syncedAtISO: new Date().toISOString(),
              totalStudents: merged.totalStudents,
            });
            window.dispatchEvent(new CustomEvent('emeb-drive-json-synced', { detail: result.file }));
            toast.success('Lista de estudantes atualizada do Google Drive', {
              description: `${result.file.name} (${merged.totalStudents || 0} estudantes sincronizados preservando frequências).`,
            });
          }
        } else if (options?.notifyUnchanged) {
          if (result.status === 'unchanged') {
            toast.info('O arquivo JSON da pasta já está na versão mais recente.');
          } else if (result.status === 'no_file') {
            toast.warning('Nenhum arquivo .json encontrado na pasta configurada do Google Drive.');
          } else if (result.status === 'error') {
            toast.error('Falha ao ler JSON da pasta do Google Drive', {
              description: result.error,
            });
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void runDriveJsonFolderCheck({ force: false });
    }, 3500);

    const intervalId = window.setInterval(() => {
      void runDriveJsonFolderCheck({ force: false });
    }, DRIVE_JSON_AUTO_SYNC_INTERVAL_MS);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void runDriveJsonFolderCheck({ force: false });
      }
    };

    const handleManualTrigger = (event: Event) => {
      const detail = (event as CustomEvent)?.detail || {};
      void runDriveJsonFolderCheck({
        force: true,
        notifyUnchanged: Boolean(detail.notifyUnchanged),
        folderIdOrUrl: detail.folderIdOrUrl,
      });
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('emeb-trigger-drive-json-sync', handleManualTrigger);

    return () => {
      active = false;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('emeb-trigger-drive-json-sync', handleManualTrigger);
    };
  }, [isAuthVerified]);

  // Listen to localStorage changes from other browser tabs without ping-pong re-saves
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (
        e.key === 'emeb_candelario_authorized_users_2027_v4' ||
        e.key === 'emeb_candelario_authorized_users_2027_v3' ||
        e.key === 'emeb_candelario_authorized_users_2027_v2'
      ) {
        applyAuthorizedUsersIfChanged(getStoredAuthorizedUsers(), false);
      } else if (
        e.key === 'emeb_candelario_sed_classes_2027_v8' ||
        e.key === 'emeb_candelario_sed_classes_2027_v7' ||
        e.key === 'emeb_candelario_sed_classes_2027_v6' ||
        e.key === 'emeb_candelario_sed_classes_2027_v5' ||
        e.key === 'emeb_candelario_discovered_drive_photos_2027_v1'
      ) {
        const freshClasses = attachPhotosFromDiscoveredCache(getStoredClasses());
        if (haveClassesChanged(classesRef.current, freshClasses)) {
          setClassesDataSource('Cache IDB');
          skipNextClassesSaveRef.current = true;
          setClasses(freshClasses);
          const curSel = selectedClassRef.current;
          const found = freshClasses.find((c) => c.id === curSel.id);
          if (found && haveClassesChanged([curSel], [found])) {
            setSelectedClass(found);
          }
        }
      } else if (e.key === 'emeb_candelario_attendance_window_2027_v1') {
        const nextWin = getStoredAttendanceWindowConfig();
        const sig = JSON.stringify(nextWin);
        if (lastMetaSignatureRef.current.window !== sig) {
          lastMetaSignatureRef.current.window = sig;
          setAttendanceWindowConfig(nextWin);
        }
      } else if (e.key === 'emeb_candelario_school_notices_2027_v1') {
        const nextNotices = getStoredSchoolNotices();
        const sig = JSON.stringify(nextNotices);
        if (lastMetaSignatureRef.current.notices !== sig) {
          lastMetaSignatureRef.current.notices = sig;
          setSchoolNotices(nextNotices);
        }
      } else if (e.key === 'emeb_candelario_access_session_logs_2027_v1') {
        setAccessSessionLogs(getStoredAccessSessionLogs());
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [applyAuthorizedUsersIfChanged]);

  // Debounced persist classes to local database only when triggered by authenticated local mutations
  const hasMountedClassesSaveRef = useRef(false);
  useEffect(() => {
    if (!hasMountedClassesSaveRef.current) {
      hasMountedClassesSaveRef.current = true;
      return;
    }
    if (!isAuthVerified) return;
    if (skipNextClassesSaveRef.current) {
      skipNextClassesSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      saveStoredClasses(classes);
    }, 90);
    return () => window.clearTimeout(timer);
  }, [classes, isAuthVerified]);

  // Modal states
  const [isStudentListModalOpen, setIsStudentListModalOpen] = useState(false);
  const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);
  const [isAdminPdfsModalOpen, setIsAdminPdfsModalOpen] = useState(false);
  const [photoModalStudent, setPhotoModalStudent] = useState<Student | null>(null);
  const [pdfModalData, setPdfModalData] = useState<{
    student: Student;
    className: string;
  } | null>(null);
  const [gridModalData, setGridModalData] = useState<{
    student: Student;
    classId: string;
    className: string;
    diasLetivosMes: number;
  } | null>(null);

  // Permission helper (respects role AND the attendance launch window: last school day + 2 first school days of next month, or exceptional override)
  const windowStatus = evaluateAttendanceLaunchWindow(attendanceWindowConfig);

  // Memoization seletiva por assinatura estrutural (evita recálculo de permissões a cada clique em faltas)
  const classesStructureKey = useMemo(
    () => classes.map((c) => `${c.id}:${c.name}`).join('|'),
    [classes]
  );

  const prevAllowedIdsRef = useRef<string[]>([]);
  const allowedUsuarioClassIds = useMemo(() => {
    if (userRole !== 'usuario') {
      if (prevAllowedIdsRef.current.length === 0) return prevAllowedIdsRef.current;
      prevAllowedIdsRef.current = [];
      return prevAllowedIdsRef.current;
    }

    const validCandidate =
      (assignedClassId && assignedClassId.toLowerCase() !== 'all' ? assignedClassId : null) ||
      (assignedClassIds.find((id) => id && id.toLowerCase() !== 'all') ?? null);

    let nextIds: string[];
    const currentList = classesRef.current;
    if (validCandidate) {
      const matched = currentList.find(
        (c) =>
          c.id.toLowerCase() === validCandidate.toLowerCase() ||
          c.name.toLowerCase() === validCandidate.toLowerCase()
      );
      nextIds = matched ? [matched.id] : [validCandidate];
    } else {
      nextIds = currentList.length > 0 ? [currentList[0].id] : ['g04a'];
    }

    if (
      prevAllowedIdsRef.current.length === nextIds.length &&
      prevAllowedIdsRef.current.every((id, idx) => id === nextIds[idx])
    ) {
      return prevAllowedIdsRef.current;
    }
    prevAllowedIdsRef.current = nextIds;
    return nextIds;
  }, [userRole, assignedClassId, assignedClassIds, classesStructureKey]);

  const targetUsuarioClass = useMemo(() => {
    if (userRole !== 'usuario') return null;
    const targetId = allowedUsuarioClassIds[0];
    return classes.find((c) => c.id === targetId) || classes[0] || null;
  }, [userRole, allowedUsuarioClassIds, classes]);

  const visibleClasses = useMemo(() => {
    if (userRole === 'admin' || userRole === 'peb2') {
      return classes;
    }
    return targetUsuarioClass ? [targetUsuarioClass] : [];
  }, [userRole, classes, targetUsuarioClass]);

  const totalLoadedStudentsCount = useMemo(
    () => classes.reduce((acc, c) => acc + (c.students?.length || 0), 0),
    [classes]
  );

  const canEditClass = (classId: string): boolean => {
    if (!windowStatus.isAllowedToLaunch) return false;
    if (userRole === 'admin') return true;
    if (userRole === 'usuario') return allowedUsuarioClassIds.includes(classId);
    return false; // 'peb2' is strictly view-only
  };

  // Keep selectedClass restricted to their own class when userRole is 'usuario' (PEB 1)
  useEffect(() => {
    if (userRole === 'usuario' && targetUsuarioClass) {
      if (selectedClassRef.current.id !== targetUsuarioClass.id) {
        setSelectedClass(targetUsuarioClass);
      }
    }
  }, [userRole, targetUsuarioClass]);

  // Screen navigation handlers
  const handleSelectClassForDetails = (cls: ClassGroup) => {
    if (userRole === 'usuario' && !allowedUsuarioClassIds.includes(cls.id)) return;
    setSelectedClass(cls);
    setDetalhesInitialStatusFilter('all');
    navigateToScreen('detalhes');
  };

  const handleQuickAttendance = useCallback(() => {
    if (userRole === 'peb2') return;
    const candidateClass =
      userRole === 'usuario'
        ? targetUsuarioClass || selectedClass
        : selectedClass || classes[0];
    if (candidateClass && candidateClass.id !== selectedClass?.id) {
      setSelectedClass(candidateClass);
    }
    if (currentScreen !== 'frequencia_mensal') {
      navigateToScreen('frequencia_mensal');
    }
  }, [userRole, targetUsuarioClass, selectedClass, classes, currentScreen]);

  const triggerDebouncedSheetWrite = (
    updatedClass: ClassGroup,
    nextClasses: ClassGroup[],
    category: Exclude<SyncQueueTaskCategory, 'users_access' | 'gender_dictionary'> = 'attendance',
    studentId?: string,
    description?: string
  ) => {
    setInstantSheetSyncStatus('syncing');
    SyncQueueManager.enqueueClassWrite({
      category,
      updatedClass,
      allClasses: nextClasses,
      studentId,
      description,
    });
  };

  const handleSaveMonthlyAttendance = (updatedClass: ClassGroup) => {
    if (!canEditClass(updatedClass.id)) return;
    const nowMs = Date.now();
    const stampedClass: ClassGroup = {
      ...updatedClass,
      updatedAtMs: nowMs,
    };
    setClasses((prev) => {
      const next = prev.map((c) => (c.id === stampedClass.id ? stampedClass : c));
      skipNextClassesSaveRef.current = true;
      saveStoredClasses(next, 'local_with_timestamp');
      // Agrupamento (coalescing 500ms) por turma via SyncQueueManager
      triggerDebouncedSheetWrite(
        stampedClass,
        next,
        'attendance',
        undefined,
        `Faltas do Mês — ${stampedClass.name}`
      );
      return next;
    });
    setSelectedClass(stampedClass);
  };

  const canManageClassRecords = (classId: string): boolean => {
    if (userRole === 'admin') return true;
    if (userRole === 'usuario') return allowedUsuarioClassIds.includes(classId);
    return false;
  };

  const handleSaveSingleStudent = (classId: string, updatedStudent: Student) => {
    if (!canManageClassRecords(classId)) return;
    const nowMs = Date.now();

    // Normalização semântica canônica: garante sincronia entre campos legados e campos oficiais SED
    const canonicalName = (updatedStudent.estudante || updatedStudent.name || '').trim();
    const canonicalGuardian = (
      updatedStudent.filiacao1 ||
      updatedStudent.guardianName ||
      ''
    ).trim();
    const canonicalPhones = (
      updatedStudent.telefones ||
      updatedStudent.guardianPhone ||
      ''
    ).trim();
    const canonicalStudent: Student = {
      ...updatedStudent,
      updatedAtMs: nowMs,
      name: canonicalName || updatedStudent.name,
      estudante: canonicalName || updatedStudent.estudante,
      filiacao1: canonicalGuardian || updatedStudent.filiacao1,
      guardianName: canonicalGuardian || updatedStudent.guardianName,
      telefones: canonicalPhones || updatedStudent.telefones,
      guardianPhone: canonicalPhones || updatedStudent.guardianPhone,
      numeroChamada: updatedStudent.numeroChamada || updatedStudent.number,
    };

    setClasses((prevClasses) => {
      let targetUpdatedClass: ClassGroup | null = null;
      const next = prevClasses.map((cls) => {
        if (cls.id !== classId) return cls;
        const updatedStudents = cls.students.map((s) =>
          s.id === canonicalStudent.id ? canonicalStudent : s
        );
        const tempCls = { ...cls, students: updatedStudents, updatedAtMs: nowMs };
        const metrics = getClassAttendanceMetrics(tempCls, OFFICIAL_OCTOBER_DAYS);
        const finalCls: ClassGroup = {
          ...tempCls,
          updatedAtMs: nowMs,
          presenceRate: metrics.presenceRate,
          monthlyAbsences: metrics.totalFaltasTurma,
        };
        targetUpdatedClass = finalCls;
        if (selectedClass.id === classId) {
          setSelectedClass(finalCls);
        }
        return finalCls;
      });
      skipNextClassesSaveRef.current = true;
      saveStoredClasses(next, 'local_with_timestamp');
      if (targetUpdatedClass) {
        triggerDebouncedSheetWrite(
          targetUpdatedClass,
          next,
          'student_data',
          canonicalStudent.id,
          `Dados / Busca Ativa — ${canonicalStudent.name}`
        );
      }
      return next;
    });

    setGridModalData((prev) =>
      prev ? { ...prev, student: canonicalStudent } : null
    );
  };

  const handleSaveNotes = (notes: string) => {
    if (!canEditClass(selectedClass.id)) return;
    const updated = { ...selectedClass, pedagogicalNotes: notes, updatedAtMs: Date.now() };
    setClasses((prev) => {
      const next = prev.map((c) => (c.id === updated.id ? updated : c));
      saveStoredClasses(next);
      return next;
    });
    setSelectedClass(updated);
  };

  const handleSaveStudentPhoto = (
    studentId: string,
    newPhotoUrl: string,
    driveLink?: string,
    driveFileId?: string,
    isManualLink = true
  ) => {
    const nowMs = Date.now();
    setClasses((prevClasses) => {
      let updatedTargetClass: ClassGroup | null = null;
      let updatedTargetStudent: Student | null = null;
      const next = prevClasses.map((cls) => {
        const hasStudent = cls.students.some((s) => s.id === studentId);
        if (!hasStudent) return cls;
        const updatedStudents = cls.students.map((s) => {
          if (s.id !== studentId) return s;
          const updatedStu: Student = {
            ...s,
            updatedAtMs: nowMs,
            photo: newPhotoUrl,
            photoDriveId: driveFileId !== undefined ? driveFileId : s.photoDriveId,
            photoDriveUrl: driveLink !== undefined ? driveLink : s.photoDriveUrl,
            photoManualLink: isManualLink,
          };
          updatedTargetStudent = updatedStu;
          return updatedStu;
        });
        const updatedCls: ClassGroup = {
          ...cls,
          updatedAtMs: nowMs,
          students: updatedStudents,
        };
        updatedTargetClass = updatedCls;
        return updatedCls;
      });
      skipNextClassesSaveRef.current = true;
      saveStoredClasses(next, 'local_with_timestamp');
      if (updatedTargetStudent) {
        const stu: Student = updatedTargetStudent;
        void persistSingleStudentPhotoToIndexedDb({
          studentId,
          ra: stu.ra,
          name: stu.estudante || stu.name || studentId,
          photoUrl: newPhotoUrl,
          photoDriveUrl: driveLink !== undefined ? driveLink : stu.photoDriveUrl,
          driveFileId: driveFileId !== undefined ? driveFileId : stu.photoDriveId,
          isManualLink,
          updatedAtMs: nowMs,
        });
      }
      if (updatedTargetClass) {
        triggerDebouncedSheetWrite(
          updatedTargetClass,
          next,
          'photo',
          studentId,
          `Foto do Aluno (${studentId})`
        );
      }
      return next;
    });

    setSelectedClass((prev) => ({
      ...prev,
      updatedAtMs: nowMs,
      students: prev.students.map((s) =>
        s.id === studentId
          ? {
              ...s,
              updatedAtMs: nowMs,
              photo: newPhotoUrl,
              photoDriveId: driveFileId !== undefined ? driveFileId : s.photoDriveId,
              photoDriveUrl: driveLink !== undefined ? driveLink : s.photoDriveUrl,
              photoManualLink: isManualLink,
            }
          : s
      ),
    }));
  };

  const handleBack = () => {
    setNavDirection(-1);
    if (richHistory.length > 0) {
      const prevEntry = richHistory[richHistory.length - 1];
      setRichHistory((prev) => prev.slice(0, -1));
      const safePrevScreen = normalizeScreenForRole(prevEntry.screen, {
        isStrictAdmin,
        userRole,
      });
      if (prevEntry.classId) {
        const matched = visibleClasses.find((c) => c.id === prevEntry.classId);
        if (matched) setSelectedClass(matched);
      }
      if (prevEntry.detalhesFilter) {
        setDetalhesInitialStatusFilter(prevEntry.detalhesFilter);
      }
      setCurrentScreen(safePrevScreen);
      const restoreY = prevEntry.scrollY || 0;
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: restoreY, behavior: 'auto' });
        });
      });
      return;
    }
    if (currentScreen === 'frequencia_mensal') {
      setCurrentScreen(userRole === 'usuario' ? 'detalhes' : 'turmas');
    } else if (currentScreen === 'detalhes') {
      setCurrentScreen(userRole === 'usuario' ? 'home' : 'turmas');
    } else {
      setCurrentScreen('home');
    }
    window.scrollTo(0, 0);
  };

  // Sincronização de Hash Deep Link offline-safe & título LGPD-safe (sem PII na URL ou aba)
  useEffect(() => {
    if (!isAuthVerified || currentScreen === 'login') return;
    const needsClassInHash =
      currentScreen === 'detalhes' ||
      currentScreen === 'frequencia_mensal' ||
      currentScreen === 'faltas_consecutivas';
    const nextHash = screenToHash(
      currentScreen,
      needsClassInHash ? selectedClass?.id : undefined
    );
    if (typeof window !== 'undefined' && window.location.hash !== nextHash) {
      try {
        window.history.replaceState(null, '', nextHash);
      } catch {
        window.location.hash = nextHash;
      }
    }
    if (typeof document !== 'undefined') {
      document.title = getScreenMetaTitle(currentScreen, selectedClass);
    }
  }, [isAuthVerified, currentScreen, selectedClass]);

  useEffect(() => {
    if (!isAuthVerified) return;
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (!parsed.screen) return;
      const safeScreen = normalizeScreenForRole(parsed.screen, {
        isStrictAdmin,
        userRole,
      });
      if (parsed.classId) {
        const found = classesRef.current.find((c) => c.id === parsed.classId);
        if (
          found &&
          (userRole !== 'usuario' || allowedUsuarioClassIds.includes(found.id))
        ) {
          setSelectedClass(found);
        }
      }
      if (safeScreen !== currentScreenRef.current) {
        setNavDirection(1);
        setCurrentScreen(safeScreen);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [isAuthVerified, isStrictAdmin, userRole, allowedUsuarioClassIds]);

  const handleLoginSuccess = (authUser: AuthorizedUser) => {
    const latestRaw =
      authorizedUsers.find(
        (u) => u.email.trim().toLowerCase() === authUser.email.trim().toLowerCase()
      ) || authUser;

    const safeRole: UserRole = isOfficialSchoolAdminEmail(latestRaw.email)
      ? 'admin'
      : latestRaw.role === 'admin'
      ? 'usuario'
      : latestRaw.role;

    const latestFromList: AuthorizedUser = {
      ...latestRaw,
      role: safeRole,
      ...(isOfficialSchoolAdminEmail(latestRaw.email)
        ? { name: 'Equipe Administrativa', teacherRoleType: 'admin' as const }
        : {}),
    };

    const now = new Date();
    const nowFormatted = now.toLocaleString('pt-BR');
    const nowISO = now.toISOString();
    const sessionId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    activeSessionIdRef.current = sessionId;

    const newLog: UserAccessSessionLog = {
      id: sessionId,
      email: latestFromList.email,
      name: latestFromList.name,
      role: latestFromList.role,
      assignedClassName: latestFromList.assignedClassName,
      loginTimeISO: nowISO,
      lastHeartbeatISO: nowISO,
      durationSeconds: 1,
      lastScreen: 'Minha turma',
      isOnlineNow: true,
    };

    const nextLogs = [newLog, ...getStoredAccessSessionLogs()].slice(0, 500);
    setAccessSessionLogs(nextLogs);
    saveStoredAccessSessionLogs(nextLogs);

    const nextUsers = authorizedUsers.map((u) => {
      if (u.email.trim().toLowerCase() !== latestFromList.email.trim().toLowerCase()) {
        return u;
      }
      return {
        ...u,
        totalAccessCount: (u.totalAccessCount || 0) + 1,
        totalDurationSeconds: (u.totalDurationSeconds || 0) + 1,
        lastLoginAt: nowFormatted,
        lastActiveAt: nowFormatted,
        lastSessionDurationSeconds: 1,
        lastScreenVisited: 'Minha turma',
      };
    });
    setAuthorizedUsers(nextUsers);
    saveStoredAuthorizedUsers(nextUsers);
    void pushSessionLogsToServer(nextLogs, nextUsers);

    setAuthLoginError(null);
    setIsAuthVerified(true);
    setIsAuthChecking(false);
    setSimulatedTeacherEmail(null);
    setCurrentUserEmail(latestFromList.email);
    setCurrentUserName(latestFromList.name);
    setUserRole(latestFromList.role);

    let nextIds: string[] = [];
    let primaryId = selectedClass?.id || classes[0]?.id || 'g04a';

    if (latestFromList.role === 'usuario') {
      nextIds =
        latestFromList.assignedClassIds && latestFromList.assignedClassIds.length > 0
          ? latestFromList.assignedClassIds.filter((id) => id !== 'all')
          : latestFromList.assignedClassId && latestFromList.assignedClassId !== 'all'
          ? [latestFromList.assignedClassId]
          : [classes[0]?.id || 'g04a'];
      primaryId = nextIds[0] || classes[0]?.id || 'g04a';
      setAssignedClassIds(nextIds);
      setAssignedClassId(primaryId);
      const targetClass = classes.find((c) => c.id === primaryId) || classes[0];
      if (targetClass) setSelectedClass(targetClass);
    } else {
      setAssignedClassIds(['all']);
      setAssignedClassId('all');
    }

    try {
      const sessionPayload: PersistedAuthSession = {
        email: latestFromList.email,
        name: latestFromList.name,
        role: latestFromList.role,
        assignedClassId: latestFromList.role === 'usuario' ? primaryId : 'all',
        assignedClassIds: latestFromList.role === 'usuario' ? nextIds : ['all'],
        selectedClassId: primaryId,
        screen: 'home',
        sessionId,
        simulatedTeacherEmail: null,
      };
      sessionStorage.setItem(ACTIVE_AUTH_SESSION_STORAGE_KEY, JSON.stringify(sessionPayload));
    } catch {
      // ignore storage write error
    }

    setCurrentScreen('home');
    window.scrollTo(0, 0);
  };

  // Real-time session duration tracker (sem reiniciar ao trocar de tela e sem setState aninhado)
  useEffect(() => {
    if (!isAuthVerified || currentScreenRef.current === 'login' || !currentUserEmail) return;

    const trackedEmail = (simulatedTeacherEmail || currentUserEmail).trim().toLowerCase();

    const screenLabelMap: Record<ScreenType, string> = {
      login: 'Login',
      home: 'Início & Visão Geral',
      turmas: 'Minha turma',
      detalhes: 'Minha turma (Alunos)',
      frequencia_mensal: 'Informar Faltas do Mês',
      faltas_consecutivas: 'Faltas Consecutivas',
      bolsa_familia: 'Bolsa Família',
      dias_letivos: 'Calendário Escolar & Prazos',
      usuarios_acesso: 'Acessos, Docentes & LGPD',
      diagnostico_bd: 'Sistema, Planilhas & Nuvem',
      importar_deficiencias_htm: 'Importações em Lote & Acervo',
    };

    const currentLog = accessSessionLogsRef.current.find(
      (l) => l.id === activeSessionIdRef.current
    );

    if (
      !activeSessionIdRef.current ||
      !currentLog ||
      currentLog.email.trim().toLowerCase() !== trackedEmail
    ) {
      const now = new Date();
      const nowISO = now.toISOString();
      const nowFormatted = now.toLocaleString('pt-BR');
      const newSessId = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      activeSessionIdRef.current = newSessId;

      const currentScreenLabel = screenLabelMap[currentScreenRef.current] || '1. Turmas';
      const matchedUser = authorizedUsersRef.current.find(
        (u) => u.email.trim().toLowerCase() === trackedEmail
      );

      const newLog: UserAccessSessionLog = {
        id: newSessId,
        email: matchedUser?.email || trackedEmail,
        name: matchedUser?.name || currentUserName,
        role: matchedUser?.role || userRoleRef.current,
        assignedClassName:
          matchedUser?.assignedClassName ||
          (userRoleRef.current === 'admin'
            ? 'Todas as 40 Turmas (Acesso Pleno)'
            : selectedClassRef.current?.name || 'Turma'),
        loginTimeISO: nowISO,
        lastHeartbeatISO: nowISO,
        durationSeconds: 1,
        lastScreen: currentScreenLabel,
        isOnlineNow: true,
      };

      const nextLogs = [newLog, ...getStoredAccessSessionLogs()].slice(0, 500);
      setAccessSessionLogs(nextLogs);
      saveStoredAccessSessionLogs(nextLogs);

      const nextUsers = authorizedUsersRef.current.map((u) => {
        if (u.email.trim().toLowerCase() !== trackedEmail) {
          return u;
        }
        return {
          ...u,
          totalAccessCount: Math.max(1, (u.totalAccessCount || 0) + 1),
          totalDurationSeconds: (u.totalDurationSeconds || 0) + 1,
          lastSessionDurationSeconds: 1,
          lastLoginAt: u.lastLoginAt || nowFormatted,
          lastActiveAt: nowFormatted,
          lastScreenVisited: currentScreenLabel,
        };
      });
      setAuthorizedUsers(nextUsers);
      saveStoredAuthorizedUsers(nextUsers);
      pushSessionLogsToServer(nextLogs, nextUsers);
    }

    let tickCounter = 0;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      const sessId = activeSessionIdRef.current;
      if (!sessId) return;
      tickCounter++;

      const now = new Date();
      const nowISO = now.toISOString();
      const nowFormatted = now.toLocaleString('pt-BR');
      const currentScreenLabel = screenLabelMap[currentScreenRef.current] || '1. Turmas';

      const prevLogs = accessSessionLogsRef.current;
      const targetLog = prevLogs.find((l) => l.id === sessId);
      if (!targetLog) return;

      const elapsedSecs = Math.max(
        1,
        Math.round((now.getTime() - new Date(targetLog.loginTimeISO).getTime()) / 1000)
      );
      const deltaSecs = Math.max(0, elapsedSecs - (targetLog.durationSeconds || 0));

      const updatedLogs = prevLogs.map((l) =>
        l.id === sessId
          ? {
              ...l,
              lastHeartbeatISO: nowISO,
              durationSeconds: elapsedSecs,
              lastScreen: currentScreenLabel,
              isOnlineNow: true,
            }
          : l
      );
      setAccessSessionLogs(updatedLogs);
      saveStoredAccessSessionLogs(updatedLogs);

      if (deltaSecs > 0) {
        const updatedUsers = authorizedUsersRef.current.map((u) => {
          if (u.email.trim().toLowerCase() !== targetLog.email.trim().toLowerCase()) {
            return u;
          }
          return {
            ...u,
            totalAccessCount: Math.max(1, u.totalAccessCount || 1),
            totalDurationSeconds: (u.totalDurationSeconds || 0) + deltaSecs,
            lastSessionDurationSeconds: elapsedSecs,
            lastLoginAt: u.lastLoginAt || nowFormatted,
            lastActiveAt: nowFormatted,
            lastScreenVisited: currentScreenLabel,
          };
        });
        saveStoredAuthorizedUsers(updatedUsers);
        // Atualiza React state apenas quando necessário (ou a cada 3 min) para evitar re-renders a cada 15s
        if (tickCounter === 1 || tickCounter % 12 === 0) {
          setAuthorizedUsers(updatedUsers);
        }
        if (tickCounter === 1 || tickCounter % 180 === 0) {
          void pushSessionLogsToServer(updatedLogs, updatedUsers);
        }
      }

      if (SyncQueueManager.hasDueTasks()) {
        void SyncQueueManager.processQueue();
      }
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [isAuthVerified, currentUserEmail, simulatedTeacherEmail, currentUserName]);

  const lastActivityAtMsRef = useRef<number>(Date.now());

  const handleLogout = async (reasonOrEvent?: unknown) => {
    const logoutReason = typeof reasonOrEvent === 'string' ? reasonOrEvent : null;
    try {
      sessionStorage.removeItem(ACTIVE_AUTH_SESSION_STORAGE_KEY);
      localStorage.removeItem(LEGACY_AUTH_SESSION_STORAGE_KEY);
      localStorage.removeItem('emeb_candelario_last_remembered_email_2027');
    } catch {
      // ignore
    }
    const sessId = activeSessionIdRef.current;
    if (sessId) {
      const now = new Date();
      const nowISO = now.toISOString();
      const nowFormatted = now.toLocaleString('pt-BR');

      const nextLogs = accessSessionLogs.map((l) => {
        if (l.id !== sessId) return l;
        const finalSecs = Math.max(
          l.durationSeconds,
          Math.round((now.getTime() - new Date(l.loginTimeISO).getTime()) / 1000)
        );
        return {
          ...l,
          lastHeartbeatISO: nowISO,
          logoutTimeISO: nowISO,
          durationSeconds: finalSecs,
          isOnlineNow: false,
        };
      });
      setAccessSessionLogs(nextLogs);
      saveStoredAccessSessionLogs(nextLogs);

      const nextUsers = authorizedUsers.map((u) =>
        u.email.trim().toLowerCase() === currentUserEmail.trim().toLowerCase()
          ? { ...u, lastActiveAt: nowFormatted }
          : u
      );
      setAuthorizedUsers(nextUsers);
      saveStoredAuthorizedUsers(nextUsers);
      void pushSessionLogsToServer(nextLogs, nextUsers);
      if (SyncQueueManager.hasPendingTasks()) {
        void SyncQueueManager.flushNow();
      }
      activeSessionIdRef.current = null;
    }

    await clearServerAuthSessionCookie();
    try {
      await logoutGoogle();
    } catch {
      // ignore sign-out error
    }
    const preserveQueueOnLogout = SyncQueueManager.hasPendingTasks();
    clearSensitiveStudentPiiCacheOnLogout(preserveQueueOnLogout);
    setSchoolNotices([]);
    setAccessSessionLogs([]);
    setIsAuthVerified(false);
    setSimulatedTeacherEmail(null);
    setCurrentUserEmail('');
    setCurrentUserName('');
    setUserRole('usuario');
    if (logoutReason) {
      setAuthLoginError(logoutReason);
    }
    setCurrentScreen('login');
    window.scrollTo(0, 0);
  };

  const handleForceSyncNow = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
    reloading?: boolean;
  }> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast.warning('Sem conexão com a internet', {
        description:
          'As alterações locais permanecem protegidas na fila e serão sincronizadas ao reconectar.',
      });
      return { ok: false, message: 'Offline' };
    }

    setIsWorkspaceSyncing(true);
    try {
      // 0. Se a autorização do Google expirou (ex.: após novo deploy/reabertura), renova agora, no toque do usuário.
      if (!getDriveAuthState().hasValidToken) {
        const renewed = await requestInteractiveWorkspaceToken();
        if (!renewed) {
          const msg = 'Autorize o Google para enviar os dados. Seus dados estão salvos neste dispositivo; toque em Sincronizar novamente e permita o acesso à conta Google.';
          toast.warning('Autorize o Google para enviar os dados', {
            description:
              'Seus dados estão salvos neste dispositivo. Toque em Sincronizar novamente e permita o acesso à conta Google.',
          });
          return { ok: false, message: msg };
        }
      }
      // 1. Tenta processar filas locais pendentes, mas NUNCA bloqueia a leitura da planilha oficial em dispositivos limpos
      const queueFlushed = await SyncQueueManager.flushNow();
      const offlineQueueFlushed = await flushPendingOfflineQueue();

      // 2. Limpa o cache do Service Worker e verifica atualização de versão no servidor
      const swResult = await clearServiceWorkerCachesAndUpdate();

      // 3. Obtém o estado mais recente diretamente do Google Sheets (LISTA PILOTO 2027)
      const workspaceRes = await runWorkspaceSyncWithTimeoutAndLogging(
        classesRef.current,
        {
          force: true,
          currentUsers: authorizedUsersRef.current,
        },
        'botão Sincronizar Agora'
      );
      if (!workspaceRes.ok) {
        const errMsg =
          workspaceRes.error ||
          'Não foi possível confirmar a atualização da planilha LISTA PILOTO 2027 e pastas no Drive.';
        setWorkspaceSyncError(errMsg);
        toast.warning('Sincronização com Google Sheets pendente', {
          description: errMsg,
        });
        return { ok: false, message: workspaceRes.error || 'Falha na atualização Google Sheets' };
      }
      setWorkspaceSyncError(null);
      if (workspaceRes.authorizedUsers && workspaceRes.authorizedUsers.length > 0) {
        applyAuthorizedUsersIfChanged(workspaceRes.authorizedUsers, true);
      }
      if (workspaceRes.updatedClasses && workspaceRes.updatedClasses.length > 0) {
        const merged = mergeClassesWithConcurrencyControl(
          workspaceRes.updatedClasses,
          classesRef.current,
          workspaceRes.syncedAtMs,
          getLocalClassesUpdatedAtMs()
        );
        applyRemoteClassesSafely(merged, true);
        setLocalClassesUpdatedAtMs(Math.max(getLocalClassesUpdatedAtMs(), workspaceRes.syncedAtMs));
      }

      if (swResult.updateActivated) {
        toast.success('Nova versão detectada!', {
          description: 'Atualizando aplicativo com os dados mais recentes do servidor...',
        });
        return { ok: true, message: 'Atualizando versão', reloading: true };
      }

      if (!queueFlushed || !offlineQueueFlushed || SyncQueueManager.hasPendingTasks()) {
        toast.warning('Dados baixados! Envio pendente', {
          description:
            'A leitura da planilha foi concluída, mas há alterações locais aguardando reconexão ou autorização OAuth.',
        });
        return { ok: false, message: 'Parcial' };
      }

      toast.success('Sincronização concluída!', {
        description:
          'Dados oficiais carregados e atualizados diretamente da planilha LISTA PILOTO 2027.',
      });
      return { ok: true, message: 'Sincronizado' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao sincronizar com o servidor.';
      setWorkspaceSyncError(msg);
      toast.error('Falha ao sincronizar agora', { description: msg });
      return { ok: false, message: msg };
    } finally {
      setIsWorkspaceSyncing(false);
    }
  }, [applyAuthorizedUsersIfChanged, applyRemoteClassesSafely]);

  const handleResetAndSyncFromBase = useCallback(async (): Promise<ResetAndSyncFromBaseResult> => {
    setIsWorkspaceSyncing(true);
    try {
      const res = await resetLocalDataAndSyncFromBaseSources(currentUserEmailRef.current);
      if (res.ok) {
        setWorkspaceSyncError(null);
        setSchoolNotices([]);
        setAccessSessionLogs([]);
        lastMetaSignatureRef.current.users = undefined;
        if (res.authorizedUsers && res.authorizedUsers.length > 0) {
          applyAuthorizedUsersIfChanged(res.authorizedUsers, true);
        }
        setClassesDataSource('API');
        skipNextClassesSaveRef.current = true;
        setClasses(res.classes);
        const currentSel = selectedClassRef.current;
        const matchedSelected = res.classes.find((c) => c.id === currentSel.id) || res.classes[0];
        if (matchedSelected) {
          setSelectedClass(matchedSelected);
        }
        toast.success('Dados resetados e sincronizados do zero!', {
          description: `${res.classes.length} turmas, ${res.totalStudents} estudante(s), ${res.matchedPhotosCount} foto(s) e ${res.matchedPdfsCount} ficha(s) PDF carregados de ${res.sheetTitle || 'Sheets + Drive'}.`,
        });
      } else {
        if (res.syncedAtMs !== 0 || res.classes.every((c) => (c.students?.length || 0) === 0)) {
          // Caso o reset local tenha ocorrido e a conexão falhou em seguida, reflete o estado limpo localmente
          skipNextClassesSaveRef.current = true;
          setClasses(res.classes);
          if (res.classes[0]) {
            setSelectedClass(res.classes[0]);
          }
        }
        if (res.error) {
          setWorkspaceSyncError(res.error);
          toast.error('Não foi possível ressincronizar do zero', {
            description: res.error,
          });
        }
      }
      return res;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Erro inesperado ao resetar e sincronizar do zero.';
      setWorkspaceSyncError(msg);
      toast.error('Falha no reset completo', { description: msg });
      return {
        ok: false,
        classes: classesRef.current,
        rowsRead: 0,
        totalStudents: classesRef.current.reduce((acc, c) => acc + c.students.length, 0),
        matchedPhotosCount: 0,
        matchedPdfsCount: 0,
        sheetTitle: '',
        syncedAtMs: 0,
        error: msg,
      };
    } finally {
      setIsWorkspaceSyncing(false);
    }
  }, [applyAuthorizedUsersIfChanged]);

  // Encerramento automático por inatividade (60 minutos) para máxima segurança em terminais escolares compartilhados
  useEffect(() => {
    if (!isAuthVerified) return;
    lastActivityAtMsRef.current = Date.now();
    const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000;
    let lastRecordedEventMs = 0;

    const handleActivity = () => {
      const now = Date.now();
      if (now - lastRecordedEventMs >= 10000) {
        lastRecordedEventMs = now;
        lastActivityAtMsRef.current = now;
      }
    };

    const events = ['pointerdown', 'keydown', 'mousemove', 'touchstart', 'scroll'] as const;
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));

    const timerId = window.setInterval(() => {
      if (Date.now() - lastActivityAtMsRef.current >= INACTIVITY_TIMEOUT_MS) {
        addSecurityAuditLog({
          userEmail: currentUserEmail || 'sessao@educacao.jundiai.sp.gov.br',
          userName: currentUserName || 'Usuário',
          userRole: userRoleRef.current,
          eventType: 'SESSION_TIMEOUT_REVOKED',
          actionTitle: 'Sessão encerrada por inatividade (60 min)',
          details: 'Desconexão preventiva automática por ausência de interação no terminal.',
          severity: 'info',
        });
        void handleLogout('Sua sessão foi encerrada automaticamente após 60 minutos de inatividade por segurança.');
      }
    }, 30000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
      window.clearInterval(timerId);
    };
  }, [isAuthVerified, currentUserEmail, currentUserName]);

  // Ativa automaticamente as autorizações de notificações/FCM após autenticação
  useEffect(() => {
    if (!isAuthVerified || !currentUserEmail) return;
    return setupCompulsoryFcmAutoActivation({
      userEmail: currentUserEmail,
      userName: currentUserName || currentUserEmail,
      userRole,
      teacherRoleType: activeTeacherRoleType,
      assignedClassIds: userRole === 'usuario' ? allowedUsuarioClassIds : ['all'],
    });
  }, [
    isAuthVerified,
    currentUserEmail,
    currentUserName,
    userRole,
    activeTeacherRoleType,
    allowedUsuarioClassIds,
  ]);

  const navConfig = useMemo(
    () =>
      getNavigationConfigForRole({
        userRole,
        teacherRoleType: activeTeacherRoleType,
        isStrictAdmin,
        assignedClassCount: visibleClasses.length,
      }),
    [userRole, activeTeacherRoleType, isStrictAdmin, visibleClasses.length]
  );

  const breadcrumbs = useMemo(
    () =>
      getBreadcrumbsForScreen({
        currentScreen,
        userRole,
        selectedClass,
      }),
    [currentScreen, userRole, selectedClass]
  );

  if (isAuthChecking) {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        className="min-h-[100dvh] w-full bg-transparent flex flex-col items-center justify-center p-6 text-[var(--text-primary)] font-sans"
      >
        <div className="glass-surface rounded-3xl px-8 py-7 flex flex-col items-center gap-3.5">
          <Loader2 className="w-9 h-9 text-[var(--action-primary)] animate-spin" aria-hidden="true" />
          <p className="text-sm font-medium tracking-tight text-[var(--text-muted)]">
            Verificando sessão institucional...
          </p>
        </div>
      </SafeAreaView>
    );
  }

  if (!isAuthVerified || currentScreen === 'login') {
    return (
      <SafeAreaView
        edges={['top', 'bottom']}
        className="min-h-screen w-full overflow-x-clip bg-transparent font-sans"
      >
        <LoginScreen
          authorizedUsers={authorizedUsers}
          schoolNotices={schoolNotices}
          externalError={authLoginError}
          onLoginSuccess={handleLoginSuccess}
        />
        <Toaster
          position="top-right"
          richColors
          closeButton
          gap={10}
          visibleToasts={4}
          offset={{ top: 16, right: 16 }}
          mobileOffset={{ top: 12, left: 12, right: 12 }}
          toastOptions={{
            className: 'sonner-sf-toast',
          }}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={['bottom']}
      className="min-h-screen w-full overflow-x-clip bg-transparent text-[var(--text-primary)] flex flex-col font-sans selection:bg-[var(--action-primary-soft)] selection:text-[var(--text-primary)]"
    >
      {/* Skip-link acessível para teclado */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:px-4 focus:py-2.5 focus:rounded-xl focus:bg-[var(--action-primary)] focus:text-[var(--text-on-primary)] focus:text-sm focus:font-semibold focus:shadow-lg"
      >
        Pular para o conteúdo principal
      </a>

      {/* Top Minimalist Header */}
      <Header
        currentScreen={currentScreen}
        userEmail={simulatedTeacherEmail || currentUserEmail}
        userName={currentUserName}
        userRole={userRole}
        teacherRoleType={activeTeacherRoleType}
        assignedClassIds={assignedClassIds}
        attendanceWindowConfig={attendanceWindowConfig}
        visibleClasses={visibleClasses}
        allClasses={classes}
        instantSheetSyncStatus={instantSheetSyncStatus}
        highContrast={highContrast}
        onToggleHighContrast={toggleHighContrast}
        onQuickAttendance={handleQuickAttendance}
        onOpenCommandPalette={() => {
          setCommandPaletteMode('all');
          setIsCommandPaletteOpen(true);
        }}
        onSelectClassById={(classId) => {
          const found = classes.find((c) => c.id === classId);
          if (found) setSelectedClass(found);
        }}
        onRestoreAdminRole={() => {
          setSimulatedTeacherEmail(null);
          setUserRole('admin');
          setCurrentScreen('usuarios_acesso');
          window.scrollTo(0, 0);
        }}
        onChangeScreen={(screen) => {
          if (userRole === 'peb2' && screen === 'frequencia_mensal') {
            return;
          }
          if (!isStrictAdmin && ADMIN_ONLY_SCREENS.includes(screen)) {
            navigateToScreen(screen);
            return;
          }
          if (userRole === 'usuario' && screen === 'turmas') {
            navigateToScreen('detalhes');
            return;
          }
          navigateToScreen(screen);
        }}
        onLogout={handleLogout}
      />

      {/* Sidebar Lateral com Recolhimento Automático (Tablet/Desktop lg+) */}
      <SidebarNav
        currentScreen={currentScreen}
        groups={navConfig.sidebarGroups}
        pinned={sidebarPinned}
        onTogglePin={() => setSidebarPinned((prev) => !prev)}
        onExpandedChange={setIsSidebarExpanded}
        onChangeScreen={(screen) => navigateToScreen(screen)}
        showQuickAttendance={userRole !== 'peb2'}
        onQuickAttendance={handleQuickAttendance}
        onOpenSearch={() => {
          setCommandPaletteMode('all');
          setIsCommandPaletteOpen(true);
        }}
      />

      {/* Main Content Area: Recua suavemente em sincronia com a expansão/recolhimento da Sidebar */}
      <div
        className={`w-full min-w-0 flex-1 flex flex-col transition-[padding-left] duration-200 ease-out ${
          isSidebarExpanded ? 'lg:pl-[256px]' : 'lg:pl-[76px]'
        }`}
      >
      <SafeAreaView
        as="main"
        id="main-content"
        tabIndex={-1}
        edges={[]}
        className="flex-1 w-full min-w-0 max-w-[1680px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-[calc(4.75rem+env(safe-area-inset-top,0px))] sm:pt-[calc(5.25rem+env(safe-area-inset-top,0px))] main-safe-pb"
      >
        {/* Breadcrumbs e Voltar Previsível + Seletor Rápido de Turma */}
        <Breadcrumbs
          items={breadcrumbs}
          canGoBack={currentScreen !== 'home' || richHistory.length > 0}
          onBack={handleBack}
          currentScreen={currentScreen}
          selectedClass={selectedClass}
          availableClasses={visibleClasses}
          canLaunchAttendance={userRole !== 'peb2' && canEditClass(selectedClass.id)}
          onSelectClass={(cls) => {
            setSelectedClass(cls);
            if (userRole === 'usuario') setAssignedClassId(cls.id);
          }}
          onNavigate={(screen, classId) => {
            if (classId) {
              const found = visibleClasses.find((c) => c.id === classId);
              if (found) setSelectedClass(found);
            }
            navigateToScreen(screen);
          }}
        />
        {/* Banner de Aviso de Menor Privilégio e Segurança LGPD */}
        {securityBlockNotice && (
          <div className="mb-5 w-full min-w-0 p-4 sm:p-5 rounded-3xl glass-surface-strong text-[var(--text-primary)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3.5 animate-gentle-fade">
            <div className="flex items-start gap-3 min-w-0 flex-1 w-full">
              <div className="w-9 h-9 rounded-2xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-semibold text-xs sm:text-[13px] tracking-tight text-[var(--text-primary)] break-words">
                    Acesso Restrito · Princípio do Menor Privilégio
                  </span>
                  <Badge tone="neutral">
                    LGPD Art. 14 / RBAC
                  </Badge>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed break-words">
                  {securityBlockNotice.message}
                </p>
              </div>
            </div>
            <Button
              variant="primary"
              size="md"
              onClick={() => setSecurityBlockNotice(null)}
              className="w-full sm:w-auto"
            >
              Compreendi
            </Button>
          </div>
        )}

        {/* Banner Único de Recuperação (exibido somente se houver falha real ou sessão vazia após sincronismo) */}
        {(workspaceSyncError ||
          (!isWorkspaceSyncing && totalLoadedStudentsCount === 0 && !workspaceSyncError)) && (
          <div className="mb-5 w-full min-w-0 p-4 sm:p-5 rounded-3xl bg-[var(--feedback-warning-bg)] text-[var(--text-primary)] flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-[var(--shadow-card)] animate-gentle-fade">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-2xl bg-[var(--surface-base)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0 flex-1">
                <p className="font-semibold text-xs sm:text-sm text-[var(--text-primary)] break-words">
                  {workspaceSyncError
                    ? 'Sincronização com Google Sheets / Drive pendente'
                    : 'Nenhum estudante carregado neste dispositivo'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed break-words">
                  {workspaceSyncError ||
                    'A autorização do Google Workspace expirou ou foi interrompida. Autorize novamente para carregar os estudantes da planilha.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                variant="primary"
                size="sm"
                disabled={isAuthorizingGoogleBanner || isWorkspaceSyncing}
                isLoading={isAuthorizingGoogleBanner}
                loadingText="Autorizando..."
                leftIcon={<KeyRound className="w-3.5 h-3.5 shrink-0" />}
                onClick={async () => {
                  setIsAuthorizingGoogleBanner(true);
                  try {
                    const authRes = await requestDriveAndSheetsPermission();
                    if (authRes.success) {
                      setWorkspaceSyncError(null);
                      await handleForceSyncNow();
                    } else {
                      toast.warning('Autorização não concluída', {
                        description:
                          'Permita a janela do Google ou tente novamente pelo navegador Safari/Chrome.',
                      });
                    }
                  } catch (err: unknown) {
                    toast.error('Falha ao autorizar Google Sheets & Drive', {
                      description: err instanceof Error ? err.message : String(err),
                    });
                  } finally {
                    setIsAuthorizingGoogleBanner(false);
                  }
                }}
              >
                Autorizar Google Sheets & Drive
              </Button>
            </div>
          </div>
        )}

        <MotionConfig reducedMotion="user">
          <AnimatePresence mode="wait" initial={false} custom={navDirection}>
            <motion.div
              key={currentScreen === 'turmas' && userRole === 'usuario' ? 'detalhes' : currentScreen}
              custom={navDirection}
              variants={screenSlideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              className="w-full min-w-0"
            >
        <LazyErrorBoundary resetKey={currentScreen}>
        <Suspense
          fallback={
            <div className="w-full py-6 space-y-4">
              <SkeletonCard lines={2} />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <SkeletonCard lines={3} />
                <SkeletonCard lines={3} />
              </div>
            </div>
          }
        >
        {currentScreen === 'home' && (
          <HomeScreen
            userRole={userRole}
            teacherRoleType={activeTeacherRoleType}
            userEmail={simulatedTeacherEmail || currentUserEmail}
            userName={activeAuthorizedUser?.name || currentUserName}
            classes={userRole === 'usuario' ? visibleClasses : classes}
            assignedClassId={assignedClassId}
            assignedClassIds={assignedClassIds}
            attendanceWindowConfig={attendanceWindowConfig}
            schoolNotices={schoolNotices}
            onSaveSchoolNotices={handleSaveSchoolNotices}
            onMarkNoticeRead={handleMarkNoticeRead}
            onNavigateToScreen={(targetScreen) => {
              if (targetScreen === 'turmas' && userRole === 'usuario') {
                const targetCls = classes.find((c) => c.id === assignedClassId) || classes[0];
                if (targetCls) setSelectedClass(targetCls);
                navigateToScreen('detalhes');
              } else {
                navigateToScreen(targetScreen);
              }
            }}
            onSelectClassForDetails={handleSelectClassForDetails}
            onSelectClassForMonthlyAttendance={(cls) => {
              setSelectedClass(cls);
              navigateToScreen('frequencia_mensal');
            }}
            onSelectStudentForConsecutiveScreen={(classId) => {
              const cls = classes.find((c) => c.id === classId);
              if (cls) setSelectedClass(cls);
              navigateToScreen('faltas_consecutivas');
            }}
            onOpenStudentGrid={(student) => {
              const matchedClass =
                classes.find((c) => c.students.some((s) => s.id === student.id)) ||
                selectedClass;
              setGridModalData({
                student,
                classId: matchedClass.id,
                className: matchedClass.name,
                diasLetivosMes: matchedClass.classesHeld || 20,
              });
            }}
            onOpenStudentPdf={(student, className) => {
              setPdfModalData({
                student,
                className: className || selectedClass.name,
              });
            }}
            onNavigateToAcessos={() => {
              navigateToScreen('usuarios_acesso');
            }}
            onOpenClassPendingFichas={(cls) => {
              if (userRole === 'usuario' && !allowedUsuarioClassIds.includes(cls.id)) return;
              setSelectedClass(cls);
              navigateToScreen('detalhes');
              setDetalhesInitialStatusFilter('sem_ficha_pdf');
            }}
          />
        )}

        {(currentScreen === 'usuarios_acesso' ||
          currentScreen === 'diagnostico_bd' ||
          currentScreen === 'importar_deficiencias_htm' ||
          currentScreen === 'dias_letivos') &&
          isStrictAdmin && (
            <UsuariosAcessoScreen
              authorizedUsers={authorizedUsers}
              accessSessionLogs={accessSessionLogs}
              onClearAccessLogs={() => {
                setAccessSessionLogs([]);
                saveStoredAccessSessionLogs([]);
              }}
              classes={classes}
              onUpdateClasses={(updatedClasses) => {
                const hasPopulatedStudents = updatedClasses.some((c) => (c.students?.length || 0) > 0);
                if (!hasPopulatedStudents) {
                  skipNextClassesSaveRef.current = true;
                }
                setClasses(updatedClasses);
                saveStoredClasses(updatedClasses, !hasPopulatedStudents);
                if (hasPopulatedStudents) {
                  void pushClassesToServer(updatedClasses).catch((err: unknown) => {
                    console.warn('Erro ao salvar turmas no Google Sheets:', err);
                  });
                }
                const found = updatedClasses.find((c) => c.id === selectedClass.id) || updatedClasses[0];
                if (found) setSelectedClass(found);
              }}
              onResetAndSyncFromBase={handleResetAndSyncFromBase}
              currentUserEmail={currentUserEmail}
              userRole={userRole}
              teacherRoleType={activeTeacherRoleType}
              syncSnapshot={cloudSyncSnapshot}
              attendanceWindowConfig={attendanceWindowConfig}
              onUpdateAttendanceWindowConfig={handleUpdateAttendanceWindowConfig}
              onSaveAuthorizedUsers={handleSaveAuthorizedUsers}
              onSelectPreviewClassId={(classId) => {
                setAssignedClassId(classId);
                setAssignedClassIds((prev) =>
                  prev.includes(classId) ? prev : [classId]
                );
                const found = classes.find((c) => c.id === classId);
                if (found) setSelectedClass(found);
              }}
              onSimulateTeacherProfile={(teacher) => {
                const nextIds =
                  teacher.role === 'usuario' &&
                  teacher.assignedClassIds &&
                  teacher.assignedClassIds.length > 0
                    ? teacher.assignedClassIds.filter((id) => id !== 'all')
                    : teacher.role === 'usuario' && teacher.assignedClassId !== 'all'
                    ? [teacher.assignedClassId]
                    : [classes[0]?.id || 'g04a'];
                const targetId = nextIds[0] || classes[0]?.id || 'g04a';
                const foundCls = classes.find((c) => c.id === targetId) || classes[0];
                if (foundCls) {
                  setAssignedClassIds(nextIds);
                  setAssignedClassId(foundCls.id);
                  setSelectedClass(foundCls);
                }
                setNavDirection(1);
                setSimulatedTeacherEmail(teacher.email);
                setUserRole(teacher.role);
                setCurrentScreen(teacher.role === 'usuario' ? 'detalhes' : 'turmas');
                window.scrollTo(0, 0);
              }}
              onNavigateScreen={navigateToScreen}
              onOpenUploadTool={(tool) => {
                setAdminUploadTool(tool);
                navigateToScreen('importar_deficiencias_htm');
              }}
              onSyncScreenFromSection={(section) => {
                const targetScreen: ScreenType =
                  section === 'calendario'
                    ? 'dias_letivos'
                    : section === 'diagnostico'
                    ? 'diagnostico_bd'
                    : section === 'uploads'
                    ? 'importar_deficiencias_htm'
                    : 'usuarios_acesso';
                if (targetScreen !== currentScreen) {
                  setCurrentScreen(targetScreen);
                }
              }}
              onOpenClassDetails={(cls) => {
                setSelectedClass(cls);
                navigateToScreen('detalhes');
              }}
              moduleScope={
                currentScreen === 'diagnostico_bd'
                  ? 'diagnostico'
                  : currentScreen === 'importar_deficiencias_htm'
                  ? 'uploads'
                  : currentScreen === 'dias_letivos'
                  ? 'calendario'
                  : 'acesso_seguranca'
              }
              initialSection={
                currentScreen === 'diagnostico_bd'
                  ? 'diagnostico'
                  : currentScreen === 'importar_deficiencias_htm'
                  ? 'uploads'
                  : currentScreen === 'dias_letivos'
                  ? 'calendario'
                  : 'acesso'
              }
              initialUploadTool={adminUploadTool}
              onBack={handleBack}
            />
          )}

        {currentScreen === 'turmas' && userRole !== 'usuario' && (
          <MinhasTurmasScreen
            classes={classes}
            userRole={userRole}
            onSelectClassForDetails={handleSelectClassForDetails}
          />
        )}

        {(currentScreen === 'detalhes' || (currentScreen === 'turmas' && userRole === 'usuario')) && (
          <DetalhesTurmaScreen
            classGroup={selectedClass}
            allClasses={classes}
            assignedClasses={visibleClasses}
            onSwitchAssignedClass={(cls) => {
              setAssignedClassId(cls.id);
              setSelectedClass(cls);
              window.scrollTo(0, 0);
            }}
            userRole={userRole}
            userEmail={simulatedTeacherEmail || currentUserEmail}
            userName={currentUserName}
            schoolNotices={schoolNotices}
            onSaveSchoolNotices={handleSaveSchoolNotices}
            canLaunchAttendance={canEditClass(selectedClass.id)}
            onGoToMonthlyAttendance={() => {
              navigateToScreen('frequencia_mensal');
            }}
            onGoToMonthlySummary={() => {
              navigateToScreen('frequencia_mensal');
            }}
            onOpenStudentList={() => setIsStudentListModalOpen(true)}
            onOpenNotes={() => setIsNotesModalOpen(true)}
            onOpenPhotoModal={
              userRole === 'peb2' ? undefined : (student) => setPhotoModalStudent(student)
            }
            onOpenStudentPdf={(student) =>
              setPdfModalData({ student, className: selectedClass.name })
            }
            onOpenStudentGrid={(student) =>
              setGridModalData({
                student,
                classId: selectedClass.id,
                className: selectedClass.name,
                diasLetivosMes: selectedClass.classesHeld || 20,
              })
            }
            onNavigateToBolsaFamilia={() => {
              if (userRole === 'admin') {
                navigateToScreen('bolsa_familia');
              }
            }}
            onNavigateToConsecutiveAbsences={() => {
              navigateToScreen('faltas_consecutivas');
            }}
            initialStatusFilter={detalhesInitialStatusFilter}
            onBackToClasses={() => {
              setNavDirection(-1);
              setDetalhesInitialStatusFilter('all');
              setCurrentScreen(userRole === 'usuario' ? 'home' : 'turmas');
              window.scrollTo(0, 0);
            }}
          />
        )}

        {currentScreen === 'bolsa_familia' && (
          <ListasNominaisScreen
            classes={userRole === 'admin' ? classes : visibleClasses}
            userRole={userRole}
            onOpenStudentPdf={(student, className) =>
              setPdfModalData({ student, className })
            }
            onOpenStudentGrid={(student, classId, className, diasLetivosMes) =>
              setGridModalData({
                student,
                classId,
                className,
                diasLetivosMes,
              })
            }
            onOpenPhotoModal={(student, classNameOrId) => {
              const targetClass =
                classes.find((c) => c.id === classNameOrId) ||
                classes.find((c) => c.name === classNameOrId);
              if (targetClass) setSelectedClass(targetClass);
              setPhotoModalStudent(student);
            }}
            onUpdateStudentField={(classId, updatedStudent) => {
              handleSaveSingleStudent(classId, updatedStudent);
            }}
          />
        )}

        {currentScreen === 'frequencia_mensal' && userRole !== 'peb2' && (
          <RegistroFrequenciaMensalScreen
            classGroup={selectedClass}
            userRole={userRole}
            canEdit={canEditClass(selectedClass.id)}
            instantSyncStatus={instantSheetSyncStatus}
            onSaveMonthlyAttendance={handleSaveMonthlyAttendance}
            onOpenPhotoModal={(student) => setPhotoModalStudent(student)}
            onOpenStudentPdf={(student) =>
              setPdfModalData({ student, className: selectedClass.name })
            }
            onOpenStudentGrid={(student) =>
              setGridModalData({
                student,
                classId: selectedClass.id,
                className: selectedClass.name,
                diasLetivosMes: selectedClass.classesHeld || 20,
              })
            }
            onNavigateToConsecutiveAbsences={() => navigateToScreen('faltas_consecutivas')}
            onBack={handleBack}
          />
        )}

        {currentScreen === 'faltas_consecutivas' && (
          <FaltasConsecutivasScreen
            classGroup={selectedClass}
            availableClasses={userRole === 'admin' || userRole === 'peb2' ? classes : visibleClasses}
            userRole={userRole}
            teacherRoleType={activeTeacherRoleType}
            userName={activeAuthorizedUser?.name || currentUserName}
            userEmail={simulatedTeacherEmail || currentUserEmail}
            onSelectClass={(cls) => {
              setAssignedClassId(cls.id);
              setSelectedClass(cls);
            }}
            onOpenStudentGrid={(student, targetCls) => {
              const matchedClass =
                targetCls ||
                classes.find((c) => c.students.some((s) => s.id === student.id)) ||
                selectedClass;
              setGridModalData({
                student,
                classId: matchedClass.id,
                className: matchedClass.name,
                diasLetivosMes: matchedClass.classesHeld || 20,
              });
            }}
            onUpdateStudent={(classId, updatedStudent) => {
              handleSaveSingleStudent(classId, updatedStudent);
            }}
          />
        )}


        </Suspense>
        </LazyErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </MotionConfig>
      </SafeAreaView>
      </div>

      {/* Fixed Bottom Navigation (máx. 5 destinos + folha Mais pesquisável) */}
      <BottomNav
        currentScreen={currentScreen}
        userRole={userRole}
        teacherRoleType={activeTeacherRoleType}
        assignedClassCount={visibleClasses.length}
        visibleClasses={visibleClasses}
        selectedClassId={selectedClass?.id}
        onSelectClass={(cls) => {
          setSelectedClass(cls);
          setAssignedClassId(cls.id);
        }}
        onOpenCommandPalette={(mode = 'all') => {
          setCommandPaletteMode(mode);
          setIsCommandPaletteOpen(true);
        }}
        highContrast={highContrast}
        onToggleHighContrast={toggleHighContrast}
        onChangeScreen={(screen) => {
          if (userRole === 'peb2' && screen === 'frequencia_mensal') {
            return;
          }
          if (!isStrictAdmin && ADMIN_ONLY_SCREENS.includes(screen)) {
            navigateToScreen(screen);
            return;
          }
          if (userRole === 'usuario' && screen === 'turmas') {
            navigateToScreen('detalhes');
            return;
          }
          navigateToScreen(screen);
        }}
      />

      {/* Modals */}
      {isStudentListModalOpen && (
        <LazyErrorBoundary mode="modal" resetKey={isStudentListModalOpen} onDismiss={() => setIsStudentListModalOpen(false)}>
        <Suspense fallback={null}>
          <AlunosModal
            isOpen={isStudentListModalOpen}
            onClose={() => setIsStudentListModalOpen(false)}
            className={selectedClass.name}
            students={selectedClass.students}
            onOpenPhotoModal={(student) => setPhotoModalStudent(student)}
            onOpenStudentPdf={(student) =>
              setPdfModalData({ student, className: selectedClass.name })
            }
            onOpenStudentGrid={(student) =>
              setGridModalData({
                student,
                classId: selectedClass.id,
                className: selectedClass.name,
                diasLetivosMes: selectedClass.classesHeld || 20,
              })
            }
          />
        </Suspense>
        </LazyErrorBoundary>
      )}

      {isNotesModalOpen && (
        <LazyErrorBoundary mode="modal" resetKey={isNotesModalOpen} onDismiss={() => setIsNotesModalOpen(false)}>
        <Suspense fallback={null}>
          <AnotacoesModal
            isOpen={isNotesModalOpen}
            onClose={() => setIsNotesModalOpen(false)}
            classGroup={selectedClass}
            onSaveNotes={handleSaveNotes}
          />
        </Suspense>
        </LazyErrorBoundary>
      )}

      {photoModalStudent && (
        <LazyErrorBoundary mode="modal" resetKey={photoModalStudent.id} onDismiss={() => setPhotoModalStudent(null)}>
        <Suspense fallback={null}>
          <UploadFotoModal
            isOpen={photoModalStudent !== null}
            onClose={() => setPhotoModalStudent(null)}
            student={photoModalStudent}
            className={selectedClass.name}
            classStudents={selectedClass.students}
            onSelectStudent={(st) => setPhotoModalStudent(st)}
            onSavePhoto={handleSaveStudentPhoto}
            onSyncDrivePhotos={async () => {
              const photoSync = await syncPhotosFromDriveFolder(getStoredClasses());
              if (photoSync.matchedPhotosCount > 0) {
                setClasses(photoSync.updatedClasses);
                saveStoredClasses(photoSync.updatedClasses);
                void pushClassesToServer(photoSync.updatedClasses).catch(() => {});
              }
            }}
          />
        </Suspense>
        </LazyErrorBoundary>
      )}

      {/* Grade de Dados Interativa de Cada Criança (Com Navegação Anterior / Próximo) */}
      {gridModalData !== null && (
        <LazyErrorBoundary mode="modal" resetKey={gridModalData.student?.id} onDismiss={() => setGridModalData(null)}>
        <Suspense fallback={null}>
          <GradeDadosCriancaModal
            isOpen={gridModalData !== null}
            onClose={() => setGridModalData(null)}
            student={gridModalData?.student || null}
            classStudents={
              gridModalData
                ? classes.find((c) => c.id === gridModalData.classId)?.students ||
                  selectedClass.students
                : selectedClass.students
            }
            onSelectStudent={(nextStudent) => {
              if (gridModalData) {
                setGridModalData({
                  ...gridModalData,
                  student: nextStudent,
                });
              }
            }}
            className={gridModalData?.className || selectedClass.name}
            diasLetivosMes={gridModalData?.diasLetivosMes || 20}
            userRole={userRole}
            teacherRoleType={activeTeacherRoleType}
            currentUserEmail={simulatedTeacherEmail || currentUserEmail}
            currentUserName={activeAuthorizedUser?.name || currentUserName}
            canEdit={gridModalData ? canEditClass(gridModalData.classId) : false}
            onSaveStudent={(updatedStudent) => {
              if (gridModalData) {
                handleSaveSingleStudent(gridModalData.classId, updatedStudent);
              }
            }}
            onOpenPhotoModal={(student) => {
              setGridModalData(null);
              setPhotoModalStudent(student);
            }}
            onOpenStudentPdf={(student) => {
              const clsName = gridModalData?.className || selectedClass.name;
              setPdfModalData({ student, className: clsName });
            }}
            onNavigateToConsecutiveAbsences={() => {
              setGridModalData(null);
              navigateToScreen('faltas_consecutivas');
            }}
          />
        </Suspense>
        </LazyErrorBoundary>
      )}


      {/* Visualizador no App dos Documentos PDF Nominais */}
      {pdfModalData !== null && (() => {
        const targetPdfClass =
          classes.find((c) => c.students.some((s) => s.id === pdfModalData.student?.id)) ||
          selectedClass;
        const canEditPdfStudent =
          canEditClass(targetPdfClass.id) && canManageClassRecords(targetPdfClass.id);

        return (
          <LazyErrorBoundary mode="modal" resetKey={pdfModalData.student?.id} onDismiss={() => setPdfModalData(null)}>
          <Suspense fallback={null}>
            <VisualizarPdfNominalModal
              isOpen={pdfModalData !== null}
              onClose={() => setPdfModalData(null)}
              student={pdfModalData?.student || null}
              className={pdfModalData?.className || selectedClass.name}
              userRole={userRole}
              canEditStudent={canEditPdfStudent}
              allClasses={classes}
              onOpenAdminPdfsModal={() => setIsAdminPdfsModalOpen(true)}
              onSaveStudentData={(updatedStudent) => {
                handleSaveSingleStudent(targetPdfClass.id, updatedStudent);
                setPdfModalData((prev) =>
                  prev && prev.student.id === updatedStudent.id
                    ? { ...prev, student: updatedStudent }
                    : prev
                );
              }}
              onUpdateAllClasses={(updated) => {
              setClasses(updated);
              saveStoredClasses(updated);
              const found = updated.find((c) => c.id === selectedClass.id);
              if (found) setSelectedClass(found);
              setPdfModalData((prev) => {
                if (!prev) return null;
                for (const c of updated) {
                  const st = c.students.find((s) => s.id === prev.student.id);
                  if (st) return { ...prev, student: st };
                }
                return prev;
              });
            }}
            onSaveStudentPdfLink={(studentId, pdfId, pdfUrl, subfolder, isManualLink = true) => {
              const nowMs = Date.now();
              setClasses((prevClasses) => {
                let updatedCls: ClassGroup | null = null;
                const next = prevClasses.map((cls) => {
                  const hasStudent = cls.students.some((s) => s.id === studentId);
                  if (!hasStudent) return cls;
                  const nextCls: ClassGroup = {
                    ...cls,
                    updatedAtMs: nowMs,
                    students: cls.students.map((s) =>
                      s.id === studentId
                        ? {
                            ...s,
                            updatedAtMs: nowMs,
                            fichaPdfDriveId: pdfId,
                            fichaPdfDriveUrl: pdfUrl,
                            fichaPdfSubfolder: subfolder,
                            fichaPdfManualLink: isManualLink,
                          }
                        : s
                    ),
                  };
                  updatedCls = nextCls;
                  return nextCls;
                });
                skipNextClassesSaveRef.current = true;
                saveStoredClasses(next, 'local_with_timestamp');
                if (updatedCls) {
                  triggerDebouncedSheetWrite(
                    updatedCls,
                    next,
                    'pdf',
                    studentId,
                    `Ficha Informativa do Estudante (${studentId})`
                  );
                }
                return next;
              });
              setSelectedClass((prev) => ({
                ...prev,
                updatedAtMs: nowMs,
                students: prev.students.map((s) =>
                  s.id === studentId
                    ? {
                        ...s,
                        updatedAtMs: nowMs,
                        fichaPdfDriveId: pdfId,
                        fichaPdfDriveUrl: pdfUrl,
                        fichaPdfSubfolder: subfolder,
                        fichaPdfManualLink: isManualLink,
                      }
                    : s
                ),
              }));
              setPdfModalData((prev) =>
                prev && prev.student.id === studentId
                  ? {
                      ...prev,
                      student: {
                        ...prev.student,
                        updatedAtMs: nowMs,
                        fichaPdfDriveId: pdfId,
                        fichaPdfDriveUrl: pdfUrl,
                        fichaPdfSubfolder: subfolder,
                        fichaPdfManualLink: isManualLink,
                      },
                    }
                  : prev
              );
            }}
          />
        </Suspense>
        </LazyErrorBoundary>
        );
      })()}

      {/* Modal Admin de Arraste & Solte em Lote de Fichas PDF dos Alunos (Acesso contextual do visualizador) */}
      {isAdminPdfsModalOpen && (
        <LazyErrorBoundary mode="modal" resetKey={isAdminPdfsModalOpen} onDismiss={() => setIsAdminPdfsModalOpen(false)}>
        <Suspense fallback={null}>
          <AdminArrastePdfsModal
            isOpen={isAdminPdfsModalOpen}
            onClose={() => setIsAdminPdfsModalOpen(false)}
            classes={classes}
            onBatchPdfsSaved={(updatedClasses) => {
              setClasses(updatedClasses);
              saveStoredClasses(updatedClasses);
              const found = updatedClasses.find((c) => c.id === selectedClass.id);
              if (found) setSelectedClass(found);
              else if (updatedClasses.length > 0) setSelectedClass(updatedClasses[0]);
            }}
          />
        </Suspense>
        </LazyErrorBoundary>
      )}

      {/* Command Palette Global (Ctrl+K / Cmd+K) */}
      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(screen) => navigateToScreen(screen)}
        isAdmin={isStrictAdmin}
        userRole={userRole}
        visibleClasses={visibleClasses}
        initialMode={commandPaletteMode}
        onSelectClass={(cls, targetScreen = 'detalhes') => {
          setSelectedClass(cls);
          if (userRole === 'usuario') setAssignedClassId(cls.id);
          navigateToScreen(targetScreen);
        }}
        onOpenStudent={(student, cls) => {
          setSelectedClass(cls);
          setGridModalData({
            student,
            classId: cls.id,
            className: cls.name,
            diasLetivosMes: cls.classesHeld || 20,
          });
        }}
        onQuickAttendance={handleQuickAttendance}
        highContrast={highContrast}
        onToggleHighContrast={toggleHighContrast}
      />

      {/* Non-intrusive Auto-Save Indicator */}
      <SavingIndicator />

      {/* Offline & Network Health Connectivity Indicator */}
      <OfflineIndicator />

      {/* Global Notifications with Sonner (Open-source, light & accessible) */}
      <Toaster
        position="top-right"
        richColors
        closeButton
        gap={10}
        visibleToasts={4}
        offset={{ top: 16, right: 16 }}
        mobileOffset={{ top: 12, left: 12, right: 12 }}
        toastOptions={{
          className: 'sonner-sf-toast',
        }}
      />
    </SafeAreaView>
  );
}
