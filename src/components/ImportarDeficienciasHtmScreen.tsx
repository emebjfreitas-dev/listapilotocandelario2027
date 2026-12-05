import React, { useState, useMemo, useRef, useEffect } from 'react';
import { AuthorizedUser, ClassGroup, UserRole } from '../types';
import {
  ParsedHtmDisabilityRow,
  ParsedHtmFileResult,
  parseSedHtmDisabilitiesFile,
} from '../utils/htmDisabilityParser';
import {
  addSecurityAuditLog,
  isStrictSchoolAdmin,
  pushClassesToServer,
  saveStoredClasses,
} from '../services/db';
import { PaginationBar } from './ui/PaginationBar';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { CustomSelect } from './CustomSelect';
import { exportUniversalReport } from '../utils/universalExport';
import { buildAeeDisabilitiesReport } from '../utils/reportBuilders';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  FileCode2,
  Lock,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface ImportarDeficienciasHtmScreenProps {
  classes: ClassGroup[];
  userRole: UserRole;
  userEmail: string;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  onUpdateClasses: (updatedClasses: ClassGroup[]) => void;
  onBack: () => void;
  embedded?: boolean;
}

type PreviewFilter = 'all' | 'ready' | 'unchanged' | 'unmatched';
type ApplyMode = 'replace_matched' | 'append_existing';

interface EditableParsedRow extends ParsedHtmDisabilityRow {
  selected: boolean;
  editedDeficiencia: string;
}

export const ImportarDeficienciasHtmScreen: React.FC<ImportarDeficienciasHtmScreenProps> = ({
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
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);
  const [parsedFiles, setParsedFiles] = useState<ParsedHtmFileResult[]>([]);
  const [rows, setRows] = useState<EditableParsedRow[]>([]);
  const [fallbackDisabilityTag, setFallbackDisabilityTag] = useState('');
  const [applyMode, setApplyMode] = useState<ApplyMode>('replace_matched');
  const [allowClearWhenNoDisability, setAllowClearWhenNoDisability] = useState(true);
  const [previewFilter, setPreviewFilter] = useState<PreviewFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const currentAeeStudentsCount = useMemo(() => {
    let count = 0;
    classes.forEach((cls) => {
      cls.students.forEach((st) => {
        if ((st.deficiencia || '').trim().length > 0) count++;
      });
    });
    return count;
  }, [classes]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return lower.endsWith('.htm') || lower.endsWith('.html') || f.type.includes('html');
    });

    if (files.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Selecione apenas arquivos no formato .htm ou .html exportados da SED.',
      });
      return;
    }

    setIsParsing(true);
    setFeedback(null);
    try {
      const results: ParsedHtmFileResult[] = [];
      const collectedRows: EditableParsedRow[] = [];

      for (const file of files) {
        const res = await parseSedHtmDisabilitiesFile(
          file,
          classes,
          fallbackDisabilityTag.trim()
        );
        results.push(res);
        res.rows.forEach((r) => {
          collectedRows.push({
            ...r,
            selected: r.matchStatus === 'matched' && r.willChange,
            editedDeficiencia: r.normalizedDeficiencia,
          });
        });
      }

      setParsedFiles(results);
      setRows(collectedRows);

      const matchedCount = collectedRows.filter((r) => r.matchStatus === 'matched').length;
      if (collectedRows.length === 0) {
        setFeedback({
          type: 'error',
          text: 'Nenhuma linha de estudante reconhecida no arquivo .htm. Verifique se é um relatório nominal ou lista com coluna RA/Nome.',
        });
      } else {
        setFeedback({
          type: 'success',
          text: `${results.length} arquivo(s) lido(s): ${collectedRows.length} registro(s) extraído(s), ${matchedCount} vinculado(s) à base escolar.`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Erro ao ler arquivo .htm: ${err?.message || 'Formato inválido'}`,
      });
    } finally {
      setIsParsing(false);
    }
  };

  const applyFallbackToEmptyRows = () => {
    const tag = fallbackDisabilityTag.trim();
    if (!tag) return;
    setRows((prev) =>
      prev.map((row) => {
        if (row.editedDeficiencia.trim()) return row;
        const willChange =
          row.matchStatus === 'matched' &&
          tag.toUpperCase() !== row.currentDeficiencia.toUpperCase();
        return {
          ...row,
          editedDeficiencia: tag,
          isClearSignal: false,
          willChange,
          selected: row.matchStatus === 'matched' && willChange,
        };
      })
    );
    setFeedback({
      type: 'success',
      text: `Deficiência "${tag}" aplicada aos registros sem coluna explícita.`,
    });
  };

  const stats = useMemo(() => {
    const matched = rows.filter((r) => r.matchStatus === 'matched');
    const ready = matched.filter((r) => {
      const target = r.editedDeficiencia.trim();
      if (target) return target.toUpperCase() !== r.currentDeficiencia.toUpperCase();
      return allowClearWhenNoDisability && r.isClearSignal && r.currentDeficiencia !== '';
    });
    const unchanged = matched.filter((r) => !ready.includes(r));
    const unmatched = rows.filter((r) => r.matchStatus !== 'matched');
    const selectedToApply = ready.filter((r) => r.selected);
    return {
      total: rows.length,
      matchedCount: matched.length,
      readyCount: ready.length,
      unchangedCount: unchanged.length,
      unmatchedCount: unmatched.length,
      selectedCount: selectedToApply.length,
    };
  }, [rows, allowClearWhenNoDisability]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((r) => {
      const target = r.editedDeficiencia.trim();
      const isReady =
        r.matchStatus === 'matched' &&
        ((target !== '' && target.toUpperCase() !== r.currentDeficiencia.toUpperCase()) ||
          (allowClearWhenNoDisability && r.isClearSignal && r.currentDeficiencia !== ''));

      if (previewFilter === 'ready' && !isReady) return false;
      if (previewFilter === 'unchanged' && !(r.matchStatus === 'matched' && !isReady)) return false;
      if (previewFilter === 'unmatched' && r.matchStatus === 'matched') return false;

      if (!q) return true;
      return (
        r.rawName.toLowerCase().includes(q) ||
        (r.matchedStudentName || '').toLowerCase().includes(q) ||
        r.rawRa.toLowerCase().includes(q) ||
        (r.matchedClassName || r.rawTurma).toLowerCase().includes(q) ||
        r.editedDeficiencia.toLowerCase().includes(q)
      );
    });
  }, [rows, previewFilter, searchTerm, allowClearWhenNoDisability]);

  const [currentPage, setCurrentPage] = useState(1);
  const listSectionRef = useRef<HTMLElement | null>(null);
  const PAGE_SIZE = 25;

  useEffect(() => {
    setCurrentPage(1);
  }, [previewFilter, searchTerm, rows.length]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRows.slice(start, start + PAGE_SIZE);
  }, [filteredRows, safePage]);

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    if (listSectionRef.current) {
      listSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const applyImpactSummary = useMemo(() => {
    const targetRows = rows.filter((r) => {
      if (!r.selected || r.matchStatus !== 'matched' || !r.matchedStudentId) return false;
      const target = r.editedDeficiencia.trim();
      if (target) return true;
      return allowClearWhenNoDisability && r.isClearSignal && r.currentDeficiencia !== '';
    });
    const uniqueStudents = new Set<string>();
    const affectedClasses = new Set<string>();
    let clearCount = 0;
    targetRows.forEach((r) => {
      if (r.matchedStudentId) uniqueStudents.add(r.matchedStudentId);
      if (r.matchedClassName || r.rawTurma) affectedClasses.add(r.matchedClassName || r.rawTurma);
      if (!r.editedDeficiencia.trim()) clearCount++;
    });
    return {
      selectedRowsCount: targetRows.length,
      uniqueStudentsCount: uniqueStudents.size,
      affectedClassesCount: affectedClasses.size,
      clearCount,
      updateCount: Math.max(0, uniqueStudents.size - clearCount),
    };
  }, [rows, allowClearWhenNoDisability]);

  const handleApplyToDatabase = async () => {
    const toApply = rows.filter((r) => {
      if (!r.selected || r.matchStatus !== 'matched' || !r.matchedStudentId) return false;
      const target = r.editedDeficiencia.trim();
      if (target) return true;
      return allowClearWhenNoDisability && r.isClearSignal && r.currentDeficiencia !== '';
    });

    if (toApply.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Nenhum registro selecionado para atualização.',
      });
      return;
    }

    setConfirmApplyOpen(false);
    setIsApplying(true);
    try {
      const updatesByStudentId = new Map<string, string>();
      toApply.forEach((r) => {
        if (!r.matchedStudentId) return;
        const incoming = r.editedDeficiencia.trim();
        if (!incoming) {
          updatesByStudentId.set(r.matchedStudentId, '');
        } else if (applyMode === 'append_existing' && r.currentDeficiencia.trim()) {
          const existingParts = r.currentDeficiencia
            .split(/[/|;,]/)
            .map((p) => p.trim())
            .filter(Boolean);
          const alreadyHas = existingParts.some(
            (p) => p.toUpperCase() === incoming.toUpperCase()
          );
          updatesByStudentId.set(
            r.matchedStudentId,
            alreadyHas ? r.currentDeficiencia : `${r.currentDeficiencia} / ${incoming}`
          );
        } else {
          updatesByStudentId.set(r.matchedStudentId, incoming);
        }
      });

      const nowMs = Date.now();
      let appliedCount = 0;

      const updatedClasses = classes.map((cls) => {
        let clsModified = false;
        const nextStudents = cls.students.map((st) => {
          if (!updatesByStudentId.has(st.id)) return st;
          const nextDef = updatesByStudentId.get(st.id) || '';
          if (nextDef === (st.deficiencia || '').trim()) return st;
          clsModified = true;
          appliedCount++;
          return {
            ...st,
            deficiencia: nextDef,
            updatedAtMs: nowMs,
          };
        });
        return clsModified
          ? { ...cls, students: nextStudents, updatedAtMs: nowMs }
          : cls;
      });

      onUpdateClasses(updatedClasses);
      saveStoredClasses(updatedClasses);

      try {
        await pushClassesToServer(updatedClasses);
      } catch {
        // Offline queue persists automatically
      }

      addSecurityAuditLog({
        userEmail,
        userName: 'Equipe Administrativa',
        userRole: 'admin',
        eventType: 'SYSTEM_CONFIG_UPDATED',
        actionTitle: 'Importação de Deficiências (AEE) via .HTM',
        details: `${appliedCount} estudante(s) atualizado(s) a partir de ${parsedFiles
          .map((f) => f.fileName)
          .join(', ')}.`,
        severity: 'info',
      });

      setRows((prev) =>
        prev.map((row) => {
          if (!row.matchedStudentId || !updatesByStudentId.has(row.matchedStudentId)) {
            return row;
          }
          const newVal = updatesByStudentId.get(row.matchedStudentId) || '';
          return {
            ...row,
            currentDeficiencia: newVal,
            willChange: false,
            selected: false,
          };
        })
      );

      setFeedback({
        type: 'success',
        text: `${appliedCount} estudante(s) atualizado(s) com sucesso no banco e sincronizados com a nuvem.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: `Falha ao aplicar alterações: ${err?.message || 'Erro desconhecido'}`,
      });
    } finally {
      setIsApplying(false);
    }
  };

  if (!isStrictAdmin) {
    return (
      <div className="max-w-lg mx-auto my-12 p-8 glass-surface-strong rounded-3xl text-center space-y-2.5">
        <div className="w-14 h-14 rounded-2xl bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <h1 className="font-display text-lg font-bold text-[var(--text-primary)]">
          Acesso Exclusivo da Equipe Administrativa
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
          A importação de arquivos .HTM de deficiências (SED / AEE) é permitida somente para a Equipe Administrativa.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="min-h-[42px] px-5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs sm:text-sm font-semibold cursor-pointer shadow-sm transition-all"
        >
          Voltar
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        embedded
          ? 'w-full min-w-0 space-y-2.5 text-[var(--text-primary)] animate-gentle-fade'
          : 'w-full min-w-0 max-w-[1600px] mx-auto space-y-2.5 pb-20 text-[var(--text-primary)] animate-gentle-fade'
      }
    >
      {feedback && (
        <div
          role="status"
          className={`rounded-2xl px-4 py-3 text-xs sm:text-sm font-medium flex items-center justify-between gap-3 shadow-[var(--shadow-card)] ${
            feedback.type === 'success'
              ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]'
              : 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1.5 rounded-xl hover:bg-black/5 cursor-pointer shrink-0 transition-colors"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Cabeçalho */}
      <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="space-y-1 min-w-0 flex-1">
            {!embedded && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--action-primary)] hover:text-[var(--action-primary-hover)] cursor-pointer transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Voltar</span>
              </button>
            )}

            <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-[var(--text-primary)] break-words">
              Importar Deficiências dos Estudantes (.HTM / SED)
            </h1>

            <p className="text-xs sm:text-sm text-[var(--text-secondary)] break-words leading-relaxed">
              Envie arquivos .htm / .html exportados da SED para atualizar Educação Especial / AEE · <strong className="tabular-nums font-bold text-[var(--text-primary)]">{currentAeeStudentsCount}</strong> estudante(s) registrados na base.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
            <ExportFormatButton
              label="Exportar AEE"
              variant="secondary"
              disabled={currentAeeStudentsCount === 0 && rows.length === 0}
              onExport={async (format) => {
                const report = buildAeeDisabilitiesReport({
                  classes,
                  importedPreviewRows: rows.length > 0 ? rows : undefined,
                });
                const fileName = await exportUniversalReport(report, format);
                setFeedback({
                  type: 'success',
                  text: `Relatório de Educação Especial ${fileName} baixado com sucesso.`,
                });
              }}
            />

            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setParsedFiles([]);
                  setRows([]);
                  setFeedback(null);
                }}
                className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-normal text-center transition-all"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0 text-[var(--feedback-danger-fg)]" />
                <span>Limpar Lista</span>
              </button>
            )}
          </div>
        </div>

        {/* Zona de Arraste & Solte .HTM */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files?.length) {
              void handleFilesSelected(e.dataTransfer.files);
            }
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`rounded-3xl p-3.5 sm:p-8 text-center cursor-pointer transition-all duration-150 space-y-3 ${
            isDragging
              ? 'bg-[var(--action-primary-soft)] scale-[1.005] shadow-[var(--shadow-elevated)]'
              : 'bg-[var(--surface-sunken)] hover:bg-[var(--action-primary-soft)] shadow-[var(--shadow-card)]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".htm,.html,text/html"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleFilesSelected(e.target.files);
                e.target.value = '';
              }
            }}
          />

          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-elevated)] text-[var(--action-primary)] flex items-center justify-center mx-auto shadow-xs">
            {isParsing ? (
              <Sparkles className="w-6 h-6 animate-spin" />
            ) : (
              <FileCode2 className="w-6 h-6" />
            )}
          </div>

          <div className="space-y-1">
            <p className="font-display text-sm sm:text-base font-bold text-[var(--text-primary)]">
              {isParsing
                ? 'Analisando arquivo .htm...'
                : 'Arraste aqui o(s) arquivo(s) .htm da SED ou toque para escolher'}
            </p>
            <p className="text-xs text-[var(--text-muted)] max-w-xl mx-auto">
              Compatível com tabelas e fichas da SED (UTF-8 e ISO-8859-1 / Windows-1252). O cruzamento é feito automaticamente por RA, CPF ou Nome + Turma antes de salvar.
            </p>
          </div>

          <div className="pt-1">
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)] text-xs font-semibold shadow-sm">
              <Upload className="w-3.5 h-3.5" />
              <span>Selecionar arquivo .htm / .html</span>
            </span>
          </div>
        </div>

        {/* Opções de Mesclagem & Etiqueta Padrão para Relatórios Filtrados */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end bg-[var(--surface-sunken)] rounded-2xl p-4 min-w-0">
          <div className="lg:col-span-5 space-y-1 min-w-0">
            <label className="block text-xs font-semibold text-[var(--text-primary)] break-words">
              Deficiência padrão (opcional — útil se o .htm for uma lista filtrada sem coluna de deficiência)
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                value={fallbackDisabilityTag}
                onChange={(e) => setFallbackDisabilityTag(e.target.value)}
                placeholder="Ex: Transtorno do Espectro Autista"
                className="flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[var(--surface-base)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
              />
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={applyFallbackToEmptyRows}
                  disabled={!fallbackDisabilityTag.trim()}
                  className="w-full sm:w-auto min-h-[40px] px-3 py-1.5 rounded-xl bg-[var(--feedback-info-bg)] hover:opacity-90 text-[var(--feedback-info-fg)] text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 whitespace-normal text-center transition-colors"
                >
                  Preencher vazios
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 space-y-1 min-w-0">
            <label className="block text-xs font-semibold text-[var(--text-primary)] break-words">
              Regra quando o estudante já possui registro AEE
            </label>
            <CustomSelect
              value={applyMode}
              onChange={(val) => setApplyMode(val as ApplyMode)}
              options={[
                { value: 'replace_matched', label: 'Substituir pelo valor do .htm' },
                { value: 'append_existing', label: 'Mesclar (manter atual + novo do .htm)' },
              ]}
              className="w-full min-h-[42px]"
              size="sm"
            />
          </div>

          <div className="lg:col-span-3">
            <label className="flex items-center gap-2 min-h-[40px] px-3 rounded-xl bg-[var(--surface-base)] cursor-pointer text-xs font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={allowClearWhenNoDisability}
                onChange={(e) => setAllowClearWhenNoDisability(e.target.checked)}
                className="w-4 h-4 accent-[var(--action-primary)]"
              />
              <span>Limpar se .htm indicar &ldquo;Não possui&rdquo;</span>
            </label>
          </div>
        </div>
      </section>

      {/* Pré-visualização e Confirmação */}
      {rows.length > 0 && (
        <section className="glass-surface-strong rounded-3xl p-4 sm:p-3.5 space-y-2.5 min-w-0">
          {parsedFiles.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
              {parsedFiles.map((pf) => (
                <span
                  key={pf.fileName}
                  className="px-2.5 py-1 rounded-lg bg-[var(--surface-sunken)] text-[var(--text-primary)] font-mono font-medium break-all"
                >
                  {pf.fileName} · {pf.detectedCharset} · {pf.totalRowsExtracted} linha(s)
                </span>
              ))}
            </div>
          )}

          {/* Resumo + Botão Aplicar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {(
                [
                  { id: 'all', label: `Todos (${stats.total})` },
                  { id: 'ready', label: `Atualizações (${stats.readyCount})` },
                  { id: 'unchanged', label: `Já iguais (${stats.unchangedCount})` },
                  { id: 'unmatched', label: `Não encontrados (${stats.unmatchedCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPreviewFilter(t.id)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all duration-150 whitespace-normal text-center ${
                    previewFilter === t.id
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold shadow-sm'
                      : 'bg-[var(--surface-sunken)] text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
              <div className="relative sm:w-64 min-w-0">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar estudante, RA ou tipo..."
                  className="w-full min-h-[40px] pl-9 pr-8 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
                />
              </div>

              <button
                type="button"
                disabled={isApplying || stats.selectedCount === 0}
                onClick={() => setConfirmApplyOpen(true)}
                className="w-full sm:w-auto min-h-[42px] px-5 py-2 rounded-full bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-normal text-center shadow-sm transition-all"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>
                  {isApplying
                    ? 'Salvando...'
                    : `Aplicar ${stats.selectedCount} no Banco de Dados`}
                </span>
              </button>
            </div>
          </div>

          {confirmApplyOpen && applyImpactSummary.selectedRowsCount > 0 && (
            <div className="p-4 rounded-2xl bg-[var(--feedback-warning-bg)] shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-3 animate-gentle-fade">
              <div className="space-y-1 min-w-0">
                <p className="font-display text-xs sm:text-sm font-bold text-[var(--feedback-warning-fg)]">
                  Confirmar gravação em lote de registros AEE (.HTM)
                </p>
                <p className="text-xs text-[var(--feedback-warning-fg)] leading-relaxed">
                  <strong>{applyImpactSummary.uniqueStudentsCount} estudante(s)</strong> em{' '}
                  <strong>{applyImpactSummary.affectedClassesCount} turma(s)</strong> terão a
                  situação de deficiência atualizada ({applyImpactSummary.updateCount} atualização(ões)
                  {applyImpactSummary.clearCount > 0
                    ? ` · ${applyImpactSummary.clearCount} remoção(ões) de registro`
                    : ''}
                  , modo{' '}
                  <strong>
                    {applyMode === 'append_existing' ? 'Mesclar com existente' : 'Substituir valor'}
                  </strong>
                  ). Esta alteração será sincronizada imediatamente com a nuvem.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmApplyOpen(false)}
                  className="min-h-[38px] px-3.5 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] text-xs font-semibold cursor-pointer shadow-xs transition-all"
                >
                  Revisar Tabela
                </button>
                <button
                  type="button"
                  onClick={handleApplyToDatabase}
                  disabled={isApplying}
                  className="min-h-[38px] px-4 rounded-xl bg-[var(--status-present-solid)] hover:opacity-90 text-[var(--text-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm transition-all"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Confirmar e Salvar Agora</span>
                </button>
              </div>
            </div>
          )}

          {/* Mobile Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 lg:hidden">
            {paginatedRows.map((row) => {
              const isMatched = row.matchStatus === 'matched';
              return (
                <article
                  key={row.rowKey}
                  className={`p-3.5 rounded-2xl space-y-2.5 min-w-0 break-words ${
                    isMatched ? 'bg-[var(--surface-sunken)]' : 'bg-[var(--feedback-warning-bg)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-bold text-[var(--text-primary)] break-words leading-snug">
                        {row.matchedStudentName || row.rawName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)] tabular-nums break-words">
                        RA {row.matchedStudentRa || row.rawRa} · {row.matchedClassName || row.rawTurma}
                      </p>
                    </div>
                    {isMatched ? (
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setRows((prev) =>
                            prev.map((item) =>
                              item.rowKey === row.rowKey ? { ...item, selected: checked } : item
                            )
                          );
                        }}
                        className="w-5 h-5 accent-[var(--status-present-solid)] shrink-0 cursor-pointer"
                        aria-label={`Selecionar ${row.matchedStudentName || row.rawName}`}
                      />
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] text-xs font-semibold shrink-0">
                        Não encontrado
                      </span>
                    )}
                  </div>

                  {row.currentDeficiencia && (
                    <p className="text-xs text-[var(--text-secondary)] break-words">
                      Atual na base: <strong className="text-[var(--text-primary)]">{row.currentDeficiencia}</strong>
                    </p>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[var(--text-muted)] mb-1">
                      Deficiência / AEE a gravar
                    </label>
                    <input
                      type="text"
                      value={row.editedDeficiencia}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRows((prev) =>
                          prev.map((item) =>
                            item.rowKey === row.rowKey
                              ? {
                                  ...item,
                                  editedDeficiencia: val,
                                  selected: item.matchStatus === 'matched' && val.trim().length > 0,
                                }
                              : item
                          )
                        );
                      }}
                      placeholder={row.isClearSignal ? 'Limpar (sem deficiência)' : 'Digite a deficiência...'}
                      className="w-full min-h-[42px] px-3 rounded-xl bg-[var(--surface-base)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
                    />
                  </div>
                </article>
              );
            })}
          </div>

          {/* Desktop Zebra Table */}
          <div className="hidden lg:block overflow-x-auto rounded-2xl bg-[var(--surface-sunken)] no-scrollbar">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-semibold text-xs">
                <tr>
                  <th className="py-3 px-3 w-10 rounded-tl-xl">Aplicar</th>
                  <th className="py-3 px-3">Estudante (Base Escolar)</th>
                  <th className="py-3 px-3">Turma &amp; RA</th>
                  <th className="py-3 px-3">Vínculo</th>
                  <th className="py-3 px-3">Atual no Banco</th>
                  <th className="py-3 px-3 rounded-tr-xl">Deficiência / AEE (.HTM)</th>
                </tr>
              </thead>
              <tbody>
                {paginatedRows.map((row) => {
                  const isMatched = row.matchStatus === 'matched';
                  return (
                    <tr
                      key={row.rowKey}
                      className="glass-table-row transition-colors duration-100"
                    >
                      <td className="py-2.5 px-3 align-middle text-center">
                        {isMatched ? (
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setRows((prev) =>
                                prev.map((item) =>
                                  item.rowKey === row.rowKey ? { ...item, selected: checked } : item
                                )
                              );
                            }}
                            className="w-4 h-4 accent-[var(--status-present-solid)] cursor-pointer"
                            aria-label={`Selecionar ${row.matchedStudentName || row.rawName}`}
                          />
                        ) : (
                          <AlertTriangle className="w-4 h-4 text-[var(--feedback-warning-fg)] mx-auto" />
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle">
                        <span className="font-semibold text-[var(--text-primary)] block break-words">
                          {row.matchedStudentName || row.rawName}
                        </span>
                        {row.matchedStudentName &&
                          row.rawName &&
                          row.matchedStudentName.toUpperCase() !== row.rawName.toUpperCase() && (
                            <span className="text-xs text-[var(--text-muted)] block break-words">
                              No .htm: {row.rawName}
                            </span>
                          )}
                      </td>
                      <td className="py-2.5 px-3 align-middle tabular-nums text-[var(--text-secondary)]">
                        <span className="font-sans font-medium block text-[var(--text-primary)]">
                          {row.matchedClassName || row.rawTurma}
                        </span>
                        <span className="text-xs text-[var(--text-muted)]">
                          RA {row.matchedStudentRa || row.rawRa}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                        {isMatched ? (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] text-xs font-semibold">
                            {row.matchConfidence === 'ra'
                              ? 'Por RA'
                              : row.matchConfidence === 'cpf'
                              ? 'Por CPF'
                              : 'Por Nome'}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)] text-xs font-semibold">
                            Sem vínculo
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 align-middle text-[var(--text-secondary)] break-words">
                        {row.currentDeficiencia || <span className="text-[var(--text-muted)]">—</span>}
                      </td>
                      <td className="py-2.5 px-3 align-middle min-w-[260px]">
                        <input
                          type="text"
                          value={row.editedDeficiencia}
                          onChange={(e) => {
                            const val = e.target.value;
                            setRows((prev) =>
                              prev.map((item) =>
                                item.rowKey === row.rowKey
                                  ? {
                                      ...item,
                                      editedDeficiencia: val,
                                      selected:
                                        item.matchStatus === 'matched' && val.trim().length > 0,
                                    }
                                  : item
                              )
                            );
                          }}
                          placeholder={
                            row.isClearSignal
                              ? 'Sem deficiência (limpar registro)'
                              : 'Deficiência / CID'
                          }
                          className="w-full min-h-[38px] px-3 rounded-lg bg-[var(--surface-base)] focus:bg-[var(--surface-elevated)] focus:shadow-[var(--shadow-card)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={safePage}
            totalItems={filteredRows.length}
            pageSize={PAGE_SIZE}
            onPageChange={handlePageChange}
            itemLabel="linhas do arquivo"
          />
        </section>
      )}
    </div>
  );
};
