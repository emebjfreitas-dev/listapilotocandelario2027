import React, { useState, useEffect } from 'react';
import { useNetworkHealth } from '../hooks/useNetworkHealth';
import { SFSymbol } from './ui/SFSymbol';
import { ModalPortal } from './ui/ModalPortal';
import { subscribeToRealtimeConnectionStatus } from '../services/realtimeClient';
import { isBackendApiAvailable } from '../services/apiEnvironment';

export const OfflineIndicator: React.FC = () => {
  const { isOnline, isSlow, isUnstable, averageLatencyMs } = useNetworkHealth();
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [dismissedSlow, setDismissedSlow] = useState(false);
  const hasBackend = isBackendApiAvailable();

  useEffect(() => {
    if (!hasBackend) return;
    const unsubRealtime = subscribeToRealtimeConnectionStatus((status) => {
      setRealtimeConnected(status.connected);
    });
    return () => {
      unsubRealtime();
    };
  }, [hasBackend]);

  useEffect(() => {
    if (!isSlow && !isUnstable) {
      setDismissedSlow(false);
    }
  }, [isSlow, isUnstable]);

  const showSlowWarning =
    hasBackend && isOnline && (isSlow || isUnstable) && !realtimeConnected && !dismissedSlow;

  if (isOnline && !showSlowWarning) return null;

  if (!isOnline) {
    return (
      <ModalPortal>
        <div
          role="status"
          aria-live="polite"
          data-status="offline"
          className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] left-3 sm:left-4 lg:left-72 z-[var(--z-status)] flex items-center gap-2.5 rounded-2xl bg-[var(--status-absent-solid)] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg animate-gentle-fade max-w-[calc(100vw-1.5rem)]"
        >
          <SFSymbol name="wifi_off" size={17} className="shrink-0 text-white" />
          <span className="text-white">Modo Offline · Alterações salvas localmente</span>
        </div>
      </ModalPortal>
    );
  }

  return (
    <ModalPortal>
      <div
        role="status"
        aria-live="polite"
        data-status="warning"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] lg:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] left-3 sm:left-4 lg:left-72 z-[var(--z-status)] flex items-center gap-2 rounded-2xl bg-[var(--status-justified-solid)] px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg animate-gentle-fade max-w-[calc(100vw-1.5rem)]"
      >
        <SFSymbol name="signal_cellular_alt_1_bar" size={17} className="shrink-0 text-white" />
        <span className="text-white tabular-nums">
          Conexão Lenta {averageLatencyMs ? `(~${averageLatencyMs}ms)` : ''} · Sincronização automática ativa
        </span>
        <button
          type="button"
          onClick={() => setDismissedSlow(true)}
          aria-label="Dispensar aviso de conexão lenta"
          className="ml-1 rounded-lg p-1 text-white/90 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
        >
          <SFSymbol name="close" size={15} />
        </button>
      </div>
    </ModalPortal>
  );
};
