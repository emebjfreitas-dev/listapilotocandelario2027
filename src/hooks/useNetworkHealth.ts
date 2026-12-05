import { useCallback } from 'react';
import { useOnlineStatus } from './useOnlineStatus';

export type NetworkQuality = 'good' | 'slow' | 'unstable' | 'offline';

export interface NetworkHealthState {
  isOnline: boolean;
  isSlow: boolean;
  isUnstable: boolean;
  latencyMs: number | null;
  averageLatencyMs: number | null;
  networkQuality: NetworkQuality;
  consecutiveSlowCount: number;
  lastCheckedAtMs: number | null;
  checkNow: () => Promise<void>;
}

/**
 * Monitora o estado de conectividade do navegador para arquitetura estática
 * (Firebase + Google Workspace) sem chamadas desnecessárias a endpoints /api/*.
 */
export function useNetworkHealth(): NetworkHealthState {
  const isOnline = useOnlineStatus();
  const checkNow = useCallback(async () => {
    // Conectividade monitorada reativamente pelo navegador (navigator.onLine)
  }, []);

  return {
    isOnline,
    isSlow: false,
    isUnstable: false,
    latencyMs: null,
    averageLatencyMs: null,
    networkQuality: isOnline ? 'good' : 'offline',
    consecutiveSlowCount: 0,
    lastCheckedAtMs: null,
    checkNow,
  };
}

