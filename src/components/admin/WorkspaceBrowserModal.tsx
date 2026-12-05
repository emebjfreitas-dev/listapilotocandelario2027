import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  FileJson,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Table,
  X,
} from 'lucide-react';
import {
  DriveBrowserItem,
  DriveFilePreviewResult,
  SheetTabPreviewResult,
  fetchDriveFilePreview,
  fetchSpreadsheetMetadata,
  getDriveAuthState,
  getSavedBackupDriveFolderInfo,
  getSavedFichasPdfDriveFolderInfo,
  getSavedPhotosDriveFolderInfo,
  getSavedSpreadsheetInfo,
  listDriveFolderContents,
  readSheetTabPreview,
  requestDriveAndSheetsPermission,
} from '../../services/googleSheetsApi';
import { DEFAULT_SHEET_CONFIG, OFFICIAL_PILOT_TAB, OFFICIAL_SPREADSHEET_ID } from '../../data/mockData';
import { ModalPortal } from '../ui/ModalPortal';
import { PdfCanvasViewer } from '../ui/PdfCanvasViewer';
import { useModalScrollLock } from '../../hooks/useModalScrollLock';

export type WorkspaceBrowserSection = 'sheets' | 'drive';
export type WorkspaceDriveRootKey = 'photos' | 'fichas' | 'backups' | 'root';

interface WorkspaceBrowserModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSection?: WorkspaceBrowserSection;
  initialDriveTarget?: WorkspaceDriveRootKey;
  initialTabTitle?: string;
}

interface BreadcrumbNode {
  id: string;
  name: string;
}

const formatFileSize = (bytes?: number): string => {
  if (!bytes || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatDateShort = (iso?: string): string => {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const WorkspaceBrowserModal: React.FC<WorkspaceBrowserModalProps> = ({
  isOpen,
  onClose,
  initialSection = 'sheets',
  initialDriveTarget = 'photos',
  initialTabTitle,
}) => {
  useModalScrollLock(isOpen);

  const [activeSection, setActiveSection] = useState<WorkspaceBrowserSection>(initialSection);
  const [authState, setAuthState] = useState(() => getDriveAuthState());
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  // Google Sheets state
  const savedSheet = useMemo(() => getSavedSpreadsheetInfo(), [isOpen]);
  const spreadsheetId = savedSheet.spreadsheetId || OFFICIAL_SPREADSHEET_ID;
  const [sheetTitle, setSheetTitle] = useState<string>(savedSheet.title || 'Planilha Oficial 2027');
  const [spreadsheetUrl, setSpreadsheetUrl] = useState<string>(savedSheet.fullUrl);
  const [tabTitles, setTabTitles] = useState<string[]>(() =>
    DEFAULT_SHEET_CONFIG.tabs.map((t) => t.name)
  );
  const [selectedTab, setSelectedTab] = useState<string>(initialTabTitle || OFFICIAL_PILOT_TAB);
  const [rowLimit, setRowLimit] = useState<number>(250);
  const [sheetSearch, setSheetSearch] = useState<string>('');
  const [isLoadingSheetMeta, setIsLoadingSheetMeta] = useState(false);
  const [isLoadingTabRows, setIsLoadingTabRows] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [tabPreview, setTabPreview] = useState<SheetTabPreviewResult | null>(null);

  // Google Drive state
  const driveRoots = useMemo(() => {
    const photos = getSavedPhotosDriveFolderInfo();
    const fichas = getSavedFichasPdfDriveFolderInfo();
    const backups = getSavedBackupDriveFolderInfo();
    return {
      photos: {
        id: photos.folderId,
        name: 'Fotos Estudantes',
        url: photos.folderUrl,
      },
      fichas: {
        id: fichas.folderId,
        name: 'Fichas Informativas PDF',
        url: fichas.folderUrl,
      },
      backups: {
        id: backups.folderId || 'root',
        name: backups.folderName || 'Backups JSON',
        url: backups.folderUrl || 'https://drive.google.com/drive/my-drive',
      },
      root: {
        id: 'root',
        name: 'Meu Drive',
        url: 'https://drive.google.com/drive/my-drive',
      },
    };
  }, [isOpen]);

  const [selectedRootKey, setSelectedRootKey] = useState<WorkspaceDriveRootKey>(initialDriveTarget);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbNode[]>(() => {
    const target = driveRoots[initialDriveTarget];
    return [{ id: target.id, name: target.name }];
  });
  const [driveSearch, setDriveSearch] = useState<string>('');
  const [driveItems, setDriveItems] = useState<DriveBrowserItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<DriveBrowserItem | null>(null);
  const [filePreview, setFilePreview] = useState<DriveFilePreviewResult | null>(null);
  const [isLoadingFilePreview, setIsLoadingFilePreview] = useState(false);
  const [filePreviewError, setFilePreviewError] = useState<string | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);

  const revokeActivePreviewUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      revokeActivePreviewUrl();
      return;
    }
    setActiveSection(initialSection);
    setSelectedRootKey(initialDriveTarget);
    const rootTarget = driveRoots[initialDriveTarget];
    setBreadcrumbs([{ id: rootTarget.id, name: rootTarget.name }]);
    if (initialTabTitle) {
      setSelectedTab(initialTabTitle);
    }
    setAuthState(getDriveAuthState());
    setSelectedFile(null);
    setFilePreview(null);
    setFilePreviewError(null);
  }, [isOpen, initialSection, initialDriveTarget, initialTabTitle, driveRoots, revokeActivePreviewUrl]);

  useEffect(() => {
    return () => {
      revokeActivePreviewUrl();
    };
  }, [revokeActivePreviewUrl]);

  const loadTabData = useCallback(
    async (tabToLoad: string, limitToLoad: number) => {
      if (!tabToLoad) return;
      setIsLoadingTabRows(true);
      setSheetError(null);
      try {
        const result = await readSheetTabPreview(spreadsheetId, tabToLoad, limitToLoad);
        setTabPreview(result);
      } catch (err: unknown) {
        setTabPreview(null);
        setSheetError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoadingTabRows(false);
      }
    },
    [spreadsheetId]
  );

  const loadSheetMetadataAndActiveTab = useCallback(
    async (preferredTab?: string) => {
      setIsLoadingSheetMeta(true);
      setSheetError(null);
      try {
        const meta = await fetchSpreadsheetMetadata(spreadsheetId);
        setSheetTitle(meta.title || savedSheet.title);
        setSpreadsheetUrl(meta.spreadsheetUrl || savedSheet.fullUrl);
        const resolvedTabs =
          meta.sheetTitles && meta.sheetTitles.length > 0
            ? meta.sheetTitles
            : DEFAULT_SHEET_CONFIG.tabs.map((t) => t.name);
        setTabTitles(resolvedTabs);

        const nextTab =
          preferredTab && resolvedTabs.includes(preferredTab)
            ? preferredTab
            : resolvedTabs.includes(selectedTab)
            ? selectedTab
            : resolvedTabs[0] || OFFICIAL_PILOT_TAB;
        setSelectedTab(nextTab);
        await loadTabData(nextTab, rowLimit);
      } catch (err: unknown) {
        setSheetError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoadingSheetMeta(false);
      }
    },
    [spreadsheetId, savedSheet.title, savedSheet.fullUrl, selectedTab, rowLimit, loadTabData]
  );

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] || {
    id: driveRoots[selectedRootKey].id,
    name: driveRoots[selectedRootKey].name,
  };

  const loadDriveFolder = useCallback(
    async (folderId: string, query?: string) => {
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const items = await listDriveFolderContents(folderId, query);
        setDriveItems(items);
      } catch (err: unknown) {
        setDriveItems([]);
        setDriveError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoadingDrive(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!isOpen) return;
    if (activeSection === 'sheets') {
      void loadSheetMetadataAndActiveTab(initialTabTitle || selectedTab);
    } else {
      void loadDriveFolder(currentFolder.id, driveSearch);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeSection]);

  const handleAuthorizeGoogle = async () => {
    setIsAuthorizing(true);
    try {
      const res = await requestDriveAndSheetsPermission();
      const nextAuth = getDriveAuthState();
      setAuthState(nextAuth);
      if (res.success) {
        if (activeSection === 'sheets') {
          await loadSheetMetadataAndActiveTab(selectedTab);
        } else {
          await loadDriveFolder(currentFolder.id, driveSearch);
        }
      }
    } finally {
      setIsAuthorizing(false);
    }
  };

  const handleSelectSheetTab = (tab: string) => {
    setSelectedTab(tab);
    void loadTabData(tab, rowLimit);
  };

  const handleChangeRowLimit = (limit: number) => {
    setRowLimit(limit);
    void loadTabData(selectedTab, limit);
  };

  const handleSelectDriveRoot = (key: WorkspaceDriveRootKey) => {
    const target = driveRoots[key];
    setSelectedRootKey(key);
    setBreadcrumbs([{ id: target.id, name: target.name }]);
    setDriveSearch('');
    setSelectedFile(null);
    revokeActivePreviewUrl();
    setFilePreview(null);
    setFilePreviewError(null);
    void loadDriveFolder(target.id, '');
  };

  const handleOpenDriveFolder = (folder: DriveBrowserItem) => {
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    setSelectedFile(null);
    revokeActivePreviewUrl();
    setFilePreview(null);
    setFilePreviewError(null);
    void loadDriveFolder(folder.id, '');
  };

  const handleClickBreadcrumb = (index: number) => {
    const nextTrail = breadcrumbs.slice(0, index + 1);
    const target = nextTrail[nextTrail.length - 1];
    setBreadcrumbs(nextTrail);
    setSelectedFile(null);
    revokeActivePreviewUrl();
    setFilePreview(null);
    setFilePreviewError(null);
    void loadDriveFolder(target.id, driveSearch);
  };

  const handlePreviewDriveFile = async (item: DriveBrowserItem) => {
    setSelectedFile(item);
    revokeActivePreviewUrl();
    setFilePreview(null);
    setFilePreviewError(null);
    setIsLoadingFilePreview(true);
    try {
      const preview = await fetchDriveFilePreview(item.id, item.mimeType);
      activeObjectUrlRef.current = preview.objectUrl;
      setFilePreview(preview);
    } catch (err: unknown) {
      setFilePreviewError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingFilePreview(false);
    }
  };

  const filteredSheetRows = useMemo(() => {
    if (!tabPreview) return [];
    const q = sheetSearch.trim().toLowerCase();
    if (!q) return tabPreview.rows;
    return tabPreview.rows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q))
    );
  }, [tabPreview, sheetSearch]);

  const handleExportTabCsv = () => {
    if (!tabPreview || tabPreview.headers.length === 0) return;
    const esc = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const csvLines = [
      tabPreview.headers.map(esc).join(';'),
      ...filteredSheetRows.map((row) => row.map(esc).join(';')),
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedTab.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const renderDriveFileIcon = (item: DriveBrowserItem) => {
    if (item.isFolder) {
      return <Folder className="w-4 h-4 text-[var(--action-primary)] shrink-0" />;
    }
    const m = item.mimeType.toLowerCase();
    if (m.startsWith('image/')) {
      return <ImageIcon className="w-4 h-4 text-[var(--feedback-success-fg)] shrink-0" />;
    }
    if (m.includes('spreadsheet') || m.includes('csv')) {
      return <FileSpreadsheet className="w-4 h-4 text-[var(--feedback-success-fg)] shrink-0" />;
    }
    if (m.includes('json')) {
      return <FileJson className="w-4 h-4 text-[var(--feedback-warning-fg)] shrink-0" />;
    }
    if (m.includes('pdf') || m.includes('document')) {
      return <FileText className="w-4 h-4 text-[var(--feedback-danger-fg)] shrink-0" />;
    }
    return <File className="w-4 h-4 text-[var(--text-muted)] shrink-0" />;
  };

  const currentFolderExternalUrl =
    currentFolder.id === 'root'
      ? 'https://drive.google.com/drive/my-drive'
      : `https://drive.google.com/drive/folders/${currentFolder.id}`;

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-2 sm:p-4 overflow-hidden bg-slate-950/40 backdrop-blur-xs animate-backdrop-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="workspace-browser-title"
          className="modal-shell relative w-full max-w-6xl rounded-3xl flex flex-col h-[92dvh] overflow-hidden animate-apple-pop text-[var(--text-primary)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Cabeçalho Semi-Glass */}
          <div className="modal-header-surface px-5 py-4 sm:px-6 flex flex-col gap-3 shrink-0">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[var(--action-primary)] text-[var(--text-on-primary)] flex items-center justify-center shrink-0">
                  {activeSection === 'sheets' ? (
                    <FileSpreadsheet className="w-5 h-5" />
                  ) : (
                    <HardDrive className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2
                    id="workspace-browser-title"
                    className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight truncate"
                  >
                    Planilhas, Abas &amp; Google Drive no App
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {activeSection === 'sheets'
                      ? `${sheetTitle} · Visualização direta de abas e registros`
                      : `Navegador integrado · ${currentFolder.name}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAuthorizeGoogle}
                  disabled={isAuthorizing}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    authState.hasValidToken
                      ? 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--feedback-success-fg)] shadow-xs'
                      : 'bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)]'
                  }`}
                >
                  <KeyRound className={`w-3.5 h-3.5 ${isAuthorizing ? 'animate-spin' : ''}`} />
                  <span>
                    {isAuthorizing
                      ? 'Autorizando...'
                      : authState.hasValidToken
                      ? 'Google Conectado'
                      : 'Autorizar Google'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-9 h-9 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors cursor-pointer shrink-0 shadow-xs"
                  aria-label="Fechar navegador de planilhas e Drive"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Alternador Planilhas & Abas vs Google Drive */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="ios-segmented inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setActiveSection('sheets')}
                  className={`ios-segmented-item inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    activeSection === 'sheets' ? 'ios-segmented-item-active-light' : ''
                  }`}
                >
                  <Table className="w-3.5 h-3.5" />
                  <span>Planilhas &amp; Abas ({tabTitles.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSection('drive')}
                  className={`ios-segmented-item inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    activeSection === 'drive' ? 'ios-segmented-item-active-light' : ''
                  }`}
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Google Drive &amp; Arquivos</span>
                </button>
              </div>

              {activeSection === 'sheets' ? (
                <a
                  href={spreadsheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] hover:underline inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <span>Abrir no Google Sheets</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <a
                  href={currentFolderExternalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-medium text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] hover:underline inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <span>Abrir pasta no Google Drive</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          </div>

          {/* Conteúdo Principal */}
          {activeSection === 'sheets' ? (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Barra de Abas e Busca */}
              <div className="px-5 py-3.5 space-y-3 shrink-0">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {tabTitles.map((tab) => {
                    const isActive = tab === selectedTab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => handleSelectSheetTab(tab)}
                        className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold'
                            : 'bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
                        }`}
                      >
                        {tab}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={sheetSearch}
                      onChange={(e) => setSheetSearch(e.target.value)}
                      placeholder={`Buscar na aba "${selectedTab}"...`}
                      className="w-full min-h-[38px] pl-10 pr-8 rounded-full bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] text-xs sm:text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors shadow-2xs"
                    />
                    {sheetSearch && (
                      <button
                        type="button"
                        onClick={() => setSheetSearch('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                        aria-label="Limpar busca na planilha"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="ios-segmented inline-flex items-center">
                      {[100, 250, 500].map((lim) => (
                        <button
                          key={lim}
                          type="button"
                          onClick={() => handleChangeRowLimit(lim)}
                          className={`ios-segmented-item text-xs tabular-nums cursor-pointer ${
                            rowLimit === lim ? 'ios-segmented-item-active-light' : ''
                          }`}
                        >
                          {lim} linhas
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => void loadSheetMetadataAndActiveTab(selectedTab)}
                      disabled={isLoadingSheetMeta || isLoadingTabRows}
                      className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[var(--action-primary)] ${
                          isLoadingSheetMeta || isLoadingTabRows ? 'animate-spin' : ''
                        }`}
                      />
                      <span>Atualizar</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleExportTabCsv}
                      disabled={!tabPreview || tabPreview.headers.length === 0}
                      className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap transition-colors"
                    >
                      <Download className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                      <span>Baixar CSV</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Grade da Aba */}
              <div className="flex-1 min-h-0 overflow-auto px-5 pb-5">
                {sheetError ? (
                  <div className="p-3.5 rounded-2xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <p className="font-display text-sm font-bold">
                          Não foi possível abrir a aba "{selectedTab}"
                        </p>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{sheetError}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleAuthorizeGoogle}
                      disabled={isAuthorizing}
                      className="min-h-[38px] px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Autorizar Conta Google Agora</span>
                    </button>
                  </div>
                ) : isLoadingSheetMeta || isLoadingTabRows ? (
                  <div className="h-64 rounded-2xl bg-[var(--surface-sunken)] flex flex-col items-center justify-center gap-2.5 text-xs font-medium text-[var(--text-muted)]">
                    <Loader2 className="w-6 h-6 text-[var(--action-primary)] animate-spin" />
                    <span>Carregando dados da aba "{selectedTab}"...</span>
                  </div>
                ) : !tabPreview || tabPreview.headers.length === 0 ? (
                  <div className="h-64 rounded-2xl bg-[var(--surface-sunken)] flex flex-col items-center justify-center gap-2 text-center p-3.5">
                    <Table className="w-7 h-7 text-[var(--text-muted)]" />
                    <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                      A aba "{selectedTab}" está vazia no momento
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Selecione outra aba acima ou verifique a planilha oficial.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] tabular-nums px-1">
                      <span>
                        Aba <strong className="text-[var(--text-primary)]">{tabPreview.tabTitle}</strong> ·{' '}
                        {filteredSheetRows.length} de {tabPreview.rows.length} linha(s) ·{' '}
                        {tabPreview.headers.length} coluna(s)
                      </span>
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        ID: {tabPreview.spreadsheetId}
                      </span>
                    </div>

                    <div className="rounded-2xl overflow-x-auto bg-[var(--surface-base)] shadow-[var(--shadow-card)]">
                      <table className="w-full text-left text-[12px] tabular-nums">
                        <thead className="bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-semibold sticky top-0 z-10">
                          <tr>
                            <th className="py-2.5 px-3 w-12 text-center">#</th>
                            {tabPreview.headers.map((header, colIdx) => (
                              <th
                                key={`${colIdx}-${header}`}
                                className="py-2.5 px-3 whitespace-nowrap"
                              >
                                {header || `Coluna ${colIdx + 1}`}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredSheetRows.map((row, rowIdx) => (
                            <tr
                              key={rowIdx}
                              className="glass-table-row transition-colors"
                            >
                              <td className="py-2 px-3 text-center text-[var(--text-muted)] tabular-nums">
                                {rowIdx + 1}
                              </td>
                              {tabPreview.headers.map((_, colIdx) => (
                                <td
                                  key={colIdx}
                                  className="py-2 px-3 text-[var(--text-primary)] max-w-[260px] truncate"
                                  title={row[colIdx] || ''}
                                >
                                  {row[colIdx] || '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0">
              {/* Atalhos das Pastas Oficiais + Busca + Breadcrumb */}
              <div className="px-5 py-3.5 space-y-3 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'photos', label: 'Fotos Estudantes' },
                      { key: 'fichas', label: 'Fichas Informativas PDF' },
                      { key: 'backups', label: 'Backups JSON' },
                      { key: 'root', label: 'Meu Drive' },
                    ] as const
                  ).map((rootBtn) => {
                    const active = selectedRootKey === rootBtn.key;
                    return (
                      <button
                        key={rootBtn.key}
                        type="button"
                        onClick={() => handleSelectDriveRoot(rootBtn.key)}
                        className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold'
                            : 'bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
                        }`}
                      >
                        {rootBtn.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <nav
                    aria-label="Caminho da pasta no Google Drive"
                    className="flex flex-wrap items-center gap-1 text-xs text-[var(--text-muted)] min-w-0"
                  >
                    {breadcrumbs.map((node, idx) => {
                      const isLast = idx === breadcrumbs.length - 1;
                      return (
                        <React.Fragment key={`${node.id}-${idx}`}>
                          {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />}
                          <button
                            type="button"
                            onClick={() => handleClickBreadcrumb(idx)}
                            className={`px-2 py-1 rounded-lg transition-colors cursor-pointer truncate max-w-[180px] ${
                              isLast
                                ? 'font-semibold text-[var(--text-primary)] bg-[var(--surface-sunken)]'
                                : 'text-[var(--action-primary)] hover:bg-[var(--surface-sunken)]'
                            }`}
                          >
                            {node.name}
                          </button>
                        </React.Fragment>
                      );
                    })}
                  </nav>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void loadDriveFolder(currentFolder.id, driveSearch);
                    }}
                    className="flex items-center gap-2 shrink-0"
                  >
                    <div className="relative w-56 sm:w-64">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={driveSearch}
                        onChange={(e) => setDriveSearch(e.target.value)}
                        placeholder="Buscar arquivo nesta pasta..."
                        className="w-full min-h-[36px] pl-9 pr-7 rounded-full bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors shadow-2xs"
                      />
                      {driveSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setDriveSearch('');
                            void loadDriveFolder(currentFolder.id, '');
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                          aria-label="Limpar busca no Drive"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void loadDriveFolder(currentFolder.id, driveSearch)}
                      disabled={isLoadingDrive}
                      className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[var(--action-primary)] ${isLoadingDrive ? 'animate-spin' : ''}`}
                      />
                      <span>Atualizar</span>
                    </button>
                  </form>
                </div>
              </div>

              {/* Lista de Arquivos + Visualizador Integrado */}
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 px-5 pb-5 overflow-hidden">
                {/* Coluna Esquerda: Lista de Pastas e Arquivos */}
                <div className="lg:col-span-6 overflow-y-auto rounded-2xl bg-[var(--surface-sunken)] p-2.5 space-y-1.5 min-h-[220px]">
                  {driveError ? (
                    <div className="p-3.5 rounded-2xl bg-[var(--surface-elevated)] text-[var(--feedback-danger-fg)] space-y-3">
                      <div className="flex items-start gap-2.5">
                        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="font-display text-sm font-bold">
                            Autorização necessária para navegar no Drive
                          </p>
                          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{driveError}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleAuthorizeGoogle}
                        disabled={isAuthorizing}
                        className="min-h-[38px] px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>Autorizar Google Drive</span>
                      </button>
                    </div>
                  ) : isLoadingDrive ? (
                    <div className="h-56 flex flex-col items-center justify-center gap-2 text-xs font-medium text-[var(--text-muted)]">
                      <Loader2 className="w-5 h-5 text-[var(--action-primary)] animate-spin" />
                      <span>Listando pastas e arquivos...</span>
                    </div>
                  ) : driveItems.length === 0 ? (
                    <div className="h-56 flex flex-col items-center justify-center gap-2 text-center p-3.5">
                      <FolderOpen className="w-7 h-7 text-[var(--text-muted)]" />
                      <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Nenhum arquivo encontrado nesta pasta
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Altere a pasta acima ou limpe o termo de busca.
                      </p>
                    </div>
                  ) : (
                    driveItems.map((item) => {
                      const isSelected = selectedFile?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (item.isFolder) {
                              handleOpenDriveFolder(item);
                            } else {
                              void handlePreviewDriveFile(item);
                            }
                          }}
                          className={`w-full text-left px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                              : 'bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                isSelected ? 'bg-white/20 text-[var(--text-on-primary)]' : 'bg-[var(--surface-sunken)]'
                              }`}
                            >
                              {renderDriveFileIcon(item)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs sm:text-[13px] font-medium truncate">
                                {item.name}
                              </p>
                              <p
                                className={`text-[11px] tabular-nums truncate ${
                                  isSelected ? 'text-white/80' : 'text-[var(--text-muted)]'
                                }`}
                              >
                                {item.isFolder
                                  ? 'Pasta'
                                  : `${formatFileSize(item.sizeBytes)} · ${formatDateShort(
                                      item.modifiedTime
                                    )}`}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              isSelected ? 'text-[var(--text-on-primary)]' : 'text-[var(--action-primary)]'
                            }`}
                          >
                            {item.isFolder ? 'Abrir →' : 'Visualizar'}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Coluna Direita: Visualizador Direto no App */}
                <div className="lg:col-span-6 overflow-y-auto rounded-2xl bg-[var(--surface-sunken)] p-4 flex flex-col min-h-[240px]">
                  {!selectedFile ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 p-3.5">
                      <FileText className="w-8 h-8 text-[var(--text-muted)]" />
                      <p className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Selecione um arquivo para abrir no app
                      </p>
                      <p className="text-xs text-[var(--text-muted)] max-w-xs leading-relaxed">
                        Fotos de alunos, fichas em PDF, planilhas exportadas e backups JSON são exibidos diretamente aqui sem precisar sair do sistema.
                      </p>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col gap-3 min-h-0">
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-elevated)] rounded-xl px-3.5 py-2.5 shrink-0 shadow-2xs">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-semibold text-[var(--text-primary)] truncate">
                            {selectedFile.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)] tabular-nums truncate">
                            {formatFileSize(selectedFile.sizeBytes)} ·{' '}
                            {formatDateShort(selectedFile.modifiedTime)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {filePreview && (
                            <a
                              href={filePreview.objectUrl}
                              download={
                                filePreview.isGoogleWorkspaceDoc
                                  ? `${selectedFile.name}.pdf`
                                  : selectedFile.name
                              }
                              className="min-h-[32px] px-3 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Baixar</span>
                            </a>
                          )}

                          <a
                            href={selectedFile.webViewLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[32px] px-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--action-primary-soft)] text-[var(--action-primary)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                          >
                            <span>Drive</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>

                      {isLoadingFilePreview ? (
                        <div className="flex-1 bg-[var(--surface-elevated)] rounded-xl flex flex-col items-center justify-center gap-2 text-xs font-medium text-[var(--text-muted)] min-h-[260px]">
                          <Loader2 className="w-5 h-5 text-[var(--action-primary)] animate-spin" />
                          <span>Carregando visualização segura...</span>
                        </div>
                      ) : filePreviewError ? (
                        <div className="p-4 rounded-xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] text-xs space-y-2">
                          <p className="font-semibold">Erro ao abrir visualização no app</p>
                          <p className="text-[var(--text-secondary)]">{filePreviewError}</p>
                        </div>
                      ) : filePreview ? (
                        <div className="flex-1 bg-[var(--surface-elevated)] rounded-xl p-2 flex flex-col min-h-[280px] overflow-hidden">
                          {filePreview.mimeType.startsWith('image/') ? (
                            <div className="flex-1 flex items-center justify-center bg-[var(--surface-sunken)] rounded-lg p-2 overflow-auto">
                              <img loading="lazy" decoding="async"
                                src={filePreview.objectUrl}
                                alt={selectedFile.name}
                                className="max-w-full max-h-[420px] object-contain rounded-lg"
                              />
                            </div>
                          ) : filePreview.textContent !== undefined ? (
                            <pre className="flex-1 p-3 rounded-lg bg-[var(--surface-sunken)] text-[11.5px] font-mono text-[var(--text-primary)] overflow-auto whitespace-pre-wrap break-words max-h-[440px]">
                              {filePreview.textContent}
                            </pre>
                          ) : filePreview.mimeType.includes('pdf') ? (
                            <div className="w-full flex-1 min-h-[420px] rounded-lg overflow-hidden flex flex-col">
                              <PdfCanvasViewer
                                pdfUrl={filePreview.objectUrl}
                                title={selectedFile.name}
                                externalFallbackUrl={selectedFile.webViewLink}
                                className="flex-1"
                              />
                            </div>
                          ) : (
                            <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-3.5">
                              <File className="w-8 h-8 text-[var(--text-muted)]" />
                              <p className="text-xs text-[var(--text-muted)]">
                                Pré-visualização direta indisponível para o formato ({filePreview.mimeType}). Use o botão Baixar acima.
                              </p>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
