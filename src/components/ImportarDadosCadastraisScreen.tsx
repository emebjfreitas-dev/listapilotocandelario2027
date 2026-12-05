import React, { useMemo, useRef, useState } from 'react';
import { AuthorizedUser, ClassGroup, UserRole } from '../types';
import {
  addSecurityAuditLog,
  isStrictSchoolAdmin,
  pushClassesToServer,
  saveStoredClasses,
} from '../services/db';
import {
  fetchSpreadsheetMetadata,
  findOptionalSheetTab,
  getAccessToken,
  getSavedSpreadsheetInfo,
  requestDriveAndSheetsPermission,
} from '../services/googleSheetsApi';
import {
  CadastralMergeMode,
  CadastralParseSummary,
  ParsedDadosMatriculaSummary,
  ParsedDadosPessoaisRecord,
  detectSedSheetKind,
  mergeCadastralDataIntoClasses,
  parseDadosMatriculaMatrix,
  parseDadosPessoaisMatrix,
  parseDelimitedTextToMatrix,
} from '../utils/sedCadastralIntegrator';
import { PaginationBar } from './ui/PaginationBar';
import { toast } from 'sonner';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardPaste,
  CloudDownload,
  FileSpreadsheet,
  Lock,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';

interface ImportarDadosCadastraisScreenProps {
  classes: ClassGroup[];
  userRole: UserRole;
  userEmail: string;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  onUpdateClasses: (updatedClasses: ClassGroup[]) => void;
  onBack: () => void;
  embedded?: boolean;
}

const PREVIEW_PAGE_SIZE = 15;

const decodeFileText = async (file: File): Promise<string> => {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('windows-1252').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
};

export const ImportarDadosCadastraisScreen: React.FC<ImportarDadosCadastraisScreenProps> = ({
  classes,
  userRole,
  userEmail,
  teacherRoleType,
  onUpdateClasses,
  onBack,
  embedded = false,
}) => {
  const isStrictAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, userEmail);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsing, setIsParsing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [isLoadingSheets, setIsLoadingSheets] = useState(false);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const [pessoaisFileLabel, setPessoaisFileLabel] = useState<string>('');
  const [matriculasFileLabel, setMatriculasFileLabel] = useState<string>('');
  const [parsedPessoais, setParsedPessoais] =
    useState<CadastralParseSummary<ParsedDadosPessoaisRecord> | null>(null);
  const [parsedMatriculas, setParsedMatriculas] =
    useState<CadastralParseSummary<ParsedDadosMatriculaSummary> | null>(null);

  const [mergeMode, setMergeMode] = useState<CadastralMergeMode>('fill_missing');
  const [searchTerm, setSearchTerm] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const mergePreview = useMemo(() => {
    if (!parsedPessoais && !parsedMatriculas) return null;
    return mergeCadastralDataIntoClasses(classes, parsedPessoais, parsedMatriculas, {
      mode: mergeMode,
    });
  }, [classes, parsedPessoais, parsedMatriculas, mergeMode]);

  const filteredChanges = useMemo(() => {
    const items = mergePreview?.stats.sampleChanges || [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.studentName.toLowerCase().includes(q) ||
        item.ra.toLowerCase().includes(q) ||
        item.className.toLowerCase().includes(q) ||
        item.updatedFields.some((f) => f.toLowerCase().includes(q))
    );
  }, [mergePreview, searchTerm]);

  const totalPreviewPages = Math.max(1, Math.ceil(filteredChanges.length / PREVIEW_PAGE_SIZE));
  const safePreviewPage = Math.min(previewPage, totalPreviewPages);
  const pagedChanges = useMemo(() => {
    const start = (safePreviewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredChanges.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredChanges, safePreviewPage]);

  const processMatrixInput = (rows: unknown[][], sourceLabel: string) => {
    const kind = detectSedSheetKind(rows);
    if (kind === 'dados_pessoais') {
      const parsed = parseDadosPessoaisMatrix(rows);
      setParsedPessoais(parsed);
      setPessoaisFileLabel(sourceLabel);
      setPreviewPage(1);
      return { kind, uniqueCount: parsed.uniqueRecordsCount, totalRows: parsed.totalRowsRead };
    }
    if (kind === 'dados_matricula') {
      const parsed = parseDadosMatriculaMatrix(rows);
      setParsedMatriculas(parsed);
      setMatriculasFileLabel(sourceLabel);
      setPreviewPage(1);
      return { kind, uniqueCount: parsed.uniqueRecordsCount, totalRows: parsed.totalRowsRead };
    }
    return { kind: 'unknown' as const, uniqueCount: 0, totalRows: 0 };
  };

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setIsParsing(true);
    setFeedback(null);
    try {
      const loadedMessages: string[] = [];
      let unrecognizedCount = 0;

      for (const file of files) {
        const text = await decodeFileText(file);
        const matrix = parseDelimitedTextToMatrix(text);
        if (matrix.length < 2) {
          unrecognizedCount++;
          continue;
        }
        const res = processMatrixInput(matrix, file.name);
        if (res.kind === 'dados_pessoais') {
          loadedMessages.push(
            `Dados Pessoais (${file.name}): ${res.uniqueCount} RA(s) únicos de ${res.totalRows} linhas`
          );
        } else if (res.kind === 'dados_matricula') {
          loadedMessages.push(
            `Dados de Matrícula (${file.name}): ${res.uniqueCount} RA(s) consolidados de ${res.totalRows} registros`
          );
        } else {
          unrecognizedCount++;
        }
      }

      if (loadedMessages.length > 0) {
        setFeedback({
          type: 'success',
          text: loadedMessages.join(' · '),
        });
      } else if (unrecognizedCount > 0) {
        setFeedback({
          type: 'error',
          text: 'Cabeçalho não reconhecido. Envie CSV/TSV exportado das abas "Dados Pessoais" ou "Dados de Matrícula" da SED.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Falha ao ler arquivo cadastral: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setIsParsing(false);
    }
  };

  const handleProcessPastedText = () => {
    if (!pasteText.trim()) return;
    setIsParsing(true);
    setFeedback(null);
    try {
      const matrix = parseDelimitedTextToMatrix(pasteText);
      const res = processMatrixInput(matrix, 'Texto Colado (SED)');
      if (res.kind === 'dados_pessoais') {
        setFeedback({
          type: 'success',
          text: `Dados Pessoais interpretados: ${res.uniqueCount} RA(s) únicos.`,
        });
        setPasteText('');
        setShowPasteBox(false);
      } else if (res.kind === 'dados_matricula') {
        setFeedback({
          type: 'success',
          text: `Dados de Matrícula interpretados: ${res.uniqueCount} RA(s) consolidados.`,
        });
        setPasteText('');
        setShowPasteBox(false);
      } else {
        setFeedback({
          type: 'error',
          text: 'Não foi possível identificar as colunas de "Dados Pessoais" ou "Dados de Matrícula" no texto colado.',
        });
      }
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadFromConnectedGoogleSheet = async () => {
    setIsLoadingSheets(true);
    setFeedback(null);
    try {
      let token = await getAccessToken();
      if (!token) {
        const authRes = await requestDriveAndSheetsPermission();
        if (authRes.success && authRes.accessToken) {
          token = authRes.accessToken;
        }
      }
      if (!token) {
        setFeedback({
          type: 'error',
          text: 'Autorize o acesso Google para ler as abas da planilha conectada.',
        });
        return;
      }

      const { spreadsheetId } = getSavedSpreadsheetInfo();
      const meta = await fetchSpreadsheetMetadata(spreadsheetId, true);
      const pTab = findOptionalSheetTab(meta.sheetTitles, [
        'Dados Pessoais',
        'Dados_Pessoais',
        'SED Dados Pessoais',
      ]);
      const mTab = findOptionalSheetTab(meta.sheetTitles, [
        'Dados de Matrícula',
        'Dados de Matricula',
        'Dados_Matricula',
        'Dados de Matriculas',
      ]);

      if (!pTab && !mTab) {
        setFeedback({
          type: 'error',
          text: 'As abas "Dados Pessoais" e "Dados de Matrícula" não foram encontradas na planilha Google vinculada.',
        });
        return;
      }

      const ranges: string[] = [];
      if (pTab) ranges.push(`'${pTab.replace(/'/g, "''")}'!A1:BF3000`);
      if (mTab) ranges.push(`'${mTab.replace(/'/g, "''")}'!A1:AJ8000`);

      const res = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values:batchGet?${ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join('&')}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          cache: 'no-store',
        }
      );

      if (!res.ok) {
        throw new Error(`Erro ao consultar abas Google Sheets (${res.status})`);
      }

      const data = await res.json();
      const valueRanges: Array<{ values?: unknown[][] }> = data.valueRanges || [];
      let idx = 0;
      const messages: string[] = [];

      if (pTab) {
        const rows = valueRanges[idx++]?.values || [];
        const parsed = parseDadosPessoaisMatrix(rows);
        setParsedPessoais(parsed);
        setPessoaisFileLabel(`Google Sheets · ${pTab}`);
        messages.push(`${pTab}: ${parsed.uniqueRecordsCount} RA(s)`);
      }

      if (mTab) {
        const rows = valueRanges[idx++]?.values || [];
        const parsed = parseDadosMatriculaMatrix(rows);
        setParsedMatriculas(parsed);
        setMatriculasFileLabel(`Google Sheets · ${mTab}`);
        messages.push(`${mTab}: ${parsed.uniqueRecordsCount} RA(s)`);
      }

      setPreviewPage(1);
      setFeedback({
        type: 'success',
        text: `Abas lidas com sucesso (${messages.join(' · ')}). Revise a prévia abaixo antes de aplicar.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Falha ao ler abas da planilha Google: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setIsLoadingSheets(false);
    }
  };

  const handleApplyIntegration = async () => {
    if (!isStrictAdmin || !mergePreview) return;
    setIsApplying(true);
    try {
      const { updatedClasses, stats } = mergePreview;
      saveStoredClasses(updatedClasses);
      onUpdateClasses(updatedClasses);
      await pushClassesToServer(updatedClasses);

      addSecurityAuditLog({
        userEmail,
        userName: 'Equipe Administrativa',
        userRole: 'admin',
        eventType: 'JSON_DATA_IMPORT_APPLIED',
        actionTitle: 'Integração Cadastral SED (Dados Pessoais & Matrícula)',
        details: `${stats.studentsUpdated} estudante(s) atualizados (${stats.fieldsUpdatedCount} campos enriquecidos, ${stats.procedenciasDerivedCount} procedências derivadas, ${stats.telefonesEnrichedCount} telefones atualizados).`,
        targetResource: 'Cadastro Cadastral SED',
        severity: 'info',
      });

      toast.success(
        `${stats.studentsUpdated} estudante(s) enriquecidos com ${stats.fieldsUpdatedCount} campo(s) cadastrais.`
      );
      setFeedback({
        type: 'success',
        text: `Integração aplicada e sincronizada! ${stats.studentsUpdated} estudante(s) atualizado(s), ${stats.fieldsUpdatedCount} campo(s) integrado(s) e ${stats.procedenciasDerivedCount} procedência(s) escolar(es) preenchida(s).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: `Erro ao salvar integração cadastral: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setIsApplying(false);
    }
  };

  const handleClear = () => {
    setParsedPessoais(null);
    setParsedMatriculas(null);
    setPessoaisFileLabel('');
    setMatriculasFileLabel('');
    setSearchTerm('');
    setPreviewPage(1);
    setFeedback(null);
  };

  if (!isStrictAdmin) {
    return (
      <div className="rounded-2xl bg-[var(--feedback-danger-bg)] p-3.5 flex items-center gap-3 text-[var(--feedback-danger-fg)]">
        <Lock className="w-5 h-5 shrink-0" />
        <p className="text-xs sm:text-sm font-semibold">
          Apenas a Equipe Administrativa possui permissão para importar dados cadastrais da SED.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 text-[var(--text-primary)]">
      {!embedded && (
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar</span>
          </button>
        </div>
      )}

      {/* Cabeçalho e Ações Rápidas */}
      <div className="rounded-2xl bg-[var(--surface-sunken)] p-4 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[var(--action-primary)] shrink-0" />
            <h3 className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
              Integrar Dados Pessoais &amp; Dados de Matrícula (SED)
            </h3>
          </div>
          <p className="text-xs text-[var(--text-muted)] max-w-2xl leading-relaxed">
            Cruza automaticamente por <strong className="text-[var(--text-primary)]">RA</strong> as abas{' '}
            <span className="font-semibold text-[var(--text-primary)]">Dados Pessoais</span> (documentos, certidão, SUS, NIS, telefones 1–10, coordenadas) e{' '}
            <span className="font-semibold text-[var(--text-primary)]">Dados de Matrícula</span> (procedência escolar automática, histórico, transporte e códigos SED).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleLoadFromConnectedGoogleSheet}
            disabled={isLoadingSheets || isParsing}
            className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors shadow-xs"
          >
            <CloudDownload className="w-4 h-4 shrink-0" />
            <span>{isLoadingSheets ? 'Lendo Planilha...' : 'Ler Abas da Planilha Google'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-[var(--shadow-card)]"
          >
            <ClipboardPaste className="w-4 h-4 text-[var(--action-primary)] shrink-0" />
            <span>Colar Tabela</span>
          </button>

          {(parsedPessoais || parsedMatriculas) && (
            <button
              type="button"
              onClick={handleClear}
              className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[var(--surface-base)] hover:bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shadow-[var(--shadow-card)]"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>Limpar</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center gap-2.5 ${
            feedback.type === 'success'
              ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
              : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="break-words">{feedback.text}</span>
        </div>
      )}

      {/* Área de Upload Drag & Drop */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        multiple
        onChange={(e) => {
          if (e.target.files) void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files) void handleFilesSelected(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`rounded-2xl p-3.5 text-center cursor-pointer transition-all ${
          isDragging
            ? 'bg-[var(--action-primary-soft)] shadow-[var(--shadow-elevated)] scale-[1.01]'
            : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]'
        }`}
      >
        <div className="w-11 h-11 rounded-2xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center mx-auto mb-2.5">
          <Upload className="w-5 h-5" />
        </div>
        <p className="font-display text-sm font-bold text-[var(--text-primary)]">
          {isParsing
            ? 'Processando arquivos cadastrais...'
            : 'Arraste os arquivos .CSV ou .TSV aqui (ou clique para selecionar)'}
        </p>
        <p className="text-xs text-[var(--text-muted)] mt-1">
          Aceita simultaneamente <strong className="text-[var(--text-primary)]">Dados Pessoais</strong> e{' '}
          <strong className="text-[var(--text-primary)]">Dados de Matrícula</strong> — detecção automática por cabeçalho
        </p>

        {(parsedPessoais || parsedMatriculas) && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {parsedPessoais && (
              <span className="px-3 py-1 rounded-full bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-xs font-semibold tabular-nums">
                ✓ Dados Pessoais ({pessoaisFileLabel}): {parsedPessoais.uniqueRecordsCount} RA(s)
              </span>
            )}
            {parsedMatriculas && (
              <span className="px-3 py-1 rounded-full bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-xs font-semibold tabular-nums">
                ✓ Dados de Matrícula ({matriculasFileLabel}): {parsedMatriculas.uniqueRecordsCount} RA(s)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Caixa opcional para colar tabela TSV/CSV diretamente */}
      {showPasteBox && (
        <div className="rounded-2xl bg-[var(--surface-elevated)] p-4 space-y-3 shadow-[var(--shadow-card)]">
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Cole as linhas copiadas (Ctrl+C / Ctrl+V) da aba Dados Pessoais ou Dados de Matrícula (com cabeçalho):
          </p>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={5}
            placeholder="RA&#9;Nome&#9;Data de Nascimento&#9;..."
            className="w-full rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] p-3 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              className="min-h-[36px] px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleProcessPastedText}
              disabled={!pasteText.trim() || isParsing}
              className="min-h-[36px] px-4 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
            >
              Interpretar Tabela
            </button>
          </div>
        </div>
      )}

      {/* Prévia da Integração */}
      {mergePreview && (
        <div className="space-y-2.5 animate-gentle-fade">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]">
              <span className="text-xs font-medium text-[var(--text-muted)] block">Vínculos por RA / Nome</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--feedback-success-fg)] tabular-nums block mt-0.5">
                {mergePreview.stats.matchedByRa + mergePreview.stats.matchedByName}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {mergePreview.stats.matchedByRa} por RA · {mergePreview.stats.matchedByName} por nome
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]">
              <span className="text-xs font-medium text-[var(--text-muted)] block">Alunos Atualizados</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--action-primary)] tabular-nums block mt-0.5">
                {mergePreview.stats.studentsUpdated}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {mergePreview.stats.fieldsUpdatedCount} campo(s) a gravar
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]">
              <span className="text-xs font-medium text-[var(--text-muted)] block">Procedências Derivadas</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
                {mergePreview.stats.procedenciasDerivedCount}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {mergePreview.stats.telefonesEnrichedCount} telefone(s) enriquecido(s)
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[var(--surface-elevated)] shadow-[var(--shadow-card)]">
              <span className="text-xs font-medium text-[var(--text-muted)] block">Coordenadas &amp; Duplicatas</span>
              <span className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tabular-nums block mt-0.5">
                {mergePreview.stats.coordinatesFixedCount}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                {(parsedPessoais?.duplicateRowsMerged || 0) +
                  (parsedMatriculas?.duplicateRowsMerged || 0)}{' '}
                duplicata(s) mesclada(s)
              </span>
            </div>
          </div>

          {/* Avisos de saneamento automático */}
          {[...(parsedPessoais?.artifactsDetected || []), ...(parsedMatriculas?.artifactsDetected || [])]
            .length > 0 && (
            <div className="rounded-2xl bg-[var(--feedback-info-bg)] p-3.5 text-xs text-[var(--feedback-info-fg)] space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>Saneamento Automático Aplicado</span>
              </p>
              {[
                ...(parsedPessoais?.artifactsDetected || []),
                ...(parsedMatriculas?.artifactsDetected || []),
              ].map((msg, idx) => (
                <p key={idx} className="leading-relaxed">
                  · {msg}
                </p>
              ))}
            </div>
          )}

          {/* Controles de Modo + Botão Aplicar */}
          <div className="rounded-2xl bg-[var(--surface-elevated)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--text-secondary)]">Modo de Mesclagem:</span>
              <div className="ios-segmented inline-flex p-1 rounded-full gap-1">
                <button
                  type="button"
                  onClick={() => setMergeMode('fill_missing')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                    mergeMode === 'fill_missing'
                      ? 'ios-segmented-item-active-light text-[var(--action-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Complementar Vazios (Seguro)
                </button>
                <button
                  type="button"
                  onClick={() => setMergeMode('overwrite_sed')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                    mergeMode === 'overwrite_sed'
                      ? 'ios-segmented-item-active-light text-[var(--action-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  Atualizar Tudo pela SED
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPreviewPage(1);
                  }}
                  placeholder="Filtrar estudante, RA ou campo..."
                  className="min-h-[38px] pl-8 pr-3 rounded-full bg-[var(--surface-sunken)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] w-full sm:w-56"
                />
              </div>

              <button
                type="button"
                onClick={handleApplyIntegration}
                disabled={isApplying || mergePreview.stats.studentsUpdated === 0}
                className="min-h-[38px] px-5 py-2 rounded-full bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors shadow-xs"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {isApplying
                    ? 'Aplicando e Sincronizando...'
                    : `Aplicar em ${mergePreview.stats.studentsUpdated} Estudante(s)`}
                </span>
              </button>
            </div>
          </div>

          {/* Tabela Prévia de Alterações */}
          {pagedChanges.length > 0 ? (
            <div className="rounded-2xl bg-[var(--surface-elevated)] overflow-hidden shadow-[var(--shadow-card)]">
              <div className="overflow-x-auto no-scrollbar">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-[var(--surface-sunken)] text-[var(--text-muted)]">
                      <th className="py-2.5 px-3.5 font-semibold">Estudante</th>
                      <th className="py-2.5 px-3 font-semibold">Turma</th>
                      <th className="py-2.5 px-3 font-semibold">RA</th>
                      <th className="py-2.5 px-3.5 font-semibold">Campos Enriquecidos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedChanges.map((item, idx) => (
                      <tr
                        key={`${item.ra}-${idx}`}
                        className="glass-table-row"
                      >
                        <td className="py-2.5 px-3.5 font-semibold text-[var(--text-primary)]">
                          {item.studentName}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                          {item.className}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-[var(--text-muted)] whitespace-nowrap">
                          {item.ra || '—'}
                        </td>
                        <td className="py-2.5 px-3.5">
                          <div className="flex flex-wrap gap-1">
                            {item.updatedFields.map((field) => (
                              <span
                                key={field}
                                className="px-2 py-0.5 rounded-md bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)] text-[11px] font-medium"
                              >
                                {field}
                              </span>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPreviewPages > 1 && (
                <div className="p-3 bg-[var(--surface-sunken)]">
                  <PaginationBar
                    currentPage={safePreviewPage}
                    totalItems={filteredChanges.length}
                    pageSize={PREVIEW_PAGE_SIZE}
                    onPageChange={setPreviewPage}
                    itemLabel="alterações"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-[var(--surface-elevated)] p-3.5 text-center text-xs text-[var(--text-muted)] flex flex-col items-center gap-1.5 shadow-[var(--shadow-card)]">
              <Users className="w-5 h-5 text-[var(--feedback-success-fg)]" />
              <span>
                Todos os registros vinculados já estão atualizados com os dados importados.
              </span>
            </div>
          )}

          {mergePreview.stats.unmatchedPessoaisCount > 0 && (
            <div className="rounded-2xl bg-[var(--feedback-warning-bg)] p-3.5 text-xs text-[var(--feedback-warning-fg)]">
              <p className="font-semibold">
                {mergePreview.stats.unmatchedPessoaisCount} registro(s) de Dados Pessoais sem vínculo na Lista Piloto atual (ex: alunos egressos ou de anos anteriores).
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
