import React, { useState } from 'react';
import { ModalPortal } from '../ui/ModalPortal';
import { useModalScrollLock } from '../../hooks/useModalScrollLock';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  X,
  ShieldCheck,
  FolderSync,
  Sparkles,
} from 'lucide-react';
import {
  getDriveAuthState,
  getCurrentGoogleUser,
  requestDriveAndSheetsPermission,
  testGoogleSpreadsheetConnection,
  getSavedSpreadsheetInfo,
} from '../../services/googleSheetsApi';
import { OFFICIAL_SPREADSHEET_ID } from '../../data/mockData';
import { toast } from 'sonner';

interface GoogleOAuthGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthorized?: () => void;
}

export const GoogleOAuthGuideModal: React.FC<GoogleOAuthGuideModalProps> = ({
  isOpen,
  onClose,
  onAuthorized,
}) => {
  useModalScrollLock(isOpen);

  const [authState, setAuthState] = useState(() => getDriveAuthState());
  const [currentUserEmail, setCurrentUserEmail] = useState<string>(() => getCurrentGoogleUser()?.email || '');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; title?: string; error?: string; latencyMs?: number } | null>(null);

  if (!isOpen) return null;

  const handleAuthorize = async () => {
    setIsAuthenticating(true);
    try {
      const res = await requestDriveAndSheetsPermission();
      const updatedAuth = getDriveAuthState();
      setAuthState(updatedAuth);
      const user = getCurrentGoogleUser();
      if (user?.email || res.userEmail) {
        setCurrentUserEmail(user?.email || res.userEmail || '');
      }
      toast.success('OAuth2 do Google autorizado com sucesso para Planilhas e Drive!');
      if (onAuthorized) onAuthorized();
    } catch (err: unknown) {
      toast.error('Falha na autorização OAuth2', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleTestApi = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const savedInfo = getSavedSpreadsheetInfo();
      const sheetId = savedInfo.spreadsheetId || OFFICIAL_SPREADSHEET_ID;
      const res = await testGoogleSpreadsheetConnection(sheetId);
      setTestResult({
        ok: res.ok,
        title: res.spreadsheetTitle,
        error: res.error,
        latencyMs: res.latencyMs,
      });
      if (res.ok) {
        toast.success(`APIs do Google validadas com sucesso! (${res.latencyMs}ms)`);
      } else {
        toast.error('Erro na validação das APIs', { description: res.error });
      }
    } catch (e: any) {
      setTestResult({ ok: false, error: e?.message || 'Erro de conexão' });
      toast.error('Falha ao testar APIs do Google');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-3 sm:p-3.5 overflow-hidden bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="oauth-guide-title"
          className="modal-shell relative w-full max-w-2xl rounded-3xl flex flex-col max-h-[92dvh] overflow-hidden animate-apple-pop"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="modal-header-surface flex items-center justify-between px-6 py-4.5 shrink-0">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-2xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h2
                  id="oauth-guide-title"
                  className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] truncate tracking-tight"
                >
                  Guia de Autorização OAuth2 do Google
                </h2>
                <p className="text-xs text-[var(--text-muted)] truncate">
                  Configuração de credenciais, escopos e eliminação de erros de permissão no deploy
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-xs"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Body */}
          <div className="modal-scroll-body flex-1 p-3.5 sm:p-3.5 space-y-5 overflow-y-auto">
            {/* Status Card */}
            <div className="p-4.5 rounded-2xl bg-[var(--surface-sunken)] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[var(--action-primary)]" />
                  <span className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wide">
                    Status da Sessão OAuth2
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${
                    authState.hasValidToken
                      ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      : 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                  }`}
                >
                  {authState.hasValidToken ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Token Ativo e Verificado</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Requer Autorização</span>
                    </>
                  )}
                </span>
              </div>

              <div className="text-xs text-[var(--text-muted)] space-y-1">
                <p>
                  Conta Google Conectada:{' '}
                  <strong className="text-[var(--text-primary)] font-semibold">
                    {currentUserEmail || 'Nenhuma conta autenticada nesta sessão'}
                  </strong>
                </p>
                <p className="text-[var(--text-muted)] text-[11px]">
                  Projeto ID: <code className="bg-[var(--surface-elevated)] px-1.5 py-0.5 rounded text-[var(--text-primary)] font-mono">listapiloto2027</code> · Escopos: Google Sheets & Google Drive
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleAuthorize}
                  disabled={isAuthenticating}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
                >
                  <RefreshCw className={`w-4 h-4 ${isAuthenticating ? 'animate-spin' : ''}`} />
                  <span>{isAuthenticating ? 'Autenticando com o Google...' : 'Autorizar / Renovar Acesso OAuth2'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTestApi}
                  disabled={isTesting}
                  className="min-h-[40px] px-4 py-2 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors shadow-xs"
                >
                  <FolderSync className={`w-4 h-4 text-[var(--action-primary)] ${isTesting ? 'animate-spin' : ''}`} />
                  <span>{isTesting ? 'Testando APIs...' : 'Testar Conexão Google Sheets & Drive'}</span>
                </button>
              </div>

              {testResult && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium mt-2 ${
                    testResult.ok
                      ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
                      : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
                  }`}
                >
                  {testResult.ok ? (
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[var(--feedback-success-fg)] shrink-0" />
                      <span>
                        Conexão bem-sucedida! Planilha: <strong>{testResult.title || 'LISTA PILOTO 2027'}</strong> ({testResult.latencyMs}ms)
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-[var(--feedback-danger-fg)] shrink-0" />
                      <span>Falha na conexão: {testResult.error || 'Verifique as permissões da conta.'}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Guia Passo a Passo */}
            <div className="space-y-3">
              <h3 className="font-display text-xs font-bold text-[var(--text-primary)] uppercase tracking-wide flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--action-primary)]" />
                <span>Instruções para Eliminar Erros de Permissão no Deploy</span>
              </h3>

              <div className="grid grid-cols-1 gap-3">
                <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                    1
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] space-y-1">
                    <strong className="text-[var(--text-primary)] font-semibold block">Conecte sua conta oficial da escola</strong>
                    <p>
                      Utilize a conta institucional com acesso à planilha <strong className="text-[var(--text-primary)]">LISTA PILOTO 2027</strong> e à pasta de fotos do Drive (<code className="font-mono text-[11px] text-[var(--text-primary)]">1FzKx1qghv2_WhOjw7ttvbT_rvaTGYPpn</code>).
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                    2
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] space-y-1">
                    <strong className="text-[var(--text-primary)] font-semibold block">Permita os escopos OAuth2 solicitados</strong>
                    <p>
                      O aplicativo solicita acesso estritamente necessário para leitura da planilha oficial, escrita das notas/frequências e varredura das fotos e fichas nominais nas pastas do Google Drive.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold text-xs flex items-center justify-center shrink-0 tabular-nums">
                    3
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] space-y-1">
                    <strong className="text-[var(--text-primary)] font-semibold block">Sincronização garantida em qualquer deploy</strong>
                    <p>
                      Com o token ativo, mesmo após novos deploys no Firebase Hosting ou Cloud Shell, a aplicação autentica instantaneamente e mantém os dados e fotos sincronizados para todos os professores.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="modal-header-surface flex items-center justify-end px-6 py-4 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 py-2 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-xs transition-colors cursor-pointer"
            >
              Concluir Guia OAuth2
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
};
