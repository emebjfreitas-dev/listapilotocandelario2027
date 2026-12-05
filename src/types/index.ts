export type AttendanceStatus = 'present' | 'absent';

export type DayType = 'dia_letivo' | 'feriado' | 'recesso' | 'planejamento' | 'sabado_letivo';

export interface SchoolDay {
  id: string;
  date: string;
  dayOfWeek: string;
  month: string;
  type: DayType;
  description: string;
}

export interface StudentSedData {
  tipoEnsino: string;
  serie: string;
  numeroChamada: number;
  estudante: string;
  ra: string;
  digRa: string;
  ufRa: string;
  dataNascimento: string;
  tipoAlocacao?: string;
  situacao?: string;
  dataMovimentacao?: string;
  categoriaProfissionalCenso?: string;
  deficiencia?: string;
  posDataCenso?: string;
  turma: string;
  periodo: string;
  dataMatriculaSed?: string;
  procedenciaEscolar?: string;
  irmaos?: string;
  idade?: string;
  arquivo?: string;
  filiacao1?: string;
  filiacao2?: string;
  nomeSocial?: string;
  genero?: string;
  tipoSanguineo?: string;
  racaCor?: string;
  nacionalidade?: string;
  paisOrigem?: string;
  municipioNascimento?: string;
  cpf?: string;
  rg?: string;
  dataEmissaoRg?: string;
  cartaoSus?: string;
  nis?: string;
  cep?: string;
  logradouro?: string;
  numeroResidencia?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  lat?: number;
  lng?: number;
  telefones?: string;
  emailGoogle?: string;
  emailMicrosoft?: string;
  emailMunicipal?: string;
  rotaOnibus?: string;
  sucessaoEscolar?: string;
  // Campos estendidos da aba Dados Pessoais (SED)
  nomeAfetivo?: string;
  irmaosQtd?: string;
  zonaResidencial?: string;
  localizacaoDiferenciada?: string;
  latitude?: string;
  longitude?: string;
  certidao?: string;
  dataEmissaoCertidao?: string;
  educacenso?: string;
  nee?: string;
  mobilidadeReduzida?: string;
  cuidador?: string;
  profissionalSaude?: string;
  estrangeiro?: string;
  refugiado?: string;
  quilombola?: string;
  sigilo?: string;
  bolsaFamiliaSed?: string;
  internetEmCasa?: string;
  smartphonePessoal?: string;
  dataAlteracaoSed?: string;
  ultimaAtualizacaoSed?: string;
  // Campos estendidos da aba Dados de Matrícula (SED)
  codigoMatriculaAluno?: string;
  codigoAlunoSed?: string;
  numeroClasseSed?: string;
  distanciaEscola?: string;
  statusTransporte?: string;
  transporteHomologado?: string;
  executorTransporte?: string;
  barreira?: string;
  comprovanteResidencial?: string;
  historicoMatriculasResumo?: string;
  dadosMatriculasAnoLetivo?: string;
}

export interface MonthlyAttendanceEntry {
  diasLetivosRecorte: number;
  faltas: number;
  atestados: number;
  observacao?: string;
}

export type ContactAttemptChannel =
  | 'whatsapp'
  | 'ligacao'
  | 'presencial'
  | 'recado_agenda'
  | 'nao_atendeu';

export type ActiveSearchOutcomeStatus =
  | 'aguardando_contato'
  | 'em_tentativa'
  | 'contato_realizado'
  | 'justificado_atestado'
  | 'encaminhado_busca';

export interface ConsecutiveAbsenceOccurrence {
  id: string;
  sequenceNumber: number;
  selectedDates: string[];
  reportedAt: string;
  reportedByTeacher?: string;
  teacherObservation?: string;
  familyFeedback?: string;
  feedbackUpdatedAt?: string;
  feedbackByName?: string;
  contactChannel?: ContactAttemptChannel;
  contactStatus?: ActiveSearchOutcomeStatus;
  feedbackReadByTeacher?: boolean;
  feedbackReadAt?: string;
  monthLabel?: string;
}

export interface ConsecutiveAbsenceAlert {
  selectedDates: string[];
  reportedAt: string;
  reportedByTeacher?: string;
  familyFeedback?: string;
  feedbackUpdatedAt?: string;
  active: boolean;
  occurrences?: ConsecutiveAbsenceOccurrence[];
}

export interface Student extends StudentSedData {
  id: string;
  number: number;
  name: string;
  photo?: string;
  photoDriveId?: string;
  photoDriveUrl?: string;
  photoManualLink?: boolean;
  photoSha256?: string;
  photoMd5?: string;
  photoSyncVersion?: number;
  fichaPdfDriveId?: string;
  fichaPdfDriveUrl?: string;
  fichaPdfSubfolder?: string;
  fichaPdfManualLink?: boolean;
  fichaPdfSha256?: string;
  fichaPdfMd5?: string;
  fichaPdfSyncVersion?: number;
  updatedAtMs?: number;
  initials?: string;
  status: AttendanceStatus;
  alert?: string;
  totalAbsencesMonth: number;
  justifiedAbsences?: number;
  diasLetivosRecorte?: number;
  monthlyAttendanceByMonth?: Record<string, MonthlyAttendanceEntry>;
  consecutiveAbsenceAlert?: ConsecutiveAbsenceAlert;
  notes?: string;
  guardianName?: string;
  guardianPhone?: string;
  active?: boolean;
  attendanceRate?: number;
  classesHeld?: number;
  classesAttended?: number;
  absences?: number;
  consecutiveAbsences?: number;
  schoolDaysCount?: number;
  hasPhoto?: boolean;
  hasScannedPdf?: boolean;
}

export type SyncStateStatus = 'synced' | 'syncing' | 'pending' | 'error';

export type NoticePriority = 'urgente' | 'importante' | 'informativo';

export interface NoticeReadReceipt {
  userEmail: string;
  userName: string;
  userRole?: string;
  readAtISO: string;
}

export interface SchoolNotice {
  id: string;
  title: string;
  content: string;
  priority: NoticePriority;
  authorName: string;
  authorEmail: string;
  createdAtISO: string;
  updatedAtMs: number;
  pinned?: boolean;
  active: boolean;
  targetAudience?: 'all' | 'peb1' | 'peb2';
  readBy?: NoticeReadReceipt[];
}

export interface PendingSyncOperation {
  opId: string;
  type: 'save_classes' | 'save_users' | 'save_window' | 'save_links' | 'save_notices';
  createdAtMs: number;
  attempts: number;
  lastError?: string;
  payloadSummary: string;
}

export interface DriveNominalPdfFile {
  id: string;
  name: string;
  normalizedStudentName: string;
  subfolderName: string;
  subfolderId?: string;
  webViewLink: string;
  embedPreviewUrl: string;
  thumbnailLink?: string;
  modifiedTime?: string;
}

export interface WeeklyData {
  week: string;
  rate: number;
}

export interface ClassGroup {
  id: string;
  name: string;
  turmaAbrev?: string;
  grade: string;
  shift: string;
  room: string;
  teacherName?: string;
  teacherEmail?: string;
  authorizedTeacherEmails?: string[];
  pronoun?: string;
  teacherPronoun?: string;
  teacherFirstName?: string;
  sedClassName?: string;
  turmaSedName?: string;
  sedExpectedStudents?: number;
  classeSedCode?: string;
  artTeacher?: string;
  artTeacherEmail?: string;
  peTeacher?: string;
  peTeacherEmail?: string;
  englishTeacher?: string;
  englishTeacherEmail?: string;
  totalStudents: number;
  presenceRate: number;
  statusText: string;
  isPending: boolean;
  students: Student[];
  monthlyAbsences: number;
  classesHeld: number;
  classesPlanned: number;
  monthlySchoolDays?: Record<string, number>;
  weeklyPerformance: WeeklyData[];
  pedagogicalNotes: string;
  driveFolderUrl?: string;
  updatedAtMs?: number;
  isVaga?: boolean;
  periodo?: 'MANHÃ' | 'TARDE';
  matrixRevision?: string;
  matrixCustomizedAtMs?: number;
}

export interface SheetTabInfo {
  id: string;
  name: string;
  description: string;
  rowsCount: number;
}

export interface GoogleSheetConfig {
  sheetUrl: string;
  sheetId: string;
  sheetName: string;
  lastSync: string;
  status: 'connected' | 'syncing' | 'error';
  rowsCount: number;
  isAutoSyncEnabled: boolean;
  activeTabId: string;
  tabs: SheetTabInfo[];
}

export type UserRole = 'admin' | 'usuario' | 'peb2';

export interface UserProfile {
  role: UserRole;
  name: string;
  label: string;
  description: string;
  assignedClassId: string;
}

export interface SheetRowData {
  id: string;
  studentId: string;
  classId: string;
  tipoEnsino: 'EDUCACAO INFANTIL' | 'ENSINO FUNDAMENTAL';
  etapaSerie: string;
  turma: string;
  turno: string;
  sala: string;
  numero: number;
  nome: string;
  fotoUrl?: string;
  fichaPdfDriveId?: string;
  fichaPdfDriveUrl?: string;
  ra: string;
  digRa: string;
  ufRa: string;
  deficiencia: string;
  diasLetivosMes: number;
  diasLetivosMatriculados: number;
  presencasMes: number;
  recorteInfo: string;
  dataMatricula: string;
  dataMovimentacao: string;
  faltasMes: number;
  faltasJustificadas: number;
  faltasSemAtestado: number;
  percentFaltas: number;
  percentAtestadosSobreFaltas: number;
  percentAtestadosSobreDias: number;
  frequenciaPercent: number;
  situacao: string;
  observacoesAtestado: string;
  filiacao1: string;
  filiacao2: string;
  genero: string;
  emailMunicipal: string;
  responsavel: string;
  telefone: string;
  consecutiveDays: number;
  consecutiveTier: 'none' | '3d' | '5d' | '10d';
  consecutiveSelectedDates: string[];
  consecutiveFamilyFeedback: string;
}

export interface UserAccessSessionLog {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  assignedClassName: string;
  loginTimeISO: string;
  lastHeartbeatISO: string;
  logoutTimeISO?: string;
  durationSeconds: number;
  lastScreen?: string;
  isOnlineNow: boolean;
}

export interface AuthorizedUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  assignedClassId: string;
  assignedClassName: string;
  assignedClassIds?: string[];
  assignedClassNames?: string[];
  teacherRoleType?:
    | 'peb1'
    | 'peb2'
    | 'admin'
    | 'apoio'
    | 'aee'
    | 'arte'
    | 'regente'
    | 'especialista'
    | 'gestao';
  pronoun?: string;
  firstName?: string;
  subjectName?:
    | 'ARTE'
    | 'EDUCAÇÃO FÍSICA'
    | 'LÍNGUA INGLESA'
    | 'REGENTE PEB I'
    | 'EDUCAÇÃO ESPECIAL (AEE)'
    | 'GESTÃO / ADMIN';
  active: boolean;
  accessExpiresAt?: string; // Data limite YYYY-MM-DD (acesso revogado automaticamente após esta data)
  createdAt: string;
  updatedAtMs?: number;
  totalAccessCount?: number;
  totalDurationSeconds?: number;
  lastLoginAt?: string;
  lastActiveAt?: string;
  lastSessionDurationSeconds?: number;
  lastScreenVisited?: string;
}

export interface AttendanceWindowConfig {
  exceptionalOverrideOpen: boolean;
  simulatedDateISO?: string;
  updatedByEmail?: string;
  updatedAt?: string;
}

export type ScreenType = 
  | 'login'
  | 'home'
  | 'turmas'
  | 'detalhes'
  | 'frequencia_mensal'
  | 'faltas_consecutivas'
  | 'bolsa_familia'
  | 'dias_letivos'
  | 'usuarios_acesso'
  | 'diagnostico_bd'
  | 'importar_deficiencias_htm';

export type HolidayScopeType = 'nacional' | 'estadual' | 'municipal' | 'recesso' | 'ponto_facultativo';

export interface SchoolHoliday {
  id: string;
  date: string; // formato DD/MM/AAAA
  name: string;
  type: HolidayScopeType;
  description?: string;
  isOfficial?: boolean;
  createdAtISO?: string;
  updatedByEmail?: string;
}

export interface OfficialCalendarDay {
  id: string;
  date: string; // DD/MM/AAAA
  isoDate: string; // YYYY-MM-DD
  dayOfWeek: string;
  dayNumber: number;
  month: string;
  monthNumber: number;
  year: number;
  isSaturday: boolean;
  isSunday: boolean;
  holidayConflict?: string;
  type: DayType;
  description?: string;
}

export interface OfficialCalendarConfig {
  year: number;
  schoolDays: string[]; // 200 datas no formato DD/MM/AAAA
  calendarDays: OfficialCalendarDay[];
  monthlyDistribution: Record<string, number>;
  holidays: SchoolHoliday[];
  updatedAtMs: number;
  updatedByEmail: string;
  updatedByName: string;
  version: number;
}

export interface CalendarAuditLogEntry {
  id: string;
  timestampISO: string;
  adminEmail: string;
  adminName: string;
  action: 'UPDATE_200_DAYS' | 'ADD_HOLIDAY' | 'EDIT_HOLIDAY' | 'DELETE_HOLIDAY' | 'RESTORE_DEFAULT';
  previousDaysCount: number;
  newDaysCount: number;
  holidaysCount: number;
  details: string;
  clientIp?: string;
}

export type SecurityEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILURE'
  | 'MFA_CHALLENGE_VERIFIED'
  | 'UNAUTHORIZED_ACCESS_BLOCKED'
  | 'ROLE_PERMISSION_CHANGED'
  | 'DATA_MASKING_TOGGLED'
  | 'STUDENT_DATA_EXPORTED'
  | 'ATTENDANCE_WINDOW_OVERRIDE'
  | 'OFFICIAL_CALENDAR_HOMOLOGATED'
  | 'SESSION_TIMEOUT_REVOKED'
  | 'SUSPICIOUS_ACTIVITY_FLAGGED'
  | 'SYSTEM_CONFIG_UPDATED'
  | 'DATABASE_FACTORY_RESET'
  | 'JSON_DATA_EXPORT_GENERATED'
  | 'JSON_DATA_IMPORT_APPLIED'
  | 'SECURITY_LOGS_CLEARED';

export interface SecurityAuditLogEntry {
  id: string;
  timestampISO: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  eventType: SecurityEventType;
  actionTitle: string;
  details: string;
  targetResource?: string;
  severity: 'info' | 'warning' | 'security_alert' | 'critical';
  clientIp?: string;
}

export interface RbacRoleDefinition {
  roleKey: UserRole | 'coordenacao' | 'aee';
  name: string;
  badgeLabel: string;
  description: string;
  color: string;
  canViewStudents: boolean;
  canEditAttendance: boolean;
  canAccessReports: boolean;
  canViewSensitiveData: boolean; // LGPD restrição
  canManageCalendar: boolean;
  canManageAccess: boolean;
  canSyncGoogleSheets: boolean;
}

export interface LgpdProtectionConfig {
  maskSensitiveDataByDefault: boolean;
  requireMfaForAdmin: boolean;
  dataRetentionDays: number;
  lastAuditedAtISO: string;
  complianceOfficer: string;
  anonymizeExportedSpreadsheets: boolean;
  autoLogoutMinutes?: number;
}

export interface FcmDeviceSubscription {
  id: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  assignedClassIds: string[];
  fcmToken?: string;
  vapidSource?: 'firebase_fcm' | 'auto_webpush';
  pushSubscription?: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  channel: 'fcm_push' | 'sw_realtime';
  permission: NotificationPermission | 'unsupported';
  deviceLabel: string;
  active: boolean;
  createdAtISO: string;
  updatedAtMs: number;
  lastAlertReceivedAtISO?: string;
}

export interface FcmWindowAlert {
  id: string;
  title: string;
  body: string;
  category: 'prazo' | 'aviso' | 'busca_ativa';
  urgency: 'info' | 'warning' | 'urgent';
  targetScreen: ScreenType;
  targetClassIds: string[];
  targetAudience: 'all' | 'pending_only' | 'peb1';
  closingDateFormatted: string;
  windowPhase: string;
  createdAtMs: number;
  createdAtISO: string;
  createdByEmail: string;
  createdByName: string;
  deliveredFcmCount?: number;
  pendingClassesCount?: number;
}

export interface FcmSystemConfig {
  vapidPublicKey?: string;
  autoWindowAlertsEnabled: boolean;
  notifyDaysBeforeClose: number;
  remindPendingTeachersOnly: boolean;
  updatedAtMs?: number;
  updatedByEmail?: string;
}

export type DriveFileKind = 'photo' | 'pdf' | 'metadata_backup';

export interface DriveSyncFileManifest {
  id: string;
  studentId?: string;
  classId?: string;
  kind: DriveFileKind;
  fileName: string;
  driveFileId: string;
  driveWebViewLink?: string;
  driveFolderId?: string;
  mimeType: string;
  byteSize: number;
  sha256: string;
  md5Checksum: string;
  syncVersion: number;
  appDataBackedUp?: boolean;
  updatedAtMs: number;
  updatedByEmail: string;
}

export interface DriveTransferProgress {
  phase: 'hashing' | 'uploading' | 'verifying' | 'downloading' | 'done' | 'error';
  fileName: string;
  bytesTransferred: number;
  totalBytes: number;
  percent: number;
  completedFiles: number;
  totalFiles: number;
  verifiedCount: number;
  failedCount: number;
  resumedSession?: boolean;
}



