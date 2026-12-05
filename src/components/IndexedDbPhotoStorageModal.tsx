import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ClassGroup } from '../types';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import {
  clearSpecificClassPhotoCacheFromIndexedDb,
  clearStudentPhotoIndexedDbCache,
  inspectDetailedPhotoCacheUsage,
  PhotoCacheBatchVerificationProgress,
  PhotoCacheBatchVerificationResult,
  PhotoCacheDetailedUsageReport,
  pruneLegacyClassPhotoCacheFromIndexedDb,
  verifyAndCleanPhotoIndexedDbCache,
} from '../services/photoIndexedDbCache';
import { addSecurityAuditLog } from '../services/db';
import { ModalPortal } from './ui/ModalPortal';

interface IndexedDbPhotoStorageModalProps {
  isOpen: boolean;
  onClose: () => void;
  classes: ClassGroup[];
  currentUserEmail?: string;
  onCacheUpdated?: (message: string) => void;
}

type ClassCacheFilter = 'all' | 'with_cache' | 'without_cache';

const formatStorageBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const normalizeSearch = (val?: string): string =>
  (val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const IndexedDbPhotoStorageModal: React.FC<IndexedDbPhotoStorageModalProps> = ({
  isOpen,
  onClose,
  classes,
  currentUserEmail = '',
  onCacheUpdated,
}) => {
  const [report, setReport] = useState<PhotoCacheDetailedUsageReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isPruningLegacy, setIsPruningLegacy] = useState(false);
  const [clearingClassId, setClearingClassId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmPruneLegacy, setConfirmPruneLegacy] = useState(false);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [isVerifyingBatch, setIsVerifyingBatch] = useState(false);
  const [verificationProgress, setVerificationProgress] =
    useState<PhotoCacheBatchVerificationProgress | null>(null);
  const [lastVerificationResult, setLastVerificationResult] =
    useState<PhotoCacheBatchVerificationResult | null>(null);
  const verifyAbortRef = useRef<AbortController | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterMode, setFilterMode] = useState<ClassCacheFilter>('all');
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  useModalScrollLock(isOpen);

  const loadStorageReport = useCallback(async () => {
    setIsLoading(true);
    try {
      const next = await inspectDetailedPhotoCacheUsage(classes);
      setReport(next);
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Não foi possível inspecionar o armazenamento IndexedDB neste navegador.',
      });
    } finally {
      setIsLoading(false);
    }
  }, [classes]);

  useEffect(() => {
    if (!isOpen) {
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = null;
      return;
    }
    setConfirmClearAll(false);
    setConfirmPruneLegacy(false);
    setStatusBanner(null);
    setVerificationProgress(null);
    setLastVerificationResult(null);
    void loadStorageReport();
    return () => {
      verifyAbortRef.current?.abort();
      verifyAbortRef.current = null;
    };
  }, [isOpen, loadStorageReport]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleVerifyAndCleanBatch = async () => {
    if (isVerifyingBatch || isPruningLegacy || isClearingAll) return;
    const controller = new AbortController();
    verifyAbortRef.current = controller;
    setConfirmClearAll(false);
    setConfirmPruneLegacy(false);
    setStatusBanner(null);
    setLastVerificationResult(null);
    setVerificationProgress({
      phase: 'scanning',
      processed: 0,
      total: 0,
      accessibleCount: 0,
      inaccessibleCount: 0,
      corruptedCount: 0,
      orphanedCount: 0,
      skippedCount: 0,
      removedUrlRecords: 0,
      removedBlobRecords: 0,
      freedBytes: 0,
    });
    setIsVerifyingBatch(true);

    try {
      const result = await verifyAndCleanPhotoIndexedDbCache({
        activeClasses: classes,
        checkRemoteUrls: true,
        verifyBlobDecode: true,
        verifySha256Integrity: true,
        pruneUnreferencedObsoleteBlobs: true,
        concurrency: 4,
        signal: controller.signal,
        onProgress: (prog) => setVerificationProgress(prog),
      });

      if (result.aborted) {
        setStatusBanner({
          type: 'info',
          text: 'Verificação em lote cancelada. Nenhuma entrada foi removida do armazenamento local.',
        });
        return;
      }

      setLastVerificationResult(result);
      await loadStorageReport();

      const totalRemoved = result.removedUrlRecords + result.removedBlobRecords;
      const offlineNote = result.offlineModeUsed
        ? ' Sem conexão com a internet: foi verificada apenas a integridade local dos arquivos.'
        : '';

      const msg =
        totalRemoved > 0
          ? `Verificação em lote concluída: ${result.removedUrlRecords} índice(s) e ${result.removedBlobRecords} arquivo(s) obsoleto(s) ou corrompido(s) removido(s), liberando ${formatStorageBytes(result.freedBytes)} de armazenamento local.${offlineNote}`
          : `Verificação em lote concluída: ${result.uniqueUrlsChecked.toLocaleString('pt-BR')} endereço(s) e ${result.totalBlobRecordsChecked.toLocaleString('pt-BR')} arquivo(s) em cache verificados sem falhas.${offlineNote}`;

      setStatusBanner({
        type: totalRemoved > 0 ? 'success' : 'info',
        text: msg,
      });

      if (totalRemoved > 0) {
        addSecurityAuditLog({
          userEmail: currentUserEmail || 'admin@escola',
          userName: 'Equipe Administrativa',
          userRole: 'admin',
          eventType: 'SYSTEM_CONFIG_UPDATED',
          actionTitle: 'Verificação e Limpeza em Lote do Cache IndexedDB',
          details: msg,
          targetResource: 'IndexedDB Photo Cache',
          severity: 'info',
        });
        onCacheUpdated?.(msg);
      }
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Não foi possível concluir a verificação em lote do armazenamento local.',
      });
    } finally {
      verifyAbortRef.current = null;
      setIsVerifyingBatch(false);
    }
  };

  const handleCancelBatchVerification = () => {
    verifyAbortRef.current?.abort();
  };

  const handlePruneLegacyOneClick = async () => {
    if (isPruningLegacy) return;
    setConfirmPruneLegacy(false);
    setIsPruningLegacy(true);
    setStatusBanner(null);
    try {
      const res = await pruneLegacyClassPhotoCacheFromIndexedDb(classes);
      await loadStorageReport();
      const totalRemoved = res.removedUrlRecords + res.removedBlobRecords;
      const msg =
        totalRemoved > 0
          ? `Cache de turmas antigas limpo: ${formatStorageBytes(res.freedBytes)} liberados (${res.removedBlobRecords} arquivo(s) e ${res.removedUrlRecords} índice(s) removidos).`
          : 'Nenhum resíduo de turmas antigas encontrado no cache local.';

      setStatusBanner({ type: totalRemoved > 0 ? 'success' : 'info', text: msg });
      if (totalRemoved > 0) {
        addSecurityAuditLog({
          userEmail: currentUserEmail || 'admin@escola',
          userName: 'Equipe Administrativa',
          userRole: 'admin',
          eventType: 'SYSTEM_CONFIG_UPDATED',
          actionTitle: 'Limpeza de Cache IndexedDB (Turmas Antigas)',
          details: msg,
          targetResource: 'IndexedDB Photo Cache',
          severity: 'info',
        });
        onCacheUpdated?.(msg);
      }
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Falha ao limpar registros antigos do IndexedDB.',
      });
    } finally {
      setIsPruningLegacy(false);
    }
  };

  const handleClearSingleClass = async (classId: string, className: string) => {
    const targetCls = classes.find((c) => c.id === classId);
    if (!targetCls || clearingClassId) return;
    setClearingClassId(classId);
    setStatusBanner(null);
    try {
      const res = await clearSpecificClassPhotoCacheFromIndexedDb(targetCls, classes);
      await loadStorageReport();
      const msg = `Cache da turma ${className} limpo (${formatStorageBytes(res.freedBytes)} liberados).`;
      setStatusBanner({ type: 'success', text: msg });
      onCacheUpdated?.(msg);
    } catch {
      setStatusBanner({
        type: 'error',
        text: `Erro ao limpar cache da turma ${className}.`,
      });
    } finally {
      setClearingClassId(null);
    }
  };

  const handleClearAllCache = async () => {
    if (isClearingAll) return;
    setIsClearingAll(true);
    setConfirmClearAll(false);
    setStatusBanner(null);
    try {
      const prevBytes = report?.totalCachedBytes || 0;
      await clearStudentPhotoIndexedDbCache();
      await loadStorageReport();
      const msg = `Todo o cache local de fotos IndexedDB foi zerado (${formatStorageBytes(prevBytes)} liberados).`;
      setStatusBanner({ type: 'success', text: msg });
      addSecurityAuditLog({
        userEmail: currentUserEmail || 'admin@escola',
        userName: 'Equipe Administrativa',
        userRole: 'admin',
        eventType: 'SYSTEM_CONFIG_UPDATED',
        actionTitle: 'Limpeza Total do Cache IndexedDB de Fotos',
        details: msg,
        targetResource: 'IndexedDB Photo Cache',
        severity: 'warning',
      });
      onCacheUpdated?.(msg);
    } catch {
      setStatusBanner({
        type: 'error',
        text: 'Erro ao limpar completamente o IndexedDB de fotos.',
      });
    } finally {
      setIsClearingAll(false);
    }
  };

  const filteredClasses = useMemo(() => {
    const rows = report?.classBreakdown || [];
    const q = normalizeSearch(searchTerm);
    return rows
      .filter((r) => {
        if (filterMode === 'with_cache' && r.cachedStudentsCount === 0 && r.cachedBytes === 0) {
          return false;
        }
        if (filterMode === 'without_cache' && (r.cachedStudentsCount > 0 || r.cachedBytes > 0)) {
          return false;
        }
        if (q) {
          return (
            normalizeSearch(r.className).includes(q) ||
            normalizeSearch(r.turmaAbrev).includes(q) ||
            normalizeSearch(r.shift).includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.cachedBytes - a.cachedBytes || b.cachedStudentsCount - a.cachedStudentsCount);
  }, [report?.classBreakdown, searchTerm, filterMode]);

  if (!isOpen) return null;

  const totalBytes = report?.totalCachedBytes || 0;
  const maxBytes = report?.maxBudgetBytes || 140 * 1024 * 1024;
  const activeBytes = report?.activeClassesBytes || 0;
  const legacyBytes = report?.legacyBytes || 0;
  const legacyItemsCount =
    (report?.legacyUrlRecordsCount || 0) + (report?.legacyBlobRecordsCount || 0);
  const hasLegacyCache = legacyItemsCount > 0 || legacyBytes > 0;

  const activePct = Math.min(100, Math.round((activeBytes / maxBytes) * 100));
  const legacyPct = Math.min(100 - activePct, Math.round((legacyBytes / maxBytes) * 100));
  const totalBudgetPct = Math.min(100, Math.round((totalBytes / maxBytes) * 100));

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] bg-slate-950/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-2 sm:p-4 overflow-hidden animate-backdrop-in"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label="Armazenamento IndexedDB de Fotos"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="modal-shell w-full max-w-4xl rounded-3xl overflow-hidden flex flex-col max-h-[88dvh] text-[var(--text-primary)] animate-apple-pop"
        >
        {/* Cabeçalho */}
        <div className="modal-header-surface flex items-start sm:items-center justify-between gap-3 px-4 py-4 sm:px-6 sm:py-5 shrink-0">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-[var(--feedback-info-bg)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
              <HardDrive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug">
                Armazenamento IndexedDB · Cache de Fotos
              </h2>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-0.5">
                Uso local offline de fotos compactadas via Canvas WebP e limpeza rápida de turmas antigas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadStorageReport()}
              disabled={isLoading}
              className="min-h-[38px] px-3 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 shadow-xs transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal de armazenamento"
              className="w-9 h-9 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center cursor-pointer transition-colors shrink-0 shadow-xs"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Conteúdo rolável */}
        <div className="modal-scroll-body flex-1 min-h-0 p-4 sm:p-3.5 space-y-5">
          {statusBanner && (
            <div
              role="status"
              className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 ${
                statusBanner.type === 'success'
                  ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                  : statusBanner.type === 'error'
                  ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                  : 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span className="break-words">{statusBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="p-1 rounded-lg hover:bg-[var(--surface-hover)] cursor-pointer shrink-0 transition-colors"
                aria-label="Fechar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Indicadores Principais */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0">
              <span className="text-xs font-semibold text-[var(--text-muted)] block">Uso IndexedDB (Fotos)</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
                {isLoading && !report ? '...' : formatStorageBytes(totalBytes)}
              </span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums block mt-0.5">
                {totalBudgetPct}% do limite ({formatStorageBytes(maxBytes)})
              </span>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0">
              <span className="text-xs font-semibold text-[var(--text-muted)] block">Arquivos em Cache</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
                {isLoading && !report ? '...' : (report?.canonicalBlobsCount || 0).toLocaleString('pt-BR')}
              </span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums block mt-0.5">
                {(report?.urlRecordsCount || 0).toLocaleString('pt-BR')} índices nominais
              </span>
            </div>

            <div
              className={`p-3.5 sm:p-4 rounded-2xl min-w-0 ${
                hasLegacyCache ? 'bg-[var(--feedback-warning-bg)]' : 'bg-[var(--feedback-success-bg)]'
              }`}
            >
              <span
                className={`text-xs font-semibold block ${
                  hasLegacyCache ? 'text-[var(--feedback-warning-fg)]' : 'text-[var(--feedback-success-fg)]'
                }`}
              >
                Turmas Antigas / Órfãs
              </span>
              <span
                className={`font-display text-xl sm:text-2xl font-bold tabular-nums block mt-0.5 ${
                  hasLegacyCache ? 'text-[var(--feedback-warning-fg)]' : 'text-[var(--feedback-success-fg)]'
                }`}
              >
                {isLoading && !report ? '...' : formatStorageBytes(legacyBytes)}
              </span>
              <span
                className={`text-xs tabular-nums block mt-0.5 ${
                  hasLegacyCache ? 'text-[var(--feedback-warning-fg)]' : 'text-[var(--feedback-success-fg)]'
                }`}
              >
                {hasLegacyCache
                  ? `${legacyItemsCount.toLocaleString('pt-BR')} registro(s) removíveis`
                  : 'Nenhum resíduo antigo'}
              </span>
            </div>

            <div className="p-3.5 sm:p-4 rounded-2xl bg-[var(--surface-sunken)] min-w-0">
              <span className="text-xs font-semibold text-[var(--text-muted)] block">Economia SHA-256</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--feedback-success-fg)] tabular-nums block mt-0.5">
                {isLoading && !report ? '...' : (report?.deduplicatedAliasCount || 0).toLocaleString('pt-BR')}
              </span>
              <span className="text-xs text-[var(--text-muted)] tabular-nums block mt-0.5">
                {report?.browserEstimateUsageBytes !== undefined && report?.browserEstimateQuotaBytes
                  ? `Navegador: ${formatStorageBytes(report.browserEstimateUsageBytes)} / ${formatStorageBytes(report.browserEstimateQuotaBytes)}`
                  : 'Ponteiros sem duplicação'}
              </span>
            </div>
          </div>

          {/* Barra visual de distribuição e Ação Principal em 1 Clique */}
          <div className="p-4 sm:p-3.5 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Ocupação do Cache Local (Limite 2.000+ fotos / 140 MB)
                </h3>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[var(--action-primary)] inline-block" />
                    Turmas Atuais: {formatStorageBytes(activeBytes)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[var(--status-justified-solid)] inline-block" />
                    Turmas Antigas / Órfãs: {formatStorageBytes(legacyBytes)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleVerifyAndCleanBatch}
                  disabled={
                    isVerifyingBatch ||
                    isPruningLegacy ||
                    isClearingAll ||
                    isLoading ||
                    ((report?.urlRecordsCount || 0) === 0 && (report?.blobRecordsCount || 0) === 0)
                  }
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--action-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 shadow-xs disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {isVerifyingBatch ? (
                    <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {isVerifyingBatch
                      ? 'Verificando em Lote...'
                      : 'Verificar Integridade e Endereços'}
                  </span>
                </button>

                {!confirmPruneLegacy ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (hasLegacyCache) {
                        setConfirmClearAll(false);
                        setConfirmPruneLegacy(true);
                      } else {
                        void handlePruneLegacyOneClick();
                      }
                    }}
                    disabled={isPruningLegacy || isLoading || isVerifyingBatch}
                    className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      hasLegacyCache
                        ? 'bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)]'
                        : 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] shadow-xs'
                    }`}
                  >
                    {isPruningLegacy ? (
                      <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <Sparkles className="w-4 h-4 shrink-0" />
                    )}
                    <span>
                      {isPruningLegacy
                        ? 'Limpando...'
                        : 'Limpar Cache de Turmas Antigas'}
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-[var(--feedback-warning-bg)] shadow-xs">
                    <span className="text-xs font-semibold text-[var(--feedback-warning-fg)] tabular-nums">
                      Remover {legacyItemsCount.toLocaleString('pt-BR')} antigo(s) (libera {formatStorageBytes(legacyBytes)})?
                    </span>
                    <button
                      type="button"
                      onClick={handlePruneLegacyOneClick}
                      disabled={isPruningLegacy}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      {isPruningLegacy ? 'Limpando...' : 'Confirmar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmPruneLegacy(false)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Cancelar
                    </button>
                  </div>
                )}

                {!confirmClearAll ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmPruneLegacy(false);
                      setConfirmClearAll(true);
                    }}
                    disabled={
                      isClearingAll ||
                      isVerifyingBatch ||
                      (totalBytes === 0 && (report?.urlRecordsCount || 0) === 0)
                    }
                    className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[var(--feedback-danger-bg)] hover:bg-[var(--status-absent-solid)] text-[var(--feedback-danger-fg)] hover:text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-45"
                  >
                    <Trash2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Zerar Cache Completo</span>
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl bg-[var(--feedback-danger-bg)] shadow-xs">
                    <span className="text-xs font-semibold text-[var(--feedback-danger-fg)] tabular-nums">
                      Zerar {(report?.canonicalBlobsCount || 0).toLocaleString('pt-BR')} foto(s) e {(report?.urlRecordsCount || 0).toLocaleString('pt-BR')} índice(s) ({formatStorageBytes(totalBytes)})?
                    </span>
                    <button
                      type="button"
                      onClick={handleClearAllCache}
                      disabled={isClearingAll}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--status-absent-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-opacity"
                    >
                      {isClearingAll ? 'Zerando...' : 'Confirmar Limpeza Total'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmClearAll(false)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="w-full h-3 bg-[var(--surface-base)] rounded-full overflow-hidden flex">
              {activePct > 0 && (
                <div
                  className="h-full bg-[var(--action-primary)] transition-all duration-300"
                  style={{ width: `${Math.max(1, activePct)}%` }}
                  title={`Turmas Atuais: ${formatStorageBytes(activeBytes)}`}
                />
              )}
              {legacyPct > 0 && (
                <div
                  className="h-full bg-[var(--status-justified-solid)] transition-all duration-300"
                  style={{ width: `${Math.max(1, legacyPct)}%` }}
                  title={`Turmas Antigas / Órfãs: ${formatStorageBytes(legacyBytes)}`}
                />
              )}
            </div>

            {isVerifyingBatch && verificationProgress && (
              <div className="p-3.5 rounded-xl bg-[var(--surface-elevated)] shadow-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <RefreshCw className="w-4 h-4 text-[var(--action-primary)] animate-spin shrink-0" />
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {verificationProgress.phase === 'scanning'
                        ? 'Mapeando registros armazenados no IndexedDB...'
                        : verificationProgress.phase === 'verifying_blobs'
                        ? 'Verificando integridade dos arquivos e assinatura criptográfica...'
                        : verificationProgress.phase === 'verifying_urls'
                        ? 'Validando acessibilidade dos endereços em lote...'
                        : 'Removendo entradas obsoletas e corrompidas...'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-[var(--text-secondary)] tabular-nums">
                      {verificationProgress.processed.toLocaleString('pt-BR')} /{' '}
                      {verificationProgress.total.toLocaleString('pt-BR')} (
                      {verificationProgress.total > 0
                        ? Math.min(
                            100,
                            Math.round(
                              (verificationProgress.processed / verificationProgress.total) * 100
                            )
                          )
                        : 0}
                      %)
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelBatchVerification}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[var(--surface-sunken)] hover:bg-[var(--feedback-danger-bg)] text-[var(--text-primary)] hover:text-[var(--feedback-danger-fg)] text-xs font-semibold cursor-pointer transition-colors"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>

                <div className="w-full h-2 bg-[var(--surface-sunken)] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[var(--action-primary)] transition-all duration-200"
                    style={{
                      width: `${
                        verificationProgress.total > 0
                          ? Math.min(
                              100,
                              Math.round(
                                (verificationProgress.processed / verificationProgress.total) * 100
                              )
                            )
                          : 15
                      }%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                  <span>
                    Acessíveis:{' '}
                    <strong className="text-[var(--feedback-success-fg)]">
                      {verificationProgress.accessibleCount.toLocaleString('pt-BR')}
                    </strong>
                  </span>
                  <span>
                    Inacessíveis:{' '}
                    <strong className="text-[var(--feedback-warning-fg)]">
                      {verificationProgress.inaccessibleCount.toLocaleString('pt-BR')}
                    </strong>
                  </span>
                  <span>
                    Corrompidos:{' '}
                    <strong className="text-[var(--feedback-danger-fg)]">
                      {verificationProgress.corruptedCount.toLocaleString('pt-BR')}
                    </strong>
                  </span>
                  {verificationProgress.skippedCount > 0 && (
                    <span>
                      Preservados sem rede:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {verificationProgress.skippedCount.toLocaleString('pt-BR')}
                      </strong>
                    </span>
                  )}
                </div>
              </div>
            )}

            {!isVerifyingBatch && lastVerificationResult && !lastVerificationResult.aborted && (
              <div className="p-3.5 rounded-xl bg-[var(--surface-elevated)] shadow-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {lastVerificationResult.removedUrlRecords +
                      lastVerificationResult.removedBlobRecords >
                    0 ? (
                      <AlertTriangle className="w-4 h-4 text-[var(--feedback-warning-fg)] shrink-0" />
                    ) : (
                      <ShieldCheck className="w-4 h-4 text-[var(--feedback-success-fg)] shrink-0" />
                    )}
                    <span className="text-xs font-bold text-[var(--text-primary)]">
                      Resultado da Auditoria em Lote (<span className="tabular-nums">{(lastVerificationResult.durationMs / 1000).toFixed(1)} segundos</span>)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLastVerificationResult(null)}
                    className="text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    Ocultar
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                  <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)]">
                    <span className="text-[var(--text-muted)] block">Endereços acessíveis</span>
                    <strong className="font-display text-sm text-[var(--feedback-success-fg)] tabular-nums">
                      {lastVerificationResult.accessibleUrlsCount.toLocaleString('pt-BR')} /{' '}
                      {lastVerificationResult.uniqueUrlsChecked.toLocaleString('pt-BR')}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)]">
                    <span className="text-[var(--text-muted)] block">Links inacessíveis</span>
                    <strong className="font-display text-sm text-[var(--feedback-warning-fg)] tabular-nums">
                      {lastVerificationResult.inaccessibleUrlsCount.toLocaleString('pt-BR')}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)]">
                    <span className="text-[var(--text-muted)] block">Corrompidos ou órfãos</span>
                    <strong className="font-display text-sm text-[var(--feedback-danger-fg)] tabular-nums">
                      {(
                        lastVerificationResult.corruptedUrlRecordsCount +
                        lastVerificationResult.corruptedBlobsCount +
                        lastVerificationResult.orphanedAliasesCount
                      ).toLocaleString('pt-BR')}
                    </strong>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[var(--surface-sunken)]">
                    <span className="text-[var(--text-muted)] block">Espaço liberado</span>
                    <strong className="font-display text-sm text-[var(--action-primary)] tabular-nums">
                      {formatStorageBytes(lastVerificationResult.freedBytes)}
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Destaque direto para remoção de Turmas Antigas se houver resíduos */}
          {hasLegacyCache && (
            <div className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs sm:text-sm font-semibold text-[var(--feedback-warning-fg)]">
                  Registros de Turmas Antigas / Ex-alunos Detectados
                </p>
                <p className="text-xs text-[var(--feedback-warning-fg)] opacity-90 tabular-nums">
                  {report?.legacyUrlRecordsCount || 0} índice(s) e {report?.legacyBlobRecordsCount || 0} registro(s) de mídia ({formatStorageBytes(legacyBytes)}) não pertencem mais às {classes.length} turmas ativas.
                </p>
              </div>
              <button
                type="button"
                onClick={handlePruneLegacyOneClick}
                disabled={isPruningLegacy}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[var(--status-justified-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-opacity"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Limpar em 1 Clique</span>
              </button>
            </div>
          )}

          {/* Lista por Turma */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar turma ou turno..."
                  className="w-full min-h-[42px] pl-10 pr-8 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Limpar busca"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="ios-segmented shrink-0">
                {(
                  [
                    { id: 'all', label: `Todas (${report?.classBreakdown.length || classes.length})` },
                    {
                      id: 'with_cache',
                      label: `Com Cache (${(report?.classBreakdown || []).filter((c) => c.cachedBytes > 0 || c.cachedStudentsCount > 0).length})`,
                    },
                    {
                      id: 'without_cache',
                      label: `Sem Cache (${(report?.classBreakdown || []).filter((c) => c.cachedBytes === 0 && c.cachedStudentsCount === 0).length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilterMode(tab.id)}
                    className={`ios-segmented-item text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                      filterMode === tab.id ? 'ios-segmented-item-active-light' : ''
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredClasses.length === 0 ? (
              <div className="p-8 rounded-2xl bg-[var(--surface-sunken)] text-center space-y-1.5">
                <Database className="w-6 h-6 text-[var(--text-muted)] mx-auto" />
                <p className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  Nenhuma turma encontrada neste filtro
                </p>
                <p className="text-xs text-[var(--text-muted)]">
                  Ajuste a busca ou o filtro acima para visualizar as turmas.
                </p>
              </div>
            ) : (
              <div className="bg-[var(--surface-sunken)] rounded-2xl overflow-hidden shadow-xs">
                <div className="overflow-x-auto max-h-[320px] overflow-y-auto no-scrollbar">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[var(--surface-elevated)] text-[var(--text-secondary)] font-bold sticky top-0 z-10 shadow-2xs">
                      <tr>
                        <th className="py-2.5 px-3.5">Turma</th>
                        <th className="py-2.5 px-3.5">Turno</th>
                        <th className="py-2.5 px-3.5 text-right">Cobertura</th>
                        <th className="py-2.5 px-3.5 text-right">Tamanho</th>
                        <th className="py-2.5 px-3.5 text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredClasses.map((row) => {
                        const isClearingThis = clearingClassId === row.classId;
                        const hasData = row.cachedBytes > 0 || row.cachedStudentsCount > 0;
                        return (
                          <tr
                            key={row.classId}
                            className="glass-table-row odd:bg-[var(--surface-base)] even:bg-transparent hover:bg-[var(--surface-hover)] transition-colors"
                          >
                            <td className="py-2.5 px-3.5 font-semibold text-[var(--text-primary)]">
                              {row.className}
                            </td>
                            <td className="py-2.5 px-3.5 text-[var(--text-secondary)]">
                              {row.shift.replace('Turno ', '') || '—'}
                            </td>
                            <td className="py-2.5 px-3.5 text-right tabular-nums text-[var(--text-primary)]">
                              {row.cachedStudentsCount}/{row.totalStudents}
                            </td>
                            <td className="py-2.5 px-3.5 text-right tabular-nums font-semibold text-[var(--text-primary)]">
                              {formatStorageBytes(row.cachedBytes)}
                            </td>
                            <td className="py-2.5 px-3.5 text-right">
                              <button
                                type="button"
                                disabled={!hasData || isClearingThis}
                                onClick={() => handleClearSingleClass(row.classId, row.className)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[var(--surface-elevated)] hover:bg-[var(--feedback-danger-bg)] hover:text-[var(--feedback-danger-fg)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap shrink-0 shadow-2xs"
                              >
                                <Trash2 className="w-3 h-3 shrink-0" />
                                <span>{isClearingThis ? 'Limpando...' : 'Limpar'}</span>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
