import { initializeApp, getApps, getApp } from 'firebase/app';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  ClassGroup,
  PendingSyncOperation,
  SyncStateStatus,
  DriveSyncFileManifest,
} from '../types';

/**
 * MODO GOOGLE SHEETS EXCLUSIVO (Zero Firestore / Zero SQLite):
 * Este módulo mantém apenas a inicialização do Firebase App (para Firebase Auth institucional),
 * o controle local da fila offline e utilitários de timestamp/epoch para controle de concorrência.
 * Nenhuma importação ou chamada ao Cloud Firestore existe neste projeto.
 */
export const FIRESTORE_DISABLED_SQL_MODE = true;
export const CLEAN_DB_RESET_EPOCH_ID = 'sheets_only_2027_v1';
export const DB_CLEAN_EPOCH_STORAGE_KEY = 'emeb_candelario_db_clean_epoch_v1';
export const DB_EPOCH_META_STORAGE_KEY = 'emeb_candelario_db_epoch_meta_v1';
export const CLASSES_UPDATED_AT_STORAGE_KEY = 'emeb_candelario_classes_updated_at_ms_2027';
export const CONFIG_UPDATED_AT_STORAGE_KEY = 'emeb_candelario_config_updated_at_ms_2027';

const DRIVE_MANIFESTS_STORAGE_KEY = 'emeb_candelario_drive_manifests_2027_v1';
const OFFLINE_QUEUE_STORAGE_KEY = 'emeb_candelario_offline_sync_queue_2027_v1';

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const firebaseApp = app;

export const getLocalConfigUpdatedAtMs = (): number => {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = localStorage.getItem(CONFIG_UPDATED_AT_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
};

export const setLocalConfigUpdatedAtMs = (tsMs: number): void => {
  try {
    if (typeof localStorage === 'undefined' || !Number.isFinite(tsMs) || tsMs <= 0) return;
    const current = getLocalConfigUpdatedAtMs();
    if (tsMs > current) {
      localStorage.setItem(CONFIG_UPDATED_AT_STORAGE_KEY, String(tsMs));
    }
  } catch {
    // ignore storage quota errors
  }
};

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export const isFirestoreQuotaExceededError = (_error: unknown): boolean => false;
export const isFirestoreDatabaseMissingError = (_error: unknown): boolean => false;
export const isFirestoreInternalAssertionError = (_error: unknown): boolean => false;
export const isFirestoreQuotaExceeded = (): boolean => false;
export const markFirestoreQuotaExceeded = (_error?: unknown): void => {};
export const resetFirestoreQuotaExceeded = async (): Promise<void> => {};

export interface LocalEpochMetadata {
  epochId: string;
  epochVersion: number;
  epochUpdatedAtMs: number;
  classesUpdatedAtMs: number;
}

export type FirestoreEpochResolution =
  | 'checking'
  | 'aligned'
  | 'local_newer_preserved'
  | 'remote_newer_accepted'
  | 'remote_epoch_initialized'
  | 'offline_local_preserved';

export interface FirestoreIntegrityReport {
  status: FirestoreEpochResolution;
  connected: boolean;
  checkedAtISO: string | null;
  localEpochId: string;
  remoteEpochId: string | null;
  localEpochVersion: number;
  remoteEpochVersion: number;
  localEpochUpdatedAtMs: number;
  remoteEpochUpdatedAtMs: number;
  localClassesUpdatedAtMs: number;
  remoteClassesUpdatedAtMs: number;
  pendingLocalOperations: number;
  preventedRemoteOverwrite: boolean;
  protectedLocalWatermarkMs: number;
  reason: string;
}

export const parseEpochRevisionNumber = (epochId?: string | null): number => {
  if (!epochId || typeof epochId !== 'string') return 0;
  const match = epochId.match(/(\d{4})_(\d{2})_(\d{2})_v(\d+)/i);
  if (match) {
    const ymd = Number(`${match[1]}${match[2]}${match[3]}`);
    const rev = Number(match[4]);
    if (Number.isFinite(ymd) && Number.isFinite(rev)) {
      return ymd * 100 + Math.min(99, Math.max(0, rev));
    }
  }
  const trailingVersion = epochId.match(/v(\d+)$/i);
  return trailingVersion ? Number(trailingVersion[1]) || 0 : 0;
};

const readStoredClassesUpdatedAtMsDirect = (): number => {
  try {
    if (typeof localStorage === 'undefined') return 0;
    return parseInt(localStorage.getItem(CLASSES_UPDATED_AT_STORAGE_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
};

export const getLocalEpochMetadata = (fallbackClassesUpdatedAtMs?: number): LocalEpochMetadata => {
  const defaultVersion = Math.max(1, parseEpochRevisionNumber(CLEAN_DB_RESET_EPOCH_ID));
  const directClassesTs = Math.max(
    fallbackClassesUpdatedAtMs || 0,
    readStoredClassesUpdatedAtMsDirect()
  );
  try {
    if (typeof localStorage !== 'undefined') {
      const storedEpochId =
        localStorage.getItem(DB_CLEAN_EPOCH_STORAGE_KEY) || CLEAN_DB_RESET_EPOCH_ID;
      const rawMeta = localStorage.getItem(DB_EPOCH_META_STORAGE_KEY);
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as Partial<LocalEpochMetadata>;
        const epochId =
          typeof parsed.epochId === 'string' && parsed.epochId.trim()
            ? parsed.epochId
            : storedEpochId;
        const parsedRevision = parseEpochRevisionNumber(epochId);
        return {
          epochId,
          epochVersion: Math.max(
            typeof parsed.epochVersion === 'number' ? parsed.epochVersion : 0,
            parsedRevision,
            defaultVersion
          ),
          epochUpdatedAtMs:
            typeof parsed.epochUpdatedAtMs === 'number' ? parsed.epochUpdatedAtMs : directClassesTs,
          classesUpdatedAtMs: Math.max(
            typeof parsed.classesUpdatedAtMs === 'number' ? parsed.classesUpdatedAtMs : 0,
            directClassesTs
          ),
        };
      }
      return {
        epochId: storedEpochId,
        epochVersion: Math.max(parseEpochRevisionNumber(storedEpochId), defaultVersion),
        epochUpdatedAtMs: directClassesTs,
        classesUpdatedAtMs: directClassesTs,
      };
    }
  } catch {
    // fallback below
  }
  return {
    epochId: CLEAN_DB_RESET_EPOCH_ID,
    epochVersion: defaultVersion,
    epochUpdatedAtMs: directClassesTs,
    classesUpdatedAtMs: directClassesTs,
  };
};

export const updateLocalEpochMetadata = (
  patch: Partial<LocalEpochMetadata>
): LocalEpochMetadata => {
  const current = getLocalEpochMetadata();
  const nextEpochId = patch.epochId || current.epochId || CLEAN_DB_RESET_EPOCH_ID;
  const next: LocalEpochMetadata = {
    epochId: nextEpochId,
    epochVersion: Math.max(
      patch.epochVersion ?? current.epochVersion,
      parseEpochRevisionNumber(nextEpochId)
    ),
    epochUpdatedAtMs: Math.max(
      patch.epochUpdatedAtMs ?? 0,
      patch.epochUpdatedAtMs === 0 ? 0 : current.epochUpdatedAtMs
    ),
    classesUpdatedAtMs: Math.max(
      patch.classesUpdatedAtMs ?? 0,
      patch.classesUpdatedAtMs === 0 ? 0 : current.classesUpdatedAtMs,
      readStoredClassesUpdatedAtMsDirect()
    ),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DB_CLEAN_EPOCH_STORAGE_KEY, next.epochId);
      localStorage.setItem(DB_EPOCH_META_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  return next;
};

export const touchLocalEpochState = (
  classesUpdatedAtMs: number = Date.now(),
  epochId: string = CLEAN_DB_RESET_EPOCH_ID
): LocalEpochMetadata => {
  return updateLocalEpochMetadata({
    epochId,
    epochVersion: Math.max(1, parseEpochRevisionNumber(epochId)),
    epochUpdatedAtMs: classesUpdatedAtMs,
    classesUpdatedAtMs,
  });
};

type IntegrityListener = (report: FirestoreIntegrityReport) => void;
const integrityListeners = new Set<IntegrityListener>();

const initialLocalMeta = getLocalEpochMetadata();
let currentIntegrityReport: FirestoreIntegrityReport = {
  status: 'aligned',
  connected: true,
  checkedAtISO: new Date().toISOString(),
  localEpochId: initialLocalMeta.epochId,
  remoteEpochId: initialLocalMeta.epochId,
  localEpochVersion: initialLocalMeta.epochVersion,
  remoteEpochVersion: initialLocalMeta.epochVersion,
  localEpochUpdatedAtMs: initialLocalMeta.epochUpdatedAtMs,
  remoteEpochUpdatedAtMs: initialLocalMeta.epochUpdatedAtMs,
  localClassesUpdatedAtMs: initialLocalMeta.classesUpdatedAtMs,
  remoteClassesUpdatedAtMs: initialLocalMeta.classesUpdatedAtMs,
  pendingLocalOperations: 0,
  preventedRemoteOverwrite: false,
  protectedLocalWatermarkMs: initialLocalMeta.classesUpdatedAtMs,
  reason: 'Modo Google Sheets exclusivo ativo (sem banco de dados Firestore/SQLite).',
};

const notifyIntegrityListeners = (): void => {
  const snapshot = { ...currentIntegrityReport };
  integrityListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // ignore
    }
  });
};

const setIntegrityReport = (next: FirestoreIntegrityReport): FirestoreIntegrityReport => {
  currentIntegrityReport = next;
  notifyIntegrityListeners();
  return { ...currentIntegrityReport };
};

export const getFirestoreIntegrityReport = (): FirestoreIntegrityReport => ({
  ...currentIntegrityReport,
});

export const subscribeToFirestoreIntegrity = (listener: IntegrityListener): (() => void) => {
  integrityListeners.add(listener);
  listener(getFirestoreIntegrityReport());
  return () => {
    integrityListeners.delete(listener);
  };
};

export const beginBootIntegrityCheck = (localClassesUpdatedAtMs?: number): void => {
  const localMeta = getLocalEpochMetadata(localClassesUpdatedAtMs);
  const queue = loadOfflineSyncQueue();
  setIntegrityReport({
    ...currentIntegrityReport,
    status: 'aligned',
    connected: true,
    checkedAtISO: new Date().toISOString(),
    localEpochId: localMeta.epochId,
    remoteEpochId: localMeta.epochId,
    localEpochVersion: localMeta.epochVersion,
    remoteEpochVersion: localMeta.epochVersion,
    localEpochUpdatedAtMs: localMeta.epochUpdatedAtMs,
    remoteEpochUpdatedAtMs: localMeta.epochUpdatedAtMs,
    localClassesUpdatedAtMs: localMeta.classesUpdatedAtMs,
    remoteClassesUpdatedAtMs: localMeta.classesUpdatedAtMs,
    pendingLocalOperations: queue.length,
    preventedRemoteOverwrite: false,
    protectedLocalWatermarkMs: Math.max(localMeta.classesUpdatedAtMs, localMeta.epochUpdatedAtMs),
    reason: 'Sincronização direta via Planilha Google (LISTA PILOTO 2027).',
  });
};

export const shouldAllowRemoteClassesOverwrite = (_params: {
  remoteUpdatedAtMs?: number;
  remoteEpochId?: string | null;
  remoteEpochVersion?: number;
  fromCache?: boolean;
}): boolean => {
  return true;
};

export const markCloudAlignedWithLocalEpoch = (syncedAtMs: number): void => {
  const localMeta = touchLocalEpochState(syncedAtMs, CLEAN_DB_RESET_EPOCH_ID);
  setIntegrityReport({
    ...currentIntegrityReport,
    status: 'aligned',
    connected: true,
    checkedAtISO: new Date().toISOString(),
    localEpochId: localMeta.epochId,
    remoteEpochId: localMeta.epochId,
    localEpochVersion: localMeta.epochVersion,
    remoteEpochVersion: localMeta.epochVersion,
    localEpochUpdatedAtMs: syncedAtMs,
    remoteEpochUpdatedAtMs: syncedAtMs,
    localClassesUpdatedAtMs: syncedAtMs,
    remoteClassesUpdatedAtMs: syncedAtMs,
    pendingLocalOperations: loadOfflineSyncQueue().length,
    preventedRemoteOverwrite: false,
    protectedLocalWatermarkMs: syncedAtMs,
    reason: 'Dados reconciliados com a Planilha Oficial Google Sheets.',
  });
};

export async function monitorFirestoreIntegrityOnBoot(options?: {
  baseClasses?: ClassGroup[];
  localClassesUpdatedAtMs?: number;
  hasLocalStudents?: boolean;
}): Promise<FirestoreIntegrityReport> {
  const localMeta = getLocalEpochMetadata(options?.localClassesUpdatedAtMs);
  const pendingQueue = loadOfflineSyncQueue();
  const localWatermark = Math.max(
    localMeta.classesUpdatedAtMs,
    localMeta.epochUpdatedAtMs,
    options?.localClassesUpdatedAtMs || 0
  );
  return setIntegrityReport({
    status: 'aligned',
    connected: true,
    checkedAtISO: new Date().toISOString(),
    localEpochId: localMeta.epochId,
    remoteEpochId: localMeta.epochId,
    localEpochVersion: localMeta.epochVersion,
    remoteEpochVersion: localMeta.epochVersion,
    localEpochUpdatedAtMs: localMeta.epochUpdatedAtMs,
    remoteEpochUpdatedAtMs: localMeta.epochUpdatedAtMs,
    localClassesUpdatedAtMs: localMeta.classesUpdatedAtMs,
    remoteClassesUpdatedAtMs: localMeta.classesUpdatedAtMs,
    pendingLocalOperations: pendingQueue.length,
    preventedRemoteOverwrite: false,
    protectedLocalWatermarkMs: localWatermark,
    reason: 'Fonte única ativa: Planilha Google LISTA PILOTO 2027 (sem banco de dados).',
  });
}

export async function validateFirestoreConnectionOnBoot(): Promise<void> {
  await monitorFirestoreIntegrityOnBoot();
}

export interface SyncStatusSnapshot {
  status: SyncStateStatus;
  pendingCount: number;
  lastSyncedAtISO: string | null;
  lastError: string | null;
  queue: PendingSyncOperation[];
  isQuotaExceeded?: boolean;
}

type SyncListener = (snapshot: SyncStatusSnapshot) => void;
const syncListeners = new Set<SyncListener>();

let currentSyncStatus: SyncStateStatus = 'synced';
let lastSyncedAtISO: string | null = null;
let lastSyncError: string | null = null;
let offlineFlushHandler: (() => Promise<boolean>) | null = null;

export const loadOfflineSyncQueue = (): PendingSyncOperation[] => {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveOfflineSyncQueue = (queue: PendingSyncOperation[]): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      if (queue.length === 0) {
        localStorage.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
      } else {
        localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(queue.slice(0, 50)));
      }
    }
  } catch {
    // ignore storage quota errors
  }
  notifySyncListeners();
};

export const getSyncStatusSnapshot = (): SyncStatusSnapshot => {
  const queue = loadOfflineSyncQueue();
  const effectiveStatus: SyncStateStatus =
    currentSyncStatus === 'syncing'
      ? 'syncing'
      : queue.length > 0
      ? lastSyncError
        ? 'error'
        : 'pending'
      : currentSyncStatus;
  return {
    status: effectiveStatus,
    pendingCount: queue.length,
    lastSyncedAtISO,
    lastError: lastSyncError,
    queue,
    isQuotaExceeded: false,
  };
};

let isNotifyScheduled = false;
const notifySyncListeners = (): void => {
  if (isNotifyScheduled) return;
  isNotifyScheduled = true;
  queueMicrotask(() => {
    isNotifyScheduled = false;
    const snap = getSyncStatusSnapshot();
    syncListeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // ignore listener errors
      }
    });
  });
};

export const subscribeToSyncStatus = (listener: SyncListener): (() => void) => {
  syncListeners.add(listener);
  listener(getSyncStatusSnapshot());
  return () => {
    syncListeners.delete(listener);
  };
};

export const enqueuePendingSyncOperation = (
  type: PendingSyncOperation['type'],
  payloadSummary: string,
  errorMsg?: string
): void => {
  const queue = loadOfflineSyncQueue();
  const existingIdx = queue.findIndex((item) => item.type === type);
  const op: PendingSyncOperation = {
    opId:
      existingIdx >= 0
        ? queue[existingIdx].opId
        : `op-${type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    type,
    createdAtMs: Date.now(),
    attempts: existingIdx >= 0 ? queue[existingIdx].attempts + 1 : 1,
    lastError: errorMsg,
    payloadSummary,
  };

  if (existingIdx >= 0) {
    queue[existingIdx] = op;
  } else {
    queue.push(op);
  }

  lastSyncError = errorMsg || null;
  currentSyncStatus = errorMsg ? 'error' : 'pending';
  saveOfflineSyncQueue(queue);
};

export const markSyncOperationSuccess = (type: PendingSyncOperation['type']): void => {
  const queue = loadOfflineSyncQueue().filter((item) => item.type !== type);
  lastSyncedAtISO = new Date().toISOString();
  if (queue.length === 0) {
    lastSyncError = null;
    currentSyncStatus = 'synced';
  } else {
    currentSyncStatus = 'pending';
  }
  saveOfflineSyncQueue(queue);
};

export const setSyncingActiveState = (): void => {
  currentSyncStatus = 'syncing';
  notifySyncListeners();
};

export const registerOfflineFlushHandler = (handler: () => Promise<boolean>): void => {
  offlineFlushHandler = handler;
};

export const flushOfflineSyncQueueIfPossible = async (): Promise<boolean> => {
  if (!offlineFlushHandler) return true;
  try {
    return await offlineFlushHandler();
  } catch {
    return false;
  }
};

export const clearOfflineSyncQueue = (): void => {
  lastSyncError = null;
  currentSyncStatus = 'synced';
  saveOfflineSyncQueue([]);
};

export const resetLocalEpochAndTimestamps = (): void => {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(CLASSES_UPDATED_AT_STORAGE_KEY);
      localStorage.removeItem(CONFIG_UPDATED_AT_STORAGE_KEY);
      localStorage.removeItem(DB_EPOCH_META_STORAGE_KEY);
      localStorage.removeItem(DRIVE_MANIFESTS_STORAGE_KEY);
      localStorage.setItem(DB_CLEAN_EPOCH_STORAGE_KEY, CLEAN_DB_RESET_EPOCH_ID);
    }
  } catch {
    // ignore storage errors
  }

  const defaultVersion = Math.max(1, parseEpochRevisionNumber(CLEAN_DB_RESET_EPOCH_ID));
  setIntegrityReport({
    status: 'aligned',
    connected: true,
    checkedAtISO: new Date().toISOString(),
    localEpochId: CLEAN_DB_RESET_EPOCH_ID,
    remoteEpochId: CLEAN_DB_RESET_EPOCH_ID,
    localEpochVersion: defaultVersion,
    remoteEpochVersion: defaultVersion,
    localEpochUpdatedAtMs: 0,
    remoteEpochUpdatedAtMs: 0,
    localClassesUpdatedAtMs: 0,
    remoteClassesUpdatedAtMs: 0,
    pendingLocalOperations: 0,
    preventedRemoteOverwrite: false,
    protectedLocalWatermarkMs: 0,
    reason: 'Base local limpa — aguardando sincronização do zero com Google Sheets e Drive.',
  });
};

export const stripUndefinedDeep = <T>(value: T): T => {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      const cleaned: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (v !== undefined) {
          cleaned[k] = stripUndefinedDeep(v);
        }
      }
      return cleaned as T;
    }
  }
  return value;
};

export const upsertDriveFileSyncManifest = async (
  manifest: DriveSyncFileManifest
): Promise<boolean> => {
  try {
    if (typeof localStorage !== 'undefined' && manifest?.id) {
      const raw = localStorage.getItem(DRIVE_MANIFESTS_STORAGE_KEY);
      const map: Record<string, DriveSyncFileManifest> = raw ? JSON.parse(raw) : {};
      map[manifest.id] = manifest;
      localStorage.setItem(DRIVE_MANIFESTS_STORAGE_KEY, JSON.stringify(map));
    }
    return true;
  } catch {
    return false;
  }
};
