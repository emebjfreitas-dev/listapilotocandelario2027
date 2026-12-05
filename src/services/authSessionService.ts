import { getAuth } from 'firebase/auth';
import { AuthorizedUser } from '../types';
import { CLEAN_DB_RESET_EPOCH_ID } from './firebaseSync';
import { getRealtimeClientId } from './realtimeClient';

export const getActiveUserAuthHeaders = (): Record<string, string> => {
  const clientId = getRealtimeClientId();
  try {
    const raw = sessionStorage.getItem('emeb_candelario_tab_session_2027_v2');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.email) {
        const email = String(parsed.email).trim().toLowerCase();
        const role = String(
          parsed.role || (email.startsWith('emebjfreitas@') ? 'admin' : 'usuario')
        )
          .trim()
          .toLowerCase();
        return {
          'x-user-email': email,
          'x-user-role': role,
          'x-user-name': encodeURIComponent(String(parsed.name || '')),
          'x-clean-epoch': CLEAN_DB_RESET_EPOCH_ID,
          'x-realtime-client-id': clientId,
          'X-Requested-With': 'XMLHttpRequest',
        };
      }
    }
  } catch {
    // fallback
  }
  return {
    'x-clean-epoch': CLEAN_DB_RESET_EPOCH_ID,
    'x-realtime-client-id': clientId,
    'X-Requested-With': 'XMLHttpRequest',
  };
};

export const getActiveUserAuthHeadersAsync = async (
  forceRefresh = false
): Promise<Record<string, string>> => {
  const base = getActiveUserAuthHeaders();
  try {
    const currentUser = getAuth().currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken(forceRefresh);
      if (idToken) {
        return {
          ...base,
          Authorization: `Bearer ${idToken}`,
        };
      }
    }
  } catch {
    // fallback to signed HttpOnly session cookie
  }
  return base;
};

export interface SessionEstablishResult {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
}

export const establishServerAuthSessionCookie = async (
  explicitIdToken?: string
): Promise<boolean> => {
  const res = await establishServerAuthSessionCookieDetailed(explicitIdToken);
  return res.ok;
};

export const establishServerAuthSessionCookieDetailed = async (
  _explicitIdToken?: string
): Promise<SessionEstablishResult> => {
  return { ok: true, status: 200 };
};

export const clearServerAuthSessionCookie = async (): Promise<void> => {
  return;
};

export const formatDurationHuman = (seconds?: number): string => {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s === 0) return '0s';
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
};

export const getLocalTodayDateISO = (referenceDate: Date = new Date()): string => {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const isUserAccessExpired = (
  user: Pick<AuthorizedUser, 'accessExpiresAt'>,
  referenceDate: Date = new Date()
): boolean => {
  const raw = typeof user.accessExpiresAt === 'string' ? user.accessExpiresAt.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  return getLocalTodayDateISO(referenceDate) > raw;
};

export const isUserAccessEffectivelyActive = (
  user: Pick<AuthorizedUser, 'active' | 'accessExpiresAt'>,
  referenceDate: Date = new Date()
): boolean => Boolean(user.active) && !isUserAccessExpired(user, referenceDate);

export const formatAccessExpirationDateBR = (dateISO?: string): string => {
  if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO.trim())) return '';
  const [y, m, d] = dateISO.trim().split('-');
  return `${d}/${m}/${y}`;
};
