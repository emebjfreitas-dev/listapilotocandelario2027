import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  FolderSync,
  Cloud,
  Check,
  Table,
  FolderOpen,
} from 'lucide-react';
import {
  getDriveAuthState,
  getCurrentGoogleUser,
  requestDriveAndSheetsPermission,
  testGoogleSpreadsheetConnection,
  getSavedSpreadsheetInfo,
  getSavedPhotosDriveFolderInfo,
  getSavedFichasPdfDriveFolderInfo,
} from '../../services/googleSheetsApi';
import { OFFICIAL_SPREADSHEET_ID } from '../../data/mockData';
import { toast } from 'sonner';
import { WorkspaceDriveRootKey } from './WorkspaceBrowserModal';

interface GoogleCloudConfigSectionProps {
  currentUserEmail: string;
  onOpenWorkspaceBrowser?: (
    section: 'sheets' | 'drive',
    driveTarget?: WorkspaceDriveRootKey
  ) => void;
}

export const GoogleCloudConfigSection: React.FC<GoogleCloudConfigSectionProps> = ({
  currentUserEmail: initialEmail,
  onOpenWorkspaceBrowser,
}) => {
  const [authState, setAuthState] = useState(() => getDriveAuthState());
  const [currentUserEmail, setCurrentUserEmail] = useState<string>(
    () => getCurrentGoogleUser()?.email || initialEmail || ''
  );
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    title?: string;
    error?: string;
    latencyMs?: number;
  } | null>(null);

  const savedSheet = getSavedSpreadsheetInfo();
  const savedPhotosFolder = getSavedPhotosDriveFolderInfo();
  const savedFichasFolder = getSavedFichasPdfDriveFolderInfo();

  useEffect(() => {
    const checkAuth = () => {
      setAuthState(getDriveAuthState());
      const u = getCurrentGoogleUser();
      if (u?.email) setCurrentUserEmail(u.email);
    };
    checkAuth();
    const interval = setInterval(checkAuth, 3000);
    return () => clearInterval(interval);
  }, []);

  const handleForceReauthenticate = async () => {
    setIsAuthenticating(true);
    try {
      const res = await requestDriveAndSheetsPermission();
      const updated = getDriveAuthState();
      setAuthState(updated);
      const u = getCurrentGoogleUser();
      if (u?.email || res.userEmail) {
        setCurrentUserEmail(u?.email || res.userEmail || '');
      }
      toast.success('Re-autorização com o Google Cloud concluída com sucesso!');
    } catch (err: unknown) {
      toast.error('Falha na re-autorização com o Google', {
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleTestConnection = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const sheetId = savedSheet.spreadsheetId || OFFICIAL_SPREADSHEET_ID;
      const res = await testGoogleSpreadsheetConnection(sheetId);
      setTestResult({
        ok: res.ok,
        title: res.spreadsheetTitle,
        error: res.error,
        latencyMs: res.latencyMs,
      });
      if (res.ok) {
        toast.success(`Conexão com a planilha validada com sucesso (${res.latencyMs}ms)!`);
      } else {
        toast.error('Erro na validação da planilha', { description: res.error });
      }
    } catch (e: any) {
      setTestResult({ ok: false, error: e?.message || 'Erro de rede' });
      toast.error('Falha ao testar conexão com o Google Sheets');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Cabeçalho da Seção */}
      <section className="glass-surface-strong rounded-3xl p-3.5 sm:p-3.5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0">
              <Cloud className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)] tracking-tight">
                Configuração Google Cloud
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Status da autenticação OAuth2 e acesso direto às abas da planilha e pastas do Google Drive no aplicativo.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold ${
                authState.hasValidToken
                  ? 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)]'
                  : 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)]'
              }`}
            >
              {authState.hasValidToken ? (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>OAuth2 Ativo &amp; Verificado</span>
                </>
              ) : (
                <>
                  <AlertCircle className="w-4 h-4" />
                  <span>OAuth2 Inativo / Pendente</span>
                </>
              )}
            </span>
          </div>
        </div>

        {/* Detalhes do Status e Projeto & Chaves de API */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                Projeto Google Cloud
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--feedback-success-fg)]">
                <Check className="w-3 h-3" /> Configurado
              </span>
            </div>
            <span className="text-sm font-semibold text-[var(--text-primary)] font-mono block">
              listapiloto2027
            </span>
            <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              ID de provisionamento exclusivo para Google Sheets e Drive.
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Planilha Oficial (Sheets)
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--feedback-success-fg)]">
                  <Check className="w-3 h-3" /> Ativa
                </span>
              </div>
              <span
                className="text-xs font-semibold text-[var(--text-primary)] font-mono truncate block"
                title={savedSheet.spreadsheetId}
              >
                {savedSheet.spreadsheetId || OFFICIAL_SPREADSHEET_ID}
              </span>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Aba Principal: <strong className="text-[var(--text-primary)]">LISTA PILOTO 2027</strong>
              </p>
            </div>

            {onOpenWorkspaceBrowser && (
              <button
                type="button"
                onClick={() => onOpenWorkspaceBrowser('sheets')}
                className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] hover:underline cursor-pointer transition-colors"
              >
                <Table className="w-3.5 h-3.5" />
                <span>Abrir abas no aplicativo →</span>
              </button>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] space-y-2 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                  Pastas do Google Drive
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--feedback-success-fg)]">
                  <Check className="w-3 h-3" /> Conectadas
                </span>
              </div>
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate block">
                Fotos &amp; Fichas Informativas
              </span>
              <p className="text-[11px] text-[var(--text-muted)] truncate">
                Fotos: <code className="font-mono text-[10px]">{savedPhotosFolder.folderId.slice(0, 12)}…</code> · Fichas:{' '}
                <code className="font-mono text-[10px]">{savedFichasFolder.folderId.slice(0, 12)}…</code>
              </p>
            </div>

            {onOpenWorkspaceBrowser && (
              <div className="mt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceBrowser('drive', 'photos')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] hover:underline cursor-pointer transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Abrir Fotos</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWorkspaceBrowser('drive', 'fichas')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] hover:underline cursor-pointer transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Abrir Fichas</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Informações da Conta Conectada */}
        <div className="p-4 rounded-2xl bg-[var(--surface-sunken)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--text-muted)]">
          <div>
            <strong className="text-[var(--text-primary)] font-semibold block">
              Conta Google Autenticada no Navegador:
            </strong>
            <span className="text-[var(--text-secondary)] font-mono">
              {currentUserEmail || 'Nenhuma conta Google ativa no momento.'}
            </span>
          </div>
          <span className="text-[var(--text-muted)] text-[11px]">
            Escopos:{' '}
            <code className="bg-[var(--surface-elevated)] px-2 py-0.5 rounded-md text-[var(--text-primary)] font-mono">spreadsheets</code> ·{' '}
            <code className="bg-[var(--surface-elevated)] px-2 py-0.5 rounded-md text-[var(--text-primary)] font-mono">drive.readonly</code>
          </span>
        </div>

        {/* Ações de Re-autenticação e Teste */}
        <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[var(--action-primary)]" />
              <span>Gerenciamento de Credenciais &amp; Re-autorização</span>
            </h3>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed max-w-xl">
              Caso ocorra algum erro de permissão (403/401) após um novo deploy ou expiração de token, clique em{' '}
              <strong className="text-[var(--text-primary)]">Re-autorizar Acesso</strong> para renovar as credenciais OAuth2 do Google imediatamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={isTesting}
              className="min-h-[42px] px-4 py-2 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors shadow-xs"
            >
              <FolderSync className={`w-4 h-4 text-[var(--action-primary)] ${isTesting ? 'animate-spin' : ''}`} />
              <span>{isTesting ? 'Testando...' : 'Testar Conexão Planilha'}</span>
            </button>

            <button
              type="button"
              onClick={handleForceReauthenticate}
              disabled={isAuthenticating}
              className="min-h-[42px] px-5 py-2 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-xs inline-flex items-center gap-2 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${isAuthenticating ? 'animate-spin' : ''}`} />
              <span>{isAuthenticating ? 'Re-autorizando...' : 'Re-autorizar Acesso'}</span>
            </button>
          </div>
        </div>

        {testResult && (
          <div
            className={`p-4 rounded-2xl text-xs font-medium ${
              testResult.ok
                ? 'bg-[var(--feedback-success-bg)] text-[var(--text-primary)]'
                : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
            }`}
          >
            {testResult.ok ? (
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[var(--feedback-success-fg)] shrink-0" />
                <div>
                  <strong className="text-[var(--feedback-success-fg)]">Conexão bem-sucedida!</strong> Planilha oficial: "
                  {testResult.title || 'LISTA PILOTO 2027'}" respondendo em{' '}
                  <span className="tabular-nums">{testResult.latencyMs}ms</span>.
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 text-[var(--feedback-danger-fg)] shrink-0" />
                <div>
                  <strong>Falha na conexão com o Google:</strong>{' '}
                  {testResult.error || 'Verifique se a conta conectada possui permissão na planilha.'}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
