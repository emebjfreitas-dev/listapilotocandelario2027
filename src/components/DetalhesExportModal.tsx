import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronsUp,
  Download,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { ClassGroup } from '../types';
import {
  CLASS_EXPORT_COLUMNS,
  CLASS_EXPORT_PRESETS,
  ClassExportCategory,
  ClassExportSortOrder,
  ClassExportStatusFilter,
  DEFAULT_CLASS_EXPORT_COLUMN_IDS,
  buildCustomClassExportPreview,
} from '../services/xlsExportService';
import { OFFICIAL_OCTOBER_DAYS } from '../data/mockData';
import { ModalPortal } from './ui/ModalPortal';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { CustomSelect } from './CustomSelect';

interface DetalhesExportModalProps {
  isOpen: boolean;
  classGroup: ClassGroup;
  totalAtivos: number;
  totalMovimentados: number;
  totalAlertaLegal: number;
  minLegalPresence: number;
  selectedColumnIds: string[];
  exportSortBy: ClassExportSortOrder;
  exportStatusFilter: ClassExportStatusFilter;
  includeSummarySheet: boolean;
  exportFileFormat: 'xls' | 'xlsx' | 'docx' | 'pdf';
  onSaveSelectedColumns: (nextCols: string[]) => void;
  onChangeSortBy: (next: ClassExportSortOrder) => void;
  onChangeStatusFilter: (next: ClassExportStatusFilter) => void;
  onChangeIncludeSummarySheet: (next: boolean) => void;
  onChangeFileFormat: (next: 'xls' | 'xlsx' | 'docx' | 'pdf') => void;
  onExecuteDownload: () => void;
  onClose: () => void;
}

const EXPORT_CATEGORIES: ClassExportCategory[] = [
  'Identificação & Matrícula',
  'Filiação (Mãe e Pai) & Contatos',
  'Frequência, Presença & Faltas',
  'Documentos, Saúde & AEE',
  'Endereço',
  'Outros Campos SED',
];

export const DetalhesExportModal: React.FC<DetalhesExportModalProps> = ({
  isOpen,
  classGroup,
  totalAtivos,
  totalMovimentados,
  totalAlertaLegal,
  minLegalPresence,
  selectedColumnIds,
  exportSortBy,
  exportStatusFilter,
  includeSummarySheet,
  exportFileFormat,
  onSaveSelectedColumns,
  onChangeSortBy,
  onChangeStatusFilter,
  onChangeIncludeSummarySheet,
  onChangeFileFormat,
  onExecuteDownload,
  onClose,
}) => {
  const [columnSearchTerm, setColumnSearchTerm] = useState('');
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<string>('all');
  const [draggedColIndex, setDraggedColIndex] = useState<number | null>(null);
  useModalScrollLock(isOpen);

  const availableColumnsFiltered = useMemo(() => {
    const qCol = columnSearchTerm.toLowerCase().trim();
    return CLASS_EXPORT_COLUMNS.filter((col) => {
      const matchesCat =
        activeCategoryFilter === 'all' || col.category === activeCategoryFilter;
      const matchesText =
        qCol === '' ||
        col.label.toLowerCase().includes(qCol) ||
        col.shortLabel.toLowerCase().includes(qCol) ||
        col.category.toLowerCase().includes(qCol);
      return matchesCat && matchesText;
    });
  }, [columnSearchTerm, activeCategoryFilter]);

  const selectedColDefs = useMemo(
    () =>
      selectedColumnIds
        .map((id) => CLASS_EXPORT_COLUMNS.find((c) => c.id === id))
        .filter((c): c is NonNullable<typeof c> => Boolean(c)),
    [selectedColumnIds]
  );

  const previewData = useMemo(
    () =>
      buildCustomClassExportPreview(
        classGroup,
        {
          columnIds: selectedColumnIds,
          sortBy: exportSortBy,
          statusFilter: exportStatusFilter,
          includeSummarySheet,
          fileFormat: exportFileFormat,
        },
        OFFICIAL_OCTOBER_DAYS
      ),
    [classGroup, selectedColumnIds, exportSortBy, exportStatusFilter, includeSummarySheet, exportFileFormat]
  );

  if (!isOpen) return null;

  const handleToggleColumn = (colId: string) => {
    if (selectedColumnIds.includes(colId)) {
      if (selectedColumnIds.length <= 1) return;
      onSaveSelectedColumns(selectedColumnIds.filter((id) => id !== colId));
    } else {
      onSaveSelectedColumns([...selectedColumnIds, colId]);
    }
  };

  const handleMoveColumn = (index: number, direction: 'up' | 'down' | 'top' | 'bottom') => {
    const next = [...selectedColumnIds];
    const [removed] = next.splice(index, 1);
    if (direction === 'up' && index > 0) {
      next.splice(index - 1, 0, removed);
    } else if (direction === 'down' && index < selectedColumnIds.length - 1) {
      next.splice(index + 1, 0, removed);
    } else if (direction === 'top') {
      next.unshift(removed);
    } else if (direction === 'bottom') {
      next.push(removed);
    } else {
      return;
    }
    onSaveSelectedColumns(next);
  };

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center p-3 sm:p-3.5 bg-slate-950/45 backdrop-blur-xs overflow-hidden animate-backdrop-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Exportar planilha da turma ${classGroup.name}`}
          onClick={(e) => e.stopPropagation()}
          className="modal-shell w-full max-w-6xl rounded-3xl overflow-hidden flex flex-col max-h-[88dvh] animate-apple-pop"
        >
        {/* Cabeçalho do Modal de Exportação .XLS */}
        <div className="modal-header-surface px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
              <Table2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[12px] tracking-[-0.006em] text-[var(--text-muted)] tabular-nums">
                <span className="font-semibold uppercase tracking-[0.03em] text-[var(--action-primary)]">
                  .{exportFileFormat}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {selectedColDefs.length} colunas · {previewData.rows.length} estudantes
                </span>
              </div>
              <h2 className="font-display text-[18px] sm:text-[20px] font-bold text-[var(--text-primary)] tracking-[-0.022em] leading-tight mt-0.5 break-words">
                Exportação · {classGroup.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExecuteDownload}
              className="min-h-[40px] px-4 rounded-2xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-[13px] tracking-[-0.01em] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-[18px] h-[18px]" />
              <span>Baixar .{exportFileFormat.toUpperCase()}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-full bg-[var(--surface-sunken)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] flex items-center justify-center cursor-pointer transition-colors"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Corpo Principal Rolável */}
        <div className="flex-1 min-h-0 modal-scroll-body p-4 sm:p-3.5 space-y-2.5">
          {/* 1. Modelos Rápidos */}
          <div className="bg-[var(--surface-elevated)] rounded-2xl p-4 space-y-2.5 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-[12px] font-bold uppercase tracking-[0.03em] text-[var(--text-muted)]">
                Modelos de Colunas
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSaveSelectedColumns(CLASS_EXPORT_COLUMNS.map((c) => c.id))}
                  className="px-2.5 py-1 rounded-xl bg-[var(--feedback-success-bg)] hover:opacity-90 text-[var(--feedback-success-fg)] font-semibold text-[12px] cursor-pointer transition-opacity"
                >
                  Todas ({CLASS_EXPORT_COLUMNS.length})
                </button>
                <button
                  type="button"
                  onClick={() => onSaveSelectedColumns(DEFAULT_CLASS_EXPORT_COLUMN_IDS)}
                  className="px-2.5 py-1 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[12px] cursor-pointer transition-colors"
                >
                  Padrão
                </button>
                <button
                  type="button"
                  onClick={() => onSaveSelectedColumns(['numeroChamada', 'estudante'])}
                  className="px-2.5 py-1 rounded-xl bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] font-semibold text-[12px] cursor-pointer transition-opacity"
                >
                  Mínimo
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {CLASS_EXPORT_PRESETS.map((preset) => {
                const isCurrentPreset =
                  preset.columnIds.length === selectedColumnIds.length &&
                  preset.columnIds.every((id, idx) => selectedColumnIds[idx] === id);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onSaveSelectedColumns(preset.columnIds)}
                    className={`p-3 rounded-2xl text-left transition-all cursor-pointer flex flex-col justify-between gap-1 ${
                      isCurrentPreset
                        ? 'bg-[var(--action-primary-soft)] text-[var(--action-primary)] shadow-[var(--shadow-card)]'
                        : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-[13px] tracking-[-0.01em]">
                        {preset.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-lg bg-[var(--surface-base)] text-[var(--text-secondary)] font-semibold text-[11px] tabular-nums shadow-2xs">
                        {preset.columnIds.length}
                      </span>
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] break-words leading-snug">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Ordenação, Filtro e Formato */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="bg-[var(--surface-elevated)] rounded-2xl p-3.5 space-y-1 shadow-[var(--shadow-card)]">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                Ordenação
              </label>
              <CustomSelect
                value={exportSortBy}
                onChange={(val) => onChangeSortBy(val as ClassExportSortOrder)}
                options={[
                  { value: 'number_asc', label: 'Ordem Numérica (01, 02...)' },
                  { value: 'name_asc', label: 'Alfabética (A → Z)' },
                  { value: 'name_desc', label: 'Alfabética (Z → A)' },
                  { value: 'absences_desc', label: 'Maior Falta primeiro' },
                  { value: 'presence_asc', label: 'Menor % Presença' },
                ]}
                className="w-full min-h-[38px]"
                size="sm"
              />
            </div>

            <div className="bg-[var(--surface-elevated)] rounded-2xl p-3.5 space-y-1 shadow-[var(--shadow-card)]">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                Estudantes
              </label>
              <CustomSelect
                value={exportStatusFilter}
                onChange={(val) => onChangeStatusFilter(val as ClassExportStatusFilter)}
                options={[
                  { value: 'all', label: `Todos (${classGroup.students.length})` },
                  { value: 'ativos', label: `Ativos (${totalAtivos})` },
                  { value: 'movimentados', label: `Movimentados (${totalMovimentados})` },
                  { value: 'alerta', label: `Em Alerta <${minLegalPresence}% (${totalAlertaLegal})` },
                ]}
                className="w-full min-h-[38px]"
                size="sm"
              />
            </div>

            <div className="bg-[var(--surface-elevated)] rounded-2xl p-3.5 space-y-1 shadow-[var(--shadow-card)]">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-[var(--text-muted)] block">
                Formato
              </label>
              <div className="ios-segmented w-full grid grid-cols-4 gap-0.5">
                <button
                  type="button"
                  onClick={() => onChangeFileFormat('docx')}
                  title="Microsoft Word (.docx)"
                  className={`ios-segmented-item text-center ${
                    exportFileFormat === 'docx' ? 'ios-segmented-item-active' : ''
                  }`}
                >
                  .DOCX
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFileFormat('xlsx')}
                  title="Microsoft Excel (.xlsx)"
                  className={`ios-segmented-item text-center ${
                    exportFileFormat === 'xlsx' ? 'ios-segmented-item-active' : ''
                  }`}
                >
                  .XLSX
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFileFormat('xls')}
                  title="Excel Clássico (.xls)"
                  className={`ios-segmented-item text-center ${
                    exportFileFormat === 'xls' ? 'ios-segmented-item-active' : ''
                  }`}
                >
                  .XLS
                </button>
                <button
                  type="button"
                  onClick={() => onChangeFileFormat('pdf')}
                  title="Documento PDF (.pdf)"
                  className={`ios-segmented-item text-center ${
                    exportFileFormat === 'pdf' ? 'ios-segmented-item-active' : ''
                  }`}
                >
                  .PDF
                </button>
              </div>
            </div>

            <div className="bg-[var(--surface-elevated)] rounded-2xl p-3.5 flex items-center justify-between gap-2 shadow-[var(--shadow-card)]">
              <div>
                <span className="text-[13px] font-semibold text-[var(--text-primary)] block">Incluir Resumo</span>
                <span className="text-[12px] text-[var(--text-muted)] block">
                  Totais e presença da turma
                </span>
              </div>
              <input
                type="checkbox"
                checked={includeSummarySheet}
                onChange={(e) => onChangeIncludeSummarySheet(e.target.checked)}
                className="w-5 h-5 accent-[var(--action-primary)] rounded cursor-pointer"
              />
            </div>
          </div>

          {/* 3. Grade Dupla: Campos e Ordem */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7 bg-[var(--surface-elevated)] rounded-2xl p-4 space-y-3 shadow-[var(--shadow-card)]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="font-display text-[14px] font-bold text-[var(--text-primary)] tracking-[-0.015em]">
                  Campos disponíveis ({CLASS_EXPORT_COLUMNS.length})
                </h3>

                <div className="relative w-full sm:w-56">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={columnSearchTerm}
                    onChange={(e) => setColumnSearchTerm(e.target.value)}
                    placeholder="Buscar campo..."
                    className="w-full min-h-[38px] pl-8 pr-2.5 rounded-xl bg-[var(--surface-sunken)] text-[13px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)] transition-all"
                  />
                </div>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setActiveCategoryFilter('all')}
                  className={`min-h-[32px] px-3 py-1 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    activeCategoryFilter === 'all'
                      ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                      : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                  }`}
                >
                  Todas
                </button>
                {EXPORT_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategoryFilter(cat)}
                    className={`min-h-[32px] px-3 py-1 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      activeCategoryFilter === cat
                        ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                        : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[310px] overflow-y-auto pr-1">
                {availableColumnsFiltered.map((col) => {
                  const isChecked = selectedColumnIds.includes(col.id);
                  const orderPos = selectedColumnIds.indexOf(col.id);
                  return (
                    <label
                      key={col.id}
                      className={`p-2.5 rounded-xl flex items-center justify-between gap-2 cursor-pointer select-none transition-all min-w-0 ${
                        isChecked
                          ? 'bg-[var(--action-primary-soft)] text-[var(--action-primary)] shadow-2xs'
                          : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handleToggleColumn(col.id)}
                          className="w-4 h-4 accent-[var(--action-primary)] rounded cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-[12.5px] block break-words leading-snug text-[var(--text-primary)]">
                            {col.shortLabel}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)] block break-words leading-snug">
                            {col.label}
                          </span>
                        </div>
                      </div>

                      {isChecked && (
                        <span className="px-2 py-0.5 rounded-lg bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold text-[11px] tabular-nums shrink-0">
                          {orderPos + 1}ª
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-[var(--surface-elevated)] rounded-2xl p-4 space-y-3 shadow-[var(--shadow-card)]">
              <div>
                <h3 className="font-display text-[14px] font-bold text-[var(--text-primary)] tracking-[-0.015em]">
                  Ordem ({selectedColDefs.length})
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Arraste ou use as setas para reordenar
                </p>
              </div>

              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {selectedColDefs.map((col, idx) => (
                  <div
                    key={col.id}
                    draggable
                    onDragStart={() => setDraggedColIndex(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedColIndex === null || draggedColIndex === idx) return;
                      const next = [...selectedColumnIds];
                      const [moved] = next.splice(draggedColIndex, 1);
                      next.splice(idx, 0, moved);
                      onSaveSelectedColumns(next);
                      setDraggedColIndex(null);
                    }}
                    className="p-2.5 rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing min-w-0 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="w-7 h-7 rounded-lg bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold text-[12px] tabular-nums flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="font-semibold text-[12.5px] text-[var(--text-primary)] block break-words leading-snug">
                          {col.shortLabel}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] block break-words leading-snug">
                          {col.label}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveColumn(idx, 'top')}
                        title="Mover para 1ª"
                        className="w-8 h-8 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--action-primary-soft)] text-[var(--text-primary)] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors shadow-2xs"
                      >
                        <ChevronsUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveColumn(idx, 'up')}
                        title="Subir"
                        className="w-8 h-8 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--action-primary-soft)] text-[var(--text-primary)] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors shadow-2xs"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === selectedColDefs.length - 1}
                        onClick={() => handleMoveColumn(idx, 'down')}
                        title="Descer"
                        className="w-8 h-8 rounded-lg bg-[var(--surface-base)] hover:bg-[var(--action-primary-soft)] text-[var(--text-primary)] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-colors shadow-2xs"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={selectedColDefs.length <= 1}
                        onClick={() => handleToggleColumn(col.id)}
                        title="Remover"
                        className="w-8 h-8 rounded-lg bg-[var(--feedback-danger-bg)] hover:opacity-90 text-[var(--feedback-danger-fg)] flex items-center justify-center disabled:opacity-30 cursor-pointer transition-opacity"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Pré-visualização */}
          <div className="bg-[var(--surface-elevated)] rounded-2xl p-4 space-y-2.5 shadow-[var(--shadow-card)]">
            <div className="flex items-center justify-between">
              <span className="font-display text-[12px] font-bold uppercase tracking-[0.03em] text-[var(--text-muted)]">
                Prévia (.{exportFileFormat.toUpperCase()})
              </span>
              <span className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                {previewData.rows.length} linhas × {previewData.headers.length} colunas
              </span>
            </div>

            <div className="rounded-xl overflow-x-auto bg-[var(--surface-sunken)] no-scrollbar">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-[var(--action-primary)] text-[var(--text-on-primary)] font-semibold uppercase whitespace-nowrap">
                  <tr>
                    {previewData.headers.map((h, i) => (
                      <th key={`${h}-${i}`} className="py-2 px-2.5">
                        <span className="opacity-80 mr-1 tabular-nums">{i + 1}.</span>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="whitespace-nowrap">
                  {previewData.rows.slice(0, 4).map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className="glass-table-row hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      {previewData.headers.map((h, cIdx) => (
                        <td
                          key={`${rIdx}-${cIdx}`}
                          className="py-1.5 px-2.5 text-[var(--text-primary)] font-medium max-w-[220px] truncate"
                        >
                          {String(row[h] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Rodapé do Modal */}
        <div className="modal-footer-surface px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[12px] text-[var(--text-muted)] font-medium tabular-nums">
            Relatorio_{classGroup.name.replace(/\s+/g, '_')}_2027.{exportFileFormat}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-[13px] cursor-pointer transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={onExecuteDownload}
              className="min-h-[40px] px-5 rounded-2xl bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] font-semibold text-[13px] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-[18px] h-[18px]" />
              <span>
                Baixar .{exportFileFormat.toUpperCase()} ({selectedColDefs.length})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
