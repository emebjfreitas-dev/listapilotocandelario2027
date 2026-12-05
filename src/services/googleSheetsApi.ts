import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  browserPopupRedirectResolver,
  signInWithPopup,
  signInWithCredential,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ClassGroup,
  SchoolDay,
  Student,
  UserRole,
  AuthorizedUser,
  DriveNominalPdfFile,
  UserAccessSessionLog,
} from '../types';
import {
  OFFICIAL_OCTOBER_DAYS,
  MONTHLY_SCHOOL_DAYS_2027,
  getDefaultMonthlySchoolDaysMap,
  OFFICIAL_SPREADSHEET_ID,
  OFFICIAL_PILOT_TAB,
} from '../data/mockData';
import { resolveCanonicalClassId } from '../data/officialMatrix2027';
import {
  GENDER_SHEET_TAB_NAME,
  NameGenderEntry,
  buildGenderLookupSheetValues,
  saveStoredNameGenderEntries,
  resolvePersonGender,
  parseGenderCode,
} from '../utils/genderDictionary';
import {
  parseDadosPessoaisMatrix,
  parseDadosMatriculaMatrix,
  mergeCadastralDataIntoClasses,
} from '../utils/sedCadastralIntegrator';
import {
  getStoredAuthorizedUsers,
  getStoredAccessSessionLogs,
  formatDurationHuman,
  pushCloudLinksToServer,
  getActiveUserAuthHeadersAsync,
  buildSchoolJsonBackupPayload,
  addSecurityAuditLog,
  setClassesDataSource,
} from './db';
import { isBackendApiAvailable } from './apiEnvironment';
import { runWithCacheAndDedupe, invalidateRequestCache } from '../utils/requestCache';
invalidateRequestCache('sheets_drive:');
import {
  persistDiscoveredPhotoUrlsToIndexedDb,
  registerGoogleDriveTokenGetter,
  resetDrivePhotoFetchFailures,
} from './photoIndexedDbCache';

// Rate-limit & concurrency protection for 100 concurrent school users
let googleSheetsRateLimitCooldownUntilMs = 0;

interface SpreadsheetMetaInfo {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

interface ReadClassesResponse {
  updatedClasses: ClassGroup[];
  rowsRead: number;
  sheetTitle: string;
  matchedPhotosCount?: number;
  matchedPdfsCount?: number;
}

const SPREADSHEET_META_TTL_MS = 120_000;
const DRIVE_MEDIA_SYNC_TTL_MS = 180_000;

const cachedSpreadsheetMetaById = new Map<
  string,
  { meta: SpreadsheetMetaInfo; cachedAtMs: number }
>();
const inFlightSpreadsheetMetaById = new Map<string, Promise<SpreadsheetMetaInfo>>();
const inFlightReadClassesById = new Map<string, Promise<ReadClassesResponse>>();

const invalidateSpreadsheetMetaCache = (spreadsheetId?: string): void => {
  if (spreadsheetId) {
    cachedSpreadsheetMetaById.delete(spreadsheetId);
  } else {
    cachedSpreadsheetMetaById.clear();
  }
};

let cachedReadClassesResult: {
  spreadsheetId: string;
  result: ReadClassesResponse;
  cachedAtMs: number;
} | null = null;

let cachedReadUsersResult: {
  users: AuthorizedUser[];
  cachedAtMs: number;
} | null = null;

let cachedUsersSheetRows: {
  spreadsheetId: string;
  rows: any[][];
  cachedAtMs: number;
} | null = null;

let cachedReadLogsResult: {
  logs: UserAccessSessionLog[];
  cachedAtMs: number;
} | null = null;

let lastDriveMediaSyncAtMs = 0;
import {
  enqueuePendingSyncOperation,
  markSyncOperationSuccess,
  markCloudAlignedWithLocalEpoch,
  getSyncStatusSnapshot,
  upsertDriveFileSyncManifest,
} from './firebaseSync';
import {
  uploadFileLosslessToDrive,
  syncManifestWithDriveAppData,
} from './driveLosslessStorage';
import {
  getStudentAttendanceMetrics,
  getClassAttendanceMetrics,
  getStudentBimesterReport,
  OFFICIAL_BIMESTERS_2027,
} from '../utils/attendanceRules';
import {
  buildDiagnosticoInconsistenciasSheetValues,
  runSchoolDataDiagnostics,
  SchoolDiagnosticReport,
} from '../utils/dataDiagnostics';

export const OFFICIAL_ADMIN_EMAIL = 'emebjfreitas@jundiai.sp.gov.br';
export const OFFICIAL_WORKSPACE_HOSTED_DOMAIN = 'educacao.jundiai.sp.gov.br';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.readonly',
];

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
const auth = (() => {
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
})();

// Provider limpo para autenticação Google padrão (mantido apenas por compatibilidade)
export const authLoginProvider = new GoogleAuthProvider();
authLoginProvider.setCustomParameters({
  prompt: 'select_account',
  include_granted_scopes: 'true',
});

// Provider unificado com todos os escopos de Google Drive e Google Sheets para autorização completa no login
export const driveProvider = new GoogleAuthProvider();
SCOPES.forEach((scope) => driveProvider.addScope(scope));
driveProvider.setCustomParameters({
  prompt: 'select_account',
  include_granted_scopes: 'true',
});

const provider = driveProvider;

let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedAccessTokenExpiresAtMs: number = 0;
let lastDriveAuthError: 'expired' | 'forbidden' | 'network' | null = null;

const SESSION_DRIVE_TOKEN_KEY = 'emeb_candelario_drive_session_token_2027';

const persistSessionDriveToken = (token: string | null, expiresAtMs: number): void => {
  if (typeof window === 'undefined') return;
  try {
    if (token && expiresAtMs > Date.now()) {
      window.sessionStorage.setItem(
        SESSION_DRIVE_TOKEN_KEY,
        JSON.stringify({ token, expiresAt: expiresAtMs })
      );
    } else {
      window.sessionStorage.removeItem(SESSION_DRIVE_TOKEN_KEY);
    }
  } catch {
    // Ignora falha de storage em modo restrito
  }
};

const hydrateSessionDriveToken = (): void => {
  if (cachedAccessToken && cachedAccessTokenExpiresAtMs > Date.now()) return;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_DRIVE_TOKEN_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { token?: unknown; expiresAt?: unknown };
    if (
      typeof parsed?.token === 'string' &&
      parsed.token.length > 0 &&
      typeof parsed?.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      cachedAccessToken = parsed.token;
      cachedAccessTokenExpiresAtMs = parsed.expiresAt;
    } else {
      window.sessionStorage.removeItem(SESSION_DRIVE_TOKEN_KEY);
    }
  } catch {
    // Ignora falha de leitura do sessionStorage
  }
};

hydrateSessionDriveToken();

const TOKEN_DEFAULT_TTL_MS = 54 * 60 * 1000; // 54 minutes safety window before Google's 60m expiry

const notifyDriveAuthUpdated = (hasValidToken: boolean): void => {
  if (typeof window === 'undefined') return;
  if (hasValidToken) googleSheetsRateLimitCooldownUntilMs = 0;
  window.dispatchEvent(
    new CustomEvent('emeb-drive-auth-updated', { detail: { hasValidToken } })
  );
};

export const subscribeToDriveAuthChange = (
  listener: (hasValidToken: boolean) => void
): (() => void) => {
  if (typeof window === 'undefined') return () => {};
  const handler = () => {
    listener(getDriveAuthState().hasValidToken);
  };
  window.addEventListener('emeb-drive-auth-updated', handler);
  return () => window.removeEventListener('emeb-drive-auth-updated', handler);
};

export const getDriveAuthState = (): {
  hasValidToken: boolean;
  isExpired: boolean;
  lastError: 'expired' | 'forbidden' | 'network' | null;
} => {
  const now = Date.now();
  const isExpired =
    Boolean(cachedAccessToken && cachedAccessTokenExpiresAtMs > 0 && now >= cachedAccessTokenExpiresAtMs) ||
    lastDriveAuthError === 'expired';
  return {
    hasValidToken: Boolean(cachedAccessToken && !isExpired && lastDriveAuthError !== 'forbidden'),
    isExpired,
    lastError: lastDriveAuthError,
  };
};

export const markDriveTokenExpiredOrForbidden = (status: number): void => {
  if (status === 401) {
    cachedAccessToken = null;
    cachedAccessTokenExpiresAtMs = 0;
    persistSessionDriveToken(null, 0);
    lastDriveAuthError = 'expired';
    notifyDriveAuthUpdated(false);
  } else if (status === 403) {
    lastDriveAuthError = 'forbidden';
    // 403 normalmente significa permissão/scope insuficiente. Não trate esse
    // token como pronto para novas escritas, senão a fila repete o mesmo erro.
    notifyDriveAuthUpdated(false);
  }
};

// Storage keys for non-sensitive resource IDs/URLs
const SHEET_ID_STORAGE_KEY = 'emeb_candelario_linked_spreadsheet_id_2027';
const SHEET_TITLE_STORAGE_KEY = 'emeb_candelario_linked_spreadsheet_title_2027';
const DRIVE_PHOTOS_URL_KEY = 'emeb_candelario_drive_photos_folder_url_2027';
const DRIVE_PHOTOS_ID_KEY = 'emeb_candelario_drive_photos_folder_id_2027';
const DRIVE_FICHAS_PDF_URL_KEY = 'emeb_candelario_drive_fichas_pdf_folder_url_2027';
const DRIVE_FICHAS_PDF_ID_KEY = 'emeb_candelario_drive_fichas_pdf_folder_id_2027';

export const OFFICIAL_FOLDER_NAME = 'Fotos Estudantes';
export const OFFICIAL_PHOTOS_FOLDER_ID =
  '1FzKx1qghv2_WhOjw7ttvbT_rvaTGYPpn';
export const OFFICIAL_PHOTOS_FOLDER_URL =
  `https://drive.google.com/drive/folders/${OFFICIAL_PHOTOS_FOLDER_ID}`;
export const OFFICIAL_FICHAS_PDF_FOLDER_NAME = 'Fichas Informativas';
export const OFFICIAL_FICHAS_PDF_FOLDER_ID =
  '1GDEdQuNfhc0vps4mZXv4LLv4kDLZnauJ';
export const OFFICIAL_FICHAS_PDF_FOLDER_URL =
  `https://drive.google.com/drive/folders/${OFFICIAL_FICHAS_PDF_FOLDER_ID}`;
export const OFFICIAL_SPREADSHEET_TITLE =
  'BD_Oficial_SED_EMEB_Joaquim_Candelario_2027';

export const extractDriveFileOrFolderId = (input: string): string => {
  if (!input) return '';
  const trimmed = input.trim();
  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
  if (fileMatch && fileMatch[1]) return fileMatch[1];
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  if (folderMatch && folderMatch[1]) return folderMatch[1];
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]+)/);
  if (idMatch && idMatch[1]) return idMatch[1];
  return trimmed;
};

export const DEFAULT_DRIVE_PHOTOS_FOLDER_URL = OFFICIAL_PHOTOS_FOLDER_URL;

export const getSavedFichasPdfDriveFolderInfo = (): {
  folderId: string;
  folderUrl: string;
} => {
  const folderId =
    localStorage.getItem(DRIVE_FICHAS_PDF_ID_KEY) ||
    OFFICIAL_FICHAS_PDF_FOLDER_ID;
  const folderUrl =
    localStorage.getItem(DRIVE_FICHAS_PDF_URL_KEY) ||
    `https://drive.google.com/drive/folders/${folderId}`;
  return { folderId, folderUrl };
};

export const saveFichasPdfDriveFolderUrl = (
  urlOrId: string,
  explicitFolderId?: string
): void => {
  const trimmed = urlOrId.trim();
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  const extractedId =
    explicitFolderId || (match && match[1]) || trimmed || OFFICIAL_FICHAS_PDF_FOLDER_ID;
  const fullUrl = trimmed.startsWith('http')
    ? trimmed
    : `https://drive.google.com/drive/folders/${extractedId}`;
  localStorage.setItem(DRIVE_FICHAS_PDF_ID_KEY, extractedId);
  localStorage.setItem(DRIVE_FICHAS_PDF_URL_KEY, fullUrl);
  pushCloudLinksToServer({
    fichasPdfFolderId: extractedId,
    fichasPdfFolderUrl: fullUrl,
  });
};

export const getSavedPhotosDriveFolderInfo = (): {
  folderId: string;
  folderUrl: string;
  isRealCreated: boolean;
} => {
  const rawStoredId = localStorage.getItem(DRIVE_PHOTOS_ID_KEY) || '';
  const rawStoredUrl = localStorage.getItem(DRIVE_PHOTOS_URL_KEY) || '';

  // Auto-migrate any empty or legacy placeholder folder to the official "Dados 2025 > Fotos Estudantes" folder
  const isLegacyOrGeneric =
    !rawStoredId ||
    rawStoredUrl === 'https://drive.google.com/drive/my-drive' ||
    rawStoredUrl.includes('my-drive');

  const folderId = isLegacyOrGeneric ? OFFICIAL_PHOTOS_FOLDER_ID : rawStoredId;
  const folderUrl = isLegacyOrGeneric
    ? OFFICIAL_PHOTOS_FOLDER_URL
    : rawStoredUrl || `https://drive.google.com/drive/folders/${folderId}`;

  if (isLegacyOrGeneric) {
    try {
      localStorage.setItem(DRIVE_PHOTOS_ID_KEY, OFFICIAL_PHOTOS_FOLDER_ID);
      localStorage.setItem(DRIVE_PHOTOS_URL_KEY, OFFICIAL_PHOTOS_FOLDER_URL);
    } catch {
      // ignore storage errors
    }
  }

  return {
    folderId,
    folderUrl,
    isRealCreated: true,
  };
};

export const getSavedPhotosDriveFolderUrl = (): string => {
  return getSavedPhotosDriveFolderInfo().folderUrl;
};

export const savePhotosDriveFolderUrl = (url: string, folderId?: string): void => {
  const trimmed = url.trim();
  const finalUrl = trimmed || DEFAULT_DRIVE_PHOTOS_FOLDER_URL;
  localStorage.setItem(DRIVE_PHOTOS_URL_KEY, finalUrl);
  let resolvedId = folderId || '';
  if (folderId) {
    localStorage.setItem(DRIVE_PHOTOS_ID_KEY, folderId);
  } else {
    const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      resolvedId = match[1];
      localStorage.setItem(DRIVE_PHOTOS_ID_KEY, match[1]);
    }
  }
  pushCloudLinksToServer({
    photosFolderId: resolvedId || localStorage.getItem(DRIVE_PHOTOS_ID_KEY) || '',
    photosFolderUrl: finalUrl,
  });
};

export const resolvePilotTabTitle = (sheetTitles: string[]): string => {
  if (!Array.isArray(sheetTitles) || sheetTitles.length === 0) {
    return OFFICIAL_PILOT_TAB;
  }
  const exact = sheetTitles.find((t) => t === OFFICIAL_PILOT_TAB);
  if (exact) return exact;
  const caseInsensitive = sheetTitles.find(
    (t) => t.trim().toUpperCase() === OFFICIAL_PILOT_TAB.toUpperCase()
  );
  if (caseInsensitive) return caseInsensitive;
  const partialPilot = sheetTitles.find((t) =>
    t.trim().toUpperCase().includes('LISTA PILOTO')
  );
  if (partialPilot) return partialPilot;
  const legacySed = sheetTitles.find((t) => t === 'SED_Matriculas_e_Frequencia');
  if (legacySed) return legacySed;
  return sheetTitles[0];
};

export const findOptionalSheetTab = (
  sheetTitles: string[],
  candidates: string[]
): string | null => {
  if (!Array.isArray(sheetTitles) || sheetTitles.length === 0) return null;
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[_\s]+/g, ' ')
      .trim();
  const normalizedCandidates = candidates.map(norm);
  for (const cand of normalizedCandidates) {
    const found = sheetTitles.find((t) => norm(t) === cand);
    if (found) return found;
  }
  return null;
};

const getOptionalReadApiKeyParam = (): string => {
  const key = (firebaseConfig as { apiKey?: string })?.apiKey;
  return key ? `key=${encodeURIComponent(key)}` : '';
};

const GOOGLE_API_READ_TIMEOUT_MS = 12_000;

const fetchGoogleApiRead = async (
  url: string,
  token: string | null,
  timeoutMs: number = GOOGLE_API_READ_TIMEOUT_MS
): Promise<Response> => {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    if (token) {
      return await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: controller?.signal,
      });
    }
    const keyParam = getOptionalReadApiKeyParam();
    if (!keyParam) {
      throw new Error('Autenticação Google necessária para ler a planilha.');
    }
    const separator = url.includes('?') ? '&' : '?';
    return await fetch(`${url}${separator}${keyParam}`, {
      cache: 'no-store',
      signal: controller?.signal,
    });
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        `Tempo limite (${Math.round(timeoutMs / 1000)}s) excedido ao consultar API do Google.`
      );
    }
    throw err;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
};

export const getSavedSpreadsheetInfo = (): {
  spreadsheetId: string;
  title: string;
  fullUrl: string;
  isRealCreated: boolean;
} => {
  const storedId = localStorage.getItem(SHEET_ID_STORAGE_KEY) || '';
  const resolvedId = storedId.trim() || OFFICIAL_SPREADSHEET_ID;
  if (!storedId.trim()) {
    try {
      localStorage.setItem(SHEET_ID_STORAGE_KEY, OFFICIAL_SPREADSHEET_ID);
      if (!localStorage.getItem(SHEET_TITLE_STORAGE_KEY)) {
        localStorage.setItem(SHEET_TITLE_STORAGE_KEY, OFFICIAL_SPREADSHEET_TITLE);
      }
    } catch {
      // ignore storage errors
    }
  }
  return {
    spreadsheetId: resolvedId,
    title:
      localStorage.getItem(SHEET_TITLE_STORAGE_KEY) ||
      OFFICIAL_SPREADSHEET_TITLE,
    fullUrl: `https://docs.google.com/spreadsheets/d/${resolvedId}/edit`,
    isRealCreated: true,
  };
};

export const saveSpreadsheetInfo = (spreadsheetId: string, title: string) => {
  localStorage.setItem(SHEET_ID_STORAGE_KEY, spreadsheetId);
  localStorage.setItem(SHEET_TITLE_STORAGE_KEY, title);
  pushCloudLinksToServer({
    spreadsheetId,
    spreadsheetTitle: title,
  });
};

export const extractSpreadsheetId = (input: string): string => {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
};

export const isAdminEditor = (userRole?: UserRole): boolean => {
  return userRole === 'admin';
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

const registerDriveTokenOnServer = (token: string | null) => {
  if (!token || typeof window === 'undefined' || !isBackendApiAvailable()) return;
  void getActiveUserAuthHeadersAsync()
    .then((headers) =>
      fetch('/api/school-state/drive-token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        credentials: 'include',
        body: JSON.stringify({ accessToken: token }),
      })
    )
    .catch(() => {});
};

export interface AuthEnvironmentInfo {
  isIOS: boolean;
  isIOSStandalone: boolean;
  isInAppBrowser: boolean;
  supportsFedCM: boolean;
}

export const detectAuthEnvironmentInfo = (): AuthEnvironmentInfo => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isIOS: false,
      isIOSStandalone: false,
      isInAppBrowser: false,
      supportsFedCM: false,
    };
  }
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;
  const isIOS =
    /iPad|iPhone|iPod/i.test(ua) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);
  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isDisplayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const isIOSStandalone =
    isIOS && (Boolean(navWithStandalone.standalone) || isDisplayStandalone);
  const isInAppBrowser =
    /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|Telegram|GSA\//i.test(ua);
  const supportsFedCM = 'IdentityCredential' in window;

  return {
    isIOS,
    isIOSStandalone,
    isInAppBrowser,
    supportsFedCM,
  };
};

interface GoogleCredentialResponse {
  credential?: string;
}

interface GooglePromptMomentNotification {
  isNotDisplayed?: () => boolean;
  isSkippedMoment?: () => boolean;
  isDismissedMoment?: () => boolean;
}

interface GoogleAccountsIdApi {
  initialize: (config: {
    client_id: string;
    callback: (response: GoogleCredentialResponse) => void;
    auto_select?: boolean;
    cancel_on_tap_outside?: boolean;
    use_fedcm_for_prompt?: boolean;
    itp_support?: boolean;
  }) => void;
  prompt: (listener?: (notification: GooglePromptMomentNotification) => void) => void;
}

interface GoogleOAuth2TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleOAuth2TokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
}

interface GoogleAccountsOAuth2Api {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    hint?: string;
    prompt?: string;
    include_granted_scopes?: boolean;
    callback: (response: GoogleOAuth2TokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }) => GoogleOAuth2TokenClient;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsIdApi;
        oauth2?: GoogleAccountsOAuth2Api;
      };
    };
  }
}

let gsiScriptPromise: Promise<boolean> | null = null;
let gsiInitializedClientId: string | null = null;

const loadGoogleIdentityServicesScript = (): Promise<boolean> => {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(false);
  }
  if (window.google?.accounts?.id || window.google?.accounts?.oauth2) {
    return Promise.resolve(true);
  }
  if (gsiScriptPromise) {
    return gsiScriptPromise;
  }
  gsiScriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener(
        'load',
        () => resolve(Boolean(window.google?.accounts?.id || window.google?.accounts?.oauth2)),
        { once: true }
      );
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () =>
      resolve(Boolean(window.google?.accounts?.id || window.google?.accounts?.oauth2));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });
  return gsiScriptPromise;
};

// A fila grava Sheets, fotos/PDFs no Drive e o manifesto em appDataFolder.
// Validar apenas scopes de leitura fazia o app parecer autenticado e falhar
// somente no momento da gravação (403), deixando a fila presa em retry.
const REQUIRED_LOGIN_WORKSPACE_SCOPES = [...SCOPES];

const verifyAccessTokenHasRequiredScopes = async (token: string): Promise<boolean> => {
  if (!token) return false;
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`,
      { signal: controller.signal }
    );
    window.clearTimeout(timer);
    if (!res.ok) return true; // Se tokeninfo indisponível temporariamente, não bloqueia token já emitido
    const data = (await res.json()) as { scope?: string };
    const granted = String(data?.scope || '');
    if (!granted) return true;
    return REQUIRED_LOGIN_WORKSPACE_SCOPES.every((reqScope) => granted.includes(reqScope));
  } catch {
    return true;
  }
};

const requestAccessTokenViaGisPopup = async (
  hintEmail?: string,
  promptOverride?: string
): Promise<{
  success: boolean;
  accessToken: string;
  userEmail: string;
}> => {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  const userEmail = (hintEmail || auth.currentUser?.email || '').trim();
  if (!clientId || promptOverride === 'none') {
    return { success: false, accessToken: '', userEmail };
  }
  const loaded = await loadGoogleIdentityServicesScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!loaded || !oauth2) {
    return { success: false, accessToken: '', userEmail };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { success: boolean; accessToken: string; userEmail: string }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };
    const timeoutId = window.setTimeout(() => {
      finish({ success: false, accessToken: '', userEmail });
    }, 60_000);

    try {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPES.join(' '),
        hint: userEmail || undefined,
        include_granted_scopes: true,
        callback: (resp: GoogleOAuth2TokenResponse) => {
          window.clearTimeout(timeoutId);
          if (resp?.access_token) {
            const ttlMs =
              typeof resp.expires_in === 'number' && resp.expires_in > 120
                ? (resp.expires_in - 120) * 1000
                : TOKEN_DEFAULT_TTL_MS;
            cachedAccessToken = resp.access_token;
            cachedAccessTokenExpiresAtMs = Date.now() + ttlMs;
            persistSessionDriveToken(cachedAccessToken, cachedAccessTokenExpiresAtMs);
            lastDriveAuthError = null;
            registerDriveTokenOnServer(cachedAccessToken);
            resetDrivePhotoFetchFailures();
            notifyDriveAuthUpdated(true);
            finish({ success: true, accessToken: resp.access_token, userEmail });
          } else {
            finish({ success: false, accessToken: '', userEmail });
          }
        },
        error_callback: () => {
          window.clearTimeout(timeoutId);
          finish({ success: false, accessToken: '', userEmail });
        },
      });
      client.requestAccessToken({
        prompt: promptOverride !== undefined ? promptOverride : userEmail ? '' : 'select_account',
        hint: userEmail || undefined,
      });
    } catch {
      window.clearTimeout(timeoutId);
      finish({ success: false, accessToken: '', userEmail });
    }
  });
};

export const signInWithGoogleIdToken = async (
  idToken: string
): Promise<{
  user: User;
  accessToken: string;
}> => {
  isSigningIn = true;
  try {
    const credential = GoogleAuthProvider.credential(idToken);
    const result = await signInWithCredential(auth, credential);
    return { user: result.user, accessToken: cachedAccessToken || '' };
  } finally {
    isSigningIn = false;
  }
};

export const initGoogleIdentityFedCM = async (
  onUserSignedIn: (user: User) => Promise<void> | void
): Promise<boolean> => {
  const clientId = (firebaseConfig as { oAuthClientId?: string }).oAuthClientId;
  if (!clientId) return false;

  const loaded = await loadGoogleIdentityServicesScript();
  const gsi = window.google?.accounts?.id;
  if (!loaded || !gsi) return false;

  if (gsiInitializedClientId !== clientId) {
    gsi.initialize({
      client_id: clientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      use_fedcm_for_prompt: true,
      itp_support: true,
      callback: async (response: GoogleCredentialResponse) => {
        if (!response?.credential) return;
        try {
          const signed = await signInWithGoogleIdToken(response.credential);
          await onUserSignedIn(signed.user);
        } catch {
          // Silent fallback to standard button flow
        }
      },
    });
    gsiInitializedClientId = clientId;
  }
  return true;
};

export const triggerGoogleIdentityPrompt = async (): Promise<'displayed' | 'unavailable'> => {
  const gsi = window.google?.accounts?.id;
  if (!gsi) return 'unavailable';
  return new Promise<'displayed' | 'unavailable'>((resolve) => {
    let settled = false;
    const finish = (outcome: 'displayed' | 'unavailable') => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };
    const timer = window.setTimeout(() => finish('unavailable'), 1800);
    try {
      gsi.prompt((notification: GooglePromptMomentNotification) => {
        window.clearTimeout(timer);
        if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
          finish('unavailable');
          return;
        }
        finish('displayed');
      });
    } catch {
      window.clearTimeout(timer);
      finish('unavailable');
    }
  });
};

class FirebaseAuthCodedError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'FirebaseAuthCodedError';
    this.code = code;
  }
}

export const checkGoogleRedirectResult = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  return null;
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      cachedAccessTokenExpiresAtMs = Date.now() + TOKEN_DEFAULT_TTL_MS;
      persistSessionDriveToken(cachedAccessToken, cachedAccessTokenExpiresAtMs);
      lastDriveAuthError = null;
      registerDriveTokenOnServer(cachedAccessToken);
      resetDrivePhotoFetchFailures();
      notifyDriveAuthUpdated(true);

      const hasAllScopes = await verifyAccessTokenHasRequiredScopes(credential.accessToken);
      if (!hasAllScopes) {
        await requestAccessTokenViaGisPopup(result.user.email || '', 'consent').catch(() => null);
      }
    } else {
      await requestAccessTokenViaGisPopup(result.user.email || '').catch(() => null);
    }
    return { user: result.user, accessToken: cachedAccessToken || '' };
  } catch (error: unknown) {
    const authErr = error as { code?: unknown; message?: unknown };
    const code = typeof authErr?.code === 'string' ? authErr.code : '';
    const msg = typeof authErr?.message === 'string' ? authErr.message : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/missing-initial-state' ||
      code === 'auth/web-storage-unsupported' ||
      msg.includes('missing initial state') ||
      msg.includes('sessionStorage')
    ) {
      throw new FirebaseAuthCodedError(
        code || 'auth/missing-initial-state',
        'O navegador ou modo Tela de Início isolou a sessão temporária da janela de login do Google. Abra o portal diretamente no navegador Safari ou Chrome para entrar.'
      );
    }
    throw error;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  hydrateSessionDriveToken();
  if (lastDriveAuthError === 'forbidden') {
    // Não reutilizar um token que já recebeu 403; solicitar outro token
    // permite recuperar concessões/escopos renovados sem recarregar o app.
    cachedAccessToken = null;
    cachedAccessTokenExpiresAtMs = 0;
    persistSessionDriveToken(null, 0);
    lastDriveAuthError = null;
  }
  if (
    cachedAccessToken &&
    cachedAccessTokenExpiresAtMs > 0 &&
    Date.now() >= cachedAccessTokenExpiresAtMs
  ) {
    cachedAccessToken = null;
    cachedAccessTokenExpiresAtMs = 0;
    persistSessionDriveToken(null, 0);
  }
  if (!cachedAccessToken && auth.currentUser?.email) {
    const silent = await requestAccessTokenViaGisPopup(auth.currentUser.email, 'none').catch(() => null);
    if (silent?.success && silent.accessToken) {
      cachedAccessToken = silent.accessToken;
      cachedAccessTokenExpiresAtMs = Date.now() + TOKEN_DEFAULT_TTL_MS;
      persistSessionDriveToken(cachedAccessToken, cachedAccessTokenExpiresAtMs);
      lastDriveAuthError = null;
    }
  }
  if (cachedAccessToken) {
    registerDriveTokenOnServer(cachedAccessToken);
  }
  return cachedAccessToken;
};

registerGoogleDriveTokenGetter(() => getAccessToken());

/**
 * Renovação interativa do token Google. Deve ser chamada diretamente de um toque do usuário
 * (o token expira em ~1h e a renovação silenciosa costuma falhar no Safari/iOS, deixando a fila parada).
 */
export const requestInteractiveWorkspaceToken = async (): Promise<boolean> => {
  hydrateSessionDriveToken();
  if (cachedAccessToken && cachedAccessTokenExpiresAtMs > Date.now()) return true;
  const email = auth.currentUser?.email || '';
  const res = await requestAccessTokenViaGisPopup(email, '').catch(() => null);
  return Boolean(res?.success && res.accessToken);
};

export const getCurrentGoogleUser = (): User | null => {
  return auth.currentUser;
};

export const logoutGoogle = async () => {
  await auth.signOut();
  cachedAccessToken = null;
  cachedAccessTokenExpiresAtMs = 0;
  persistSessionDriveToken(null, 0);
  lastDriveAuthError = null;
  notifyDriveAuthUpdated(false);
};

/**
 * Normalize student name or image filename for automatic photo matching
 * e.g. "RAUANNY GRAZIELLY DA SILVA LIMA.jpg" -> "RAUANNY GRAZIELLY DA SILVA LIMA"
 * e.g. "01_ALICE_DE_BARROS_PIRES (1).jpeg" -> "ALICE DE BARROS PIRES"
 * e.g. "G04A - 05 - BERNARDO HENRIQUE.HEIC" -> "BERNARDO HENRIQUE"
 */
export const normalizeStudentNameForPhoto = (raw: string): string => {
  if (!raw) return '';
  return raw
    .replace(/(\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|avif|svg|tif|tiff|pdf))+$/i, '')
    .replace(/\s*\(\d+\)\s*$/g, '') // remove Windows/Drive duplicate suffix like " (1)"
    .replace(/\s*[-_]?\s*C[OÓ]PIA.*$/i, '') // remove "- Cópia"
    .replace(/\s+at\s+\d+.*$/i, '') // remove WhatsApp timestamp suffix if any
    .replace(/^WHATSAPP\s+IMAGE[\s_.-]*/i, '')
    .replace(/^FOTO[\s_.-]+(DE[\s_.-]+|DO[\s_.-]+|DA[\s_.-]+)?/i, '')
    .replace(/^IMG[\s_.-]+/i, '')
    .replace(/^ALUN[OA][\s_.-]+/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/^(FICHA\s+INFORMATIVA\s*[-_]?\s*)/i, '')
    .replace(/^(GRUPO\s*0?[45]\s*[A-Z]|[1-5]\s*[º°o]?\s*ANO\s*[A-Z]|G0?[45][A-Z]|[1-5][A-Z])[\s_.-]+/i, '')
    .replace(/^(N[º°o]?\s*)?\d+[\s_.-]+/i, '')
    .replace(/^(N[º°o]?\s*)?\d+[\s_.-]+/i, '') // second pass in case of "G04A - 01 - NOME"
    .replace(/[_-]+/g, ' ')
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

/**
 * Strip Portuguese prepositions/articles (DE, DA, DO, DOS, DAS, E) for resilient name comparison
 * when a photo filename omits or adds a particle (e.g., "JOAO SILVA" vs "JOAO DA SILVA").
 */
export const normalizeStudentNameCoreTokens = (raw: string): string => {
  const base = normalizeStudentNameForPhoto(raw);
  if (!base) return '';
  const stopWords = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);
  return base
    .split(' ')
    .filter((t) => t && !stopWords.has(t))
    .join(' ');
};

/**
 * Converts any Google Drive file URL or ID into a reliable embeddable thumbnail URL
 */
export const toEmbeddableDrivePhotoUrl = (
  urlOrId?: string,
  thumbnailLink?: string
): string => {
  if (!urlOrId && (!thumbnailLink || !thumbnailLink.trim())) return '';
  const trimmed = (urlOrId || '').trim();
  if (trimmed.startsWith('data:image/')) return trimmed;
  if (trimmed.startsWith('blob:')) return trimmed;
  if (trimmed.includes('/drive/folders/')) {
    return '';
  }

  let driveId = '';
  const proxyMatch = trimmed.match(/\/api\/drive-photo\/([a-zA-Z0-9-_]+)/);
  if (proxyMatch && proxyMatch[1]) {
    driveId = proxyMatch[1];
  }
  const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
  if (fileMatch && fileMatch[1]) {
    driveId = fileMatch[1];
  }
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]+)/);
  if (idMatch && idMatch[1]) {
    driveId = idMatch[1];
  }
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) {
    driveId = trimmed;
  }

  if (driveId) {
    if (isBackendApiAvailable()) {
      return `/api/drive-photo/${driveId}`;
    }
    return `https://lh3.googleusercontent.com/d/${driveId}=w400`;
  }

  if (thumbnailLink && thumbnailLink.trim()) {
    return thumbnailLink.replace(/=s\d+/, '=s400');
  }
  if (trimmed.includes('googleusercontent.com')) {
    return trimmed.replace(/=s\d+/, '=s400');
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  return '';
};

export const formatShortTurmaCode = (className: string): string => {
  if (className.startsWith('GRUPO ')) {
    return className
      .replace('GRUPO 0', 'G')
      .replace('GRUPO ', 'G')
      .replace(/\s+/g, '');
  }
  if (className.includes('º ANO ')) {
    return className.replace('º ANO ', '').replace(/\s+/g, '');
  }
  return className;
};

/**
 * Exact 48 SED Columns (A to AV) + Attendance & Photo Columns (AW to BF)
 * Columns A..AV (indices 0..47): Master Student Data edited manually in Google Sheets
 * Columns AW..BF (indices 48..57): Attendance & Photo Link fed by App / Drive
 */
export const SED_48_HEADERS = [
  // 0..47: 48 Official SED Columns (Manual in Google Sheets -> Auto-updated in App)
  'TIPO DE ENSINO',
  'SÉRIE',
  'Nº CHAMADA',
  'ESTUDANTE',
  'RA',
  'DIG. RA',
  'UF RA',
  'DATA DE NASCIMENTO',
  'TIPO ALOCAÇÃO',
  'SITUAÇÃO',
  'DATA MOVIMENTAÇÃO',
  'CATEGORIA PROFISSIONAL CENSO',
  'DEFICIÊNCIA',
  'PÓS DATA CENSO',
  'TURMA',
  'PERÍODO',
  'DATA DE MATRÍCULA (SED)',
  'PROCEDÊNCIA ESCOLAR',
  'IRMÃOS',
  'IDADE',
  'ARQUIVO',
  'FILIAÇÃO 1',
  'FILIAÇÃO 2',
  'NOME SOCIAL',
  'GÊNERO',
  'TIPO SANGUÍNEO',
  'RAÇA/COR',
  'NACIONALIDADE',
  'PAÍS DE ORIGEM',
  'MUNICÍPIO DE NASCIMENTO',
  'CPF',
  'RG',
  'DATA EMISSÃO RG',
  'CARTÃO SUS',
  'NIS',
  'CEP',
  'LOGRADOURO',
  'N. RESIDENCIA',
  'COMPLEMENTO',
  'BAIRRO',
  'CIDADE',
  'UF',
  'TELEFONES',
  'E-MAIL GOOGLE',
  'E-MAIL MICROSOFT',
  'EMAIL MUNICIPAL',
  'ROTA DE ÔNIBUS',
  'SUCESSÃO ESCOLAR',
  // 48..63 (Columns AW..BL): Attendance, Photo & Nominal PDF Links, Manual Flags & Sync Timestamp
  'DIAS LETIVOS DO MÊS', // AW (col 49, idx 48)
  'DIAS NO RECORTE DA MATRÍCULA', // AX (col 50, idx 49)
  'FALTAS NO MÊS', // AY (col 51, idx 50)
  'QTD ATESTADOS APRESENTADOS', // AZ (col 52, idx 51)
  'PRESENÇAS NO PERÍODO', // BA (col 53, idx 52)
  '% FREQUÊNCIA NO RECORTE', // BB (col 54, idx 53)
  'LINK FOTO GOOGLE DRIVE', // BC (col 55, idx 54)
  'OBSERVAÇÕES / ATESTADOS', // BD (col 56, idx 55)
  'ID_TURMA', // BE (col 57, idx 56)
  'ID_ESTUDANTE', // BF (col 58, idx 57)
  'ID_FOTO_DRIVE', // BG (col 59, idx 58)
  'VINCULO_MANUAL_FOTO', // BH (col 60, idx 59)
  'ID_FICHA_PDF_DRIVE', // BI (col 61, idx 60)
  'LINK_FICHA_PDF_DRIVE', // BJ (col 62, idx 61)
  'SUBPASTA_FICHA_PDF', // BK (col 63, idx 62)
  'TIMESTAMP_ATUALIZACAO_MS', // BL (col 64, idx 63)
];

const isEducacaoInfantilClass = (cls: ClassGroup): boolean => {
  return (
    cls.name.toUpperCase().startsWith('GRUPO') ||
    cls.grade.toUpperCase().includes('INFANTIL')
  );
};

const buildNominalStageSheetValues = (
  classes: ClassGroup[],
  stage: 'EDUCACAO INFANTIL' | 'ENSINO FUNDAMENTAL',
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): any[][] => {
  const headers = [
    'SEGMENTO DE ENSINO',
    'ETAPA / SÉRIE',
    'TURMA',
    'TURNO',
    'SALA',
    'Nº CHAMADA',
    'NOME NOMINAL DO(A) ESTUDANTE',
    'RA',
    'DIG. RA',
    'UF RA',
    'DATA DE MATRÍCULA (SED)',
    'DATA DE MOVIMENTAÇÃO',
    'SITUAÇÃO DO RECORTE',
    'QTD DIAS LETIVOS DO MÊS',
    'QTD DIAS NO RECORTE DA MATRÍCULA',
    'QTD PRESENÇAS NO PERÍODO',
    '% PRESENÇA (FREQUÊNCIA)',
    'QTD TOTAL DE FALTAS NO MÊS',
    '% FALTAS SOBRE DIAS MATRICULADOS',
    'QTD ATESTADOS APRESENTADOS (FALTAS JUSTIFICADAS)',
    '% ATESTADOS SOBRE O TOTAL DE FALTAS',
    '% ATESTADOS SOBRE DIAS MATRICULADOS',
    'QTD FALTAS NÃO JUSTIFICADAS (SEM ATESTADO)',
    'STATUS DE FREQUÊNCIA',
    'OBSERVAÇÕES / DETALHE DO ATESTADO',
    'FILIAÇÃO 1 (NOME DA MÃE)',
    'FILIAÇÃO 2 (NOME DO PAI)',
    'TELEFONE DE CONTATO',
    'E-MAIL INSTITUCIONAL',
  ];

  const rows: any[][] = [headers];
  const stageClasses = classes.filter((cls) =>
    stage === 'EDUCACAO INFANTIL'
      ? isEducacaoInfantilClass(cls)
      : !isEducacaoInfantilClass(cls)
  );

  let totalDiasRecorte = 0;
  let totalPresencas = 0;
  let totalFaltas = 0;
  let totalAtestados = 0;
  let totalSemAtestado = 0;
  let totalEstudantes = 0;

  stageClasses.forEach((cls) => {
    const diasLetivosMes = cls.classesHeld || 20;
    const turnoLabel = cls.shift.replace('Turno ', '').toUpperCase();

    cls.students.forEach((s) => {
      const m = getStudentAttendanceMetrics(s, diasLetivosMes, calendar);
      const faltasSemAtestado = Math.max(0, m.faltas - m.atestados);
      const percentFaltas =
        m.diasLetivosMatriculados > 0
          ? Math.round((m.faltas / m.diasLetivosMatriculados) * 100)
          : 0;
      const percentAtestadosSobreFaltas =
        m.faltas > 0 ? Math.round((m.atestados / m.faltas) * 100) : 0;
      const percentAtestadosSobreDias =
        m.diasLetivosMatriculados > 0
          ? Math.round((m.atestados / m.diasLetivosMatriculados) * 100)
          : 0;

      totalEstudantes += 1;
      totalDiasRecorte += m.diasLetivosMatriculados;
      totalPresencas += m.presencas;
      totalFaltas += m.faltas;
      totalAtestados += m.atestados;
      totalSemAtestado += faltasSemAtestado;

      rows.push([
        stage,
        cls.grade,
        cls.name,
        turnoLabel,
        cls.room,
        s.number,
        s.name,
        s.ra || '',
        s.digRa || '',
        s.ufRa || 'SP',
        s.dataMatriculaSed || '03/02/2027',
        s.dataMovimentacao || '',
        m.recorteLabel,
        m.diasLetivosMes,
        m.diasLetivosMatriculados,
        m.presencas,
        `${m.frequenciaPercent}%`,
        m.faltas,
        `${percentFaltas}%`,
        m.atestados,
        `${percentAtestadosSobreFaltas}%`,
        `${percentAtestadosSobreDias}%`,
        faltasSemAtestado,
        m.faltas >= 4
          ? 'ALERTA DE INFREQUÊNCIA'
          : m.frequenciaPercent === 100
          ? '100% PRESENÇA'
          : 'REGULAR',
        s.notes || '',
        s.filiacao1 || s.guardianName || '',
        s.filiacao2 || '',
        s.telefones || s.guardianPhone || '',
        s.emailMunicipal || '',
      ]);
    });
  });

  if (totalEstudantes > 0) {
    const mediaPresenca =
      totalDiasRecorte > 0 ? Math.round((totalPresencas / totalDiasRecorte) * 100) : 100;
    const mediaFaltas =
      totalDiasRecorte > 0 ? Math.round((totalFaltas / totalDiasRecorte) * 100) : 0;
    const mediaAtestadosSobreFaltas =
      totalFaltas > 0 ? Math.round((totalAtestados / totalFaltas) * 100) : 0;
    const mediaAtestadosSobreDias =
      totalDiasRecorte > 0 ? Math.round((totalAtestados / totalDiasRecorte) * 100) : 0;

    rows.push([
      `TOTAL CONSOLIDADO — ${stage}`,
      `${stageClasses.length} TURMAS`,
      'TODAS',
      'MANHÃ + TARDE',
      '—',
      totalEstudantes,
      `TOTAL: ${totalEstudantes} ESTUDANTES TABULADOS`,
      '—',
      '—',
      '—',
      '—',
      '—',
      'SOMA DO SEGMENTO',
      20,
      totalDiasRecorte,
      totalPresencas,
      `${mediaPresenca}%`,
      totalFaltas,
      `${mediaFaltas}%`,
      totalAtestados,
      `${mediaAtestadosSobreFaltas}%`,
      `${mediaAtestadosSobreDias}%`,
      totalSemAtestado,
      `FREQUÊNCIA MÉDIA: ${mediaPresenca}%`,
      '—',
      '—',
      '—',
      '—',
      '—',
    ]);
  }

  return rows;
};

const buildSedSheetValues = (
  classes: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): any[][] => {
  const rows: any[][] = [SED_48_HEADERS];

  classes.forEach((cls) => {
    const diasLetivosMes = cls.classesHeld || 20;
    const shortTurma = formatShortTurmaCode(cls.name);
    const periodo = cls.shift === 'Turno Manhã' ? 'MANHÃ' : 'TARDE';

    cls.students.forEach((s) => {
      const m = getStudentAttendanceMetrics(s, diasLetivosMes, calendar);
      rows.push([
        s.tipoEnsino ||
          (cls.name.startsWith('GRUPO') ? 'EDUCACAO INFANTIL' : 'ENSINO FUNDAMENTAL'),
        s.serie || '1',
        s.number,
        s.name,
        s.ra || '',
        s.digRa || '',
        s.ufRa || 'SP',
        s.dataNascimento || '',
        s.tipoAlocacao || '',
        s.situacao === 'ATIVO' ? '' : s.situacao || '',
        s.dataMovimentacao || '',
        s.categoriaProfissionalCenso || '',
        s.deficiencia || '',
        s.posDataCenso || '',
        s.turma || shortTurma,
        s.periodo || periodo,
        s.dataMatriculaSed || '10/02/2027',
        s.procedenciaEscolar || '',
        s.irmaos || '',
        s.idade || '',
        s.arquivo || '',
        s.filiacao1 || s.guardianName || '',
        s.filiacao2 || '',
        s.nomeSocial || '',
        s.genero || '',
        s.tipoSanguineo || '',
        s.racaCor || '',
        s.nacionalidade || 'BRASILEIRA',
        s.paisOrigem || '',
        s.municipioNascimento || 'JUNDIAI - SP',
        s.cpf || '',
        s.rg || '',
        s.dataEmissaoRg || '',
        s.cartaoSus || '',
        s.nis || '',
        s.cep || '13.214-000',
        s.logradouro || '',
        s.numeroResidencia || '',
        s.complemento || '',
        s.bairro || '',
        s.cidade || 'JUNDIAI',
        s.uf || 'SP',
        s.telefones || s.guardianPhone || '',
        s.emailGoogle || '',
        s.emailMicrosoft || '',
        s.emailMunicipal || '',
        s.rotaOnibus || '',
        s.sucessaoEscolar || '',
        // Columns AW..BL (Attendance, Photo & PDF Links, Manual Flags & Sync Timestamp)
        m.diasLetivosMes,
        m.diasLetivosMatriculados,
        m.faltas,
        m.atestados,
        m.presencas,
        `${m.frequenciaPercent}%`,
        s.photoDriveUrl || '',
        s.notes || '',
        cls.id,
        s.id,
        s.photoDriveId || '',
        s.photoManualLink ? 'MANUAL' : 'AUTO',
        s.fichaPdfDriveId || '',
        s.fichaPdfDriveUrl || '',
        s.fichaPdfSubfolder || '',
        s.updatedAtMs || cls.updatedAtMs || 0,
      ]);
    });
  });

  return rows;
};

const buildBolsaFamiliaBimestralSheetValues = (
  classes: ClassGroup[]
): any[][] => {
  const bimesterLabels = OFFICIAL_BIMESTERS_2027.filter((b) => b.id !== 'anual');
  const headers = [
    'SEGMENTO',
    'TURMA',
    'PERÍODO',
    'Nº CHAMADA',
    'ESTUDANTE (ORDEM ALFABÉTICA)',
    'NIS (BOLSA FAMÍLIA)',
    'RA OFICIAL',
    'DATA NASCIMENTO',
    'META MÍNIMA LDB (%)',
    '1º BIM (FEV+MAR) %',
    '2º BIM (ABR+MAI) %',
    '3º BIM (JUN+JUL) %',
    '4º BIM (AGO+SET) %',
    '5º BIM (OUT+NOV) %',
    'TOTAL FALTAS ANO',
    'TOTAL ATESTADOS ANO',
    'POSSUI ATESTADO?',
    '% PRESENÇA CONSOLIDADA',
    'STATUS META MENSAL / BIMESTRAL',
    'PROVIDÊNCIA SISTEMA PRESENÇA MEC',
    'ID_TURMA',
    'ID_ESTUDANTE',
  ];

  const rows: any[][] = [headers];
  const allEntries: Array<{ cls: ClassGroup; student: Student }> = [];
  classes.forEach((cls) => {
    cls.students.forEach((student) => {
      allEntries.push({ cls, student });
    });
  });

  allEntries.sort((a, b) =>
    a.student.name.localeCompare(b.student.name, 'pt-BR', { sensitivity: 'base' })
  );

  allEntries.forEach(({ cls, student }) => {
    const annualRep = getStudentBimesterReport(student, cls, 'anual');
    const bimPercents = bimesterLabels.map((b) => {
      const rep = getStudentBimesterReport(student, cls, b.id);
      return `${rep.frequenciaBimestrePercent}%`;
    });

    rows.push([
      annualRep.isEducacaoInfantil ? 'EDUCACAO INFANTIL' : 'ENSINO FUNDAMENTAL',
      cls.name,
      annualRep.shift,
      student.number,
      student.name,
      student.nis || '—',
      student.ra ? `${student.ra}-${student.digRa || ''}` : '',
      student.dataNascimento || '',
      `${annualRep.minLegalPresencePercent}%`,
      ...bimPercents,
      annualRep.totalFaltasBimestre,
      annualRep.totalAtestadosBimestre,
      annualRep.totalAtestadosBimestre > 0
        ? `SIM (${annualRep.totalAtestadosBimestre})`
        : 'NÃO',
      `${annualRep.frequenciaBimestrePercent}%`,
      annualRep.isBelowLegalThresholdBimestre
        ? `ABAIXO DA META (<${annualRep.minLegalPresencePercent}%)`
        : `DENTRO DA META (≥${annualRep.minLegalPresencePercent}%)`,
      annualRep.bolsaFamiliaMotivoPadrao,
      cls.id,
      student.id,
    ]);
  });

  return rows;
};

const buildTurmasSheetValues = (
  classes: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): any[][] => {
  const headers = [
    'ID_TURMA',
    'TURMA',
    'CODIGO_SED',
    'TURNO',
    'ETAPA / SÉRIE',
    'SALA',
    'TOTAL ESTUDANTES',
    'DIAS LETIVOS MÊS ATUAL',
    'SOMA DIAS RECORTE MATRÍCULA',
    'FALTAS ACUMULADAS',
    'ATESTADOS APRESENTADOS',
    'PRESENÇAS ACUMULADAS',
    '% FREQUÊNCIA DA TURMA',
    'STATUS FECHAMENTO',
    'DIAS LETIVOS FEV',
    'DIAS LETIVOS MAR',
    'DIAS LETIVOS ABR',
    'DIAS LETIVOS MAI',
    'DIAS LETIVOS JUN',
    'DIAS LETIVOS JUL',
    'DIAS LETIVOS AGO',
    'DIAS LETIVOS SET',
    'DIAS LETIVOS OUT',
    'DIAS LETIVOS NOV',
    'DIAS LETIVOS DEZ',
    'TOTAL ANUAL DIAS LETIVOS (META 200)',
  ];

  const rows: any[][] = [headers];
  classes.forEach((c) => {
    const cm = getClassAttendanceMetrics(c, calendar);
    const monthlyCounts = MONTHLY_SCHOOL_DAYS_2027.map((m) =>
      c.monthlySchoolDays && typeof c.monthlySchoolDays[m.month] === 'number'
        ? c.monthlySchoolDays[m.month]
        : m.schoolDays
    );
    const totalAnual = monthlyCounts.reduce((acc, v) => acc + v, 0);

    rows.push([
      c.id,
      c.name,
      formatShortTurmaCode(c.name),
      c.shift,
      c.grade,
      c.room,
      c.totalStudents,
      cm.diasLetivosMes,
      cm.totalDiasMatriculadosTurma,
      cm.totalFaltasTurma,
      cm.totalAtestadosTurma,
      cm.totalPresencasTurma,
      `${cm.presenceRate}%`,
      c.isPending ? 'Pendente' : 'Concluído',
      ...monthlyCounts,
      totalAnual,
    ]);
  });
  return rows;
};

const buildCalendario200DiasValues = (
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): any[][] => {
  const rows: any[][] = [
    [
      'MÊS LETIVO',
      'NÚMERO DO MÊS',
      'DIAS LETIVOS OFICIAIS (META 200 DIAS)',
      'OBSERVAÇÃO / CALENDÁRIO SME JUNDIAÍ',
      '',
      'DATA (OUTUBRO)',
      'DIA DA SEMANA',
      'TIPO DO DIA',
      'DESCRIÇÃO OFICIAL',
    ],
  ];

  const maxLen = Math.max(MONTHLY_SCHOOL_DAYS_2027.length + 1, calendar.length);
  for (let i = 0; i < maxLen; i++) {
    const m = MONTHLY_SCHOOL_DAYS_2027[i];
    const isTotalRow = i === MONTHLY_SCHOOL_DAYS_2027.length;
    const d = calendar[i];

    const leftCols = m
      ? [
          m.month,
          m.monthNumber,
          m.schoolDays,
          'Aba Oficial de Alimentação dos 200 Dias Letivos',
        ]
      : isTotalRow
      ? ['TOTAL ANUAL OFICIAL', '', 200, 'SOMA EXATA = 200 DIAS LETIVOS (LDB / SME)']
      : ['', '', '', ''];

    const rightCols = d
      ? [
          d.date,
          d.dayOfWeek,
          d.type === 'dia_letivo'
            ? 'Dia Letivo'
            : d.type === 'sabado_letivo'
            ? 'Sábado Letivo'
            : d.type === 'feriado'
            ? 'Feriado'
            : 'Recesso',
          d.description,
        ]
      : ['', '', '', ''];

    rows.push([...leftCols, '', ...rightCols]);
  }

  return rows;
};

const buildFaltasConsecutivasSheetValues = (
  classes: ClassGroup[]
): any[][] => {
  const headers = [
    'TURMA',
    'PERÍODO',
    'PROFESSOR(A) PEB I',
    'Nº CHAMADA',
    'ESTUDANTE',
    'RA',
    'DIAS DE FALTA CONSECUTIVA (3+ DIAS SEGUIDOS)',
    'QTD DIAS SEGUIDOS',
    'DATA DO AVISO PELO PEB I',
    'RESPONSÁVEL (MÃE / PAI)',
    'TELEFONE / WHATSAPP',
    'DEVOLUTIVA DA SECRETARIA / FEEDBACK DA FAMÍLIA',
    'DATA DA DEVOLUTIVA',
    'ID_TURMA',
    'ID_ESTUDANTE',
    'ID_OCORRENCIA',
    'SEQUÊNCIA NO ANO',
  ];

  const rows: any[][] = [headers];

  classes.forEach((cls) => {
    const periodo = cls.shift.replace('Turno ', '').toUpperCase();
    cls.students.forEach((s) => {
      const alert = s.consecutiveAbsenceAlert;
      if (!alert) return;

      const occurrences =
        alert.occurrences && alert.occurrences.length > 0
          ? alert.occurrences
          : alert.active || (alert.selectedDates && alert.selectedDates.length > 0) || alert.familyFeedback
          ? [
              {
                id: `${s.id}_occ_1`,
                sequenceNumber: 1,
                selectedDates: alert.selectedDates || [],
                reportedAt: alert.reportedAt || '',
                reportedByTeacher: alert.reportedByTeacher || cls.teacherName || 'PEB I',
                familyFeedback: alert.familyFeedback || '',
                feedbackUpdatedAt: alert.feedbackUpdatedAt || '',
              },
            ]
          : [];

      occurrences.forEach((occ, idx) => {
        const datesList = occ.selectedDates || [];
        if (datesList.length === 0 && !occ.familyFeedback) return;
        const seqNum = occ.sequenceNumber || idx + 1;

        rows.push([
          cls.name,
          periodo,
          occ.reportedByTeacher || cls.teacherName || 'PEB I',
          s.number,
          s.name,
          s.ra ? `${s.ra}-${s.digRa || ''}` : '',
          datesList.join(', '),
          datesList.length,
          occ.reportedAt || '',
          s.filiacao1 || s.guardianName || '',
          s.telefones || s.guardianPhone || '',
          occ.familyFeedback || '',
          occ.feedbackUpdatedAt || '',
          cls.id,
          s.id,
          occ.id || `${s.id}_occ_${seqNum}`,
          `${seqNum}ª Ocorrência`,
        ]);
      });
    });
  });

  return rows;
};

const buildEmailsPermitidosValues = (
  users?: AuthorizedUser[]
): any[][] => {
  const list = users || getStoredAuthorizedUsers();
  const headers = [
    'Nº',
    'E-MAIL INSTITUCIONAL PERMITIDO (GOOGLE WORKSPACE)',
    'NOME DO SERVIDOR / EDUCADOR',
    'NÍVEL DE ACESSO CONCEDIDO',
    'TURMA VINCULADA (LIMITE)',
    'STATUS DA CONTA',
    'DATA DE CADASTRO',
    'TOTAL DE ACESSOS',
    'TEMPO TOTAL DE USO',
    'TEMPO ÚLTIMA SESSÃO',
    'ÚLTIMO ACESSO (LOGIN)',
    'ÚLTIMA ATIVIDADE / PULSO',
    'ÚLTIMA TELA VISITADA',
    'IDS_TURMAS_VINCULADAS_SISTEMA',
    'TIMESTAMP_EDICAO_MS',
  ];
  const rows: any[][] = [headers];
  list.forEach((u, idx) => {
    const classIdsStr =
      u.role === 'usuario'
        ? u.assignedClassIds && u.assignedClassIds.length > 0
          ? u.assignedClassIds.join(',')
          : u.assignedClassId || 'g04a'
        : 'all';
    rows.push([
      idx + 1,
      u.email,
      u.name,
      u.role === 'admin'
        ? 'ADMIN (Acesso Pleno)'
        : u.role === 'usuario'
        ? 'PEB I (Limitado à Turma)'
        : 'PEB II (Somente Visualização)',
      u.assignedClassName,
      u.active ? 'AUTORIZADO' : 'BLOQUEADO',
      u.createdAt,
      u.totalAccessCount || 0,
      formatDurationHuman(u.totalDurationSeconds),
      formatDurationHuman(u.lastSessionDurationSeconds),
      u.lastLoginAt || 'Nunca acessou',
      u.lastActiveAt || '—',
      u.lastScreenVisited || '—',
      classIdsStr,
      u.updatedAtMs || 0,
    ]);
  });
  return rows;
};

const buildMonitoramentoAcessosValues = (
  logs?: UserAccessSessionLog[]
): any[][] => {
  const list = logs || getStoredAccessSessionLogs();
  const headers = [
    'Nº SESSÃO',
    'E-MAIL INSTITUCIONAL',
    'NOME DO SERVIDOR / EDUCADOR',
    'PERFIL',
    'TURMA VINCULADA',
    'DATA / HORA DE ENTRADA (LOGIN)',
    'ÚLTIMO PULSO / SAÍDA',
    'TEMPO DE ACESSO (FORMATADO)',
    'TEMPO DE ACESSO (SEGUNDOS)',
    'ÚLTIMA TELA',
    'STATUS DA SESSÃO',
  ];
  const rows: any[][] = [headers];
  list.forEach((l, idx) => {
    rows.push([
      idx + 1,
      l.email,
      l.name,
      l.role === 'admin' ? 'ADMIN' : l.role === 'usuario' ? 'PEB I' : 'PEB II',
      l.assignedClassName,
      new Date(l.loginTimeISO).toLocaleString('pt-BR'),
      new Date(l.logoutTimeISO || l.lastHeartbeatISO).toLocaleString('pt-BR'),
      formatDurationHuman(l.durationSeconds),
      l.durationSeconds,
      l.lastScreen || 'Turmas',
      l.logoutTimeISO ? 'Encerrada' : 'Ativa / Recente',
    ]);
  });
  return rows;
};

const cachedSheetsDriveCall = <T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  ttlMs = 25_000,
  forceRefresh = false
): Promise<T> => runWithCacheAndDedupe(`sheets_drive:${cacheKey}`, ttlMs, fetcher, { forceRefresh });

export const ensureOfficialSpreadsheetId = async (): Promise<string> => {
  const saved = getSavedSpreadsheetInfo();
  if (saved.spreadsheetId) return saved.spreadsheetId;
  saveSpreadsheetInfo(OFFICIAL_SPREADSHEET_ID, OFFICIAL_SPREADSHEET_TITLE);
  return OFFICIAL_SPREADSHEET_ID;
};

// Single-flight queue state for Authorized Users & Session Logs Google Sheet sync
let isSyncingUsersToSheet = false;
let pendingUsersSheetPayload: {
  users?: AuthorizedUser[];
  sessionLogs?: UserAccessSessionLog[];
} | null = null;

export const hasPendingUsersSheetSync = (): boolean => {
  return pendingUsersSheetPayload !== null;
};

export const syncAuthorizedUsersToGoogleSheet = async (
  users?: AuthorizedUser[],
  sessionLogs?: UserAccessSessionLog[]
): Promise<boolean> => {
  invalidateRequestCache('sheets_drive:');
  // Coalesce latest snapshot into single-flight slot (never duplicates rows or concurrent requests)
  pendingUsersSheetPayload = {
    users: users || pendingUsersSheetPayload?.users,
    sessionLogs: sessionLogs || pendingUsersSheetPayload?.sessionLogs,
  };

  if (isSyncingUsersToSheet) {
    return false;
  }

  isSyncingUsersToSheet = true;
  const currentPayload = pendingUsersSheetPayload;

  try {
    const token = await getAccessToken();
    if (!token) {
      throw new Error('Sessão Google ausente ou expirada — aguardando reconexão');
    }
    const spreadsheetId = await ensureOfficialSpreadsheetId();
    if (!spreadsheetId) {
      throw new Error('Planilha oficial ainda não localizada — aguardando próximo ciclo (5s)');
    }

    const meta = await fetchSpreadsheetMetadata(spreadsheetId);
    const missingTabs: any[] = [];
    ['Emails_Permitidos_2027', 'Monitoramento_Acessos_2027'].forEach((tName) => {
      if (!meta.sheetTitles.includes(tName)) {
        missingTabs.push({
          addSheet: {
            properties: {
              title: tName,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        });
      }
    });

    if (missingTabs.length > 0) {
      const tabRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}:batchUpdate`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ requests: missingTabs }),
        }
      );
      if (!tabRes.ok) {
        markDriveTokenExpiredOrForbidden(tabRes.status);
        throw new Error(`Falha ao criar abas de acesso (${tabRes.status})`);
      }
      invalidateSpreadsheetMetaCache(spreadsheetId);
    }

    // Clear existing data rows before writing so removed users or rotated logs never leave ghost/duplicate rows
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchClear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ranges: [
            'Emails_Permitidos_2027!A2:O1000',
            'Monitoramento_Acessos_2027!A2:K1000',
          ],
        }),
      }
    ).catch(() => {});

    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            {
              range: 'Emails_Permitidos_2027!A1',
              values: buildEmailsPermitidosValues(currentPayload?.users),
            },
            {
              range: 'Monitoramento_Acessos_2027!A1',
              values: buildMonitoramentoAcessosValues(currentPayload?.sessionLogs),
            },
          ],
        }),
      }
    );

    if (!writeRes.ok) {
      markDriveTokenExpiredOrForbidden(writeRes.status);
      throw new Error(`Falha ao atualizar abas de acesso (${writeRes.status})`);
    }

    // Clear pending slot only if no newer payload arrived while in-flight
    if (pendingUsersSheetPayload === currentPayload) {
      pendingUsersSheetPayload = null;
    }
    cachedUsersSheetRows = null;
    cachedReadUsersResult = null;
    markSyncOperationSuccess('save_users');
    return true;
  } catch (e: any) {
    // Keep pendingUsersSheetPayload intact so the next 5s heartbeat retries automatically
    enqueuePendingSyncOperation(
      'save_users',
      'Sincronização de Acessos e Sessões na Planilha Google',
      e?.message || 'Falha de rede — aguardando próximo ciclo (5s)'
    );
    console.warn('Fila de sync (Acessos): será retentada no próximo pulso de 5s:', e);
    return false;
  } finally {
    isSyncingUsersToSheet = false;
  }
};

export const readAuthorizedUsersFromGoogleSheet = async (
  currentUsers: AuthorizedUser[],
  classes: ClassGroup[]
): Promise<AuthorizedUser[] | null> => {
  if (Date.now() < googleSheetsRateLimitCooldownUntilMs) {
    return cachedReadUsersResult?.users || null;
  }
  if (cachedReadUsersResult && Date.now() - cachedReadUsersResult.cachedAtMs < 35000) {
    return cachedReadUsersResult.users;
  }
  const token = await getAccessToken();
  const hasApiKey = Boolean(getOptionalReadApiKeyParam());
  if (!token && !hasApiKey) return cachedReadUsersResult?.users || null;
  const spreadsheetId = await ensureOfficialSpreadsheetId();
  if (!spreadsheetId) return cachedReadUsersResult?.users || null;

  try {
    let rows: any[][] = [];
    if (
      cachedUsersSheetRows &&
      cachedUsersSheetRows.spreadsheetId === spreadsheetId &&
      Date.now() - cachedUsersSheetRows.cachedAtMs < 35000
    ) {
      rows = cachedUsersSheetRows.rows;
    } else {
      const meta = await fetchSpreadsheetMetadata(spreadsheetId);
      if (!meta.sheetTitles.includes('Emails_Permitidos_2027')) return null;

      const res = await fetchGoogleApiRead(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values/${encodeURIComponent('Emails_Permitidos_2027!A2:O500')}`,
        token
      );
      if (!res.ok) {
        if (res.status === 429 || (res.status === 403 && token)) {
          googleSheetsRateLimitCooldownUntilMs = Date.now() + 60000;
        }
        return cachedReadUsersResult?.users || null;
      }
      const data = await res.json();
      rows = data.values || [];
    }
    if (rows.length === 0) return null;

    const parseDurationToSeconds = (str: string): number => {
      const clean = String(str || '').trim();
      if (!clean || clean === '0s' || clean === '—') return 0;
      let total = 0;
      const hMatch = clean.match(/(\d+)\s*h/i);
      const mMatch = clean.match(/(\d+)\s*m/i);
      const sMatch = clean.match(/(\d+)\s*s/i);
      if (hMatch) total += parseInt(hMatch[1], 10) * 3600;
      if (mMatch) total += parseInt(mMatch[1], 10) * 60;
      if (sMatch) total += parseInt(sMatch[1], 10);
      return total;
    };

    const existingMap = new Map<string, AuthorizedUser>();
    currentUsers.forEach((u) => {
      existingMap.set(u.email.trim().toLowerCase(), u);
    });

    const parsedUsers: AuthorizedUser[] = [];
    rows.forEach((r, idx) => {
      const email = String(r[1] || '')
        .trim()
        .toLowerCase();
      if (!email || !email.includes('@')) return;

      const name = String(r[2] || '').trim() || email.split('@')[0];
      const roleStr = String(r[3] || '')
        .trim()
        .toUpperCase();
      const turmaStr = String(r[4] || '').trim();
      const statusStr = String(r[5] || '')
        .trim()
        .toUpperCase();
      const createdAt = String(r[6] || '03/02/2027').trim();

      const prev = existingMap.get(email);
      const sheetUpdatedAtMs = parseInt(String(r[14] || '0'), 10) || 0;
      const localUpdatedAtMs = prev?.updatedAtMs || 0;
      // Preserve local Admin changes whenever localUpdatedAtMs >= sheetUpdatedAtMs and localUpdatedAtMs > 0
      const preferLocalConfig =
        localUpdatedAtMs > 0 && localUpdatedAtMs >= sheetUpdatedAtMs;

      const sheetRole: UserRole = roleStr.includes('ADMIN')
        ? 'admin'
        : roleStr.includes('PEB II') || roleStr.includes('VISUALIZA')
        ? 'peb2'
        : 'usuario';

      const role: UserRole = preferLocalConfig && prev ? prev.role : sheetRole;

      let assignedClassIds: string[] = [];
      let assignedClassNames: string[] = [];
      let assignedClassId = prev?.assignedClassId || 'g04a';
      let assignedClassName =
        (preferLocalConfig && prev?.assignedClassName) ||
        turmaStr ||
        prev?.assignedClassName ||
        'GRUPO 04 A (Manhã)';

      if (role === 'usuario') {
        if (preferLocalConfig && prev) {
          const rawIds =
            prev.assignedClassIds && prev.assignedClassIds.length > 0
              ? prev.assignedClassIds
              : prev.assignedClassId && prev.assignedClassId !== 'all'
              ? [prev.assignedClassId]
              : ['g04a'];
          const matchedClasses = rawIds
            .map((id) => classes.find((c) => c.id === id))
            .filter((c): c is ClassGroup => Boolean(c));
          if (matchedClasses.length > 0) {
            assignedClassIds = matchedClasses.map((c) => c.id);
            assignedClassNames = matchedClasses.map(
              (c) => `${c.name} (${c.shift.replace('Turno ', '')})`
            );
            assignedClassId = assignedClassIds[0];
            assignedClassName = assignedClassNames.join(' + ');
          }
        } else {
          const rawClassIdsCol = String(r[13] || '').trim();
          const candidateTokens = rawClassIdsCol
            ? rawClassIdsCol
                .split(/[,;+|]/)
                .map((s) => s.trim())
                .filter(Boolean)
            : turmaStr
                .split(/[+;,]/)
                .map((s) => s.trim())
                .filter(Boolean);

          const matchedClasses: ClassGroup[] = [];
          candidateTokens.forEach((tok) => {
            const cleanTok = tok.toUpperCase();
            const found = classes.find((c) => {
              const cleanName = c.name.toUpperCase();
              return (
                c.id.toLowerCase() === tok.toLowerCase() ||
                cleanTok.startsWith(cleanName) ||
                cleanTok === cleanName
              );
            });
            if (found && !matchedClasses.some((m) => m.id === found.id)) {
              matchedClasses.push(found);
            }
          });

          if (matchedClasses.length > 0) {
            assignedClassIds = matchedClasses.map((c) => c.id);
            assignedClassNames = matchedClasses.map(
              (c) => `${c.name} (${c.shift.replace('Turno ', '')})`
            );
            assignedClassId = assignedClassIds[0];
            assignedClassName = assignedClassNames.join(' + ');
          } else if (prev?.assignedClassIds && prev.assignedClassIds.length > 0) {
            assignedClassIds = prev.assignedClassIds;
            assignedClassNames = prev.assignedClassNames || [prev.assignedClassName];
            assignedClassId = prev.assignedClassId;
            assignedClassName = prev.assignedClassName;
          }
        }
      } else {
        assignedClassId = 'all';
        assignedClassIds = ['all'];
        assignedClassName =
          role === 'admin'
            ? 'Todas as 40 Turmas (Acesso Pleno)'
            : 'Todas as Turmas (Somente Visualização)';
        assignedClassNames = [assignedClassName];
      }

      const sheetAccessCount = parseInt(String(r[7] || ''), 10) || 0;
      const sheetTotalSecs = parseDurationToSeconds(String(r[8] || ''));
      const sheetLastSecs = parseDurationToSeconds(String(r[9] || ''));

      parsedUsers.push({
        id: prev?.id || `usr-sheet-${idx + 1}`,
        email,
        name: (preferLocalConfig && prev?.name) || name,
        role,
        assignedClassId,
        assignedClassName,
        assignedClassIds,
        assignedClassNames,
        active: preferLocalConfig && prev ? prev.active : !statusStr.includes('BLOQUEADO'),
        createdAt,
        updatedAtMs: Math.max(localUpdatedAtMs, sheetUpdatedAtMs),
        totalAccessCount: Math.max(sheetAccessCount, prev?.totalAccessCount || 0),
        totalDurationSeconds: Math.max(
          sheetTotalSecs,
          prev?.totalDurationSeconds || 0
        ),
        lastSessionDurationSeconds: Math.max(
          sheetLastSecs,
          prev?.lastSessionDurationSeconds || 0
        ),
        lastLoginAt:
          prev?.lastLoginAt ||
          (String(r[10] || '').trim() !== 'Nunca acessou'
            ? String(r[10] || '').trim()
            : undefined),
        lastActiveAt:
          prev?.lastActiveAt ||
          (String(r[11] || '').trim() !== '—' ? String(r[11] || '').trim() : undefined),
        lastScreenVisited:
          prev?.lastScreenVisited ||
          (String(r[12] || '').trim() !== '—' ? String(r[12] || '').trim() : undefined),
      });
    });

    if (parsedUsers.length > 0) {
      cachedReadUsersResult = {
        users: parsedUsers,
        cachedAtMs: Date.now(),
      };
      return parsedUsers;
    }
    return null;
  } catch (e) {
    console.warn('Aviso ao ler Emails_Permitidos_2027:', e);
    return cachedReadUsersResult?.users || null;
  }
};

export const readSessionLogsFromGoogleSheet = async (): Promise<
  UserAccessSessionLog[] | null
> => {
  if (Date.now() < googleSheetsRateLimitCooldownUntilMs) {
    return cachedReadLogsResult?.logs || null;
  }
  if (cachedReadLogsResult && Date.now() - cachedReadLogsResult.cachedAtMs < 35000) {
    return cachedReadLogsResult.logs;
  }
  const token = await getAccessToken();
  if (!token) return cachedReadLogsResult?.logs || null;
  const spreadsheetId = await ensureOfficialSpreadsheetId();
  if (!spreadsheetId) return cachedReadLogsResult?.logs || null;

  try {
    const meta = await fetchSpreadsheetMetadata(spreadsheetId);
    if (!meta.sheetTitles.includes('Monitoramento_Acessos_2027')) return null;

    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent('Monitoramento_Acessos_2027!A2:K300')}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      if (res.status === 429 || res.status === 403) {
        googleSheetsRateLimitCooldownUntilMs = Date.now() + 60000;
      }
      return cachedReadLogsResult?.logs || null;
    }
    const data = await res.json();
    const rows: any[][] = data.values || [];
    if (rows.length === 0) return null;

    const logs: UserAccessSessionLog[] = [];
    rows.forEach((r, idx) => {
      const email = String(r[1] || '').trim().toLowerCase();
      if (!email) return;
      const name = String(r[2] || '').trim() || email;
      const roleStr = String(r[3] || '').toUpperCase();
      const role: UserRole = roleStr.includes('ADMIN')
        ? 'admin'
        : roleStr.includes('PEB II')
        ? 'peb2'
        : 'usuario';
      const assignedClassName = String(r[4] || '').trim();
      const durationSeconds = parseInt(String(r[7] || '0'), 10) || 0;
      const lastScreen = String(r[8] || '1. Turmas').trim();
      const statusStr = String(r[9] || '').toUpperCase();
      const isOnlineNow = statusStr.includes('ATIVA') || statusStr.includes('ONLINE');

      logs.push({
        id: `sheet-log-${idx + 1}-${email}`,
        email,
        name,
        role,
        assignedClassName,
        loginTimeISO: new Date().toISOString(),
        lastHeartbeatISO: new Date().toISOString(),
        logoutTimeISO: isOnlineNow ? undefined : new Date().toISOString(),
        durationSeconds,
        lastScreen,
        isOnlineNow,
      });
    });

    if (logs.length > 0) {
      cachedReadLogsResult = {
        logs,
        cachedAtMs: Date.now(),
      };
      return logs;
    }
    return null;
  } catch {
    return cachedReadLogsResult?.logs || null;
  }
};

/**
 * Ensures a SINGLE UNIQUE Folder in Google Drive (`application/vnd.google-apps.folder`).
 */
export const createRealPhotosFolderInDrive = async (): Promise<{
  folderId: string;
  folderUrl: string;
  folderName: string;
  alreadyExisted: boolean;
}> => {
  savePhotosDriveFolderUrl(OFFICIAL_PHOTOS_FOLDER_URL, OFFICIAL_PHOTOS_FOLDER_ID);
  return {
    folderId: OFFICIAL_PHOTOS_FOLDER_ID,
    folderUrl: OFFICIAL_PHOTOS_FOLDER_URL,
    folderName: OFFICIAL_FOLDER_NAME,
    alreadyExisted: true,
  };
};

// Cache for all discovered Photo files in the Fotos Estudantes Drive folder (1FzKx1qghv2_WhOjw7ttvbT_rvaTGYPpn)
const DISCOVERED_PHOTOS_STORAGE_KEY = 'emeb_candelario_discovered_drive_photos_2027_v1';

export interface DiscoveredDrivePhotoFile {
  id: string;
  name: string;
  normName: string;
  coreName: string;
  subfolderName: string;
  photoUrl: string;
  driveLink: string;
}

let inMemoryDrivePhotosCache: DiscoveredDrivePhotoFile[] | null = null;

export const getStoredDiscoveredDrivePhotos = (): DiscoveredDrivePhotoFile[] => {
  try {
    const raw = localStorage.getItem(DISCOVERED_PHOTOS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DiscoveredDrivePhotoFile[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        inMemoryDrivePhotosCache = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore read error
  }
  return inMemoryDrivePhotosCache || [];
};

export const saveStoredDiscoveredDrivePhotos = (
  files: DiscoveredDrivePhotoFile[]
): void => {
  inMemoryDrivePhotosCache = files;
  void persistDiscoveredPhotoUrlsToIndexedDb(
    files.map((f) => ({
      id: f.id,
      fileName: f.name,
      normalizedName: f.normName,
      photoUrl: f.photoUrl,
      driveLink: f.driveLink,
    }))
  );
  try {
    localStorage.setItem(DISCOVERED_PHOTOS_STORAGE_KEY, JSON.stringify(files));
    const { folderId, folderUrl } = getSavedPhotosDriveFolderInfo();
    pushCloudLinksToServer(
      {
        photosFolderId: folderId,
        photosFolderUrl: folderUrl,
      },
      undefined,
      files
    );
  } catch {
    // ignore storage quota
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('emeb-drive-media-updated'));
  }
};

export const findPhotoInDiscoveredCache = (
  studentName?: string,
  ra?: string,
  className?: string
): { photoUrl: string; driveLink: string } | undefined => {
  if (!studentName) return undefined;
  const cached = getStoredDiscoveredDrivePhotos();
  if (!cached || cached.length === 0) return undefined;

  const normName = normalizeStudentNameForPhoto(studentName);
  const coreName = normalizeStudentNameCoreTokens(studentName);
  if (!normName) return undefined;

  if (className) {
    const shortTurma = formatShortTurmaCode(className).toUpperCase();
    const upperClassName = className.toUpperCase();
    const inClass = cached.find((c) => {
      if (c.normName !== normName && (!coreName || c.coreName !== coreName)) return false;
      const subUp = (c.subfolderName || '').toUpperCase();
      return subUp.includes(upperClassName) || subUp.includes(shortTurma);
    });
    if (inClass) return { photoUrl: inClass.photoUrl, driveLink: inClass.driveLink };
  }

  const exact = cached.find((c) => c.normName === normName);
  if (exact) return { photoUrl: exact.photoUrl, driveLink: exact.driveLink };

  if (coreName) {
    const byCore = cached.find((c) => c.coreName === coreName);
    if (byCore) return { photoUrl: byCore.photoUrl, driveLink: byCore.driveLink };
  }

  const cleanRa = (ra || '').replace(/\D/g, '');
  if (cleanRa && cleanRa.length >= 6) {
    const byRa = cached.find(
      (c) => c.normName === cleanRa || c.normName.includes(cleanRa)
    );
    if (byRa) return { photoUrl: byRa.photoUrl, driveLink: byRa.driveLink };
  }

  if (coreName.length >= 6) {
    const studentTokens = coreName.split(' ').filter(Boolean);
    if (studentTokens.length >= 2) {
      const prefixMatches = cached.filter((c) => {
        if (!c.coreName || c.coreName.length < 6) return false;
        const fileTokens = c.coreName.split(' ').filter(Boolean);
        if (fileTokens.length < 2) return false;
        if (studentTokens[0] !== fileTokens[0]) return false;
        if (
          c.coreName.startsWith(coreName) ||
          coreName.startsWith(c.coreName)
        ) {
          return true;
        }
        const sameLast =
          studentTokens[studentTokens.length - 1] ===
          fileTokens[fileTokens.length - 1];
        const sameSecond = studentTokens[1] === fileTokens[1];
        if (sameLast && sameSecond) return true;
        // Also match if all tokens in the loose photo filename exist in the student's full name in order (e.g., "ALICE PIRES.jpg" -> "ALICE DE BARROS PIRES")
        if (
          sameLast &&
          fileTokens.every((ft) => studentTokens.includes(ft))
        ) {
          return true;
        }
        return false;
      });
      if (prefixMatches.length === 1) {
        return {
          photoUrl: prefixMatches[0].photoUrl,
          driveLink: prefixMatches[0].driveLink,
        };
      }
    }
  }

  return undefined;
};

/**
 * Sync student photos dropped into the Google Drive Folder (and any class subfolders inside it)!
 * Supports:
 * - Official Folder: Dados 2025 > Fotos Estudantes (1FzKx1qghv2_WhOjw7ttvbT_rvaTGYPpn)
 * - Subfolders inside the main Photos folder (e.g., GRUPO 04 A, 1º ANO A, etc.)
 * - Full pagination (nextPageToken) for 1000+ students
 * - Shared Drives (supportsAllDrives & includeItemsFromAllDrives)
 * - Global search fallback for images shared from external folders
 */
export const attachPhotosFromDiscoveredCache = (
  currentClasses: ClassGroup[]
): ClassGroup[] => {
  const cachedList = getStoredDiscoveredDrivePhotos();
  if (!cachedList || cachedList.length === 0) return currentClasses;

  return currentClasses.map((cls) => ({
    ...cls,
    students: cls.students.map((s) => {
      // Preserve explicit manual photo link chosen by user
      if (s.photoManualLink && s.photo) return s;

      // If student has a manually or previously linked photoDriveId in cache, resolve by ID first
      if (s.photoDriveId) {
        const byId = cachedList.find((c) => c.id === s.photoDriveId);
        if (byId) {
          return {
            ...s,
            photo: byId.photoUrl,
            photoDriveUrl: byId.driveLink || s.photoDriveUrl,
          };
        }
      }

      const hit = findPhotoInDiscoveredCache(
        s.estudante || s.name,
        s.ra,
        cls.name
      );
      if (hit) {
        return {
          ...s,
          photo:
            s.photo && s.photo.startsWith('data:image')
              ? s.photo
              : hit.photoUrl,
          photoDriveUrl: hit.driveLink || s.photoDriveUrl,
        };
      }
      return s;
    }),
  }));
};

export const attachNominalPdfsFromDiscoveredCache = (
  currentClasses: ClassGroup[]
): ClassGroup[] => {
  const cachedList = getStoredDiscoveredNominalPdfs();
  if (!cachedList || cachedList.length === 0) return currentClasses;

  const activePdfs = cachedList.filter((p) => {
    const up = (p.subfolderName || '').toUpperCase();
    return (
      !up.includes('INATIVO') &&
      !up.includes('DUPLICATA') &&
      !up.includes('ARQUIVAD')
    );
  });

  return currentClasses.map((cls) => {
    const shortTurma = formatShortTurmaCode(cls.name).toUpperCase();
    const upperClassName = cls.name.toUpperCase();

    return {
      ...cls,
      students: cls.students.map((s) => {
        const hasRealDrivePdfId = Boolean(
          s.fichaPdfDriveId && /^[a-zA-Z0-9-_]{18,}$/.test(s.fichaPdfDriveId.trim())
        );
        // Never overwrite a manual PDF association or existing valid Drive ID+URL pair
        if (s.fichaPdfManualLink && hasRealDrivePdfId) return s;
        if (hasRealDrivePdfId && s.fichaPdfDriveUrl && !s.fichaPdfDriveUrl.startsWith('/api/pdfs/')) {
          return s;
        }
        const rawStudentName = s.estudante || s.name;
        const normStudent = normalizeStudentNameForPhoto(rawStudentName);
        const coreStudent = normalizeStudentNameCoreTokens(rawStudentName);
        const normSocial = s.nomeSocial ? normalizeStudentNameForPhoto(s.nomeSocial) : '';
        const cleanRa = (s.ra || '').replace(/\D/g, '');
        if (!normStudent) return s;

        const exactInClass = activePdfs.find((p) => {
          const pdfCore = normalizeStudentNameCoreTokens(p.normalizedStudentName);
          const nameMatches =
            p.normalizedStudentName === normStudent ||
            Boolean(coreStudent && pdfCore && pdfCore === coreStudent);
          if (!nameMatches) return false;
          const subUp = (p.subfolderName || '').toUpperCase();
          return subUp.includes(upperClassName) || subUp.includes(shortTurma);
        });
        const hit =
          exactInClass ||
          activePdfs.find((p) => p.normalizedStudentName === normStudent) ||
          (coreStudent
            ? activePdfs.find(
                (p) => normalizeStudentNameCoreTokens(p.normalizedStudentName) === coreStudent
              )
            : undefined) ||
          (normSocial
            ? activePdfs.find((p) => p.normalizedStudentName === normSocial)
            : undefined) ||
          (cleanRa.length >= 6
            ? activePdfs.find(
                (p) =>
                  p.normalizedStudentName === cleanRa ||
                  p.normalizedStudentName.includes(cleanRa)
              )
            : undefined);

        if (hit) {
          return {
            ...s,
            fichaPdfDriveId: hit.id,
            fichaPdfDriveUrl: hit.webViewLink,
            fichaPdfSubfolder: hit.subfolderName,
          };
        }
        return s;
      }),
    };
  });
};

export const syncPhotosFromDriveFolder = async (
  currentClasses: ClassGroup[]
): Promise<{
  updatedClasses: ClassGroup[];
  matchedPhotosCount: number;
  totalDriveImagesFound: number;
}> => {
  invalidateRequestCache('sheets_drive:');
  const token = await getAccessToken();
  if (!token) {
    // Without an OAuth token, Drive folders cannot be listed cleanly; hydrate from discovered cache immediately!
    const cachedList = getStoredDiscoveredDrivePhotos();
    if (cachedList.length > 0) {
      let cachedMatched = 0;
      const hydrated = currentClasses.map((cls) => ({
        ...cls,
        students: cls.students.map((s) => {
          if (s.photoManualLink && s.photo) {
            cachedMatched++;
            return s;
          }
          const hit = findPhotoInDiscoveredCache(
            s.estudante || s.name,
            s.ra,
            cls.name
          );
          if (hit) {
            cachedMatched++;
            return {
              ...s,
              photo: hit.photoUrl,
              photoDriveUrl: hit.driveLink,
            };
          }
          return s;
        }),
      }));
      return {
        updatedClasses: hydrated,
        matchedPhotosCount: cachedMatched,
        totalDriveImagesFound: cachedList.length,
      };
    }
    return {
      updatedClasses: currentClasses,
      matchedPhotosCount: 0,
      totalDriveImagesFound: 0,
    };
  }

  const { folderId } = getSavedPhotosDriveFolderInfo();
  const targetFolderId = folderId || OFFICIAL_PHOTOS_FOLDER_ID;

  // Helper to fetch all pages of Drive files for a given query
  const fetchAllDriveFiles = async (
    rawQuery: string
  ): Promise<
    Array<{
      id: string;
      name: string;
      parents?: string[];
      webViewLink?: string;
      thumbnailLink?: string;
    }>
  > => {
    const all: Array<{
      id: string;
      name: string;
      parents?: string[];
      webViewLink?: string;
      thumbnailLink?: string;
    }> = [];
    let pageToken = '';
    let pageGuard = 0;

    do {
      pageGuard++;
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        rawQuery
      )}&fields=nextPageToken,files(id,name,parents,mimeType,shortcutDetails,webViewLink,thumbnailLink)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${tokenParam}`;

      const res = await fetchGoogleApiRead(url, token);
      if (!res.ok) {
        if (token) markDriveTokenExpiredOrForbidden(res.status);
        break;
      }
      const data = await res.json();
      if (Array.isArray(data.files)) {
        all.push(...data.files);
      }
      pageToken = data.nextPageToken || '';
    } while (pageToken && pageGuard < 15);

    return all;
  };

  const subfolderMap = new Map<string, string>(); // folderId -> folderName
  if (targetFolderId) {
    subfolderMap.set(targetFolderId, OFFICIAL_FOLDER_NAME);
    // Discover any class subfolders inside the Photos folder (all 40 classes, up to 2 levels)
    try {
      const subFolders = await fetchAllDriveFiles(
        `'${targetFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      subFolders.forEach((sf) => subfolderMap.set(sf.id, sf.name));

      if (subFolders.length > 0) {
        const subChunkSize = 20;
        const subChunks: Array<typeof subFolders> = [];
        for (let i = 0; i < subFolders.length; i += subChunkSize) {
          subChunks.push(subFolders.slice(i, i + subChunkSize));
        }
        const nestedBatches = await Promise.all(
          subChunks.map((subChunk) => {
            const subIds = subChunk.map((sf) => `'${sf.id}' in parents`).join(' or ');
            return fetchAllDriveFiles(
              `(${subIds}) and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
            );
          })
        );
        nestedBatches.flat().forEach((nf) => subfolderMap.set(nf.id, nf.name));
      }
    } catch {
      // ignore subfolder discovery error
    }
  }

  let driveFiles: Array<{
    id: string;
    name: string;
    parents?: string[];
    mimeType?: string;
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
    webViewLink?: string;
    thumbnailLink?: string;
  }> = [];

  // 1. Direct parallel query for ALL loose files inside the root Photos folder and subfolders
  if (targetFolderId) {
    const allFolderIds = Array.from(subfolderMap.keys());
    const chunkSize = 20;
    const chunks: string[][] = [];
    for (let i = 0; i < allFolderIds.length; i += chunkSize) {
      chunks.push(allFolderIds.slice(i, i + chunkSize));
    }
    const chunkResults = await Promise.all(
      chunks.map((chunk) => {
        const parentsClause = chunk.map((id) => `'${id}' in parents`).join(' or ');
        return fetchAllDriveFiles(
          `(${parentsClause}) and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
        );
      })
    );
    chunkResults.forEach((chunkFiles) => driveFiles.push(...chunkFiles));
  }

  // 2. Only fall back to a bounded 1-page image scan if the target folder yielded zero files
  if (driveFiles.length === 0) {
    try {
      const res = await fetchGoogleApiRead(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
          `mimeType contains 'image/' and trashed = false`
        )}&fields=files(id,name,parents,mimeType,shortcutDetails,webViewLink,thumbnailLink)&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token
      );
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.files)) {
          driveFiles.push(...data.files);
        }
      }
    } catch {
      // ignore fallback error
    }
  }

  // Filter out PDFs/Spreadsheets/Docs while keeping all loose image files or image filenames
  const validPhotoFiles = driveFiles.filter((f) => {
    const mt = (f.mimeType || '').toLowerCase();
    if (
      mt.includes('pdf') ||
      mt.includes('spreadsheet') ||
      mt.includes('document') ||
      mt.includes('presentation') ||
      mt.includes('folder')
    ) {
      return false;
    }
    if (mt.startsWith('image/')) return true;
    if (/\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|avif|tif|tiff)$/i.test(f.name)) {
      return true;
    }
    // If the file is directly inside the target Photos folder or one of its subfolders, treat it as a loose student photo
    if (targetFolderId && f.parents?.some((pid) => subfolderMap.has(pid))) {
      return true;
    }
    return false;
  });

  // Deduplicate by file id (preferring files inside targetFolderId or its subfolders)
  const uniqueFilesMap = new Map<string, (typeof validPhotoFiles)[number]>();
  validPhotoFiles.forEach((f) => {
    const resolvedId = f.shortcutDetails?.targetId || f.id;
    const isInsideOfficialFolder = Boolean(f.parents?.some((pid) => subfolderMap.has(pid)));
    if (!uniqueFilesMap.has(resolvedId) || isInsideOfficialFolder) {
      uniqueFilesMap.set(resolvedId, { ...f, id: resolvedId });
    }
  });
  const uniqueDriveFiles = Array.from(uniqueFilesMap.values());

  const candidates: DiscoveredDrivePhotoFile[] = [];
  const exactMap = new Map<string, DiscoveredDrivePhotoFile>();
  const coreMap = new Map<string, DiscoveredDrivePhotoFile>();

  uniqueDriveFiles.forEach((f) => {
    const norm = normalizeStudentNameForPhoto(f.name);
    if (!norm) return;
    const core = normalizeStudentNameCoreTokens(f.name);
    const parentId = f.parents?.find((pid) => subfolderMap.has(pid)) || f.parents?.[0] || '';
    const subfolderName = subfolderMap.get(parentId) || '';
    const photoUrl = toEmbeddableDrivePhotoUrl(f.id, f.thumbnailLink);
    const driveLink =
      f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`;

    const item: DiscoveredDrivePhotoFile = {
      id: f.id,
      name: f.name,
      normName: norm,
      coreName: core,
      subfolderName,
      photoUrl,
      driveLink,
    };
    candidates.push(item);
    // Prioritize files that are inside the official Photos folder (`subfolderName` present)
    if (!exactMap.has(norm) || subfolderName) {
      exactMap.set(norm, item);
    }
    if (core && (!coreMap.has(core) || subfolderName)) {
      coreMap.set(core, item);
    }
  });

  if (candidates.length > 0) {
    saveStoredDiscoveredDrivePhotos(candidates);
  }

  const findBestPhotoForStudent = (
    s: Student,
    className: string
  ): DiscoveredDrivePhotoFile | undefined => {
    const normName = normalizeStudentNameForPhoto(s.estudante || s.name);
    const coreName = normalizeStudentNameCoreTokens(s.estudante || s.name);
    const normSocial = s.nomeSocial ? normalizeStudentNameForPhoto(s.nomeSocial) : '';
    const shortTurma = formatShortTurmaCode(className).toUpperCase();
    const upperClassName = className.toUpperCase();

    // 1. Exact match inside the student's own class subfolder (if organized by subfolders)
    const exactInClass = candidates.find((c) => {
      if (c.normName !== normName && (! coreName || c.coreName !== coreName)) return false;
      const subUp = c.subfolderName.toUpperCase();
      return subUp.includes(upperClassName) || subUp.includes(shortTurma);
    });
    if (exactInClass) return exactInClass;

    // 2. Exact normalized name match
    const exact = exactMap.get(normName);
    if (exact) return exact;

    // 3. Particle-insensitive match (ignores DE, DA, DO, DOS, DAS, E differences)
    if (coreName && coreMap.has(coreName)) {
      return coreMap.get(coreName);
    }

    // 4. Social Name (Nome Social) match
    if (normSocial && exactMap.has(normSocial)) {
      return exactMap.get(normSocial);
    }

    // 5. RA match (e.g. photo named with RA number or "RA - NOME.jpg")
    const cleanRa = (s.ra || '').replace(/\D/g, '');
    if (cleanRa && cleanRa.length >= 6) {
      const byRa = candidates.find(
        (c) => c.normName === cleanRa || c.normName.includes(cleanRa)
      );
      if (byRa) return byRa;
    }

    // 6. Prefix / First+Last token match when a middle name was omitted or truncated in loose filename
    if (coreName.length >= 6) {
      const studentTokens = coreName.split(' ').filter(Boolean);
      if (studentTokens.length >= 2) {
        const prefixMatches = candidates.filter((c) => {
          if (!c.coreName || c.coreName.length < 6) return false;
          const fileTokens = c.coreName.split(' ').filter(Boolean);
          if (fileTokens.length < 2) return false;
          // First name must match exactly
          if (studentTokens[0] !== fileTokens[0]) return false;
          // Either one is a prefix of the other, or first + second + last tokens match
          if (
            c.coreName.startsWith(coreName) ||
            coreName.startsWith(c.coreName)
          ) {
            return true;
          }
          const sameLast =
            studentTokens[studentTokens.length - 1] ===
            fileTokens[fileTokens.length - 1];
          const sameSecond = studentTokens[1] === fileTokens[1];
          if (sameLast && sameSecond) return true;
          if (
            sameLast &&
            fileTokens.every((ft) => studentTokens.includes(ft))
          ) {
            return true;
          }
          return false;
        });
        if (prefixMatches.length === 1) {
          return prefixMatches[0];
        }
      }
    }

    return undefined;
  };

  let matchedPhotosCount = 0;

  const updatedClasses = currentClasses.map((cls) => {
    const updatedStudents = cls.students.map((s) => {
      // Respect manual photo link bound by user
      if (s.photoManualLink && s.photo) {
        matchedPhotosCount++;
        return s;
      }

      const matched = findBestPhotoForStudent(s, cls.name);

      if (matched) {
        matchedPhotosCount++;
        return {
          ...s,
          photo: matched.photoUrl,
          photoDriveId: matched.id,
          photoDriveUrl: matched.driveLink,
        };
      }

      // If student already has a photoDriveUrl in the spreadsheet (Col BC) but no `photo` thumbnail yet, derive it automatically!
      if (!s.photo && s.photoDriveUrl) {
        const derived = toEmbeddableDrivePhotoUrl(s.photoDriveUrl);
        if (derived) {
          matchedPhotosCount++;
          return {
            ...s,
            photo: derived,
          };
        }
      }

      return s;
    });

    return {
      ...cls,
      students: updatedStudents,
    };
  });

  return {
    updatedClasses,
    matchedPhotosCount,
    totalDriveImagesFound: uniqueDriveFiles.length,
  };
};

// Cache for all discovered PDF files in the Fichas Informativas Drive folder + subfolders
const DISCOVERED_PDFS_STORAGE_KEY = 'emeb_candelario_discovered_nominal_pdfs_2027_v1';

export const getStoredDiscoveredNominalPdfs = (): DriveNominalPdfFile[] => {
  try {
    const raw = localStorage.getItem(DISCOVERED_PDFS_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as DriveNominalPdfFile[];
  } catch {
    return [];
  }
};

export const saveStoredDiscoveredNominalPdfs = (files: DriveNominalPdfFile[]): void => {
  try {
    localStorage.setItem(DISCOVERED_PDFS_STORAGE_KEY, JSON.stringify(files));
    pushCloudLinksToServer(
      {
        fichasPdfFolderId: getSavedFichasPdfDriveFolderInfo().folderId,
        fichasPdfFolderUrl: getSavedFichasPdfDriveFolderInfo().folderUrl,
      },
      files
    );
  } catch {
    // ignore storage quota
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('emeb-drive-media-updated'));
  }
};

/**
 * Recursively scans the official "Fichas Informativas" Google Drive folder
 * (default ID: 1GDEdQuNfhc0vps4mZXv4LLv4kDLZnauJ) and all its subfolders
 * (GRUPO 04 A, GRUPO 04 B, ..., 1º ANO A, ..., 5º ANO C, INATIVOS, etc.)
 * to locate nominal PDF documents and automatically attach them to each Student!
 */
export const syncNominalPdfsFromDriveSubfolders = async (
  currentClasses: ClassGroup[],
  customRootFolderId?: string
): Promise<{
  updatedClasses: ClassGroup[];
  matchedPdfsCount: number;
  totalPdfFilesFound: number;
  subfoldersScannedCount: number;
  discoveredPdfs: DriveNominalPdfFile[];
}> => {
  invalidateRequestCache('sheets_drive:');
  const token = await getAccessToken();
  if (!token) {
    const hydratedFromCache = attachNominalPdfsFromDiscoveredCache(currentClasses);
    return {
      updatedClasses: hydratedFromCache,
      matchedPdfsCount: 0,
      totalPdfFilesFound: 0,
      subfoldersScannedCount: 0,
      discoveredPdfs: getStoredDiscoveredNominalPdfs(),
    };
  }

  const rootFolderId =
    customRootFolderId?.trim() || getSavedFichasPdfDriveFolderInfo().folderId;

  // 1. List all immediate subfolders inside the Fichas Informativas root folder (e.g., GRUPO 04 A, 1º ANO A, INATIVOS...)
  const qSubfolders = encodeURIComponent(
    `'${rootFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const subRes = await fetchGoogleApiRead(
    `https://www.googleapis.com/drive/v3/files?q=${qSubfolders}&fields=files(id,name)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    token
  );
  if (!subRes.ok) {
    markDriveTokenExpiredOrForbidden(subRes.status);
  }

  const subfolderMap = new Map<string, string>(); // folderId -> folderName
  subfolderMap.set(rootFolderId, 'Pasta Raiz (Fichas Informativas)');

  if (subRes.ok) {
    const subData = await subRes.json();
    const folders: Array<{ id: string; name: string }> = subData.files || [];
    folders.forEach((f) => {
      subfolderMap.set(f.id, f.name);
    });

    // Also check if any subfolder has nested subfolders (e.g. INATIVOS -> DUPLICATAS_ARQUIVADAS)
    const parentIds = folders.map((f) => f.id);
    if (parentIds.length > 0) {
      const chunked = parentIds.slice(0, 25);
      const qNested = encodeURIComponent(
        `(${chunked.map((id) => `'${id}' in parents`).join(' or ')}) and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
      );
      const nestedRes = await fetchGoogleApiRead(
        `https://www.googleapis.com/drive/v3/files?q=${qNested}&fields=files(id,name,parents)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`,
        token
      );
      if (nestedRes.ok) {
        const nestedData = await nestedRes.json();
        (nestedData.files || []).forEach((nf: { id: string; name: string; parents?: string[] }) => {
          const parentName = (nf.parents && subfolderMap.get(nf.parents[0])) || '';
          subfolderMap.set(nf.id, parentName ? `${parentName} / ${nf.name}` : nf.name);
        });
      }
    }
  }

  // 2. Query all PDF files (and shortcuts/octet-stream .pdf) inside rootFolderId or any of its discovered subfolders
  const allFolderIds = Array.from(subfolderMap.keys());
  const discoveredPdfsMap = new Map<string, DriveNominalPdfFile>();

  const pushDrivePdfCandidate = (f: {
    id: string;
    name: string;
    parents?: string[];
    mimeType?: string;
    shortcutDetails?: { targetId?: string; targetMimeType?: string };
    webViewLink?: string;
    thumbnailLink?: string;
    modifiedTime?: string;
  }) => {
    const mt = (f.mimeType || '').toLowerCase();
    const targetMt = (f.shortcutDetails?.targetMimeType || '').toLowerCase();
    const isPdf =
      mt.includes('pdf') ||
      targetMt.includes('pdf') ||
      /\.pdf$/i.test(f.name || '');
    if (!isPdf) return;
    const resolvedId = f.shortcutDetails?.targetId || f.id;
    const parentId = f.parents?.[0] || rootFolderId;
    const subfolderName = subfolderMap.get(parentId) || 'Fichas Informativas';
    const normName = normalizeStudentNameForPhoto(f.name);
    discoveredPdfsMap.set(resolvedId, {
      id: resolvedId,
      name: f.name,
      normalizedStudentName: normName,
      subfolderName,
      subfolderId: parentId,
      webViewLink: f.webViewLink || `https://drive.google.com/file/d/${resolvedId}/view`,
      embedPreviewUrl: `https://drive.google.com/file/d/${resolvedId}/preview`,
      thumbnailLink: f.thumbnailLink,
      modifiedTime: f.modifiedTime,
    });
  };

  // Query in parallel chunks of 20 parent folders so the Drive query length stays well within limits
  const chunkSize = 20;
  const folderChunks: string[][] = [];
  for (let i = 0; i < allFolderIds.length; i += chunkSize) {
    folderChunks.push(allFolderIds.slice(i, i + chunkSize));
  }

  await Promise.all(
    folderChunks.map(async (chunk) => {
      const parentsClause = chunk.map((id) => `'${id}' in parents`).join(' or ');
      let pageToken = '';
      let pageGuard = 0;
      do {
        pageGuard++;
        const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const qPdfs = encodeURIComponent(
          `(${parentsClause}) and mimeType != 'application/vnd.google-apps.folder' and trashed = false`
        );

        const pdfRes = await fetchGoogleApiRead(
          `https://www.googleapis.com/drive/v3/files?q=${qPdfs}&fields=nextPageToken,files(id,name,parents,mimeType,shortcutDetails,webViewLink,thumbnailLink,modifiedTime)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${tokenParam}`,
          token
        );

        if (!pdfRes.ok) {
          markDriveTokenExpiredOrForbidden(pdfRes.status);
          break;
        }

        const pdfData = await pdfRes.json();
        const files: Array<{
          id: string;
          name: string;
          parents?: string[];
          mimeType?: string;
          shortcutDetails?: { targetId?: string; targetMimeType?: string };
          webViewLink?: string;
          thumbnailLink?: string;
          modifiedTime?: string;
        }> = pdfData.files || [];

        files.forEach(pushDrivePdfCandidate);
        pageToken = pdfData.nextPageToken || '';
      } while (pageToken && pageGuard < 15);
    })
  );

  // Fallback: if no PDFs were found via parent filter (e.g., shared items), query accessible PDFs in Drive
  if (discoveredPdfsMap.size === 0 && token) {
    const qFallbackPdfs = encodeURIComponent(
      `(mimeType = 'application/pdf' or name contains '.pdf') and trashed = false`
    );
    const fallbackRes = await fetchGoogleApiRead(
      `https://www.googleapis.com/drive/v3/files?q=${qFallbackPdfs}&fields=files(id,name,parents,mimeType,shortcutDetails,webViewLink,thumbnailLink,modifiedTime)&pageSize=500&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      token
    );
    if (fallbackRes.ok) {
      const fbData = await fallbackRes.json();
      (fbData.files || []).forEach(pushDrivePdfCandidate);
    } else {
      markDriveTokenExpiredOrForbidden(fallbackRes.status);
    }
  }

  const discoveredPdfs = Array.from(discoveredPdfsMap.values());
  if (discoveredPdfs.length > 0) {
    saveStoredDiscoveredNominalPdfs(discoveredPdfs);
  } else {
    const cachedBackup = getStoredDiscoveredNominalPdfs();
    if (cachedBackup.length > 0) {
      const hydratedFromCache = attachNominalPdfsFromDiscoveredCache(currentClasses);
      return {
        updatedClasses: hydratedFromCache,
        matchedPdfsCount: 0,
        totalPdfFilesFound: cachedBackup.length,
        subfoldersScannedCount: Math.max(0, subfolderMap.size - 1),
        discoveredPdfs: cachedBackup,
      };
    }
  }

  // Build lookup map by normalized student name, excluding archived/inactive folders for active students
  const isArchivedSubfolder = (subName: string): boolean => {
    const up = (subName || '').toUpperCase();
    return up.includes('INATIVO') || up.includes('DUPLICATA') || up.includes('ARQUIVAD');
  };

  const activePdfs = discoveredPdfs.filter((p) => !isArchivedSubfolder(p.subfolderName));

  const findBestPdfForStudent = (
    student: Student,
    className: string
  ): DriveNominalPdfFile | undefined => {
    const rawStudentName = student.estudante || student.name;
    const normStudent = normalizeStudentNameForPhoto(rawStudentName);
    const coreStudent = normalizeStudentNameCoreTokens(rawStudentName);
    const normSocial = student.nomeSocial
      ? normalizeStudentNameForPhoto(student.nomeSocial)
      : '';
    const cleanRa = (student.ra || '').replace(/\D/g, '');
    if (!normStudent) return undefined;
    const shortTurma = formatShortTurmaCode(className).toUpperCase();
    const upperClassName = className.toUpperCase();

    // 1. Exact/core name match inside the student's own class subfolder (highest semantic priority)
    const exactInClassFolder = activePdfs.find((p) => {
      const pdfCore = normalizeStudentNameCoreTokens(p.normalizedStudentName);
      const matches =
        p.normalizedStudentName === normStudent ||
        Boolean(coreStudent && pdfCore && pdfCore === coreStudent);
      if (!matches) return false;
      const subUp = (p.subfolderName || '').toUpperCase();
      return subUp.includes(upperClassName) || subUp.includes(shortTurma);
    });
    if (exactInClassFolder) return exactInClassFolder;

    // 2. Exact name match in any active (non-archived) subfolder
    const exactActive = activePdfs.find((p) => p.normalizedStudentName === normStudent);
    if (exactActive) return exactActive;

    // 3. Particle-insensitive match (ignores DE, DA, DO, DOS, DAS, E differences)
    if (coreStudent) {
      const coreMatch = activePdfs.find(
        (p) => normalizeStudentNameCoreTokens(p.normalizedStudentName) === coreStudent
      );
      if (coreMatch) return coreMatch;
    }

    // 4. Social Name (Nome Social) or RA match
    if (normSocial) {
      const bySocial = activePdfs.find((p) => p.normalizedStudentName === normSocial);
      if (bySocial) return bySocial;
    }
    if (cleanRa.length >= 6) {
      const byRa = activePdfs.find(
        (p) =>
          p.normalizedStudentName === cleanRa ||
          p.normalizedStudentName.includes(cleanRa)
      );
      if (byRa) return byRa;
    }

    // 5. Prefix match only if >= 10 chars and same first + second name tokens
    if (coreStudent.length >= 10) {
      const studentTokens = coreStudent.split(' ').filter(Boolean);
      if (studentTokens.length >= 2) {
        const prefixMatches = activePdfs.filter((p) => {
          const pdfCore = normalizeStudentNameCoreTokens(p.normalizedStudentName);
          if (!pdfCore || pdfCore.length < 10) return false;
          const pdfTokens = pdfCore.split(' ').filter(Boolean);
          if (pdfTokens.length < 2) return false;
          if (studentTokens[0] !== pdfTokens[0] || studentTokens[1] !== pdfTokens[1]) {
            return false;
          }
          return pdfCore.startsWith(coreStudent) || coreStudent.startsWith(pdfCore);
        });
        if (prefixMatches.length === 1) return prefixMatches[0];
      }
    }

    return undefined;
  };

  let matchedPdfsCount = 0;

  const updatedClasses = currentClasses.map((cls) => {
    const updatedStudents = cls.students.map((s) => {
      const hasRealDrivePdfId = Boolean(
        s.fichaPdfDriveId && /^[a-zA-Z0-9-_]{18,}$/.test(s.fichaPdfDriveId.trim())
      );
      if (s.fichaPdfManualLink && hasRealDrivePdfId) {
        matchedPdfsCount++;
        return s;
      }

      const matched = findBestPdfForStudent(s, cls.name);

      if (matched) {
        matchedPdfsCount++;
        return {
          ...s,
          fichaPdfDriveId: matched.id,
          fichaPdfDriveUrl: matched.webViewLink,
          fichaPdfSubfolder: matched.subfolderName,
        };
      }
      return s;
    });

    return {
      ...cls,
      students: updatedStudents,
    };
  });

  return {
    updatedClasses,
    matchedPdfsCount,
    totalPdfFilesFound: discoveredPdfs.length,
    subfoldersScannedCount: Math.max(0, subfolderMap.size - 1),
    discoveredPdfs,
  };
};

/**
 * Sync local computer photo files (e.g. selected with Ctrl+A from the Windows folder)
 * Matches by student name ("RAUANNY GRAZIELLY DA SILVA LIMA.jpg") and optionally uploads to Google Drive folder
 */
export const syncLocalPhotoFilesToStudents = async (
  fileList: FileList | File[],
  currentClasses: ClassGroup[],
  uploadToDrive = true
): Promise<{
  updatedClasses: ClassGroup[];
  matchedCount: number;
  uploadedToDriveCount: number;
}> => {
  const files = Array.from(fileList).filter(
    (f) =>
      f.type.startsWith('image/') ||
      /\.(jpg|jpeg|png|webp|gif|bmp|heic|heif|avif)$/i.test(f.name)
  );

  // Read all files into base64 data URLs with both exact and core-token maps
  const fileMap = new Map<string, { file: File; dataUrl: string }>();
  const coreFileMap = new Map<string, { file: File; dataUrl: string }>();

  await Promise.all(
    files.map(
      (file) =>
        new Promise<void>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const norm = normalizeStudentNameForPhoto(file.name);
            const core = normalizeStudentNameCoreTokens(file.name);
            if (norm && typeof reader.result === 'string') {
              const entry = { file, dataUrl: reader.result };
              fileMap.set(norm, entry);
              if (core) coreFileMap.set(core, entry);
            }
            resolve();
          };
          reader.onerror = () => resolve();
          reader.readAsDataURL(file);
        })
    )
  );

  let matchedCount = 0;
  let uploadedToDriveCount = 0;
  const token = uploadToDrive ? await getAccessToken() : null;

  const updatedClasses: ClassGroup[] = [];

  for (const cls of currentClasses) {
    const updatedStudents: Student[] = [];
    for (const s of cls.students) {
      const norm = normalizeStudentNameForPhoto(s.estudante || s.name);
      const core = normalizeStudentNameCoreTokens(s.estudante || s.name);
      const normSocial = s.nomeSocial ? normalizeStudentNameForPhoto(s.nomeSocial) : '';
      const cleanRa = (s.ra || '').replace(/\D/g, '');
      const found =
        fileMap.get(norm) ||
        (core ? coreFileMap.get(core) : undefined) ||
        (normSocial ? fileMap.get(normSocial) : undefined) ||
        (cleanRa ? fileMap.get(cleanRa) : undefined);
      if (found) {
        matchedCount++;
        let driveLink = s.photoDriveUrl || '';
        let finalPhotoUrl = found.dataUrl;
        if (token && uploadToDrive) {
          try {
            const uploaded = await uploadStudentPhotoToDrive(
              s,
              cls.name,
              found.dataUrl
            );
            driveLink = uploaded.webViewLink;
            if (uploaded.thumbnailUrl) {
              finalPhotoUrl = found.dataUrl;
            }
            uploadedToDriveCount++;
          } catch (e) {
            console.warn('Aviso ao enviar foto ao Drive:', e);
          }
        }
        updatedStudents.push({
          ...s,
          photo: finalPhotoUrl,
          photoDriveUrl: driveLink || s.photoDriveUrl,
        });
      } else {
        updatedStudents.push(s);
      }
    }
    updatedClasses.push({
      ...cls,
      students: updatedStudents,
    });
  }

  return {
    updatedClasses,
    matchedCount,
    uploadedToDriveCount,
  };
};

/**
 * Upload a Student Photo directly into the REAL Google Drive Folder
 * Named with the exact Student Name ("RAUANNY GRAZIELLY DA SILVA LIMA.jpg") so folder & app stay 100% in sync!
 * If a photo with that name already exists in the folder, it updates it cleanly without creating duplicates.
 */
export const uploadStudentPhotoToDrive = async (
  student: Student,
  className: string,
  dataUrl: string
): Promise<{
  fileId: string;
  webViewLink: string;
  thumbnailUrl: string;
  folderUrl: string;
  sha256: string;
  md5Checksum: string;
  verified: boolean;
}> => {
  invalidateRequestCache('sheets_drive:');
  const token = await getAccessToken();
  if (!token) {
    throw new Error(
      'Conecte sua conta Google Workspace para enviar a foto diretamente para a pasta do Google Drive.'
    );
  }

  let { folderId, folderUrl } = getSavedPhotosDriveFolderInfo();
  if (!folderId) {
    const createdFolder = await createRealPhotosFolderInDrive();
    folderId = createdFolder.folderId;
    folderUrl = createdFolder.folderUrl;
  }

  const cleanStudentName = student.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const ext = mimeType.includes('webp') ? 'webp' : mimeType.includes('png') ? 'png' : 'jpg';
  const fileName = `${cleanStudentName}.${ext}`;

  const bstr = atob(arr[1] || '');
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }

  const currentGoogle = getCurrentGoogleUser();
  const uploaded = await uploadFileLosslessToDrive({
    accessToken: token,
    fileName,
    bytes: u8arr,
    mimeType,
    folderId,
    kind: 'photo',
    studentId: student.id,
    description: `Foto Oficial Lossless - ${student.name} (RA: ${student.ra || ''}) - Turma ${className}`,
    updatedByEmail: currentGoogle?.email || OFFICIAL_ADMIN_EMAIL,
  });

  void upsertDriveFileSyncManifest(uploaded.manifest).catch(() => {});

  const thumbnailUrl =
    uploaded.thumbnailLink?.replace(/=s\d+/, '=s400') ||
    `https://drive.google.com/thumbnail?id=${uploaded.fileId}&sz=w400`;

  return {
    fileId: uploaded.fileId,
    webViewLink: uploaded.webViewLink,
    thumbnailUrl,
    folderUrl: folderUrl || `https://drive.google.com/drive/folders/${folderId}`,
    sha256: uploaded.sha256,
    md5Checksum: uploaded.md5Checksum,
    verified: uploaded.verified,
  };
};

/**
 * Fetch spreadsheet metadata to inspect actual sheet/tab names without hardcoding
 */
export const fetchSpreadsheetMetadata = async (
  spreadsheetId: string,
  forceRefresh: boolean = false
): Promise<SpreadsheetMetaInfo> => {
  const effectiveId = spreadsheetId || OFFICIAL_SPREADSHEET_ID;

  if (!forceRefresh) {
    const cached = cachedSpreadsheetMetaById.get(effectiveId);
    if (cached && Date.now() - cached.cachedAtMs < SPREADSHEET_META_TTL_MS) {
      return cached.meta;
    }
    const existingFlight = inFlightSpreadsheetMetaById.get(effectiveId);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const runFetch = async (): Promise<SpreadsheetMetaInfo> => {
    const token = await getAccessToken();
    const hasApiKey = Boolean(getOptionalReadApiKeyParam());
    if (!token && !hasApiKey) {
      throw new Error('Autenticação necessária. Conecte sua conta Google primeiro.');
    }

    const fieldsParam = encodeURIComponent(
      'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties.title'
    );
    const res = await fetchGoogleApiRead(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        effectiveId
      )}?fields=${fieldsParam}`,
      token
    );

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const rawMsg = String(errData?.error?.message || '');
      const errReason = String(errData?.error?.details?.[0]?.reason || '');
      if (
        res.status === 403 &&
        (rawMsg.includes('Permission denied on the service') || errReason === 'ACCESS_DENIED')
      ) {
        throw new Error(
          'Google Sheets API desativada ou restrita no projeto Google Cloud (listapiloto2027). Ative "Google Sheets API" e "Google Drive API" no Google Cloud Console.'
        );
      }
      if (res.status === 401 || res.status === 403) {
        if (token) markDriveTokenExpiredOrForbidden(res.status);
        throw new Error(
          !token
            ? 'Autorização OAuth2 do Google necessária nesta sessão. Clique em "Autorizar Google Sheets & Drive" para carregar os dados.'
            : rawMsg ||
              `Sem permissão para acessar a planilha (${res.status}). Verifique o compartilhamento da planilha ou re-autorize o acesso Google.`
        );
      }
      throw new Error(
        rawMsg ||
          `Erro ao acessar planilha (${res.status}). Verifique o ID da planilha e suas permissões.`
      );
    }

    const data = await res.json();
    const sheetTitles: string[] = (data.sheets || []).map(
      (s: any) => s.properties?.title || ''
    );

    const meta: SpreadsheetMetaInfo = {
      spreadsheetId: data.spreadsheetId || effectiveId,
      title: data.properties?.title || 'Planilha Google Sheets',
      spreadsheetUrl:
        data.spreadsheetUrl ||
        `https://docs.google.com/spreadsheets/d/${data.spreadsheetId || effectiveId}/edit`,
      sheetTitles,
    };

    cachedSpreadsheetMetaById.set(effectiveId, {
      meta,
      cachedAtMs: Date.now(),
    });
    return meta;
  };

  const promise = runFetch().finally(() => {
    inFlightSpreadsheetMetaById.delete(effectiveId);
  });
  inFlightSpreadsheetMetaById.set(effectiveId, promise);
  return promise;
};

export interface SpreadsheetConnectionTestResult {
  ok: boolean;
  spreadsheetId: string;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  sheetTitles?: string[];
  latencyMs: number;
  userEmail?: string;
  hasValidToken: boolean;
  error?: string;
}

/**
 * Solicita explicitamente permissão de acesso ao Google Drive e Google Sheets via Popup OAuth.
 */
export const requestDriveAndSheetsPermission = async (
  hintEmail?: string
): Promise<{
  success: boolean;
  accessToken: string;
  userEmail: string;
}> => {
  // Em modo PWA (Tela de Início no iOS), sessionStorage do Firebase Popup costuma falhar; tenta GIS OAuth2 direto primeiro
  const env = detectAuthEnvironmentInfo();
  if (env.isIOSStandalone) {
    const gisDirect = await requestAccessTokenViaGisPopup(hintEmail);
    if (gisDirect.success) return gisDirect;
  }

  try {
    const result = await signInWithPopup(auth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      cachedAccessTokenExpiresAtMs = Date.now() + TOKEN_DEFAULT_TTL_MS;
      persistSessionDriveToken(cachedAccessToken, cachedAccessTokenExpiresAtMs);
      lastDriveAuthError = null;
      registerDriveTokenOnServer(cachedAccessToken);
      resetDrivePhotoFetchFailures();
      notifyDriveAuthUpdated(true);
      const hasAllScopes = await verifyAccessTokenHasRequiredScopes(credential.accessToken);
      if (!hasAllScopes) {
        const upgraded = await requestAccessTokenViaGisPopup(
          result.user.email || hintEmail || '',
          'consent'
        );
        if (upgraded.success) return upgraded;
      }
      return {
        success: true,
        accessToken: cachedAccessToken,
        userEmail: result.user.email || '',
      };
    }
  } catch (err: unknown) {
    const authErr = err as { code?: unknown };
    const code = typeof authErr?.code === 'string' ? authErr.code : '';
    if (
      code !== 'auth/missing-initial-state' &&
      code !== 'auth/web-storage-unsupported' &&
      code !== 'auth/operation-not-supported-in-this-environment' &&
      code !== 'auth/popup-blocked'
    ) {
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return {
          success: false,
          accessToken: '',
          userEmail: auth.currentUser?.email || hintEmail || '',
        };
      }
      // Fallback para GIS OAuth2 antes de propagar erro
      const gisRetry = await requestAccessTokenViaGisPopup(hintEmail);
      if (gisRetry.success) return gisRetry;
      throw err;
    }
  }

  // Fallback resiliente via Google Identity Services OAuth2 (funciona mesmo quando Firebase popup perde estado no iOS/Safari)
  return requestAccessTokenViaGisPopup(hintEmail);
};

/**
 * Garante durante o próprio login que o usuário já receba o token OAuth completo
 * (Google Sheets + Google Drive) sem precisar clicar em outro botão depois.
 */
export const ensureWorkspaceAccessTokenAfterLogin = async (
  userEmail?: string
): Promise<{
  success: boolean;
  accessToken: string;
  userEmail: string;
}> => {
  const currentToken = await getAccessToken();
  if (currentToken) {
    const hasAll = await verifyAccessTokenHasRequiredScopes(currentToken);
    if (hasAll) {
      return {
        success: true,
        accessToken: currentToken,
        userEmail: userEmail || auth.currentUser?.email || '',
      };
    }
  }
  const gisRes = await requestAccessTokenViaGisPopup(
    userEmail,
    currentToken ? 'consent' : undefined
  );
  if (gisRes.success) return gisRes;
  if (!currentToken) {
    return requestDriveAndSheetsPermission(userEmail);
  }
  return {
    success: Boolean(currentToken),
    accessToken: currentToken,
    userEmail: userEmail || auth.currentUser?.email || '',
  };
};

/**
 * Realiza teste manual de conexão com a planilha principal do Google Sheets,
 * medindo a latência real e inspecionando títulos das abas disponíveis.
 */
export const testGoogleSpreadsheetConnection = async (
  customSpreadsheetId?: string
): Promise<SpreadsheetConnectionTestResult> => {
  const start = performance.now();
  const targetId = customSpreadsheetId?.trim() || (await ensureOfficialSpreadsheetId());
  const user = getCurrentGoogleUser();
  const token = await getAccessToken();

  if (!targetId) {
    return {
      ok: false,
      spreadsheetId: '',
      latencyMs: Math.round(performance.now() - start),
      userEmail: user?.email || undefined,
      hasValidToken: Boolean(token),
      error: 'ID da Planilha não informado e planilha oficial ainda não configurada.',
    };
  }

  if (!token) {
    return {
      ok: false,
      spreadsheetId: targetId,
      latencyMs: Math.round(performance.now() - start),
      userEmail: user?.email || undefined,
      hasValidToken: false,
      error: 'Permissão de acesso ao Google Drive / Planilhas não concedida nesta sessão. Clique em "Conectar ao Google Drive" para autorizar.',
    };
  }

  try {
    const meta = await fetchSpreadsheetMetadata(targetId);
    const latency = Math.round(performance.now() - start);
    return {
      ok: true,
      spreadsheetId: meta.spreadsheetId,
      spreadsheetTitle: meta.title,
      spreadsheetUrl: meta.spreadsheetUrl,
      sheetTitles: meta.sheetTitles,
      latencyMs: latency,
      userEmail: user?.email || undefined,
      hasValidToken: true,
    };
  } catch (err: unknown) {
    const latency = Math.round(performance.now() - start);
    return {
      ok: false,
      spreadsheetId: targetId,
      latencyMs: latency,
      userEmail: user?.email || undefined,
      hasValidToken: Boolean(token),
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

/**
 * Ensures a SINGLE UNIQUE Official Google Sheet + SINGLE UNIQUE Google Drive Photos Folder.
 * If the spreadsheet already exists, it READS from it (preserving manual edits made in Sheets!)
 * If it does not exist yet, it creates and seeds it once.
 */
export const createSchoolDatabaseSpreadsheet = async (
  classes: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  driveFolderUrl?: string;
  sheetAlreadyExisted?: boolean;
  folderAlreadyExisted?: boolean;
}> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autenticação necessária. Faça login com o Google primeiro.');
  }

  // 1. Ensure the SINGLE UNIQUE Google Drive folder for student photos exists
  let driveFolderUrl = getSavedPhotosDriveFolderUrl();
  let folderAlreadyExisted = false;
  try {
    const folderResult = await createRealPhotosFolderInDrive();
    driveFolderUrl = folderResult.folderUrl;
    folderAlreadyExisted = folderResult.alreadyExisted;
  } catch (e) {
    console.warn('Aviso ao verificar/criar pasta única no Drive:', e);
  }

  // 2. Search if the SINGLE UNIQUE Official Spreadsheet already exists in Drive (not trashed)
  let spreadsheetId = '';
  let spreadsheetUrl = '';
  let sheetAlreadyExisted = false;

  const sheetQuery = encodeURIComponent(
    `name = '${OFFICIAL_SPREADSHEET_TITLE}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
  );
  const searchSheetRes = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${sheetQuery}&fields=files(id,name,webViewLink)&pageSize=1`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (searchSheetRes.ok) {
    const searchData = await searchSheetRes.json();
    if (searchData.files && searchData.files.length > 0) {
      spreadsheetId = searchData.files[0].id;
      spreadsheetUrl =
        searchData.files[0].webViewLink ||
        `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
      sheetAlreadyExisted = true;
    }
  }

  // 3. If the single spreadsheet doesn't exist yet, create and seed it once
  if (!spreadsheetId) {
    const createRes = await fetch(
      'https://sheets.googleapis.com/v4/spreadsheets',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: {
            title: OFFICIAL_SPREADSHEET_TITLE,
            locale: 'pt_BR',
          },
          sheets: [
            {
              properties: {
                title: 'Faltas_Atestados_Infantil',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Faltas_Atestados_Fundamental',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Busca_Ativa_Faltas_Consecutivas_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'SED_Matriculas_e_Frequencia',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Dias_Letivos_SME_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Turmas_Salas_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Emails_Permitidos_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Monitoramento_Acessos_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Bolsa_Familia_Bimestral_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: GENDER_SHEET_TAB_NAME,
                gridProperties: { frozenRowCount: 1 },
              },
            },
            {
              properties: {
                title: 'Diagnostico_Inconsistencias_2027',
                gridProperties: { frozenRowCount: 1 },
              },
            },
          ],
        }),
      }
    );

    if (!createRes.ok) {
      const errData = await createRes.json().catch(() => ({}));
      throw new Error(
        errData?.error?.message ||
          `Falha ao criar planilha única no Google Sheets (${createRes.status}).`
      );
    }

    const created = await createRes.json();
    spreadsheetId = created.spreadsheetId;
    spreadsheetUrl =
      created.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

    // Seed initial data ONLY when creating the brand-new spreadsheet
    await syncClassesToGoogleSheet(spreadsheetId, classes, calendar);
  }

  saveSpreadsheetInfo(spreadsheetId, OFFICIAL_SPREADSHEET_TITLE);

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: OFFICIAL_SPREADSHEET_TITLE,
    driveFolderUrl,
    sheetAlreadyExisted,
    folderAlreadyExisted,
  };
};

// Single-flight queue manager for Attendance & Class Records Google Sheet sync (zero duplicate writes, automatic 5s heartbeat retry)
let isSyncingAttendanceToSheet = false;
const pendingAttendanceClassesById = new Map<string, ClassGroup>();
let pendingAttendanceAllClasses: ClassGroup[] | null = null;
let pendingAttendanceCalendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS;

export const hasPendingAttendanceSheetSync = (): boolean => {
  return pendingAttendanceClassesById.size > 0;
};

/**
 * Internal single-attempt execution of queued attendance writes to Google Sheets.
 * Supports coalescing multiple classes modified while offline into a single atomic batchUpdate.
 */
const executeQueuedAttendanceSheetWrite = async (
  targetClasses: ClassGroup[],
  allClasses: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): Promise<{ updatedStudentsCount: number }> => {
  const token = await getAccessToken();
  const savedInfo = getSavedSpreadsheetInfo();
  const spreadsheetId =
    savedInfo.spreadsheetId || (await ensureOfficialSpreadsheetId()) || OFFICIAL_SPREADSHEET_ID;
  if (!token || !spreadsheetId) {
    throw new Error('Sem conexão ativa ou planilha Google ainda não autenticada.');
  }

  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  const targetTab = resolvePilotTabTitle(meta.sheetTitles);

  if (!targetTab) {
    throw new Error(`Aba principal ${OFFICIAL_PILOT_TAB} não encontrada.`);
  }

  // Lê apenas cabeçalhos + colunas de identificação (C:E, O, BF) via batchGet (~85% menor que A1:BL2500)
  const lookupRanges = [
    `${targetTab}!A1:BL1`,
    `${targetTab}!C2:E2500`,
    `${targetTab}!O2:O2500`,
    `${targetTab}!BF2:BF2500`,
  ];
  const batchLookupRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${lookupRanges
      .map((r) => `ranges=${encodeURIComponent(r)}`)
      .join('&')}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!batchLookupRes.ok) {
    markDriveTokenExpiredOrForbidden(batchLookupRes.status);
    throw new Error(`Falha ao ler linhas da planilha (${batchLookupRes.status})`);
  }

  const batchLookupData = await batchLookupRes.json();
  const valueRanges: Array<{ values?: any[][] }> = batchLookupData.valueRanges || [];
  const headerRow = (valueRanges[0]?.values?.[0] || []).map((h: any) =>
    String(h || '').trim().toUpperCase()
  );
  if (headerRow.length === 0) return { updatedStudentsCount: 0 };

  const idxChamada = headerRow.indexOf('Nº CHAMADA') >= 0 ? headerRow.indexOf('Nº CHAMADA') : 2;
  const idxEstudante = headerRow.indexOf('ESTUDANTE') >= 0 ? headerRow.indexOf('ESTUDANTE') : 3;
  const idxRa = headerRow.indexOf('RA') >= 0 ? headerRow.indexOf('RA') : 4;
  const idxTurma = headerRow.indexOf('TURMA') >= 0 ? headerRow.indexOf('TURMA') : 14;
  const idxIdAluno =
    headerRow.indexOf('ID_ESTUDANTE') >= 0
      ? headerRow.indexOf('ID_ESTUDANTE')
      : headerRow.indexOf('ID_ALUNO');

  const isStandardLayout =
    idxChamada === 2 &&
    idxEstudante === 3 &&
    idxRa === 4 &&
    idxTurma === 14 &&
    (idxIdAluno === 57 || idxIdAluno === -1);

  let rows: any[][] = [];
  if (isStandardLayout) {
    const colCE = valueRanges[1]?.values || [];
    const colO = valueRanges[2]?.values || [];
    const colBF = valueRanges[3]?.values || [];
    const totalDataRows = Math.max(colCE.length, colO.length, colBF.length);
    if (totalDataRows === 0) return { updatedStudentsCount: 0 };
    rows = [headerRow];
    for (let idx = 0; idx < totalDataRows; idx++) {
      const sparseRow: any[] = [];
      const ce = colCE[idx] || [];
      sparseRow[2] = ce[0];
      sparseRow[3] = ce[1];
      sparseRow[4] = ce[2];
      sparseRow[14] = colO[idx]?.[0];
      if (idxIdAluno === 57) {
        sparseRow[57] = colBF[idx]?.[0];
      }
      rows.push(sparseRow);
    }
  } else {
    const fullReadRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${targetTab}!A1:BL2500`)}`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!fullReadRes.ok) {
      markDriveTokenExpiredOrForbidden(fullReadRes.status);
      throw new Error(`Falha ao ler linhas da planilha (${fullReadRes.status})`);
    }
    const fullData = await fullReadRes.json();
    rows = fullData.values || [];
  }

  if (rows.length <= 1) return { updatedStudentsCount: 0 };

  // Map student -> 1-based row number in Google Sheet across all coalesced targetClasses
  const dataUpdates: Array<{ range: string; values: any[][] }> = [];

  // Ensure AW1:BL1 headers exist in LISTA PILOTO 2027 (without ever touching columns A..AV)
  if (headerRow.length < 64 || !String(headerRow[48] || '').trim()) {
    dataUpdates.push({
      range: `${targetTab}!AW1:BL1`,
      values: [SED_48_HEADERS.slice(48)],
    });
  }

  for (let rIdx = 1; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx];
    const rowNumber = rIdx + 1; // 1-indexed in Sheets
    const rowTurma =
      idxTurma >= 0 ? String(row[idxTurma] || '').trim().toUpperCase() : '';
    const rowCanonicalClassId = rowTurma ? resolveCanonicalClassId(rowTurma) : '';
    const rowRa = idxRa >= 0 ? String(row[idxRa] || '').trim() : '';
    const rowName =
      idxEstudante >= 0
        ? normalizeStudentNameForPhoto(String(row[idxEstudante] || ''))
        : '';
    const rowChamada =
      idxChamada >= 0 ? parseInt(String(row[idxChamada] || ''), 10) : -1;
    const rowAlunoId =
      idxIdAluno >= 0 ? String(row[idxIdAluno] || '').trim() : '';

    for (const updatedClass of targetClasses) {
      const shortTurma = formatShortTurmaCode(updatedClass.name).toUpperCase();
      const diasLetivosMes = updatedClass.classesHeld || 20;

      const matchesTurma =
        rowCanonicalClassId === updatedClass.id ||
        rowTurma === shortTurma ||
        rowTurma === updatedClass.name.toUpperCase();

      const matchedStudent = updatedClass.students.find((s) => {
        if (rowAlunoId && s.id === rowAlunoId) return true;
        if (rowRa && s.ra && s.ra.trim() === rowRa) return true;
        if (
          matchesTurma &&
          (normalizeStudentNameForPhoto(s.name) === rowName ||
            s.number === rowChamada)
        ) {
          return true;
        }
        return false;
      });

      if (matchedStudent) {
        const m = getStudentAttendanceMetrics(
          matchedStudent,
          diasLetivosMes,
          calendar
        );
        const consecDates = matchedStudent.consecutiveAbsenceAlert?.selectedDates || [];
        const consecFeedback = matchedStudent.consecutiveAbsenceAlert?.familyFeedback || '';
        const consecNote =
          consecDates.length > 0
            ? `[Faltas Consecutivas: ${consecDates.join(', ')}${
                consecFeedback ? ` | Devolutiva: ${consecFeedback}` : ''
              }]`
            : '';
        const combinedNotes = [matchedStudent.notes || '', consecNote]
          .filter(Boolean)
          .join(' ');

        // Columns AW to BL (16 columns: index 48 to 63)
        dataUpdates.push({
          range: `${targetTab}!AW${rowNumber}:BL${rowNumber}`,
          values: [
            [
              m.diasLetivosMes,
              m.diasLetivosMatriculados,
              m.faltas,
              m.atestados,
              m.presencas,
              `${m.frequenciaPercent}%`,
              matchedStudent.photoDriveUrl || '',
              combinedNotes,
              updatedClass.id,
              matchedStudent.id,
              matchedStudent.photoDriveId || '',
              matchedStudent.photoManualLink ? 'MANUAL' : 'AUTO',
              matchedStudent.fichaPdfDriveId || '',
              matchedStudent.fichaPdfDriveUrl || '',
              matchedStudent.fichaPdfSubfolder || '',
              matchedStudent.updatedAtMs || updatedClass.updatedAtMs || Date.now(),
            ],
          ],
        });
        break;
      }
    }
  }

  // Ensure nominal stage tabs, consecutive absence tab, bus tab, and bimester Bolsa Familia tab exist
  const missingNominalTabs: any[] = [];
  [
    'Faltas_Atestados_Infantil',
    'Faltas_Atestados_Fundamental',
    'Busca_Ativa_Faltas_Consecutivas_2027',
    'Bolsa_Familia_Bimestral_2027',
  ].forEach((tName) => {
    if (!meta.sheetTitles.includes(tName)) {
      missingNominalTabs.push({
        addSheet: {
          properties: {
            title: tName,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      });
    }
  });

  if (missingNominalTabs.length > 0) {
    const tabRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: missingNominalTabs }),
      }
    );
    if (!tabRes.ok) {
      markDriveTokenExpiredOrForbidden(tabRes.status);
      throw new Error(`Falha ao validar abas nominais (${tabRes.status})`);
    }
    invalidateSpreadsheetMetaCache(spreadsheetId);
  }

  // Clear nominal and Busca Ativa ranges before writing so removed occurrences never leave ghost or duplicate rows.
  // Falhas aqui não podem ser ignoradas: sem essa validação a fila informa apenas
  // um erro genérico depois, escondendo 401/403/404 e deixando o diagnóstico impossível.
  const clearRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ranges: [
          'Faltas_Atestados_Infantil!A2:P1000',
          'Faltas_Atestados_Fundamental!A2:P1000',
          'Busca_Ativa_Faltas_Consecutivas_2027!A2:Q1000',
          'Bolsa_Familia_Bimestral_2027!A2:U1000',
        ],
      }),
    }
  );
  if (!clearRes.ok) {
    markDriveTokenExpiredOrForbidden(clearRes.status);
    let detail = '';
    try {
      const payload = await clearRes.json();
      detail = String(payload?.error?.message || '').trim();
    } catch {
      // resposta sem JSON
    }
    throw new Error(
      `Falha ao preparar abas auxiliares (${clearRes.status})${detail ? `: ${detail}` : ''}`
    );
  }

  // Update Nominal Tabs separated by Educação Infantil and Ensino Fundamental + Busca Ativa + Bolsa Família Bimestral
  dataUpdates.push({
    range: 'Faltas_Atestados_Infantil!A1',
    values: buildNominalStageSheetValues(allClasses, 'EDUCACAO INFANTIL', calendar),
  });
  dataUpdates.push({
    range: 'Faltas_Atestados_Fundamental!A1',
    values: buildNominalStageSheetValues(allClasses, 'ENSINO FUNDAMENTAL', calendar),
  });
  dataUpdates.push({
    range: 'Busca_Ativa_Faltas_Consecutivas_2027!A1',
    values: buildFaltasConsecutivasSheetValues(allClasses),
  });
  dataUpdates.push({
    range: 'Bolsa_Familia_Bimestral_2027!A1',
    values: buildBolsaFamiliaBimestralSheetValues(allClasses),
  });

  // Also update Turmas_Salas_2027 summary tab
  if (meta.sheetTitles.includes('Turmas_Salas_2027')) {
    dataUpdates.push({
      range: 'Turmas_Salas_2027!A1',
      values: buildTurmasSheetValues(allClasses, calendar),
    });
  }

  if (dataUpdates.length > 0) {
    const batchRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataUpdates,
        }),
      }
    );
    if (!batchRes.ok) {
      markDriveTokenExpiredOrForbidden(batchRes.status);
      throw new Error(`Falha ao gravar faltas na Planilha Google (${batchRes.status})`);
    }
  }

  return { updatedStudentsCount: dataUpdates.length };
};

/**
 * Single-flight Queue Manager for Attendance & Class Records:
 * Coalesces updates by class ID so rapid edits or offline drops never duplicate rows or fire concurrent writes.
 * Performs a single attempt now; if the network fails, keeps the snapshot in the queue for automatic retry on the next 5s heartbeat.
 */
export const writeAttendanceOnlyToGoogleSheet = async (
  updatedClass: ClassGroup,
  allClasses: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): Promise<{ updatedStudentsCount: number }> => {
  if (updatedClass && updatedClass.id) {
    pendingAttendanceClassesById.set(updatedClass.id, updatedClass);
  }
  pendingAttendanceAllClasses = allClasses;
  pendingAttendanceCalendar = calendar;

  return flushPendingAttendanceSheetQueue();
};

export const writeMultipleClassesAttendanceToGoogleSheet = async (
  updatedClasses: ClassGroup[],
  allClasses: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): Promise<{ updatedStudentsCount: number }> => {
  updatedClasses.forEach((cls) => {
    if (cls && cls.id) {
      pendingAttendanceClassesById.set(cls.id, cls);
    }
  });
  pendingAttendanceAllClasses = allClasses;
  pendingAttendanceCalendar = calendar;

  return flushPendingAttendanceSheetQueue();
};

export const flushPendingAttendanceSheetQueue = async (): Promise<{
  updatedStudentsCount: number;
}> => {
  if (isSyncingAttendanceToSheet) {
    return { updatedStudentsCount: 0 };
  }
  if (pendingAttendanceClassesById.size === 0 || !pendingAttendanceAllClasses) {
    return { updatedStudentsCount: 0 };
  }

  isSyncingAttendanceToSheet = true;
  const classesSnapshot = Array.from(pendingAttendanceClassesById.values());
  const allClassesSnapshot = pendingAttendanceAllClasses;
  const calendarSnapshot = pendingAttendanceCalendar;

  try {
    const result = await executeQueuedAttendanceSheetWrite(
      classesSnapshot,
      allClassesSnapshot,
      calendarSnapshot
    );

    // Only dequeue class entries that were not updated again while the request was in-flight
    classesSnapshot.forEach((syncedCls) => {
      const currentQueued = pendingAttendanceClassesById.get(syncedCls.id);
      if (
        currentQueued &&
        (currentQueued.updatedAtMs || 0) <= (syncedCls.updatedAtMs || 0)
      ) {
        pendingAttendanceClassesById.delete(syncedCls.id);
      }
    });

    if (pendingAttendanceClassesById.size === 0) {
      pendingAttendanceAllClasses = null;
      markSyncOperationSuccess('save_classes');
    }
    return result;
  } catch (e: any) {
    const classNames = classesSnapshot.map((c) => c.name).join(', ');
    enqueuePendingSyncOperation(
      'save_classes',
      `Sincronização de Faltas na Nuvem (${classNames || 'Turmas'})`,
      e?.message || 'Falha de rede — aguardando próximo ciclo (5s)'
    );
    console.warn(
      'Fila de sync (Faltas): tentativa única falhou; será retentada no próximo pulso de 5s:',
      e
    );
    throw e;
  } finally {
    isSyncingAttendanceToSheet = false;
  }
};

/**
 * Heartbeat Flush Dispatcher (invoked every 5s in App.tsx):
 * Retries any pending Attendance or AuthorizedUsers/SessionLogs Google Sheet writes with single-flight safety.
 */
export const flushAllPendingGoogleSheetQueues = async (
  latestClasses?: ClassGroup[]
): Promise<{
  flushedAttendance: boolean;
  flushedUsers: boolean;
}> => {
  let flushedAttendance = false;
  let flushedUsers = false;

  if (hasPendingAttendanceSheetSync()) {
    if (latestClasses && latestClasses.length > 0) {
      pendingAttendanceAllClasses = latestClasses;
    }
    try {
      await flushPendingAttendanceSheetQueue();
      flushedAttendance = !hasPendingAttendanceSheetSync();
    } catch {
      flushedAttendance = false;
    }
  }

  if (hasPendingUsersSheetSync()) {
    try {
      flushedUsers = await syncAuthorizedUsersToGoogleSheet();
    } catch {
      flushedUsers = false;
    }
  }

  return { flushedAttendance, flushedUsers };
};

/**
 * Full Sync/Write (used only on initial seed or explicit Admin full export)
 */
export const syncClassesToGoogleSheet = async (
  spreadsheetId: string,
  classes: ClassGroup[],
  calendar: SchoolDay[] = OFFICIAL_OCTOBER_DAYS
): Promise<{ updatedCells: number; title: string }> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autenticação necessária. Faça login com o Google primeiro.');
  }

  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  const existingTabs = meta.sheetTitles;

  const targetPilotTab = resolvePilotTabTitle(existingTabs);
  const requestsToCreateTabs: any[] = [];
  const requiredTabs = [
    'Faltas_Atestados_Infantil',
    'Faltas_Atestados_Fundamental',
    'Busca_Ativa_Faltas_Consecutivas_2027',
    'Bolsa_Familia_Bimestral_2027',
    targetPilotTab,
    'Dias_Letivos_SME_2027',
    'Turmas_Salas_2027',
    'Emails_Permitidos_2027',
    'Monitoramento_Acessos_2027',
    GENDER_SHEET_TAB_NAME,
    'Diagnostico_Inconsistencias_2027',
  ];

  requiredTabs.forEach((tabName) => {
    if (!existingTabs.includes(tabName)) {
      requestsToCreateTabs.push({
        addSheet: {
          properties: { title: tabName, gridProperties: { frozenRowCount: 1 } },
        },
      });
    }
  });

  if (requestsToCreateTabs.length > 0) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: requestsToCreateTabs }),
      }
    );
    invalidateSpreadsheetMetaCache(spreadsheetId);
  }

  const nominalInfantilValues = buildNominalStageSheetValues(
    classes,
    'EDUCACAO INFANTIL',
    calendar
  );
  const nominalFundamentalValues = buildNominalStageSheetValues(
    classes,
    'ENSINO FUNDAMENTAL',
    calendar
  );
  const sedValues = buildSedSheetValues(classes, calendar);
  const calendarioValues = buildCalendario200DiasValues(calendar);
  const turmasValues = buildTurmasSheetValues(classes, calendar);
  const emailsPermitidosValues = buildEmailsPermitidosValues();
  const monitoramentoAcessosValues = buildMonitoramentoAcessosValues();
  const faltasConsecutivasValues = buildFaltasConsecutivasSheetValues(classes);
  const bolsaFamiliaBimestralValues = buildBolsaFamiliaBimestralSheetValues(classes);
  const consultaGeneroValues = buildGenderLookupSheetValues(classes);
  const diagnosticoInconsistenciasValues = buildDiagnosticoInconsistenciasSheetValues(
    classes,
    getStoredAuthorizedUsers()
  );

  // Nunca sobrescrever colunas A..AV da aba LISTA PILOTO 2027 (fonte mestre oficial da escola)
  const preservePilotAtoAv =
    targetPilotTab.toUpperCase().includes('LISTA PILOTO') ||
    getSedExternalImportConfig().isExternalImport;

  const dataToUpdate: Array<{ range: string; values: any[][] }> = [
    ...(preservePilotAtoAv ? [] : [{ range: `${targetPilotTab}!A1`, values: sedValues }]),
    {
      range: 'Faltas_Atestados_Infantil!A1',
      values: nominalInfantilValues,
    },
    {
      range: 'Faltas_Atestados_Fundamental!A1',
      values: nominalFundamentalValues,
    },
    {
      range: 'Busca_Ativa_Faltas_Consecutivas_2027!A1',
      values: faltasConsecutivasValues,
    },
    {
      range: 'Bolsa_Familia_Bimestral_2027!A1',
      values: bolsaFamiliaBimestralValues,
    },
    {
      range: 'Dias_Letivos_SME_2027!A1',
      values: calendarioValues,
    },
    {
      range: 'Turmas_Salas_2027!A1',
      values: turmasValues,
    },
    {
      range: 'Emails_Permitidos_2027!A1',
      values: emailsPermitidosValues,
    },
    {
      range: 'Monitoramento_Acessos_2027!A1',
      values: monitoramentoAcessosValues,
    },
    {
      range: `${GENDER_SHEET_TAB_NAME}!A1`,
      values: consultaGeneroValues,
    },
    {
      range: 'Diagnostico_Inconsistencias_2027!A1',
      values: diagnosticoInconsistenciasValues,
    },
  ];

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataToUpdate,
      }),
    }
  );

  if (!batchRes.ok) {
    const errData = await batchRes.json().catch(() => ({}));
    throw new Error(
      errData?.error?.message ||
        `Erro ao gravar dados no Google Sheets (${batchRes.status}).`
    );
  }

  const batchData = await batchRes.json();
  saveSpreadsheetInfo(spreadsheetId, meta.title);

  return {
    updatedCells: batchData.totalUpdatedCells || sedValues.length * 58,
    title: meta.title,
  };
};

export const OFFICIAL_SHEET_TABS = [
  OFFICIAL_PILOT_TAB,
  'Faltas_Atestados_Infantil',
  'Faltas_Atestados_Fundamental',
  'Busca_Ativa_Faltas_Consecutivas_2027',
  'Turmas_Salas_2027',
  'Dias_Letivos_SME_2027',
  'Diagnostico_Inconsistencias_2027',
  'Bolsa_Familia_Bimestral_2027',
  'Emails_Permitidos_2027',
  'Monitoramento_Acessos_2027',
  GENDER_SHEET_TAB_NAME,
] as const;

export const SED_EXTERNAL_IMPORT_KEY = 'emeb_candelario_sed_external_import_active_2027';
export const SED_EXTERNAL_SOURCE_URL_KEY = 'emeb_candelario_sed_external_source_url_2027';

export const getSedExternalImportConfig = (): {
  isExternalImport: boolean;
  externalSourceUrl: string;
  defaultFormula: string;
} => {
  const raw = localStorage.getItem(SED_EXTERNAL_IMPORT_KEY);
  // Default to true because user confirmed SED_Matriculas_e_Frequencia is an import from another sheet
  const isExternal = raw === null ? true : raw !== 'false';
  const externalSourceUrl = localStorage.getItem(SED_EXTERNAL_SOURCE_URL_KEY) || '';
  const formulaUrl =
    externalSourceUrl || 'https://docs.google.com/spreadsheets/d/SEU_ID_DA_PLANILHA_SED/edit';
  const defaultFormula = `=IMPORTRANGE("${formulaUrl}"; "SED_Matriculas!A1:BL2500")`;
  return {
    isExternalImport: isExternal,
    externalSourceUrl,
    defaultFormula,
  };
};

export const saveSedExternalImportConfig = (
  isExternal: boolean,
  externalSourceUrl?: string
): void => {
  localStorage.setItem(SED_EXTERNAL_IMPORT_KEY, isExternal ? 'true' : 'false');
  if (externalSourceUrl !== undefined) {
    localStorage.setItem(SED_EXTERNAL_SOURCE_URL_KEY, externalSourceUrl.trim());
  }
};

export type GoogleSheetsSyncFrequency = 30 | 60 | 120;
export const GOOGLE_SHEETS_SYNC_INTERVAL_KEY = 'emeb_candelario_sheets_sync_interval_minutes_2027';

export const getGoogleSheetsSyncFrequency = (): GoogleSheetsSyncFrequency => {
  try {
    const val = localStorage.getItem(GOOGLE_SHEETS_SYNC_INTERVAL_KEY);
    if (val === '30' || val === '60' || val === '120') {
      return Number(val) as GoogleSheetsSyncFrequency;
    }
  } catch {}
  return 60; // 60 minutos como padrão recomendado
};

export const saveGoogleSheetsSyncFrequency = (frequency: GoogleSheetsSyncFrequency): void => {
  try {
    localStorage.setItem(GOOGLE_SHEETS_SYNC_INTERVAL_KEY, frequency.toString());
    window.dispatchEvent(
      new CustomEvent('emeb_sheets_sync_interval_changed', { detail: frequency })
    );
  } catch {}
};

export const detectSedHasExternalFormula = async (
  spreadsheetId: string,
  token: string,
  tabName: string = OFFICIAL_PILOT_TAB
): Promise<{ hasFormula: boolean; formula?: string }> => {
  try {
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${tabName}!A1:B2`)}?valueRenderOption=FORMULA`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return { hasFormula: false };
    const data = await res.json();
    const rows: string[][] = data.values || [];
    for (const row of rows) {
      for (const cell of row) {
        const str = String(cell || '').trim();
        if (
          str.startsWith('=') &&
          (str.toUpperCase().includes('IMPORTRANGE') ||
            str.toUpperCase().includes('QUERY') ||
            str.toUpperCase().includes('FILTER'))
        ) {
          return { hasFormula: true, formula: str };
        }
      }
    }
    return { hasFormula: false };
  } catch {
    return { hasFormula: false };
  }
};

export interface RedefineSyncResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  tabsVerified: string[];
  totalCellsUpdated: number;
  firebaseSynced: boolean;
  diagnosticReport: SchoolDiagnosticReport;
  updatedClasses?: ClassGroup[];
  isSedExternalImport?: boolean;
}

/**
 * REDEFINIR DADOS E ABAS DA PLANILHA GOOGLE EM PERFEITA SINCRONIA COM O APP
 * 1. Lê a aba LISTA PILOTO 2027 sem sobrescrever as colunas A..AV
 * 2. Verifica e cria abas analíticas com cabeçalho congelado
 * 3. Atualiza colunas AW..BL (preenchimentos do app) e todas as abas analíticas na mesma planilha
 */
export const redefineAndSyncGoogleSheetWithFirebase = async (params: {
  spreadsheetId?: string;
  classes: ClassGroup[];
  calendar?: SchoolDay[];
  authorizedUsers?: AuthorizedUser[];
  sessionLogs?: UserAccessSessionLog[];
  preserveSedImportRange?: boolean;
}): Promise<RedefineSyncResult> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autenticação Google necessária. Conecte sua conta Google primeiro.');
  }

  const {
    classes,
    calendar = OFFICIAL_OCTOBER_DAYS,
    authorizedUsers: propUsers,
    sessionLogs: propLogs,
    preserveSedImportRange,
  } = params;

  const spreadsheetId =
    params.spreadsheetId || (await ensureOfficialSpreadsheetId()) || OFFICIAL_SPREADSHEET_ID;

  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  const existingTabs = meta.sheetTitles;
  const targetPilotTab = resolvePilotTabTitle(existingTabs);

  let formulaCheck: { hasFormula: boolean; formula?: string } = { hasFormula: false };
  if (existingTabs.includes(targetPilotTab)) {
    formulaCheck = await detectSedHasExternalFormula(spreadsheetId, token, targetPilotTab);
  }
  const isSedExternal =
    preserveSedImportRange !== undefined
      ? preserveSedImportRange
      : targetPilotTab.toUpperCase().includes('LISTA PILOTO') ||
        getSedExternalImportConfig().isExternalImport ||
        formulaCheck.hasFormula;

  // Ler os dados atuais da aba LISTA PILOTO 2027 primeiro para refletir a fonte oficial
  let effectiveClasses = classes;
  if (existingTabs.includes(targetPilotTab)) {
    try {
      const readRes = await readClassesFromGoogleSheet(spreadsheetId, classes, true);
      if (readRes.rowsRead > 0 && readRes.updatedClasses.length > 0) {
        effectiveClasses = readRes.updatedClasses;
      }
    } catch (e) {
      console.warn(`Aviso ao ler dados da aba ${targetPilotTab} na redefinição:`, e);
    }
  }

  const requestsToCreateTabs: any[] = [];
  OFFICIAL_SHEET_TABS.forEach((tabName) => {
    if (!existingTabs.includes(tabName)) {
      requestsToCreateTabs.push({
        addSheet: {
          properties: {
            title: tabName,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      });
    }
  });

  if (requestsToCreateTabs.length > 0) {
    const tabRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: requestsToCreateTabs }),
      }
    );
    if (!tabRes.ok) {
      markDriveTokenExpiredOrForbidden(tabRes.status);
      throw new Error(`Falha ao estruturar abas oficiais na planilha (${tabRes.status}).`);
    }
    invalidateSpreadsheetMetaCache(spreadsheetId);
  }

  const clearRanges = [
    ...(isSedExternal ? [] : [`${targetPilotTab}!A2:BL3000`]),
    'Faltas_Atestados_Infantil!A2:Z2000',
    'Faltas_Atestados_Fundamental!A2:Z2000',
    'Busca_Ativa_Faltas_Consecutivas_2027!A2:Z2000',
    'Turmas_Salas_2027!A2:N150',
    'Dias_Letivos_SME_2027!A2:H300',
    'Diagnostico_Inconsistencias_2027!A2:M2000',
    'Bolsa_Familia_Bimestral_2027!A2:W2000',
    'Emails_Permitidos_2027!A2:O500',
    'Monitoramento_Acessos_2027!A2:L2000',
    `${GENDER_SHEET_TAB_NAME}!A2:C2500`,
  ];

  if (clearRanges.length > 0) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchClear`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ranges: clearRanges }),
      }
    ).catch((e) => {
      console.warn('Aviso no batchClear:', e);
    });
  }

  const usersList = propUsers || getStoredAuthorizedUsers();
  const logsList = propLogs || getStoredAccessSessionLogs();
  const syncSnap = getSyncStatusSnapshot();

  const sedValues = buildSedSheetValues(effectiveClasses, calendar);
  const nominalInfantilValues = buildNominalStageSheetValues(effectiveClasses, 'EDUCACAO INFANTIL', calendar);
  const nominalFundamentalValues = buildNominalStageSheetValues(effectiveClasses, 'ENSINO FUNDAMENTAL', calendar);
  const faltasConsecutivasValues = buildFaltasConsecutivasSheetValues(effectiveClasses);
  const turmasValues = buildTurmasSheetValues(effectiveClasses, calendar);
  const calendarioValues = buildCalendario200DiasValues(calendar);
  const bolsaFamiliaBimestralValues = buildBolsaFamiliaBimestralSheetValues(effectiveClasses);
  const emailsPermitidosValues = buildEmailsPermitidosValues(usersList);
  const monitoramentoAcessosValues = buildMonitoramentoAcessosValues(logsList);
  const consultaGeneroValues = buildGenderLookupSheetValues(effectiveClasses);

  const diagnosticReport = runSchoolDataDiagnostics(effectiveClasses, usersList, syncSnap);
  const diagnosticoInconsistenciasValues = buildDiagnosticoInconsistenciasSheetValues(
    effectiveClasses,
    usersList,
    syncSnap
  );

  const batchDataUpdates: Array<{ range: string; values: any[][] }> = [
    ...(isSedExternal ? [] : [{ range: `${targetPilotTab}!A1`, values: sedValues }]),
    { range: 'Faltas_Atestados_Infantil!A1', values: nominalInfantilValues },
    { range: 'Faltas_Atestados_Fundamental!A1', values: nominalFundamentalValues },
    { range: 'Busca_Ativa_Faltas_Consecutivas_2027!A1', values: faltasConsecutivasValues },
    { range: 'Turmas_Salas_2027!A1', values: turmasValues },
    { range: 'Dias_Letivos_SME_2027!A1', values: calendarioValues },
    { range: 'Diagnostico_Inconsistencias_2027!A1', values: diagnosticoInconsistenciasValues },
    { range: 'Bolsa_Familia_Bimestral_2027!A1', values: bolsaFamiliaBimestralValues },
    { range: 'Emails_Permitidos_2027!A1', values: emailsPermitidosValues },
    { range: 'Monitoramento_Acessos_2027!A1', values: monitoramentoAcessosValues },
    { range: `${GENDER_SHEET_TAB_NAME}!A1`, values: consultaGeneroValues },
  ];

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: batchDataUpdates,
      }),
    }
  );

  if (!writeRes.ok) {
    const errData = await writeRes.json().catch(() => ({}));
    markDriveTokenExpiredOrForbidden(writeRes.status);
    throw new Error(
      errData?.error?.message ||
        `Erro ao gravar as abas na Planilha Google (${writeRes.status}).`
    );
  }

  const writeData = await writeRes.json();

  // Também atualiza colunas AW..BL da aba LISTA PILOTO 2027 com os preenchimentos atuais do app
  if (isSedExternal && effectiveClasses.length > 0) {
    try {
      await executeQueuedAttendanceSheetWrite(effectiveClasses, effectiveClasses, calendar);
    } catch (e) {
      console.warn(`Aviso ao atualizar colunas AW..BL na aba ${targetPilotTab}:`, e);
    }
  }

  markCloudAlignedWithLocalEpoch(Date.now());
  markSyncOperationSuccess('save_classes');
  markSyncOperationSuccess('save_users');
  saveSpreadsheetInfo(spreadsheetId, meta.title || OFFICIAL_SPREADSHEET_TITLE);

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: meta.title || OFFICIAL_SPREADSHEET_TITLE,
    tabsVerified: [...OFFICIAL_SHEET_TABS],
    totalCellsUpdated: writeData.totalUpdatedCells || 0,
    firebaseSynced: true,
    diagnosticReport,
    updatedClasses: effectiveClasses,
    isSedExternalImport: isSedExternal,
  };
};

/**
 * Grava/atualiza instantaneamente a aba `Consulta_Genero_Nomes_2027` na Planilha Google
 * (Coluna A: Nome, Coluna B: M ou F)
 */
export const syncGenderDictionaryToGoogleSheet = async (
  classes: ClassGroup[],
  customEntries?: NameGenderEntry[]
): Promise<boolean> => {
  const token = await getAccessToken();
  if (!token) return false;

  const spreadsheetId = await ensureOfficialSpreadsheetId();
  if (!spreadsheetId) return false;

  const meta = await fetchSpreadsheetMetadata(spreadsheetId);
  if (!meta.sheetTitles.includes(GENDER_SHEET_TAB_NAME)) {
    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  title: GENDER_SHEET_TAB_NAME,
                  gridProperties: { frozenRowCount: 1 },
                },
              },
            },
          ],
        }),
      }
    );
    invalidateSpreadsheetMetaCache(spreadsheetId);
  }

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${GENDER_SHEET_TAB_NAME}!A1:C2500`)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  const values = buildGenderLookupSheetValues(classes, customEntries);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(
      `${GENDER_SHEET_TAB_NAME}!A1`
    )}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values }),
    }
  );
  return res.ok;
};

/**
 * Parse raw SED TSV text (48 columns copied from SED or Excel) and merge into classes
 */
export const parseSedTsvIntoClasses = (
  tsvText: string,
  currentClasses: ClassGroup[]
): { updatedClasses: ClassGroup[]; importedCount: number } => {
  const lines = tsvText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) {
    return { updatedClasses: currentClasses, importedCount: 0 };
  }

  const firstCols = lines[0].split('\t').map((c) => c.trim().toUpperCase());
  const hasHeader =
    firstCols.includes('ESTUDANTE') ||
    firstCols.includes('TIPO DE ENSINO') ||
    firstCols.includes('RA');

  const dataLines = hasHeader ? lines.slice(1) : lines;
  if (dataLines.length === 0) {
    return { updatedClasses: currentClasses, importedCount: 0 };
  }

  const groupedByTurma = new Map<string, Student[]>();
  let importedCount = 0;

  dataLines.forEach((line, idx) => {
    const cols = line.split('\t');
    if (cols.length < 4) return;

    const tipoEnsino = (cols[0] || '').trim();
    const serie = (cols[1] || '').trim();
    const numChamada = parseInt((cols[2] || '').trim(), 10) || idx + 1;
    const estudante = (cols[3] || '').trim();
    if (!estudante) return;

    const ra = (cols[4] || '').trim();
    const digRa = (cols[5] || '').trim();
    const ufRa = (cols[6] || 'SP').trim();
    const dataNascimento = (cols[7] || '').trim();
    const tipoAlocacao = (cols[8] || '').trim();
    const situacaoRaw = (cols[9] || '').trim();
    const situacao = situacaoRaw || 'ATIVO';
    const dataMovimentacao = (cols[10] || '').trim();
    const categoriaProfissionalCenso = (cols[11] || '').trim();
    const deficiencia = (cols[12] || '').trim();
    const posDataCenso = (cols[13] || '').trim();
    const turmaCode = (cols[14] || 'G4A').trim().toUpperCase();
    const periodoSed = (cols[15] || 'MANHÃ').trim();
    const dataMatriculaSed = (cols[16] || '10/02/2027').trim();
    const procedenciaEscolar = (cols[17] || '').trim();
    const irmaos = (cols[18] || '').trim();
    const idade = (cols[19] || '').trim();
    const arquivo = (cols[20] || '').trim();
    const filiacao1 = (cols[21] || '').trim();
    const filiacao2 = (cols[22] || '').trim();
    const nomeSocial = (cols[23] || '').trim();
    const genero = (cols[24] || '').trim();
    const tipoSanguineo = (cols[25] || '').trim();
    const racaCor = (cols[26] || '').trim();
    const nacionalidade = (cols[27] || 'BRASILEIRA').trim();
    const paisOrigem = (cols[28] || '').trim();
    const municipioNascimento = (cols[29] || 'JUNDIAI - SP').trim();
    const cpf = (cols[30] || '').trim();
    const rg = (cols[31] || '').trim();
    const dataEmissaoRg = (cols[32] || '').trim();
    const cartaoSus = (cols[33] || '').trim();
    const nis = (cols[34] || '').trim();
    const cep = (cols[35] || '').trim();
    const logradouro = (cols[36] || '').trim();
    const numeroResidencia = (cols[37] || '').trim();
    const complemento = (cols[38] || '').trim();
    const bairro = (cols[39] || '').trim();
    const cidade = (cols[40] || 'JUNDIAI').trim();
    const uf = (cols[41] || 'SP').trim();
    const telefones = (cols[42] || '').trim();
    const emailGoogle = (cols[43] || '').trim();
    const emailMicrosoft = (cols[44] || '').trim();
    const emailMunicipal = (cols[45] || '').trim();
    const sucessaoEscolar = (cols[47] || '').trim();

    const parts = estudante.split(' ').filter(Boolean);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : estudante.substring(0, 2).toUpperCase();

    const existingList = groupedByTurma.get(turmaCode) || [];
    const normEstudante = normalizeStudentNameForPhoto(estudante);
    const alreadyInTurma = existingList.some(
      (s) =>
        (ra && s.ra === ra && normalizeStudentNameForPhoto(s.name) === normEstudante) ||
        normalizeStudentNameForPhoto(s.name) === normEstudante
    );
    if (alreadyInTurma) return;
    const candidateId = `${turmaCode.toLowerCase()}-s${numChamada}`;
    const isDupId = existingList.some((s) => s.id === candidateId);
    const studentObj: Student = {
      id: isDupId ? `${candidateId}-r${idx + 1}` : candidateId,
      number: numChamada,
      name: estudante,
      initials,
      status: 'present',
      totalAbsencesMonth: 0,
      justifiedAbsences: 0,
      diasLetivosRecorte: situacao === 'BXTR' ? 10 : 20,
      notes: [
        deficiencia ? `AEE/Deficiência: ${deficiencia}` : '',
        situacao === 'BXTR' ? `Transferido (BXTR) em ${dataMovimentacao}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
      guardianName: filiacao1 || filiacao2,
      guardianPhone: telefones,
      tipoEnsino,
      serie,
      numeroChamada: numChamada,
      estudante,
      ra,
      digRa,
      ufRa,
      dataNascimento,
      tipoAlocacao,
      situacao,
      dataMovimentacao,
      categoriaProfissionalCenso,
      deficiencia,
      posDataCenso,
      turma: turmaCode,
      periodo: periodoSed,
      dataMatriculaSed,
      procedenciaEscolar,
      irmaos,
      idade,
      arquivo,
      filiacao1,
      filiacao2,
      nomeSocial,
      genero,
      tipoSanguineo,
      racaCor,
      nacionalidade,
      paisOrigem,
      municipioNascimento,
      cpf,
      rg,
      dataEmissaoRg,
      cartaoSus,
      nis,
      cep,
      logradouro,
      numeroResidencia,
      complemento,
      bairro,
      cidade,
      uf,
      telefones,
      emailGoogle,
      emailMicrosoft,
      emailMunicipal,
      sucessaoEscolar,
    };

    existingList.push(studentObj);
    groupedByTurma.set(turmaCode, existingList);
    importedCount++;
  });

  const updatedClasses = currentClasses.map((cls) => {
    const code = formatShortTurmaCode(cls.name).toUpperCase();
    const matchedStudents =
      groupedByTurma.get(code) || groupedByTurma.get(cls.name.toUpperCase());
    if (!matchedStudents || matchedStudents.length === 0) return cls;

    const sorted = [...matchedStudents].sort((a, b) => a.number - b.number);
    const tempCls: ClassGroup = {
      ...cls,
      totalStudents: sorted.length,
      students: sorted,
    };
    const cm = getClassAttendanceMetrics(tempCls, OFFICIAL_OCTOBER_DAYS);
    return {
      ...tempCls,
      presenceRate: cm.presenceRate,
      monthlyAbsences: cm.totalFaltasTurma,
    };
  });

  return { updatedClasses, importedCount };
};

/**
 * MASTER PULL: Reads all student data (48 SED columns), 200 school days, AND Drive Folder Photos
 * Any manual edit made by Admin in Google Sheets or Drive Folder automatically updates the App!
 */
export const readClassesFromGoogleSheet = async (
  spreadsheetId: string,
  currentClasses: ClassGroup[],
  forceRefresh: boolean = false,
  options?: { awaitDriveMedia?: boolean }
): Promise<ReadClassesResponse> => {
  const effectiveSpreadsheetId = spreadsheetId?.trim() || OFFICIAL_SPREADSHEET_ID;
  const awaitDriveMedia = Boolean(options?.awaitDriveMedia);

  if (!forceRefresh && Date.now() < googleSheetsRateLimitCooldownUntilMs) {
    console.info('[DEBUG TURMAS] dataSource: Rate-limit Cooldown Cache | Ano Letivo: 2027');
    if (cachedReadClassesResult) {
      return cachedReadClassesResult.result;
    }
    return {
      updatedClasses: currentClasses,
      rowsRead: 0,
      sheetTitle: '',
    };
  }

  if (
    !forceRefresh &&
    cachedReadClassesResult &&
    cachedReadClassesResult.spreadsheetId === effectiveSpreadsheetId &&
    Date.now() - cachedReadClassesResult.cachedAtMs < 35000
  ) {
    console.info('[DEBUG TURMAS] dataSource: Cache de Memória Local (<35s) | Ano Letivo: 2027');
    return cachedReadClassesResult.result;
  }

  const flightKey = `${effectiveSpreadsheetId}:${forceRefresh ? 'force' : 'normal'}:${awaitDriveMedia ? 'media' : 'std'}`;
  const existingFlight = inFlightReadClassesById.get(flightKey);
  if (existingFlight) {
    return existingFlight;
  }

  const executeRead = async (): Promise<ReadClassesResponse> => {
  const token = await getAccessToken();
  const hasApiKey = Boolean(getOptionalReadApiKeyParam());
  if (!token && !hasApiKey) {
    if (cachedReadClassesResult) return cachedReadClassesResult.result;
    throw new Error('Autenticação necessária. Faça login com o Google primeiro.');
  }

  const meta = await fetchSpreadsheetMetadata(effectiveSpreadsheetId, forceRefresh);
  const targetTab = resolvePilotTabTitle(meta.sheetTitles);

  if (!targetTab) {
    throw new Error(`Aba ${OFFICIAL_PILOT_TAB} não encontrada na planilha informada.`);
  }

  // Lê LISTA PILOTO 2027 + Dias Letivos + Gênero + Busca Ativa + Emails Permitidos + Dados Pessoais/Matrícula em UMA ÚNICA requisição batchGet
  const batchRanges: string[] = [`${targetTab}!A1:BL2500`];
  const hasDaysTab = meta.sheetTitles.includes('Dias_Letivos_SME_2027');
  const hasGenderTab = meta.sheetTitles.includes(GENDER_SHEET_TAB_NAME);
  const hasBuscaTab = meta.sheetTitles.includes('Busca_Ativa_Faltas_Consecutivas_2027');
  const hasUsersTab = meta.sheetTitles.includes('Emails_Permitidos_2027');
  const pessoaisTab = findOptionalSheetTab(meta.sheetTitles, [
    'Dados Pessoais',
    'Dados_Pessoais',
    'SED Dados Pessoais',
  ]);
  const matriculaTab = findOptionalSheetTab(meta.sheetTitles, [
    'Dados de Matrícula',
    'Dados de Matricula',
    'Dados_Matricula',
    'Dados de Matriculas',
  ]);

  const daysRangeIdx = hasDaysTab ? batchRanges.push('Dias_Letivos_SME_2027!A2:C15') - 1 : -1;
  const genderRangeIdx = hasGenderTab ? batchRanges.push(`${GENDER_SHEET_TAB_NAME}!A2:B2500`) - 1 : -1;
  const buscaRangeIdx = hasBuscaTab ? batchRanges.push('Busca_Ativa_Faltas_Consecutivas_2027!A2:Q1000') - 1 : -1;
  const usersRangeIdx = hasUsersTab ? batchRanges.push('Emails_Permitidos_2027!A2:O500') - 1 : -1;
  const pessoaisRangeIdx = pessoaisTab
    ? batchRanges.push(`'${pessoaisTab.replace(/'/g, "''")}'!A1:BF3000`) - 1
    : -1;
  const matriculaRangeIdx = matriculaTab
    ? batchRanges.push(`'${matriculaTab.replace(/'/g, "''")}'!A1:AJ8000`) - 1
    : -1;

  const res = await fetchGoogleApiRead(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      effectiveSpreadsheetId
    )}/values:batchGet?${batchRanges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')}`,
    token
  );

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const rawMsg = String(errData?.error?.message || '');
    if (res.status === 429 || res.status === 403 || res.status === 401) {
      if (token) markDriveTokenExpiredOrForbidden(res.status);
      if (token || res.status === 429) {
        googleSheetsRateLimitCooldownUntilMs = Date.now() + 60000;
      }
      if (cachedReadClassesResult && res.status === 429) {
        return cachedReadClassesResult.result;
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error(
          !token
            ? 'Autorização OAuth2 do Google necessária nesta sessão para ler a aba LISTA PILOTO 2027.'
            : rawMsg ||
              `Permissão negada ao ler a aba ${targetTab} (${res.status}). Re-autorize sua conta Google ou verifique as APIs no Google Cloud.`
        );
      }
      return {
        updatedClasses: currentClasses,
        rowsRead: 0,
        sheetTitle: meta.title,
      };
    }
    throw new Error(
      rawMsg ||
        `Erro ao ler dados da aba ${targetTab} (${res.status}).`
    );
  }

  const batchData = await res.json();
  const valueRanges: Array<{ values?: any[][] }> = batchData.valueRanges || [];
  const values: any[][] = valueRanges[0]?.values || [];

  if (usersRangeIdx >= 0 && Array.isArray(valueRanges[usersRangeIdx]?.values)) {
    cachedUsersSheetRows = {
      spreadsheetId: effectiveSpreadsheetId,
      rows: valueRanges[usersRangeIdx].values || [],
      cachedAtMs: Date.now(),
    };
  }

  const sheetMonthlyDaysMap: Record<string, number> =
    getDefaultMonthlySchoolDaysMap();
  if (daysRangeIdx >= 0) {
    const dayRows: any[][] = valueRanges[daysRangeIdx]?.values || [];
    dayRows.forEach((r) => {
      const mName = String(r[0] || '').trim();
      const mDays = parseInt(String(r[2] || ''), 10);
      if (mName && !isNaN(mDays) && mName !== 'TOTAL ANUAL OFICIAL') {
        sheetMonthlyDaysMap[mName] = mDays;
      }
    });
  }

  console.info('[DEBUG TURMAS] dataSource: API Remota Google Sheets (batchGet Unificado) | Ano Letivo: 2027');

  if (values.length <= 1) {
    return {
      updatedClasses: currentClasses,
      rowsRead: 0,
      sheetTitle: meta.title,
    };
  }

  // Group all rows from Google Sheet by composite key (Turma + RA/Name) so homonyms or transfers across classes never collide!
  const makeCompositeStudentKey = (turmaShort: string, raVal: string, nameVal: string): string => {
    const cleanTurma = formatShortTurmaCode(turmaShort).toUpperCase().trim();
    const normName = normalizeStudentNameForPhoto(nameVal);
    const cleanRa = (raVal || '').trim();
    return cleanRa ? `${cleanTurma}::RA:${cleanRa}` : `${cleanTurma}::NAME:${normName}`;
  };

  const existingPhotoByStudentName = new Map<
    string,
    {
      photo?: string;
      photoDriveId?: string;
      photoDriveUrl?: string;
      photoManualLink?: boolean;
      fichaPdfDriveId?: string;
      fichaPdfDriveUrl?: string;
      fichaPdfSubfolder?: string;
      fichaPdfManualLink?: boolean;
      updatedAtMs?: number;
      totalAbsencesMonth?: number;
      justifiedAbsences?: number;
      diasLetivosRecorte?: number;
      notes?: string;
      consecutiveAbsenceAlert?: Student['consecutiveAbsenceAlert'];
      monthlyAttendanceByMonth?: Student['monthlyAttendanceByMonth'];
      extendedCadastral?: Partial<Student>;
    }
  >();
  currentClasses.forEach((c) => {
    const shortCode = formatShortTurmaCode(c.name).toUpperCase();
    c.students.forEach((s) => {
      const entry = {
        photo: s.photo,
        photoDriveId: s.photoDriveId,
        photoDriveUrl: s.photoDriveUrl,
        photoManualLink: s.photoManualLink,
        fichaPdfDriveId: s.fichaPdfDriveId,
        fichaPdfDriveUrl: s.fichaPdfDriveUrl,
        fichaPdfSubfolder: s.fichaPdfSubfolder,
        fichaPdfManualLink: s.fichaPdfManualLink,
        updatedAtMs: s.updatedAtMs || c.updatedAtMs,
        totalAbsencesMonth: s.totalAbsencesMonth,
        justifiedAbsences: s.justifiedAbsences,
        diasLetivosRecorte: s.diasLetivosRecorte,
        notes: s.notes,
        consecutiveAbsenceAlert: s.consecutiveAbsenceAlert,
        monthlyAttendanceByMonth: s.monthlyAttendanceByMonth,
        extendedCadastral: {
          nomeAfetivo: s.nomeAfetivo,
          irmaosQtd: s.irmaosQtd,
          zonaResidencial: s.zonaResidencial,
          localizacaoDiferenciada: s.localizacaoDiferenciada,
          lat: s.lat,
          lng: s.lng,
          latitude: s.latitude,
          longitude: s.longitude,
          certidao: s.certidao,
          dataEmissaoCertidao: s.dataEmissaoCertidao,
          educacenso: s.educacenso,
          nee: s.nee,
          mobilidadeReduzida: s.mobilidadeReduzida,
          cuidador: s.cuidador,
          profissionalSaude: s.profissionalSaude,
          estrangeiro: s.estrangeiro,
          refugiado: s.refugiado,
          quilombola: s.quilombola,
          sigilo: s.sigilo,
          bolsaFamiliaSed: s.bolsaFamiliaSed,
          internetEmCasa: s.internetEmCasa,
          smartphonePessoal: s.smartphonePessoal,
          dataAlteracaoSed: s.dataAlteracaoSed,
          ultimaAtualizacaoSed: s.ultimaAtualizacaoSed,
          codigoMatriculaAluno: s.codigoMatriculaAluno,
          codigoAlunoSed: s.codigoAlunoSed,
          numeroClasseSed: s.numeroClasseSed,
          distanciaEscola: s.distanciaEscola,
          statusTransporte: s.statusTransporte,
          transporteHomologado: s.transporteHomologado,
          executorTransporte: s.executorTransporte,
          barreira: s.barreira,
          comprovanteResidencial: s.comprovanteResidencial,
          historicoMatriculasResumo: s.historicoMatriculasResumo,
          dadosMatriculasAnoLetivo: s.dadosMatriculasAnoLetivo,
        },
      };
      existingPhotoByStudentName.set(
        makeCompositeStudentKey(shortCode, s.ra || '', s.name),
        entry
      );
      existingPhotoByStudentName.set(
        `${shortCode}::NAME:${normalizeStudentNameForPhoto(s.name)}`,
        entry
      );
      existingPhotoByStudentName.set(normalizeStudentNameForPhoto(s.name), entry);
    });
  });

  // Processa Consulta_Genero_Nomes_2027 recebida via batchGet (zero requisição extra)
  if (genderRangeIdx >= 0) {
    const genRows: any[][] = valueRanges[genderRangeIdx]?.values || [];
    const parsedEntries: NameGenderEntry[] = [];
    genRows.forEach((r) => {
      const rawName = String(r[0] || '').trim();
      const rawGender = parseGenderCode(String(r[1] || '').trim());
      if (rawName && rawGender) {
        parsedEntries.push({ name: rawName, gender: rawGender });
      }
    });
    if (parsedEntries.length > 0) {
      saveStoredNameGenderEntries(parsedEntries);
    }
  } else if (token) {
    void syncGenderDictionaryToGoogleSheet(currentClasses).catch(() => {});
  }

  // Processa Busca_Ativa_Faltas_Consecutivas_2027 recebida via batchGet (zero requisição extra)
  if (buscaRangeIdx >= 0) {
    const conRows: any[][] = valueRanges[buscaRangeIdx]?.values || [];
    const groupedOccByStudent = new Map<
      string,
      Array<{
        id: string;
        sequenceNumber: number;
        selectedDates: string[];
        reportedAt: string;
        reportedByTeacher?: string;
        familyFeedback?: string;
        feedbackUpdatedAt?: string;
      }>
    >();

    conRows.forEach((r) => {
      const rowTurma = formatShortTurmaCode(String(r[0] || '')).toUpperCase();
      const stName = normalizeStudentNameForPhoto(String(r[4] || ''));
      if (!stName) return;
      const teacherStr = String(r[2] || '').trim();
      const datesStr = String(r[6] || '').trim();
      const reportedAt = String(r[8] || '').trim();
      const feedbackStr = String(r[11] || '').trim();
      const feedbackAt = String(r[12] || '').trim();
      const occId = String(r[15] || '').trim();
      const parsedDates = datesStr
        ? datesStr.split(',').map((d) => d.trim()).filter(Boolean)
        : [];
      if (parsedDates.length === 0 && !feedbackStr) return;

      const lookupKey = rowTurma ? `${rowTurma}::NAME:${stName}` : stName;
      const currentList = groupedOccByStudent.get(lookupKey) || [];
      const seqNumber = currentList.length + 1;
      currentList.push({
        id: occId || `${stName}_occ_${seqNumber}`,
        sequenceNumber: seqNumber,
        selectedDates: parsedDates,
        reportedAt,
        reportedByTeacher: teacherStr || undefined,
        familyFeedback: feedbackStr,
        feedbackUpdatedAt: feedbackAt,
      });
      groupedOccByStudent.set(lookupKey, currentList);
    });

    groupedOccByStudent.forEach((occList, lookupKey) => {
      const fallbackName = lookupKey.includes('::NAME:')
        ? lookupKey.split('::NAME:')[1]
        : lookupKey;
      const prevEntry =
        existingPhotoByStudentName.get(lookupKey) ||
        existingPhotoByStudentName.get(fallbackName) ||
        {};
      const latest = occList[occList.length - 1];
      if (!latest) return;
      const updatedEntry = {
        ...prevEntry,
        consecutiveAbsenceAlert: {
          selectedDates: latest.selectedDates,
          reportedAt: latest.reportedAt,
          reportedByTeacher: latest.reportedByTeacher,
          familyFeedback: latest.familyFeedback || '',
          feedbackUpdatedAt: latest.feedbackUpdatedAt || '',
          active: occList.length > 0,
          occurrences: occList,
        },
      };
      existingPhotoByStudentName.set(lookupKey, updatedEntry);
      existingPhotoByStudentName.set(fallbackName, updatedEntry);
    });
  }

  const headerRow = (values[0] || []).map((h: any) =>
    String(h || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase()
  );
  const resolveCol = (aliases: string[], fallbackIdx: number): number => {
    for (const alias of aliases) {
      const norm = alias
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase();
      const idx = headerRow.indexOf(norm);
      if (idx >= 0) return idx;
    }
    return fallbackIdx;
  };

  const cTipoEnsino = resolveCol(['TIPO DE ENSINO'], 0);
  const cSerie = resolveCol(['SÉRIE', 'SERIE'], 1);
  const cChamada = resolveCol(['Nº CHAMADA', 'N CHAMADA', 'CHAMADA'], 2);
  const cEstudante = resolveCol(['ESTUDANTE', 'NOME', 'ALUNO'], 3);
  const cRa = resolveCol(['RA'], 4);
  const cDigRa = resolveCol(['DIG. RA', 'DIG RA'], 5);
  const cUfRa = resolveCol(['UF RA'], 6);
  const cDataNascimento = resolveCol(['DATA DE NASCIMENTO', 'NASCIMENTO'], 7);
  const cTipoAlocacao = resolveCol(['TIPO ALOCAÇÃO', 'TIPO ALOCACAO'], 8);
  const cSituacao = resolveCol(['SITUAÇÃO', 'SITUACAO'], 9);
  const cDataMov = resolveCol(['DATA MOVIMENTAÇÃO', 'DATA MOVIMENTACAO'], 10);
  const cCatCenso = resolveCol(['CATEGORIA PROFISSIONAL CENSO'], 11);
  const cDeficiencia = resolveCol(['DEFICIÊNCIA', 'DEFICIENCIA'], 12);
  const cPosCenso = resolveCol(['PÓS DATA CENSO', 'POS DATA CENSO'], 13);
  const cTurma = resolveCol(['TURMA'], 14);
  const cPeriodo = resolveCol(['PERÍODO', 'PERIODO'], 15);
  const cDataMat = resolveCol(['DATA DE MATRÍCULA (SED)', 'DATA DE MATRICULA (SED)'], 16);
  const cProcedencia = resolveCol(['PROCEDÊNCIA ESCOLAR', 'PROCEDENCIA ESCOLAR'], 17);
  const cIrmaos = resolveCol(['IRMÃOS', 'IRMAOS'], 18);
  const cIdade = resolveCol(['IDADE'], 19);
  const cArquivo = resolveCol(['ARQUIVO'], 20);
  const cFiliacao1 = resolveCol(['FILIAÇÃO 1', 'FILIACAO 1'], 21);
  const cFiliacao2 = resolveCol(['FILIAÇÃO 2', 'FILIACAO 2'], 22);
  const cNomeSocial = resolveCol(['NOME SOCIAL'], 23);
  const cGenero = resolveCol(['GÊNERO', 'GENERO'], 24);
  const cTipoSanguineo = resolveCol(['TIPO SANGUÍNEO', 'TIPO SANGUINEO'], 25);
  const cRacaCor = resolveCol(['RAÇA/COR', 'RACA/COR'], 26);
  const cNacionalidade = resolveCol(['NACIONALIDADE'], 27);
  const cPaisOrigem = resolveCol(['PAÍS DE ORIGEM', 'PAIS DE ORIGEM'], 28);
  const cMunicipio = resolveCol(['MUNICÍPIO DE NASCIMENTO', 'MUNICIPIO DE NASCIMENTO'], 29);
  const cCpf = resolveCol(['CPF'], 30);
  const cRg = resolveCol(['RG'], 31);
  const cDataRg = resolveCol(['DATA EMISSÃO RG', 'DATA EMISSAO RG'], 32);
  const cSus = resolveCol(['CARTÃO SUS', 'CARTAO SUS'], 33);
  const cNis = resolveCol(['NIS'], 34);
  const cCep = resolveCol(['CEP'], 35);
  const cLogradouro = resolveCol(['LOGRADOURO'], 36);
  const cNumRes = resolveCol(['N. RESIDENCIA', 'Nº RESIDENCIA', 'NUMERO'], 37);
  const cComplemento = resolveCol(['COMPLEMENTO'], 38);
  const cBairro = resolveCol(['BAIRRO'], 39);
  const cCidade = resolveCol(['CIDADE'], 40);
  const cUf = resolveCol(['UF'], 41);
  const cTelefones = resolveCol(['TELEFONES', 'TELEFONE'], 42);
  const cEmailGoogle = resolveCol(['E-MAIL GOOGLE', 'EMAIL GOOGLE'], 43);
  const cEmailMs = resolveCol(['E-MAIL MICROSOFT', 'EMAIL MICROSOFT'], 44);
  const cEmailMun = resolveCol(['EMAIL MUNICIPAL', 'E-MAIL MUNICIPAL'], 45);
  const cRotaOnibus = resolveCol(['ROTA DE ÔNIBUS', 'ROTA DE ONIBUS'], 46);
  const cSucessao = resolveCol(['SUCESSÃO ESCOLAR', 'SUCESSAO ESCOLAR'], 47);

  const cDiasMes = resolveCol(['DIAS LETIVOS DO MÊS', 'DIAS LETIVOS DO MES'], 48);
  const cDiasRecorte = resolveCol(['DIAS NO RECORTE DA MATRÍCULA', 'DIAS NO RECORTE DA MATRICULA'], 49);
  const cFaltas = resolveCol(['FALTAS NO MÊS', 'FALTAS NO MES'], 50);
  const cAtestados = resolveCol(['QTD ATESTADOS APRESENTADOS'], 51);
  const cLinkFoto = resolveCol(['LINK FOTO GOOGLE DRIVE'], 54);
  const cObs = resolveCol(['OBSERVAÇÕES / ATESTADOS', 'OBSERVACOES / ATESTADOS'], 55);
  const cIdAluno = resolveCol(['ID_ESTUDANTE', 'ID_ALUNO'], 57);
  const cIdFotoDrive = resolveCol(['ID_FOTO_DRIVE'], 58);
  const cManualFoto = resolveCol(['VINCULO_MANUAL_FOTO'], 59);
  const cIdPdfDrive = resolveCol(['ID_FICHA_PDF_DRIVE'], 60);
  const cLinkPdfDrive = resolveCol(['LINK_FICHA_PDF_DRIVE'], 61);
  const cSubpastaPdf = resolveCol(['SUBPASTA_FICHA_PDF'], 62);
  const cUpdatedAtMs = resolveCol(['TIMESTAMP_ATUALIZACAO_MS'], 63);

  const groupedByCanonicalClassId = new Map<string, Student[]>();

  for (let i = 1; i < values.length; i++) {
    const cols = values[i];
    if (!cols || cols.length < 4) continue;

    const tipoEnsino = String(cols[cTipoEnsino] || '').trim();
    const serie = String(cols[cSerie] || '').trim();
    const numChamada = parseInt(String(cols[cChamada] || '').trim(), 10) || i;
    const estudante = String(cols[cEstudante] || '').trim();
    if (!estudante) continue;

    const ra = String(cols[cRa] || '').trim();
    const digRa = String(cols[cDigRa] || '').trim();
    const ufRa = String(cols[cUfRa] || 'SP').trim();
    const dataNascimento = String(cols[cDataNascimento] || '').trim();
    const tipoAlocacao = String(cols[cTipoAlocacao] || '').trim();
    const situacaoRaw = String(cols[cSituacao] || '').trim();
    const situacao = situacaoRaw || 'ATIVO';
    const dataMovimentacao = String(cols[cDataMov] || '').trim();
    const categoriaProfissionalCenso = String(cols[cCatCenso] || '').trim();
    const deficiencia = String(cols[cDeficiencia] || '').trim();
    const posDataCenso = String(cols[cPosCenso] || '').trim();
    const turmaCode = String(cols[cTurma] || 'G4A').trim().toUpperCase();
    const canonicalClassId = resolveCanonicalClassId(turmaCode);
    const periodo = String(cols[cPeriodo] || 'MANHÃ').trim();
    const dataMatriculaSed = String(cols[cDataMat] || '10/02/2027').trim();
    const procedenciaEscolar = String(cols[cProcedencia] || '').trim();
    const irmaos = String(cols[cIrmaos] || '').trim();
    const idade = String(cols[cIdade] || '').trim();
    const arquivo = String(cols[cArquivo] || '').trim();
    const filiacao1 = String(cols[cFiliacao1] || '').trim();
    const filiacao2 = String(cols[cFiliacao2] || '').trim();
    const nomeSocial = String(cols[cNomeSocial] || '').trim();
    const rawGeneroCol = String(cols[cGenero] || '').trim();
    const resolvedGenderCode = resolvePersonGender(
      nomeSocial || estudante,
      rawGeneroCol
    );
    const genero = resolvedGenderCode === 'F' ? 'FEMININO' : 'MASCULINO';
    const tipoSanguineo = String(cols[cTipoSanguineo] || '').trim();
    const racaCor = String(cols[cRacaCor] || '').trim();
    const nacionalidade = String(cols[cNacionalidade] || 'BRASILEIRA').trim();
    const paisOrigem = String(cols[cPaisOrigem] || '').trim();
    const municipioNascimento = String(cols[cMunicipio] || 'JUNDIAI - SP').trim();
    const cpf = String(cols[cCpf] || '').trim();
    const rg = String(cols[cRg] || '').trim();
    const dataEmissaoRg = String(cols[cDataRg] || '').trim();
    const cartaoSus = String(cols[cSus] || '').trim();
    const nis = String(cols[cNis] || '').trim();
    const cep = String(cols[cCep] || '').trim();
    const logradouro = String(cols[cLogradouro] || '').trim();
    const numeroResidencia = String(cols[cNumRes] || '').trim();
    const complemento = String(cols[cComplemento] || '').trim();
    const bairro = String(cols[cBairro] || '').trim();
    const cidade = String(cols[cCidade] || 'JUNDIAI').trim();
    const uf = String(cols[cUf] || 'SP').trim();
    const telefones = String(cols[cTelefones] || '').trim();
    const emailGoogle = String(cols[cEmailGoogle] || '').trim();
    const emailMicrosoft = String(cols[cEmailMs] || '').trim();
    const emailMunicipal = String(cols[cEmailMun] || '').trim();
    const rotaOnibus = String(cols[cRotaOnibus] || '').trim();
    const sucessaoEscolar = String(cols[cSucessao] || '').trim();

    // Attendance & Photo/PDF columns (48..63 / AW..BL)
    const diasMesCol = parseInt(String(cols[cDiasMes] || '20'), 10) || 20;
    const diasRecorteCol = parseInt(String(cols[cDiasRecorte] || ''), 10);
    const faltasCol = parseInt(String(cols[cFaltas] || '0'), 10) || 0;
    const atestadosCol = parseInt(String(cols[cAtestados] || '0'), 10) || 0;
    const linkFotoCol = String(cols[cLinkFoto] || '').trim();
    const obsCol = String(cols[cObs] || '').trim();
    const idAlunoCol = String(cols[cIdAluno] || '').trim();
    const idFotoDriveCol = String(cols[cIdFotoDrive] || '').trim();
    const manualFotoCol = String(cols[cManualFoto] || '').trim().toUpperCase() === 'MANUAL';
    const idPdfDriveCol = String(cols[cIdPdfDrive] || '').trim();
    const linkPdfDriveCol = String(cols[cLinkPdfDrive] || '').trim();
    const subpastaPdfCol = String(cols[cSubpastaPdf] || '').trim();
    const sheetUpdatedAtMsCol = parseInt(String(cols[cUpdatedAtMs] || '0'), 10) || 0;

    const validRecorte = !isNaN(diasRecorteCol)
      ? Math.max(1, Math.min(diasMesCol, diasRecorteCol))
      : situacao === 'BXTR'
      ? 10
      : diasMesCol;
    const validFaltas = Math.max(0, Math.min(validRecorte, faltasCol));
    const validAtestados = Math.max(0, Math.min(validFaltas, atestadosCol));

    const parts = estudante.split(' ').filter(Boolean);
    const initials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : estudante.substring(0, 2).toUpperCase();

    const prevPhoto =
      existingPhotoByStudentName.get(
        makeCompositeStudentKey(turmaCode, ra, estudante)
      ) ||
      existingPhotoByStudentName.get(
        `${turmaCode}::NAME:${normalizeStudentNameForPhoto(estudante)}`
      ) ||
      existingPhotoByStudentName.get(normalizeStudentNameForPhoto(estudante));

    const localUpdatedAtMs = prevPhoto?.updatedAtMs || 0;
    const preferLocalAttendance =
      localUpdatedAtMs > 0 && localUpdatedAtMs > sheetUpdatedAtMsCol;

    const effectiveRecorte =
      preferLocalAttendance && typeof prevPhoto?.diasLetivosRecorte === 'number'
        ? prevPhoto.diasLetivosRecorte
        : validRecorte;
    const effectiveFaltas =
      preferLocalAttendance && typeof prevPhoto?.totalAbsencesMonth === 'number'
        ? prevPhoto.totalAbsencesMonth
        : validFaltas;
    const effectiveAtestados =
      preferLocalAttendance && typeof prevPhoto?.justifiedAbsences === 'number'
        ? prevPhoto.justifiedAbsences
        : validAtestados;
    const effectiveNotes =
      preferLocalAttendance && prevPhoto?.notes !== undefined
        ? prevPhoto.notes
        : obsCol;

    const list = groupedByCanonicalClassId.get(canonicalClassId) || [];
    const normEstudante = normalizeStudentNameForPhoto(estudante);
    const alreadyInSheetTurma = list.some(
      (s) =>
        (ra && s.ra === ra && normalizeStudentNameForPhoto(s.name) === normEstudante) ||
        normalizeStudentNameForPhoto(s.name) === normEstudante
    );
    if (alreadyInSheetTurma) continue;
    const baseId = idAlunoCol || `${canonicalClassId}-s${numChamada}`;
    const isDuplicateInTurma = list.some((s) => s.id === baseId);
    const uniqueStudentId = isDuplicateInTurma ? `${baseId}-row${i}` : baseId;

    const studentObj: Student = {
      id: uniqueStudentId,
      number: numChamada,
      name: estudante,
      initials,
      updatedAtMs: Math.max(localUpdatedAtMs, sheetUpdatedAtMsCol),
      photo:
        prevPhoto?.photo ||
        (idFotoDriveCol ? toEmbeddableDrivePhotoUrl(idFotoDriveCol) : undefined) ||
        (linkFotoCol ? toEmbeddableDrivePhotoUrl(linkFotoCol) : undefined),
      photoDriveId: prevPhoto?.photoDriveId || idFotoDriveCol || undefined,
      photoDriveUrl: linkFotoCol || prevPhoto?.photoDriveUrl,
      photoManualLink: Boolean(prevPhoto?.photoManualLink || manualFotoCol),
      fichaPdfDriveId: prevPhoto?.fichaPdfDriveId || idPdfDriveCol || undefined,
      fichaPdfDriveUrl: prevPhoto?.fichaPdfDriveUrl || linkPdfDriveCol || undefined,
      fichaPdfSubfolder: prevPhoto?.fichaPdfSubfolder || subpastaPdfCol || undefined,
      fichaPdfManualLink: Boolean(
        prevPhoto?.fichaPdfManualLink ||
          (idPdfDriveCol && /^[a-zA-Z0-9-_]{18,}$/.test(idPdfDriveCol))
      ),
      consecutiveAbsenceAlert: prevPhoto?.consecutiveAbsenceAlert,
      monthlyAttendanceByMonth: prevPhoto?.monthlyAttendanceByMonth,
      status: effectiveFaltas > 0 ? 'absent' : 'present',
      totalAbsencesMonth: effectiveFaltas,
      justifiedAbsences: effectiveAtestados,
      diasLetivosRecorte: effectiveRecorte,
      notes: effectiveNotes,
      guardianName: filiacao1 || filiacao2,
      guardianPhone: telefones,
      tipoEnsino,
      serie,
      numeroChamada: numChamada,
      estudante,
      ra,
      digRa,
      ufRa,
      dataNascimento,
      tipoAlocacao,
      situacao,
      dataMovimentacao,
      categoriaProfissionalCenso,
      deficiencia,
      posDataCenso,
      turma: turmaCode,
      periodo,
      dataMatriculaSed,
      procedenciaEscolar,
      irmaos,
      idade,
      arquivo,
      filiacao1,
      filiacao2,
      nomeSocial,
      genero,
      tipoSanguineo,
      racaCor,
      nacionalidade,
      paisOrigem,
      municipioNascimento,
      cpf,
      rg,
      dataEmissaoRg,
      cartaoSus,
      nis,
      cep,
      logradouro,
      numeroResidencia,
      complemento,
      bairro,
      cidade,
      uf,
      telefones,
      emailGoogle,
      emailMicrosoft,
      emailMunicipal,
      rotaOnibus,
      sucessaoEscolar,
      ...(prevPhoto?.extendedCadastral || {}),
    };

    list.push(studentObj);
    groupedByCanonicalClassId.set(canonicalClassId, list);
  }

  const syncTimestamp = Date.now();
  let updatedClasses = currentClasses.map((cls) => {
    const shortCode = formatShortTurmaCode(cls.name).toUpperCase();
    const sheetStudents =
      groupedByCanonicalClassId.get(cls.id) ||
      groupedByCanonicalClassId.get(resolveCanonicalClassId(shortCode)) ||
      groupedByCanonicalClassId.get(resolveCanonicalClassId(cls.name));

    const nextMonthlyMap = {
      ...(cls.monthlySchoolDays || getDefaultMonthlySchoolDaysMap()),
      ...sheetMonthlyDaysMap,
    };
    const nextClassesHeld = nextMonthlyMap['Outubro'] || cls.classesHeld || 20;

    if (!sheetStudents || sheetStudents.length === 0) {
      return {
        ...cls,
        classesHeld: nextClassesHeld,
        classesPlanned: nextClassesHeld,
        monthlySchoolDays: nextMonthlyMap,
      };
    }

    const sorted = [...sheetStudents].sort((a, b) => a.number - b.number);
    const tempCls: ClassGroup = {
      ...cls,
      updatedAtMs: Math.max(cls.updatedAtMs || 0, syncTimestamp),
      classesHeld: nextClassesHeld,
      classesPlanned: nextClassesHeld,
      monthlySchoolDays: nextMonthlyMap,
      totalStudents: sorted.length,
      students: sorted,
    };
    const cm = getClassAttendanceMetrics(tempCls, OFFICIAL_OCTOBER_DAYS);

    return {
      ...tempCls,
      presenceRate: cm.presenceRate,
      monthlyAbsences: cm.totalFaltasTurma,
    };
  });

  // Integra automaticamente as abas "Dados Pessoais" e "Dados de Matrícula" quando presentes na planilha
  const pessoaisRows =
    pessoaisRangeIdx >= 0 && Array.isArray(valueRanges[pessoaisRangeIdx]?.values)
      ? valueRanges[pessoaisRangeIdx].values || []
      : [];
  const matriculaRows =
    matriculaRangeIdx >= 0 && Array.isArray(valueRanges[matriculaRangeIdx]?.values)
      ? valueRanges[matriculaRangeIdx].values || []
      : [];
  if (pessoaisRows.length > 1 || matriculaRows.length > 1) {
    const parsedPessoais =
      pessoaisRows.length > 1 ? parseDadosPessoaisMatrix(pessoaisRows) : null;
    const parsedMatriculas =
      matriculaRows.length > 1 ? parseDadosMatriculaMatrix(matriculaRows) : null;
    const mergedResult = mergeCadastralDataIntoClasses(
      updatedClasses,
      parsedPessoais,
      parsedMatriculas,
      { mode: 'fill_missing' }
    );
    updatedClasses = mergedResult.updatedClasses;
  }

  // 3. Hidratação instantânea do cache local de fotos/PDFs + atualização de pastas do Drive sob TTL de 3 minutos
  let matchedPhotosCount = 0;
  let matchedPdfsCount = 0;
  const cachedDrivePhotos = getStoredDiscoveredDrivePhotos();
  const cachedDrivePdfs = getStoredDiscoveredNominalPdfs();
  const shouldRefreshDriveMedia =
    Boolean(token) &&
    (forceRefresh ||
      awaitDriveMedia ||
      Date.now() - lastDriveMediaSyncAtMs >= DRIVE_MEDIA_SYNC_TTL_MS ||
      (cachedDrivePhotos.length === 0 && cachedDrivePdfs.length === 0));

  if (cachedDrivePdfs.length > 0) {
    updatedClasses = attachNominalPdfsFromDiscoveredCache(updatedClasses);
    updatedClasses.forEach((cls) => {
      cls.students.forEach((s) => {
        if (s.fichaPdfDriveId || s.fichaPdfDriveUrl) matchedPdfsCount++;
      });
    });
  }
  if (cachedDrivePhotos.length > 0) {
    updatedClasses = updatedClasses.map((cls) => ({
      ...cls,
      students: cls.students.map((s) => {
        if (s.photoManualLink && s.photo) {
          matchedPhotosCount++;
          return s;
        }
        const hit = findPhotoInDiscoveredCache(s.estudante || s.name, s.ra, cls.name);
        if (hit && !s.photo) {
          matchedPhotosCount++;
          return {
            ...s,
            photo: hit.photoUrl,
            photoDriveUrl: hit.driveLink,
          };
        }
        if (s.photo) matchedPhotosCount++;
        return s;
      }),
    }));
  }

  if (shouldRefreshDriveMedia) {
    lastDriveMediaSyncAtMs = Date.now();
    try {
      const driveMediaPromise = Promise.allSettled([
        syncPhotosFromDriveFolder(updatedClasses),
        syncNominalPdfsFromDriveSubfolders(updatedClasses),
      ]);
      const budgetMs = awaitDriveMedia ? 25_000 : 5_500;
      const softBudgetPromise = new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), budgetMs);
      });
      const mediaResult = await Promise.race([driveMediaPromise, softBudgetPromise]);
      if (Array.isArray(mediaResult)) {
        const [photoOutcome, pdfOutcome] = mediaResult;
        if (photoOutcome.status === 'fulfilled') {
          updatedClasses = photoOutcome.value.updatedClasses;
          matchedPhotosCount = photoOutcome.value.matchedPhotosCount;
        } else {
          console.warn('Aviso ao sincronizar fotos da pasta do Google Drive:', photoOutcome.reason);
        }
        if (pdfOutcome.status === 'fulfilled') {
          matchedPdfsCount = pdfOutcome.value.matchedPdfsCount;
          const pdfMap = new Map<string, Student>();
          pdfOutcome.value.updatedClasses.forEach((c) => {
            c.students.forEach((s) => {
              if (s.fichaPdfDriveId || s.fichaPdfDriveUrl) {
                pdfMap.set(s.id, s);
              }
            });
          });
          if (pdfMap.size > 0) {
            updatedClasses = updatedClasses.map((c) => ({
              ...c,
              students: c.students.map((s) => {
                const pdfMatch = pdfMap.get(s.id);
                return pdfMatch
                  ? {
                      ...s,
                      fichaPdfDriveId: pdfMatch.fichaPdfDriveId,
                      fichaPdfDriveUrl: pdfMatch.fichaPdfDriveUrl,
                      fichaPdfSubfolder: pdfMatch.fichaPdfSubfolder,
                    }
                  : s;
              }),
            }));
          }
        } else {
          console.warn('Aviso ao sincronizar PDFs escaneados das subpastas do Drive:', pdfOutcome.reason);
        }
      } else {
        console.info('Sincronização de fotos/PDFs do Drive continuando em segundo plano sem bloquear a lista.');
      }
    } catch (e) {
      console.warn('Aviso ao sincronizar mídia da pasta do Google Drive:', e);
    }
  }

  saveSpreadsheetInfo(effectiveSpreadsheetId, meta.title || OFFICIAL_SPREADSHEET_TITLE);
  markCloudAlignedWithLocalEpoch(Date.now());
  setClassesDataSource('API');

  const finalResult: ReadClassesResponse = {
    updatedClasses,
    rowsRead: values.length - 1,
    sheetTitle: meta.title,
    matchedPhotosCount,
    matchedPdfsCount,
  };

  cachedReadClassesResult = {
    spreadsheetId: effectiveSpreadsheetId,
    result: finalResult,
    cachedAtMs: Date.now(),
  };

  return finalResult;
  };

  const flightPromise = executeRead().finally(() => {
    inFlightReadClassesById.delete(flightKey);
  });
  inFlightReadClassesById.set(flightKey, flightPromise);
  return flightPromise;
};

// =========================================================================
// BACKUP DE SEGURANÇA MANUAL EM JSON PARA PASTA DO GOOGLE DRIVE
// =========================================================================

const DRIVE_BACKUP_FOLDER_ID_KEY = 'emeb_candelario_drive_backup_folder_id_2027';
const DRIVE_BACKUP_FOLDER_URL_KEY = 'emeb_candelario_drive_backup_folder_url_2027';
const DRIVE_BACKUP_FOLDER_NAME_KEY = 'emeb_candelario_drive_backup_folder_name_2027';
const DRIVE_BACKUP_HISTORY_KEY = 'emeb_candelario_drive_backup_history_2027';

const DRIVE_JSON_LAST_SYNC_META_KEY = 'emeb_candelario_drive_json_last_sync_meta_2027';
export const DRIVE_JSON_AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos

export const DEFAULT_BACKUP_DRIVE_FOLDER_NAME = 'Backups Lista Piloto Candelário 2027';

export interface DriveJsonBackupFile {
  id: string;
  name: string;
  webViewLink: string;
  createdTime?: string;
  modifiedTime?: string;
  md5Checksum?: string;
  sizeBytes?: number;
}

export interface DriveJsonLastSyncMeta {
  fileId: string;
  fileName: string;
  folderId: string;
  modifiedTime?: string;
  md5Checksum?: string;
  syncedAtISO: string;
  totalStudents?: number;
}

export interface DriveBackupHistoryItem {
  fileId: string;
  fileName: string;
  webViewLink: string;
  folderId: string;
  folderName?: string;
  createdAtISO: string;
  exportedBy: string;
  totalClasses: number;
  totalStudents: number;
  sizeBytes: number;
}

export interface DriveFolderCheckResult {
  ok: boolean;
  folderId: string;
  folderName?: string;
  folderUrl?: string;
  error?: string;
}

export const getSavedBackupDriveFolderInfo = (): {
  folderId: string;
  folderUrl: string;
  folderName: string;
} => {
  const folderId = localStorage.getItem(DRIVE_BACKUP_FOLDER_ID_KEY) || '';
  const folderUrl =
    localStorage.getItem(DRIVE_BACKUP_FOLDER_URL_KEY) ||
    (folderId ? `https://drive.google.com/drive/folders/${folderId}` : '');
  const folderName =
    localStorage.getItem(DRIVE_BACKUP_FOLDER_NAME_KEY) || DEFAULT_BACKUP_DRIVE_FOLDER_NAME;
  return { folderId, folderUrl, folderName };
};

export const saveBackupDriveFolderUrl = (
  urlOrId: string,
  explicitFolderId?: string,
  folderName?: string
): { folderId: string; folderUrl: string } => {
  const trimmed = urlOrId.trim();
  const extractedId = explicitFolderId || extractDriveFileOrFolderId(trimmed);
  const fullUrl = trimmed.startsWith('http')
    ? trimmed
    : extractedId
    ? `https://drive.google.com/drive/folders/${extractedId}`
    : '';

  if (extractedId) {
    localStorage.setItem(DRIVE_BACKUP_FOLDER_ID_KEY, extractedId);
    localStorage.setItem(DRIVE_BACKUP_FOLDER_URL_KEY, fullUrl);
    if (folderName) {
      localStorage.setItem(DRIVE_BACKUP_FOLDER_NAME_KEY, folderName);
    }
    pushCloudLinksToServer({
      backupFolderId: extractedId,
      backupFolderUrl: fullUrl,
    });
  } else {
    localStorage.removeItem(DRIVE_BACKUP_FOLDER_ID_KEY);
    localStorage.removeItem(DRIVE_BACKUP_FOLDER_URL_KEY);
    localStorage.removeItem(DRIVE_BACKUP_FOLDER_NAME_KEY);
  }

  return { folderId: extractedId, folderUrl: fullUrl };
};

export const getStoredDriveBackupHistory = (): DriveBackupHistoryItem[] => {
  try {
    const raw = localStorage.getItem(DRIVE_BACKUP_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const appendDriveBackupHistory = (item: DriveBackupHistoryItem): void => {
  try {
    const current = getStoredDriveBackupHistory();
    const updated = [item, ...current.filter((x) => x.fileId !== item.fileId)].slice(0, 20);
    localStorage.setItem(DRIVE_BACKUP_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // ignore storage quota errors
  }
};

export const verifyDriveFolderAccess = async (
  folderIdOrUrl: string
): Promise<DriveFolderCheckResult> => {
  const folderId = extractDriveFileOrFolderId(folderIdOrUrl);
  if (!folderId) {
    return { ok: false, folderId: '', error: 'Informe um ID ou URL válida da pasta do Google Drive.' };
  }

  const token = await getAccessToken();
  if (!token) {
    return {
      ok: false,
      folderId,
      error: 'Sessão Google Drive não autorizada. Conecte sua conta Google primeiro.',
    };
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        folderId
      )}?fields=id,name,mimeType,webViewLink,trashed&supportsAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!res.ok) {
      markDriveTokenExpiredOrForbidden(res.status);
      const errData = await res.json().catch(() => ({}));
      return {
        ok: false,
        folderId,
        error:
          errData?.error?.message ||
          `Não foi possível acessar a pasta (HTTP ${res.status}). Verifique se o ID existe e você possui acesso.`,
      };
    }

    const data = await res.json();
    if (data.trashed) {
      return {
        ok: false,
        folderId,
        error: 'Esta pasta está na Lixeira do Google Drive.',
      };
    }

    if (data.mimeType !== 'application/vnd.google-apps.folder') {
      return {
        ok: false,
        folderId,
        error: `O item encontrado ("${data.name || folderId}") não é uma pasta do Google Drive.`,
      };
    }

    const folderUrl = data.webViewLink || `https://drive.google.com/drive/folders/${data.id}`;
    saveBackupDriveFolderUrl(folderUrl, data.id, data.name);

    return {
      ok: true,
      folderId: data.id,
      folderName: data.name,
      folderUrl,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      folderId,
      error: err instanceof Error ? err.message : 'Erro de rede ao verificar pasta no Google Drive.',
    };
  }
};

export const createBackupDriveFolder = async (
  folderName: string = DEFAULT_BACKUP_DRIVE_FOLDER_NAME
): Promise<{ folderId: string; folderName: string; folderUrl: string }> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Autenticação Google Drive necessária. Conecte ou renove o token primeiro.');
  }

  const cleanName = folderName.trim() || DEFAULT_BACKUP_DRIVE_FOLDER_NAME;

  // Verifica se o app já criou anteriormente uma pasta com esse nome
  try {
    const q = encodeURIComponent(
      `name = '${cleanName.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    const searchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&pageSize=1&supportsAllDrives=true&includeItemsFromAllDrives=true`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (searchRes.ok) {
      const searchData = await searchRes.json();
      if (Array.isArray(searchData.files) && searchData.files.length > 0) {
        const existing = searchData.files[0];
        const url = existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`;
        saveBackupDriveFolderUrl(url, existing.id, existing.name);
        return {
          folderId: existing.id,
          folderName: existing.name || cleanName,
          folderUrl: url,
        };
      }
    }
  } catch {
    // continua para criação
  }

  const createRes = await fetch(
    'https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: cleanName,
        mimeType: 'application/vnd.google-apps.folder',
        description:
          'Pasta oficial de Backup de Segurança JSON - Lista Piloto Candelário 2027',
      }),
    }
  );

  if (!createRes.ok) {
    markDriveTokenExpiredOrForbidden(createRes.status);
    const errData = await createRes.json().catch(() => ({}));
    throw new Error(
      errData?.error?.message ||
        `Erro ao criar pasta de backup no Google Drive (${createRes.status}).`
    );
  }

  const created = await createRes.json();
  const folderUrl =
    created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`;
  saveBackupDriveFolderUrl(folderUrl, created.id, created.name || cleanName);

  return {
    folderId: created.id,
    folderName: created.name || cleanName,
    folderUrl,
  };
};

export const listJsonBackupsInDriveFolder = async (
  folderIdOrUrl: string
): Promise<DriveJsonBackupFile[]> => {
  const folderId = extractDriveFileOrFolderId(folderIdOrUrl);
  if (!folderId) return [];

  const token = await getAccessToken();
  if (!token) return [];

  const q = encodeURIComponent(
    `'${folderId}' in parents and (mimeType = 'application/json' or name contains '.json') and trashed = false`
  );
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=modifiedTime%20desc&pageSize=20&fields=files(id,name,webViewLink,createdTime,modifiedTime,md5Checksum,size)&supportsAllDrives=true&includeItemsFromAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    markDriveTokenExpiredOrForbidden(res.status);
    return [];
  }

  const data = await res.json();
  return (data.files || []).map(
    (f: {
      id: string;
      name: string;
      webViewLink?: string;
      createdTime?: string;
      modifiedTime?: string;
      md5Checksum?: string;
      size?: string;
    }) => ({
      id: f.id,
      name: f.name,
      webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
      createdTime: f.createdTime,
      modifiedTime: f.modifiedTime,
      md5Checksum: f.md5Checksum,
      sizeBytes: f.size ? Number(f.size) : undefined,
    })
  );
};

export const getLastDriveJsonSyncMeta = (): DriveJsonLastSyncMeta | null => {
  try {
    const raw = localStorage.getItem(DRIVE_JSON_LAST_SYNC_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as DriveJsonLastSyncMeta) : null;
  } catch {
    return null;
  }
};

export const saveLastDriveJsonSyncMeta = (meta: DriveJsonLastSyncMeta): void => {
  try {
    localStorage.setItem(DRIVE_JSON_LAST_SYNC_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
};

export const downloadDriveJsonFileById = async (fileId: string): Promise<any> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error('Sessão Google Drive não autorizada ou expirada.');
  }
  const cleanId = extractDriveFileOrFolderId(fileId);
  if (!cleanId) {
    throw new Error('ID de arquivo do Google Drive inválido.');
  }
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?alt=media&supportsAllDrives=true`,
    {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    }
  );
  if (!res.ok) {
    markDriveTokenExpiredOrForbidden(res.status);
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Falha ao baixar JSON do Google Drive (HTTP ${res.status})${errText ? `: ${errText.slice(0, 140)}` : ''}`
    );
  }
  return res.json();
};

export interface DriveJsonSyncCheckResult {
  status: 'updated' | 'unchanged' | 'no_token' | 'no_folder' | 'no_file' | 'error';
  file?: DriveJsonBackupFile;
  rawJson?: any;
  folderId?: string;
  error?: string;
}

export const checkAndFetchLatestDriveJsonFile = async (options?: {
  folderIdOrUrl?: string;
  forceRefresh?: boolean;
}): Promise<DriveJsonSyncCheckResult> => {
  const token = await getAccessToken();
  if (!token) {
    return { status: 'no_token' };
  }

  const savedFolder = getSavedBackupDriveFolderInfo();
  const folderId = extractDriveFileOrFolderId(options?.folderIdOrUrl || savedFolder.folderId);
  if (!folderId) {
    return { status: 'no_folder' };
  }

  try {
    const files = await listJsonBackupsInDriveFolder(folderId);
    if (!files || files.length === 0) {
      return { status: 'no_file', folderId };
    }

    // Prioriza arquivo oficial "lista_piloto_2027.json" se existir na pasta; senão usa o .json mais recente
    const preferred =
      files.find((f) => f.name.trim().toLowerCase() === 'lista_piloto_2027.json') ||
      files.find((f) => f.name.toLowerCase().includes('lista_piloto')) ||
      files[0];

    const lastMeta = getLastDriveJsonSyncMeta();
    const isSameVersion =
      Boolean(lastMeta) &&
      lastMeta!.fileId === preferred.id &&
      (Boolean(preferred.md5Checksum && lastMeta!.md5Checksum === preferred.md5Checksum) ||
        Boolean(preferred.modifiedTime && lastMeta!.modifiedTime === preferred.modifiedTime));

    if (isSameVersion && !options?.forceRefresh) {
      return { status: 'unchanged', file: preferred, folderId };
    }

    const rawJson = await downloadDriveJsonFileById(preferred.id);
    return {
      status: 'updated',
      file: preferred,
      rawJson,
      folderId,
    };
  } catch (err: any) {
    return {
      status: 'error',
      folderId,
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

export const uploadJsonBackupToGoogleDrive = async (params: {
  classes: ClassGroup[];
  targetFolderId?: string;
  targetFolderName?: string;
  exportedBy?: string;
  includeAuthorizedUsers?: boolean;
}): Promise<DriveBackupHistoryItem> => {
  const {
    classes,
    targetFolderId,
    targetFolderName,
    exportedBy = OFFICIAL_ADMIN_EMAIL,
    includeAuthorizedUsers = true,
  } = params;

  const token = await getAccessToken();
  if (!token) {
    throw new Error(
      'Sessão Google Drive não autorizada ou expirada. Clique em "Conectar / Renovar Token" antes de enviar o backup.'
    );
  }

  const cleanFolderId = extractDriveFileOrFolderId(
    targetFolderId || getSavedBackupDriveFolderInfo().folderId
  );

  if (!cleanFolderId) {
    throw new Error(
      'Nenhuma pasta do Google Drive selecionada. Informe a URL/ID de uma pasta ou crie uma pasta dedicada no Drive.'
    );
  }

  const backupPayload = buildSchoolJsonBackupPayload(
    classes,
    exportedBy,
    includeAuthorizedUsers
  );
  const jsonString = JSON.stringify(backupPayload, null, 2);
  const jsonBytes = new TextEncoder().encode(jsonString);

  const now = new Date();
  const pad = (v: number) => String(v).padStart(2, '0');
  const fileTimestamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const fileName = `backup_lista_piloto_2027_${fileTimestamp}.json`;

  let uploaded;
  try {
    uploaded = await uploadFileLosslessToDrive({
      accessToken: token,
      fileName,
      bytes: jsonBytes,
      mimeType: 'application/json;charset=utf-8',
      folderId: cleanFolderId,
      kind: 'metadata_backup',
      description: `Backup de Segurança Lossless · ${backupPayload.totalClasses} turmas · ${backupPayload.totalStudents} estudantes · Exportado por ${exportedBy}`,
      updatedByEmail: exportedBy,
    });
  } catch (err: any) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('403') || msg.includes('404')) {
      throw new Error(
        `Sem permissão de escrita na pasta selecionada (${msg}). Use o botão "Criar Pasta Oficial de Backup no Drive" para garantir gravação direta ou verifique se a pasta é editável por sua conta.`
      );
    }
    throw err;
  }

  void upsertDriveFileSyncManifest(uploaded.manifest).catch(() => {});
  void syncManifestWithDriveAppData(token, [uploaded.manifest], exportedBy).catch(() => {});

  saveBackupDriveFolderUrl(
    `https://drive.google.com/drive/folders/${cleanFolderId}`,
    cleanFolderId,
    targetFolderName
  );

  const historyItem: DriveBackupHistoryItem = {
    fileId: uploaded.fileId,
    fileName: uploaded.name || fileName,
    webViewLink: uploaded.webViewLink,
    folderId: cleanFolderId,
    folderName: targetFolderName || getSavedBackupDriveFolderInfo().folderName,
    createdAtISO: now.toISOString(),
    exportedBy,
    totalClasses: backupPayload.totalClasses,
    totalStudents: backupPayload.totalStudents,
    sizeBytes: uploaded.sizeBytes,
  };

  appendDriveBackupHistory(historyItem);

  addSecurityAuditLog({
    userEmail: exportedBy,
    userName: 'Equipe Administrativa',
    userRole: 'admin',
    eventType: 'JSON_DATA_EXPORT_GENERATED',
    actionTitle: 'Backup de Segurança JSON Verificado (SHA-256/MD5) Enviado ao Google Drive',
    details: `Arquivo "${historyItem.fileName}" (${backupPayload.totalClasses} turmas, ${backupPayload.totalStudents} estudantes, SHA-256 ${uploaded.sha256.slice(0, 12)}…) salvo na pasta Drive ${cleanFolderId}`,
    severity: 'info',
  });

  return historyItem;
};

export interface FullWorkspaceSyncResult {
  ok: boolean;
  updatedClasses: ClassGroup[];
  rowsRead: number;
  matchedPhotosCount: number;
  matchedPdfsCount?: number;
  authorizedUsers?: AuthorizedUser[] | null;
  sheetTitle: string;
  syncedAtMs: number;
  error?: string;
}

/**
 * Limpa todos os caches em memória e índices locais de descoberta de Google Sheets e Drive
 * para forçar leitura limpa diretamente da fonte base.
 */
export const resetGoogleSheetsAndDriveCaches = (): void => {
  cachedReadClassesResult = null;
  cachedReadUsersResult = null;
  cachedUsersSheetRows = null;
  cachedReadLogsResult = null;
  cachedSpreadsheetMetaById.clear();
  inFlightSpreadsheetMetaById.clear();
  inFlightReadClassesById.clear();
  lastDriveMediaSyncAtMs = 0;
  googleSheetsRateLimitCooldownUntilMs = 0;
  inMemoryDrivePhotosCache = null;
  invalidateRequestCache();

  if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') {
    const cacheKeys = [
      DISCOVERED_PHOTOS_STORAGE_KEY,
      DISCOVERED_PDFS_STORAGE_KEY,
      DRIVE_JSON_LAST_SYNC_META_KEY,
      DRIVE_BACKUP_HISTORY_KEY,
    ];
    cacheKeys.forEach((key) => {
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore storage errors
      }
    });
  }
};

/**
 * Varredura completa (periódica ou manual) da aba LISTA PILOTO 2027,
 * Emails_Permitidos_2027 e das pastas do Google Drive (Fotos Estudantes e Fichas Informativas)
 * na mesma planilha oficial.
 */
export const runFullGoogleWorkspaceSync = async (
  currentClasses: ClassGroup[],
  options?: { force?: boolean; awaitDriveMedia?: boolean; currentUsers?: AuthorizedUser[] }
): Promise<FullWorkspaceSyncResult> => {
  const spreadsheetId =
    getSavedSpreadsheetInfo().spreadsheetId || OFFICIAL_SPREADSHEET_ID;

  try {
    const sheetRes = await readClassesFromGoogleSheet(
      spreadsheetId,
      currentClasses,
      Boolean(options?.force),
      { awaitDriveMedia: Boolean(options?.awaitDriveMedia) }
    );

    let syncedUsers: AuthorizedUser[] | null = null;
    try {
      syncedUsers = await readAuthorizedUsersFromGoogleSheet(
        options?.currentUsers || getStoredAuthorizedUsers(),
        sheetRes.updatedClasses
      );
    } catch {
      syncedUsers = null;
    }

    return {
      ok: true,
      updatedClasses: sheetRes.updatedClasses,
      rowsRead: sheetRes.rowsRead,
      matchedPhotosCount: sheetRes.matchedPhotosCount || 0,
      matchedPdfsCount: sheetRes.matchedPdfsCount || 0,
      authorizedUsers: syncedUsers,
      sheetTitle: sheetRes.sheetTitle || OFFICIAL_SPREADSHEET_TITLE,
      syncedAtMs: Date.now(),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      updatedClasses: currentClasses,
      rowsRead: 0,
      matchedPhotosCount: 0,
      matchedPdfsCount: 0,
      authorizedUsers: null,
      sheetTitle: OFFICIAL_SPREADSHEET_TITLE,
      syncedAtMs: Date.now(),
      error: err instanceof Error ? err.message : String(err),
    };
  }
};

export interface SheetTabPreviewResult {
  spreadsheetId: string;
  tabTitle: string;
  headers: string[];
  rows: string[][];
  totalRowsFetched: number;
}

/**
 * Lê diretamente os dados brutos de qualquer aba da planilha Google Sheets oficial
 * para visualização nativa dentro do aplicativo.
 */
export const readSheetTabPreview = async (
  spreadsheetId: string,
  tabTitle: string,
  maxRows: number = 250
): Promise<SheetTabPreviewResult> => {
  const token = await getAccessToken();
  const hasApiKey = Boolean(getOptionalReadApiKeyParam());
  if (!token && !hasApiKey) {
    throw new Error(
      'Autorização Google necessária. Clique em "Autorizar Google" para visualizar as abas da planilha no aplicativo.'
    );
  }

  const cleanId =
    extractSpreadsheetId(spreadsheetId || '') ||
    getSavedSpreadsheetInfo().spreadsheetId ||
    OFFICIAL_SPREADSHEET_ID;
  const cleanTab = (tabTitle || OFFICIAL_PILOT_TAB).trim();
  const safeRowLimit = Math.max(10, Math.min(1000, Math.floor(maxRows || 250)));
  const escapedTab = cleanTab.replace(/'/g, "''");
  const range = `'${escapedTab}'!A1:AZ${safeRowLimit}`;

  const res = await fetchGoogleApiRead(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      cleanId
    )}/values/${encodeURIComponent(range)}?majorDimension=ROWS`,
    token
  );

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const rawMsg = String(errData?.error?.message || '');
    if (res.status === 401 || res.status === 403) {
      if (token) markDriveTokenExpiredOrForbidden(res.status);
      throw new Error(
        !token
          ? 'Autorização OAuth2 do Google necessária nesta sessão para abrir a planilha.'
          : rawMsg ||
            `Sem permissão para ler a aba "${cleanTab}" (HTTP ${res.status}). Re-autorize sua conta Google institucional.`
      );
    }
    throw new Error(
      rawMsg || `Erro ao carregar a aba "${cleanTab}" (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const rawValues: unknown[][] = Array.isArray(data?.values) ? data.values : [];
  if (rawValues.length === 0) {
    return {
      spreadsheetId: cleanId,
      tabTitle: cleanTab,
      headers: [],
      rows: [],
      totalRowsFetched: 0,
    };
  }

  const maxCols = rawValues.reduce((acc, row) => Math.max(acc, Array.isArray(row) ? row.length : 0), 0);
  const normalizeRow = (row: unknown[]): string[] => {
    const out: string[] = [];
    for (let i = 0; i < maxCols; i++) {
      const cell = Array.isArray(row) ? row[i] : '';
      out.push(cell == null ? '' : String(cell));
    }
    return out;
  };

  const headers = normalizeRow(rawValues[0] || []);
  const rows = rawValues.slice(1).map((r) => normalizeRow(r || []));

  return {
    spreadsheetId: cleanId,
    tabTitle: cleanTab,
    headers,
    rows,
    totalRowsFetched: rawValues.length,
  };
};

export interface DriveBrowserItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  sizeBytes?: number;
  modifiedTime?: string;
  webViewLink: string;
  thumbnailLink?: string;
}

/**
 * Lista pastas e arquivos do Google Drive diretamente na interface do aplicativo.
 */
export const listDriveFolderContents = async (
  folderId?: string,
  searchQuery?: string
): Promise<DriveBrowserItem[]> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error(
      'Autorização Google OAuth2 necessária nesta sessão para abrir e navegar nas pastas do Google Drive.'
    );
  }

  const cleanFolderId = folderId && folderId !== 'root'
    ? extractDriveFileOrFolderId(folderId)
    : '';
  const cleanSearch = (searchQuery || '').trim();

  let q = '';
  if (cleanSearch) {
    const escapedSearch = cleanSearch.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    q = cleanFolderId
      ? `'${cleanFolderId}' in parents and name contains '${escapedSearch}' and trashed = false`
      : `name contains '${escapedSearch}' and trashed = false`;
  } else {
    const parentTarget = cleanFolderId || 'root';
    q = `'${parentTarget}' in parents and trashed = false`;
  }

  const url =
    `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}` +
    `&orderBy=${encodeURIComponent('folder,name')}` +
    `&pageSize=100` +
    `&fields=${encodeURIComponent('files(id,name,mimeType,size,modifiedTime,webViewLink,thumbnailLink)')}` +
    `&supportsAllDrives=true&includeItemsFromAllDrives=true`;

  const res = await fetchGoogleApiRead(url, token);

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const rawMsg = String(errData?.error?.message || '');
    if (res.status === 401 || res.status === 403) {
      markDriveTokenExpiredOrForbidden(res.status);
      throw new Error(
        rawMsg ||
          `Sem permissão para listar o Google Drive (HTTP ${res.status}). Re-autorize o acesso Google Workspace.`
      );
    }
    throw new Error(
      rawMsg || `Falha ao listar arquivos do Google Drive (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const files: any[] = Array.isArray(data?.files) ? data.files : [];

  return files.map((f) => {
    const mime = String(f?.mimeType || 'application/octet-stream');
    const isFolder = mime === 'application/vnd.google-apps.folder';
    return {
      id: String(f?.id || ''),
      name: String(f?.name || 'Sem título'),
      mimeType: mime,
      isFolder,
      sizeBytes: f?.size ? Number(f.size) : undefined,
      modifiedTime: f?.modifiedTime ? String(f.modifiedTime) : undefined,
      webViewLink:
        f?.webViewLink ||
        (isFolder
          ? `https://drive.google.com/drive/folders/${f?.id}`
          : `https://drive.google.com/file/d/${f?.id}/view`),
      thumbnailLink: f?.thumbnailLink ? String(f.thumbnailLink) : undefined,
    };
  });
};

export interface DriveFilePreviewResult {
  fileId: string;
  mimeType: string;
  objectUrl: string;
  sizeBytes: number;
  textContent?: string;
  isGoogleWorkspaceDoc?: boolean;
}

/**
 * Baixa um arquivo autenticado do Google Drive e cria URL de visualização direta dentro do app.
 */
export const fetchDriveFilePreview = async (
  fileId: string,
  mimeType?: string
): Promise<DriveFilePreviewResult> => {
  const token = await getAccessToken();
  if (!token) {
    throw new Error(
      'Sessão Google não autorizada. Conecte sua conta Google para visualizar este arquivo no app.'
    );
  }

  const cleanId = extractDriveFileOrFolderId(fileId);
  if (!cleanId) {
    throw new Error('ID de arquivo do Google Drive inválido.');
  }

  const rawMime = (mimeType || '').toLowerCase();
  const isGoogleApps = rawMime.startsWith('application/vnd.google-apps.');

  let fetchUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    cleanId
  )}?alt=media&supportsAllDrives=true`;
  let forcedMimeType = '';

  if (isGoogleApps && rawMime !== 'application/vnd.google-apps.folder') {
    fetchUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      cleanId
    )}/export?mimeType=${encodeURIComponent('application/pdf')}`;
    forcedMimeType = 'application/pdf';
  }

  const res = await fetchGoogleApiRead(fetchUrl, token, 20_000);
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      markDriveTokenExpiredOrForbidden(res.status);
    }
    throw new Error(
      `Falha ao carregar arquivo do Drive (HTTP ${res.status})${
        errText ? `: ${errText.slice(0, 140)}` : ''
      }`
    );
  }

  const rawBlob = await res.blob();
  const effectiveMime = forcedMimeType || rawBlob.type || mimeType || 'application/octet-stream';
  const typedBlob =
    rawBlob.type === effectiveMime ? rawBlob : new Blob([rawBlob], { type: effectiveMime });
  const objectUrl = URL.createObjectURL(typedBlob);

  let textContent: string | undefined;
  const lowerEffective = effectiveMime.toLowerCase();
  const isTextLike =
    lowerEffective.includes('json') ||
    lowerEffective.startsWith('text/') ||
    lowerEffective.includes('csv') ||
    lowerEffective.includes('xml') ||
    lowerEffective.includes('html');

  if (isTextLike && typedBlob.size <= 1_500_000) {
    try {
      const decoded = await typedBlob.text();
      if (lowerEffective.includes('json')) {
        try {
          textContent = JSON.stringify(JSON.parse(decoded), null, 2);
        } catch {
          textContent = decoded;
        }
      } else {
        textContent = decoded;
      }
    } catch {
      textContent = undefined;
    }
  }

  return {
    fileId: cleanId,
    mimeType: effectiveMime,
    objectUrl,
    sizeBytes: typedBlob.size,
    textContent,
    isGoogleWorkspaceDoc: isGoogleApps,
  };
};
