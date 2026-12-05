import React, { useState, useEffect } from 'react';
import { subscribeToSyncStatus, SyncStatusSnapshot } from '../services/firebaseSync';
import { SFSymbol } from './ui/SFSymbol';

interface SyncElapsedTimeBadgeProps {
  className?: string;
  syncSnapshot?: SyncStatusSnapshot;
  variant?: 'text' | 'subtle';
}

export const SyncElapsedTimeBadge: React.FC<SyncElapsedTimeBadgeProps> = ({
  className = '',
  syncSnapshot: propSnapshot,
  variant = 'text',
}) => {
  const [snapshot, setSnapshot] = useState<SyncStatusSnapshot>(
    propSnapshot || {
      status: 'synced',
      pendingCount: 0,
      lastSyncedAtISO: null,
      lastError: null,
      queue: [],
    }
  );

  useEffect(() => {
    if (propSnapshot) {
      setSnapshot(propSnapshot);
      return;
    }
    const unsub = subscribeToSyncStatus((snap) => {
      setSnapshot(snap);
    });
    return () => unsub();
  }, [propSnapshot]);

  const [elapsedText, setElapsedText] = useState<string>('Aguardando sincronização');

  useEffect(() => {
    const updateElapsed = () => {
      const iso = snapshot.lastSyncedAtISO;
      if (!iso) {
        setElapsedText('Nunca sincronizado');
        return;
      }
      const diffMs = Date.now() - new Date(iso).getTime();
      if (diffMs < 6000) {
        setElapsedText('Sincronizado agora');
        return;
      }
      const secs = Math.floor(diffMs / 1000);
      if (secs < 60) {
        setElapsedText(`Sincronizado há ${secs}s`);
        return;
      }
      const mins = Math.floor(secs / 60);
      if (mins < 60) {
        setElapsedText(`Sincronizado há ${mins}m`);
        return;
      }
      const hours = Math.floor(mins / 60);
      if (hours < 24) {
        setElapsedText(`Sincronizado há ${hours}h`);
        return;
      }
      const days = Math.floor(hours / 24);
      setElapsedText(`Sincronizado há ${days}d`);
    };

    updateElapsed();
    const interval = setInterval(updateElapsed, 10000);
    return () => clearInterval(interval);
  }, [snapshot.lastSyncedAtISO]);

  const statusSymbol =
    snapshot.status === 'error'
      ? 'error'
      : snapshot.pendingCount > 0
      ? 'cloud_upload'
      : 'cloud_done';

  const statusTextColor =
    snapshot.status === 'error'
      ? 'text-[var(--status-absent-fg)]'
      : snapshot.pendingCount > 0
      ? 'text-[var(--status-justified-fg)]'
      : 'text-[var(--status-present-fg)]';

  const displayLabel =
    snapshot.status === 'error'
      ? snapshot.lastError?.toLowerCase().includes('autoriz') ||
        snapshot.lastError?.toLowerCase().includes('token') ||
        snapshot.lastError?.includes('(401)') ||
        snapshot.lastError?.includes('(403)')
        ? 'Autorizar Google para sincronizar'
        : 'Falha ao sincronizar'
      : snapshot.pendingCount > 0
      ? `${snapshot.pendingCount} pendente(s)`
      : elapsedText;

  if (variant === 'subtle') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-primary)] bg-[var(--surface-base)] shadow-[var(--shadow-card)] tabular-nums ${className}`}
        title={
          snapshot.lastError
            ? `Motivo: ${snapshot.lastError}`
            : snapshot.lastSyncedAtISO
            ? `Última sincronização: ${new Date(snapshot.lastSyncedAtISO).toLocaleString('pt-BR')}`
            : 'Nenhuma sincronização recente'
        }
      >
        <SFSymbol name={statusSymbol} size={15} weight={500} className={statusTextColor} />
        <span className="truncate">{displayLabel}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs sm:text-sm text-[var(--text-muted)] tabular-nums font-medium ${className}`}
      title={
        snapshot.lastError
          ? `Motivo: ${snapshot.lastError}`
          : snapshot.lastSyncedAtISO
          ? `Última sincronização: ${new Date(snapshot.lastSyncedAtISO).toLocaleString('pt-BR')}`
          : 'Nenhuma sincronização recente'
      }
    >
      <SFSymbol name={statusSymbol} size={15} weight={500} className={statusTextColor} />
      <span>{displayLabel}</span>
    </span>
  );
};
