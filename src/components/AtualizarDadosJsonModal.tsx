import React, { useState, useRef, Suspense } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BadgeCheck,
  CheckCheck,
  CheckCircle2,
  CloudUpload,
  Download,
  FileText,
  FileUp,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ClassGroup } from '../types';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { ModalPortal } from './ui/ModalPortal';
import { lazyWithRetry } from '../utils/lazyWithRetry';
import { getSessionSecret, setSessionSecret } from '../utils/sessionSecretStore';
import { wrapBackupPayloadIfProtected, unwrapBackupPayloadIfEncrypted } from '../utils/backupE2ee';
import {
  exportSchoolDataToJsonFile,
  validateAndSanitizeJsonPayload,
  importSchoolDataFromJson,
  resetEntireAppData,
  resetLocalDataAndSyncFromBaseSources,
  type ResetAndSyncFromBaseResult,
} from '../services/db';

const GoogleDriveBackupModal = lazyWithRetry(
  () =>
    import('./admin/GoogleDriveBackupModal').then((m) => ({
      default: m.GoogleDriveBackupModal,
    })),
  'GoogleDriveBackupModal'
);

interface AtualizarDadosJsonModalProps {
  isOpen: boolean;
  onClose: () => void;
  classes: ClassGroup[];
  onUpdateClasses: (updatedClasses: ClassGroup[]) => void;
  onResetAndSyncFromBase?: () => Promise<ResetAndSyncFromBaseResult>;
  currentUserEmail?: string;
  embedded?: boolean;
}

export const AtualizarDadosJsonModal: React.FC<AtualizarDadosJsonModalProps> = ({
  isOpen,
  onClose,
  classes,
  onUpdateClasses,
  onResetAndSyncFromBase,
  currentUserEmail = 'emebjfreitas@jundiai.sp.gov.br',
  embedded = false,
}) => {
  useModalScrollLock(isOpen && !embedded);

  const [isDragging, setIsDragging] = useState(false);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [selectedFileSize, setSelectedFileSize] = useState<string | null>(null);
  const [validatedData, setValidatedData] = useState<{
    classes: ClassGroup[];
    totalStudents: number;
    importedClassesCount?: number;
    importedStudentsCount?: number;
    meta?: any;
  } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [e2eeSecretKey, setE2eeSecretKey] = useState<string>(() => getSessionSecret('backup_json'));
  const [showE2eeSecret, setShowE2eeSecret] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [confirmResetPending, setConfirmResetPending] = useState(false);
  const [isResetSyncing, setIsResetSyncing] = useState(false);
  const [confirmResetSyncPending, setConfirmResetSyncPending] = useState(false);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [isDriveBackupModalOpen, setIsDriveBackupModalOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const currentTotalStudents = classes.reduce((acc, c) => acc + c.students.length, 0);

  if (!isOpen && !embedded) return null;

  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
  };

  const handleProcessFile = (file: File) => {
    setErrorMessage(null);
    setFeedbackSuccess(null);
    setValidatedData(null);
    setConfirmOverwriteOpen(false);

    if (!file.name.toLowerCase().endsWith('.json')) {
      setErrorMessage('Por favor, selecione um arquivo com formato .json válido.');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setErrorMessage('O arquivo excede o limite máximo seguro de 25 MB.');
      return;
    }

    setSelectedFileName(file.name);
    setSelectedFileSize(formatBytes(file.size));

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const text = e.target?.result as string;
        const rawParsed = JSON.parse(text);
        const activeSecret = (e2eeSecretKey || getSessionSecret('backup_json')).trim();
        let parsed: any;
        try {
          parsed = await unwrapBackupPayloadIfEncrypted(rawParsed, activeSecret);
        } catch (e2eeErr: any) {
          const detail = e2eeErr?.message || 'Chave E2EE ausente ou incompatível com o backup.';
          setErrorMessage(`Falha na descriptografia E2EE do backup: ${detail} Informe ou ajuste a Chave E2EE da Sessão e tente novamente.`);
          return;
        }
        const result = validateAndSanitizeJsonPayload(parsed);

        if (!result.isValid || !result.classes) {
          setErrorMessage(result.error || 'Estrutura JSON incompatível com a base escolar.');
          return;
        }

        setValidatedData({
          classes: result.classes,
          totalStudents: result.totalStudents || 0,
          importedClassesCount: result.importedClassesCount,
          importedStudentsCount: result.importedStudentsCount,
          meta: result.backupMeta,
        });
      } catch (err: any) {
        setErrorMessage(`Falha na leitura do arquivo JSON: ${err?.message || 'Sintaxe inválida'}`);
      }
    };
    reader.onerror = () => {
      setErrorMessage('Erro ao ler o arquivo selecionado.');
    };
    reader.readAsText(file);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);

    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      handleProcessFile(files[0]);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      handleProcessFile(files[0]);
    }
    e.target.value = '';
  };

  const handleApplyImport = async () => {
    if (!validatedData) return;
    setIsApplying(true);
    setErrorMessage(null);

    try {
      const result = await importSchoolDataFromJson(
        validatedData.classes,
        selectedFileName || 'importacao_escolar.json',
        selectedFileSize || '0 KB',
        currentUserEmail
      );

      if (!result.ok) {
        setErrorMessage(result.error || 'Erro ao persistir dados importados.');
        return;
      }

      onUpdateClasses(validatedData.classes);
      const countTurmas = validatedData.importedClassesCount ?? validatedData.classes.length;
      const countAlunos = validatedData.importedStudentsCount ?? validatedData.totalStudents;
      setFeedbackSuccess(
        `✓ Base escolar atualizada com sucesso! Foram processadas ${countTurmas} turma(s) e ${countAlunos} estudante(s) do JSON (${validatedData.totalStudents} ativos/matriculados no total).`
      );

      setTimeout(() => {
        setFeedbackSuccess(null);
        setValidatedData(null);
        setSelectedFileName(null);
        setSelectedFileSize(null);
        onClose();
      }, 1600);
    } catch (err: any) {
      setErrorMessage(`Falha na importação: ${err?.message || 'Erro inesperado'}`);
    } finally {
      setIsApplying(false);
    }
  };

  const handleResetEntireApp = async () => {
    setIsResetting(true);
    setErrorMessage(null);
    try {
      const cleanClasses = await resetEntireAppData(currentUserEmail);
      onUpdateClasses(cleanClasses);
      setValidatedData(null);
      setSelectedFileName(null);
      setSelectedFileSize(null);
      setConfirmResetPending(false);
      setFeedbackSuccess(
        '✓ Todos os dados foram limpos com sucesso! Contas autorizadas, 40 turmas e calendário de 200 dias foram preservados para você começar do zero.'
      );
    } catch (err: any) {
      setErrorMessage(`Falha ao limpar banco escolar: ${err?.message || 'Erro inesperado'}`);
    } finally {
      setIsResetting(false);
    }
  };

  const handleResetAndSyncFromBase = async () => {
    setIsResetSyncing(true);
    setErrorMessage(null);
    setFeedbackSuccess(null);
    try {
      const res = onResetAndSyncFromBase
        ? await onResetAndSyncFromBase()
        : await resetLocalDataAndSyncFromBaseSources(currentUserEmail);

      if (res.ok) {
        if (!onResetAndSyncFromBase) {
          onUpdateClasses(res.classes);
        }
        setValidatedData(null);
        setSelectedFileName(null);
        setSelectedFileSize(null);
        setConfirmResetSyncPending(false);
        setFeedbackSuccess(
          `✓ Dados resetados e ressincronizados do zero! ${res.classes.length} turmas, ${res.totalStudents} estudante(s), ${res.matchedPhotosCount} foto(s) e ${res.matchedPdfsCount} ficha(s) PDF carregados diretamente da fonte base (${res.sheetTitle || 'Sheets + Drive'}).`
        );
      } else {
        setErrorMessage(
          res.error ||
            'Falha ao resetar e sincronizar do zero com Google Sheets e Google Drive.'
        );
      }
    } catch (err: any) {
      setErrorMessage(
        `Falha ao resetar e sincronizar do zero: ${err?.message || 'Erro inesperado'}`
      );
    } finally {
      setIsResetSyncing(false);
    }
  };

  const handleDownloadCurrentBackup = () => {
    exportSchoolDataToJsonFile(classes, currentUserEmail);
  };

  const contentNode = (
    <div
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
      className={
        embedded
          ? 'glass-surface-strong w-full rounded-3xl overflow-hidden flex flex-col min-w-0'
          : 'modal-shell w-full max-w-3xl rounded-2xl sm:rounded-3xl overflow-hidden flex flex-col my-auto max-h-[min(92vh,calc(100dvh-1rem))] sm:max-h-[88vh] min-w-0 animate-apple-pop'
      }
    >
      {/* Header Institucional */}
      <div className="modal-header-surface px-5 sm:px-6 py-4 flex items-start justify-between gap-3 shrink-0 min-w-0">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0 mt-0.5">
            <FileUp className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] leading-tight break-words">
              Backup e Restauração via JSON (Protocolo SED)
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5 break-words">
              Exporte backup completo ou arraste um arquivo <strong className="text-[var(--text-primary)] font-semibold">.json</strong> para atualizar turmas e estudantes.
            </p>
          </div>
        </div>

        {!embedded && (
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="Fechar janela"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className={embedded ? 'p-3.5 sm:p-3.5 space-y-5 min-w-0' : 'modal-scroll-body flex-1 p-3.5 sm:p-3.5 space-y-5 min-w-0'}>
          {/* Alerta de Feedback de Sucesso */}
          {feedbackSuccess && (
          <div
            role="status"
            aria-live="polite"
            className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-[var(--feedback-success-bg)] px-4 py-3 text-sm text-[var(--feedback-success-fg)] shadow-[var(--shadow-card)]"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--status-present-solid)] text-xs font-bold text-[var(--text-on-primary)]">
                ✓
              </span>
              <div className="leading-relaxed font-medium text-[var(--feedback-success-fg)]">
                {feedbackSuccess}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFeedbackSuccess(null)}
              aria-label="Fechar confirmação"
              className="rounded-lg px-2 py-1 text-xs font-medium text-[var(--feedback-success-fg)] transition-colors hover:bg-[var(--surface-base)] cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

          {/* Alerta de Erro */}
          {errorMessage && (
          <div
            role="alert"
            aria-live="assertive"
            className="mt-3 flex items-start justify-between gap-3 rounded-xl bg-[var(--feedback-danger-bg)] px-4 py-3 text-sm text-[var(--feedback-danger-fg)] shadow-[var(--shadow-card)]"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--status-absent-solid)] text-xs font-bold text-[var(--text-on-primary)]">
                !
              </span>
              <div className="leading-relaxed">
                <p className="font-semibold text-[var(--feedback-danger-fg)]">Atenção</p>
                <p className="text-[var(--feedback-danger-fg)]">{errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Fechar mensagem de erro"
              className="rounded-lg px-2 py-1 text-xs font-medium text-[var(--feedback-danger-fg)] transition-colors hover:bg-[var(--surface-base)] cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

          {/* Área de Arraste e Solte (Dropzone) */}
          <div
            onDragOver={handleDragOver}
            onDragEnter={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`rounded-2xl p-3.5 sm:p-8 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 select-none ${
              isDragging
                ? 'bg-[var(--action-primary-soft)] shadow-[var(--shadow-elevated)] scale-[1.01]'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-2 w-full rounded-xl bg-[var(--surface-base)] p-3.5 shadow-[var(--shadow-card)] transition-colors focus-within:shadow-[var(--shadow-elevated)] text-left"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      e2eeSecretKey.trim()
                        ? 'bg-[var(--status-present-solid)]'
                        : 'bg-[var(--status-justified-solid)]'
                    }`}
                  />
                  {e2eeSecretKey.trim()
                    ? 'Proteção E2EE ativa na sessão'
                    : 'Sem chave E2EE na sessão (JSON padrão)'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowE2eeSecret((prev) => !prev)}
                    className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--action-primary-text)] hover:bg-[var(--action-primary-soft)] cursor-pointer transition-colors"
                  >
                    {showE2eeSecret ? 'Ocultar' : 'Mostrar'}
                  </button>
                  {e2eeSecretKey.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setE2eeSecretKey('');
                        setSessionSecret('backup_json', '');
                      }}
                      className="rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--feedback-danger-fg)] hover:bg-[var(--feedback-danger-bg)] cursor-pointer transition-colors"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>
              <input
                type={showE2eeSecret ? 'text' : 'password'}
                value={e2eeSecretKey}
                onChange={(e) => {
                  const nextKey = e.target.value;
                  setE2eeSecretKey(nextKey);
                  setSessionSecret('backup_json', nextKey);
                }}
                placeholder="Opcional (mín. 8 caracteres) — fica apenas na memória da sessão"
                className="w-full rounded-lg bg-[var(--surface-sunken)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all"
              />
            </div>
          </div>

          {/* Seção de Ferramentas Auxiliares: Backup JSON & Reset */}
          <div className="pt-2 space-y-3">
            <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
              <Wrench className="w-4 h-4 text-[var(--text-muted)]" />
              <span>Ferramentas Rápidas de Teste e Segurança</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Baixar Backup JSON e Enviar para o Google Drive */}
              <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] flex flex-col justify-between gap-2.5">
                <div>
                  <h4 className="font-display text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Download className="w-4 h-4 text-[var(--action-primary)]" />
                    <span>Backup JSON Atual &amp; Google Drive</span>
                  </h4>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-relaxed">
                    Exporte localmente o arquivo .json oficial ou salve uma cópia de contingência em uma pasta específica do Google Drive.
                  </p>
                </div>
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadCurrentBackup}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] shadow-[var(--shadow-card)] font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full"
                  >
                    <Download className="w-4 h-4 text-[var(--action-primary)]" />
                    <span>Baixar Arquivo JSON ({classes.length} turmas)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDriveBackupModalOpen(true)}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full"
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>Backup de Segurança (Google Drive)</span>
                  </button>
                </div>
              </div>

              {/* Limpar Apenas os Dados do Banco ou Resetar & Ressincronizar do Zero */}
              <div className="p-4 rounded-2xl bg-[var(--feedback-danger-bg)] flex flex-col justify-between gap-3">
                <div>
                  <h4 className="font-display text-xs font-bold text-[var(--feedback-danger-fg)] flex items-center gap-1.5">
                    <RotateCcw className="w-4 h-4 text-[var(--feedback-danger-fg)]" />
                    <span>Reset Local &amp; Sincronização do Zero</span>
                  </h4>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                    Zera caches, filas, fotos IndexedDB e logs mantendo contas, 40 turmas e calendário. Escolha apenas limpar localmente ou já baixar tudo do zero da fonte oficial (Sheets + Drive).
                  </p>
                </div>

                <div className="space-y-2">
                  {confirmResetSyncPending ? (
                    <div className="space-y-2 rounded-xl bg-[var(--surface-base)] p-2.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-bold text-[var(--text-primary)]">
                        Confirmar reset local e download completo da planilha e pastas do Drive?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmResetSyncPending(false)}
                          disabled={isResetSyncing}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] font-semibold text-xs flex-1 cursor-pointer transition-colors"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handleResetAndSyncFromBase}
                          disabled={isResetSyncing}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:opacity-50 text-[var(--text-on-primary)] font-bold text-xs flex-1 cursor-pointer transition-colors"
                        >
                          {isResetSyncing ? (
                            <span className="inline-flex items-center gap-1.5">
                              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                              <span>Sincronizando...</span>
                            </span>
                          ) : (
                            <span>Confirmar Sync do Zero</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmResetPending(false);
                        setConfirmResetSyncPending(true);
                      }}
                      disabled={isResetting || isResetSyncing}
                      className="min-h-[40px] px-3 rounded-xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] disabled:opacity-50 text-[var(--text-on-primary)] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full"
                    >
                      <RefreshCw className={`w-4 h-4 ${isResetSyncing ? 'animate-spin' : ''}`} />
                      <span>Resetar e Sync do Zero (Sheets + Drive)</span>
                    </button>
                  )}

                  {confirmResetPending ? (
                    <div className="space-y-2 rounded-xl bg-[var(--surface-base)] p-2.5 shadow-[var(--shadow-card)]">
                      <p className="text-[11px] font-bold text-[var(--feedback-danger-fg)]">
                        Confirmar limpeza apenas local de {classes.length} turmas e {currentTotalStudents} estudantes?
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmResetPending(false)}
                          disabled={isResetting}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] font-semibold text-xs flex-1 cursor-pointer transition-colors"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={handleResetEntireApp}
                          disabled={isResetting}
                          className="min-h-[36px] px-3 rounded-xl bg-[var(--status-absent-solid)] hover:opacity-90 disabled:opacity-50 text-[var(--text-on-primary)] font-bold text-xs flex-1 cursor-pointer transition-colors"
                        >
                          {isResetting ? (
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                              <span>Limpando...</span>
                            </span>
                          ) : (
                            <span>Confirmar Limpeza</span>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmResetSyncPending(false);
                        setConfirmResetPending(true);
                      }}
                      disabled={isResetting || isResetSyncing}
                      className="min-h-[40px] px-3 rounded-xl bg-[var(--status-absent-solid)] hover:opacity-90 disabled:opacity-50 text-[var(--text-on-primary)] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Limpar Apenas Dados Locais</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        {!embedded && (
          <div className="modal-header-surface px-5 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)] font-medium">
              <Lock className="w-3.5 h-3.5 text-[var(--text-muted)]" />
              <span>Exclusivo da Equipe Administrativa (@educacao.jundiai.sp.gov.br)</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-bold text-xs transition-colors cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}
      </div>
  );

  const driveBackupPortal = isDriveBackupModalOpen ? (
    <Suspense fallback={null}>
      <GoogleDriveBackupModal
        isOpen={isDriveBackupModalOpen}
        onClose={() => setIsDriveBackupModalOpen(false)}
        classes={classes}
        currentUserEmail={currentUserEmail}
      />
    </Suspense>
  ) : null;

  if (embedded) {
    return (
      <>
        {contentNode}
        {driveBackupPortal}
      </>
    );
  }

  return (
    <>
      <ModalPortal onClose={() => !isDriveBackupModalOpen && onClose()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Atualizar dados da escola via JSON"
          onClick={onClose}
          className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center p-2 sm:p-4 bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
        >
          {contentNode}
        </div>
      </ModalPortal>
      {driveBackupPortal}
    </>
  );
};
