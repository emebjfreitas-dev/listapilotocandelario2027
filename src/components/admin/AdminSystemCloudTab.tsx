import React, { Suspense, useState } from 'react';
import {
  AlertTriangle,
  Database,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Table,
} from 'lucide-react';
import { ClassGroup } from '../../types';
import {
  resetLocalDataAndSyncFromBaseSources,
  type ResetAndSyncFromBaseResult,
} from '../../services/db';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { LazyErrorBoundary } from '../ui/LazyErrorBoundary';
import { WorkspaceDriveRootKey } from './WorkspaceBrowserModal';

const AtualizarDadosJsonModal = lazyWithRetry(
  () => import('../AtualizarDadosJsonModal').then((m) => ({ default: m.AtualizarDadosJsonModal })),
  'AtualizarDadosJsonModal'
);

interface AdminSystemCloudTabProps {
  classes: ClassGroup[];
  currentUserEmail: string;
  onUpdateClasses: (updatedClasses: ClassGroup[]) => void;
  onResetAndSyncFromBase?: () => Promise<ResetAndSyncFromBaseResult>;
  onOpenSheetsModal: () => void;
  onOpenOAuthGuideModal: () => void;
  onOpenDriveBackupModal: () => void;
  onOpenPhotoStorageModal: () => void;
  onOpenWorkspaceBrowser?: (
    section: 'sheets' | 'drive',
    driveTarget?: WorkspaceDriveRootKey
  ) => void;
  onFeedback: (type: 'success' | 'error', text: string) => void;
}

export const AdminSystemCloudTab: React.FC<AdminSystemCloudTabProps> = ({
  classes,
  currentUserEmail,
  onUpdateClasses,
  onResetAndSyncFromBase,
  onOpenSheetsModal,
  onOpenOAuthGuideModal,
  onOpenDriveBackupModal,
  onOpenPhotoStorageModal,
  onOpenWorkspaceBrowser,
  onFeedback,
}) => {
  const [showJsonTools, setShowJsonTools] = useState(false);
  const [confirmResetSyncOpen, setConfirmResetSyncOpen] = useState(false);
  const [isResetSyncing, setIsResetSyncing] = useState(false);

  const handleResetAndSyncBase = async () => {
    if (isResetSyncing) return;
    setIsResetSyncing(true);
    try {
      const res = onResetAndSyncFromBase
        ? await onResetAndSyncFromBase()
        : await resetLocalDataAndSyncFromBaseSources(currentUserEmail);

      if (res.ok) {
        if (!onResetAndSyncFromBase) {
          onUpdateClasses(res.classes);
        }
        setConfirmResetSyncOpen(false);
        onFeedback(
          'success',
          `Base resetada e sincronizada do zero: ${res.classes.length} turmas, ${res.totalStudents} estudante(s), ${res.matchedPhotosCount} foto(s) e ${res.matchedPdfsCount} ficha(s) PDF.`
        );
      } else {
        onFeedback(
          'error',
          res.error || 'Falha ao resetar e sincronizar com Google Sheets e Google Drive.'
        );
      }
    } catch (err: any) {
      onFeedback('error', err?.message || 'Erro inesperado ao ressincronizar do zero.');
    } finally {
      setIsResetSyncing(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight">
              Nuvem, Backups &amp; Explorador no App
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Abra planilhas, abas e pastas do Google Drive diretamente no aplicativo ou gerencie backups e armazenamento local.
            </p>
          </div>

          {onOpenWorkspaceBrowser && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenWorkspaceBrowser('sheets')}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                <Table className="w-3.5 h-3.5" />
                <span>Abrir Planilhas &amp; Abas no App</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenWorkspaceBrowser('drive', 'photos')}
                className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                <span>Abrir Arquivos do Drive no App</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {onOpenWorkspaceBrowser && (
            <button
              type="button"
              onClick={() => onOpenWorkspaceBrowser('sheets')}
              className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
                  <Table className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Visualizar Planilhas &amp; Abas
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    Navegue em todas as abas da planilha oficial (LISTA PILOTO 2027, Frequência, Dias Letivos) direto no app.
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[var(--action-primary)]">
                Abrir abas no aplicativo →
              </span>
            </button>
          )}

          {onOpenWorkspaceBrowser && (
            <button
              type="button"
              onClick={() => onOpenWorkspaceBrowser('drive', 'photos')}
              className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] flex items-center justify-center shrink-0">
                  <FolderOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Navegador Google Drive
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    Abra pastas de Fotos, Fichas PDF e Backups JSON com visualização instantânea dentro do sistema.
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[var(--feedback-success-fg)]">
                Explorar pastas e arquivos →
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSheetsModal}
            className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Credenciais Sheets &amp; Nuvem
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                  Gerenciar IDs da planilha, URLs das pastas e testar conexão em tempo real com a planilha oficial.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[var(--feedback-success-fg)]">
              Configurar e testar conexão →
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenOAuthGuideModal}
            className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Guia OAuth2 &amp; Permissões
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                  Assistente interativo de autenticação Google OAuth2, verificação de projeto e escopos do Drive.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[var(--action-primary)]">
              Abrir guia de autorização →
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenDriveBackupModal}
            className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Backup de Contingência (Drive)
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                  Exportar cópia completa das turmas, matrículas e frequências para pasta segura do Google Drive.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[var(--action-primary)]">
              Gerar cópia de segurança →
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenPhotoStorageModal}
            className="text-left p-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] card-interactive cursor-pointer flex flex-col justify-between gap-3 transition-all"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[var(--surface-elevated)] text-[var(--text-primary)] flex items-center justify-center shrink-0 shadow-xs">
                <HardDrive className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  Cache de Fotos (IndexedDB)
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                  Monitorar armazenamento offline de retratos dos alunos e liberar cache de turmas anteriores.
                </p>
              </div>
            </div>
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Inspecionar armazenamento →
            </span>
          </button>
        </div>

        {/* Ressincronização Limpa do Zero (Sheets + Drive) */}
        <div className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--surface-base)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0 shadow-xs">
                <RefreshCw className={`w-5 h-5 ${isResetSyncing ? 'animate-spin' : ''}`} />
              </div>
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-[var(--feedback-warning-fg)]">
                  Resetar Dados Locais &amp; Sincronizar do Zero (Sheets + Drive)
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  Limpa caches locais, filas pendentes, fotos IndexedDB e timestamps obsoletos, baixando tudo novamente da planilha oficial (LISTA PILOTO 2027) e pastas do Google Drive sem apagar dados na nuvem.
                </p>
              </div>
            </div>

            {!confirmResetSyncOpen && (
              <button
                type="button"
                onClick={() => setConfirmResetSyncOpen(true)}
                disabled={isResetSyncing}
                className="min-h-[40px] px-4 py-2 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:opacity-60 text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isResetSyncing ? 'animate-spin' : ''}`} />
                <span>{isResetSyncing ? 'Resetando & Sincronizando...' : 'Resetar e Sincronizar do Zero'}</span>
              </button>
            )}
          </div>

          {confirmResetSyncOpen && (
            <div className="p-3.5 rounded-xl bg-[var(--surface-base)] shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs font-medium text-[var(--text-primary)] leading-relaxed">
                Confirmar limpeza completa do cache local (descartando alterações pendentes não enviadas) e restauração integral via Google Sheets + Google Drive?
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmResetSyncOpen(false)}
                  disabled={isResetSyncing}
                  className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] text-xs font-semibold cursor-pointer transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleResetAndSyncBase}
                  disabled={isResetSyncing}
                  className="min-h-[36px] px-4 rounded-full bg-[var(--status-absent-solid)] hover:opacity-90 disabled:opacity-60 text-[var(--text-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-opacity"
                >
                  {isResetSyncing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isResetSyncing ? 'Sincronizando...' : 'Confirmar Reset & Sync'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Área Técnica de Base JSON */}
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
                Manutenção da Base JSON &amp; Reset Técnico
              </h3>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-0.5">
                Área sensível separada das importações diárias: permite exportar snapshot JSON completo, restaurar backup ou restaurar padrões de fábrica.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowJsonTools((prev) => !prev)}
            className="min-h-[40px] px-4 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors shadow-xs"
          >
            <Database className="w-3.5 h-3.5 text-[var(--action-primary)]" />
            <span>{showJsonTools ? 'Ocultar Ferramentas JSON' : 'Abrir Ferramentas JSON'}</span>
          </button>
        </div>

        {showJsonTools && (
          <LazyErrorBoundary resetKey="system_json_tools">
            <Suspense
              fallback={
                <div className="rounded-2xl bg-[var(--surface-sunken)] p-3.5 flex items-center justify-center gap-2 text-xs font-semibold text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 text-[var(--action-primary)] animate-spin" />
                  <span>Carregando gerenciador de base JSON...</span>
                </div>
              }
            >
              <AtualizarDadosJsonModal
                isOpen
                embedded
                onClose={() => setShowJsonTools(false)}
                classes={classes}
                onUpdateClasses={(updatedClasses) => {
                  onUpdateClasses(updatedClasses);
                  onFeedback('success', 'Base de dados atualizada via JSON.');
                }}
                onResetAndSyncFromBase={onResetAndSyncFromBase}
                currentUserEmail={currentUserEmail}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}
      </section>
    </div>
  );
};
