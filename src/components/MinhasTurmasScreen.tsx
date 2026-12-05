import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ClassGroup, UserRole } from '../types';
import {
  Search,
  X,
  LayoutGrid,
  Table as TableIcon,
  ChevronRight,
  Sun,
  Sunset,
  Users,
} from 'lucide-react';
import { getStoredOfficialCalendarConfig } from '../services/db';
import { PaginationBar } from './ui/PaginationBar';
import { formatFaltas } from '../utils/attendanceAbbreviations';
import { ExportFormatButton } from './ui/ExportFormatButton';
import { exportUniversalReport } from '../utils/universalExport';
import { buildTurmasOverviewReport } from '../utils/reportBuilders';
import { toast } from 'sonner';

import { Button, Card, EmptyState, Tabs } from './ui';

interface MinhasTurmasScreenProps {
  classes: ClassGroup[];
  userRole: UserRole;
  onSelectClassForDetails: (classGroup: ClassGroup) => void;
  hasMoreCloudClasses?: boolean;
  isLoadingMoreCloudClasses?: boolean;
  onLoadMoreCloudClasses?: () => void;
}

export const MinhasTurmasScreen: React.FC<MinhasTurmasScreenProps> = ({
  classes,
  userRole,
  onSelectClassForDetails,
  hasMoreCloudClasses = false,
  isLoadingMoreCloudClasses = false,
  onLoadMoreCloudClasses,
}) => {
  const [selectedShift, setSelectedShift] = useState<'Todos' | 'Turno Manhã' | 'Turno Tarde'>('Todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [turmasViewMode, setTurmasViewMode] = useState<'grid' | 'table'>('grid');
  const [currentPage, setCurrentPage] = useState(1);
  const [showAllClasses, setShowAllClasses] = useState(false);
  const classesTopRef = useRef<HTMLDivElement | null>(null);
  const PAGE_SIZE = 16;
  const activeSchoolYear = useMemo(
    () => getStoredOfficialCalendarConfig().year || 2027,
    []
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedShift, searchTerm, turmasViewMode]);


  const manhaCount = useMemo(
    () => classes.filter((c) => c.shift === 'Turno Manhã').length,
    [classes]
  );
  const tardeCount = useMemo(
    () => classes.filter((c) => c.shift === 'Turno Tarde').length,
    [classes]
  );

  const missingScannedFichasSummary = useMemo(() => {
    let totalMissing = 0;
    classes.forEach((cls) => {
      cls.students.forEach((s) => {
        const hasPdf = Boolean(
          (s.fichaPdfDriveUrl && s.fichaPdfDriveUrl.trim().length > 0) ||
            (s.fichaPdfDriveId && s.fichaPdfDriveId.trim().length > 0)
        );
        if (!hasPdf) totalMissing++;
      });
    });
    return { totalMissing };
  }, [classes]);

  const cleanSearch = searchTerm.toLowerCase().replace(/[^a-z0-9]/g, '');
  const rawSearchLower = searchTerm.toLowerCase().trim();

  const filteredClasses = useMemo(() => {
    return classes.filter((cls) => {
      if (selectedShift !== 'Todos' && cls.shift !== selectedShift) {
        return false;
      }

      if (!searchTerm.trim()) {
        return true;
      }

      const nameNormalized = cls.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const teacherNormalized = (cls.teacherName || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const sedNormalized = (cls.classeSedCode || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const artNormalized = (cls.artTeacher || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const peNormalized = (cls.peTeacher || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
      const englishNormalized = (cls.englishTeacher || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

      return (
        nameNormalized.includes(cleanSearch) ||
        cls.name.toLowerCase().includes(rawSearchLower) ||
        (cls.turmaAbrev &&
          cls.turmaAbrev.toLowerCase().replace(/[^a-z0-9]/g, '').includes(cleanSearch)) ||
        teacherNormalized.includes(cleanSearch) ||
        cls.room.toLowerCase().includes(rawSearchLower) ||
        sedNormalized.includes(cleanSearch) ||
        artNormalized.includes(cleanSearch) ||
        peNormalized.includes(cleanSearch) ||
        englishNormalized.includes(cleanSearch)
      );
    });
  }, [classes, selectedShift, searchTerm, cleanSearch, rawSearchLower]);

  return (
    <div className="flex flex-col w-full min-w-0 max-w-[1600px] mx-auto space-y-5 pb-16 animate-gentle-fade text-[var(--text-primary)]">
      {/* Cabeçalho Institucional */}
      <Card variant="glass" className="p-3.5 sm:p-7">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="space-y-1.5 min-w-0 flex-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] break-words">
              Turmas
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[var(--text-muted)] break-words">
              <span className="font-semibold text-[var(--text-primary)]">Ano Letivo {activeSchoolYear}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                {classes.length} turmas ({manhaCount} Manhã · {tardeCount} Tarde)
              </span>
              {missingScannedFichasSummary.totalMissing > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--status-absent-fg)] font-semibold tabular-nums">
                    {missingScannedFichasSummary.totalMissing} sem Ficha Informativa
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0 shrink-0">
            <ExportFormatButton
              label="Exportar Turmas"
              variant="secondary"
              disabled={filteredClasses.length === 0}
              onExport={async (format) => {
                const report = buildTurmasOverviewReport({
                  classes: filteredClasses,
                  schoolYear: activeSchoolYear,
                  shiftFilterLabel: selectedShift === 'Todos' ? 'Todos os turnos' : selectedShift,
                  searchTerm,
                });
                const fileName = await exportUniversalReport(report, format);
                toast.success(`Arquivo ${fileName} baixado com sucesso!`);
              }}
            />
          </div>
        </div>
      </Card>

      {/* Barra de Filtros e Busca */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 min-w-0">
        <Tabs
          ariaLabel="Filtrar turmas por turno"
          value={selectedShift}
          onChange={(val) => setSelectedShift(val)}
          items={[
            { id: 'Todos', label: 'Todas', badge: classes.length },
            {
              id: 'Turno Manhã',
              label: 'Manhã',
              badge: manhaCount,
              icon: <Sun className="w-3.5 h-3.5 text-[var(--accent-gold)]" aria-hidden="true" />,
            },
            {
              id: 'Turno Tarde',
              label: 'Tarde',
              badge: tardeCount,
              icon: <Sunset className="w-3.5 h-3.5 text-[var(--action-primary)]" aria-hidden="true" />,
            },
          ]}
        />

        <div className="flex items-center gap-2.5 flex-1 min-w-0 sm:max-w-md">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar turma, regente ou código SED..."
              aria-label="Buscar turma, regente ou código SED"
              className="w-full min-h-[44px] sm:min-h-[40px] pl-10 pr-9 bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-elevated)] text-[var(--text-primary)] text-sm rounded-xl transition-all placeholder:text-[var(--text-muted)] shadow-[var(--shadow-card)]"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                aria-label="Limpar busca"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--surface-sunken)] shrink-0">
            <button
              type="button"
              onClick={() => setTurmasViewMode('grid')}
              title="Grade de Cartões"
              aria-label="Visualizar em cartões"
              aria-pressed={turmasViewMode === 'grid'}
              className={`min-h-[36px] min-w-[36px] px-2.5 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                turmasViewMode === 'grid'
                  ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTurmasViewMode('table')}
              title="Tabela de Dados"
              aria-label="Visualizar em tabela"
              aria-pressed={turmasViewMode === 'table'}
              className={`min-h-[36px] min-w-[36px] px-2.5 rounded-lg flex items-center justify-center cursor-pointer transition-colors ${
                turmasViewMode === 'table'
                  ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-card)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <TableIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Exibição: Tabela ou Cartões Minimalistas (Oculto para PEB 1 para evitar card duplicado) */}
      {userRole !== 'usuario' && (() => {
        const totalClassPages = Math.max(1, Math.ceil(filteredClasses.length / PAGE_SIZE));
        const safeClassPage = Math.min(currentPage, totalClassPages);
        const visibleClassesSlice = showAllClasses
          ? filteredClasses
          : filteredClasses.slice((safeClassPage - 1) * PAGE_SIZE, safeClassPage * PAGE_SIZE);
        const handleClassPageChange = (nextPage: number) => {
          setCurrentPage(nextPage);
          if (classesTopRef.current) {
            classesTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        };

        return (
          <div ref={classesTopRef} className="space-y-2.5 scroll-mt-24">
            {turmasViewMode === 'table' ? (
        <div className="glass-surface rounded-3xl overflow-x-auto no-scrollbar">
          <table className="w-full text-left text-xs sm:text-sm min-w-[780px]">
            <thead className="bg-[var(--surface-sunken)] text-[var(--text-muted)] font-semibold text-xs">
              <tr>
                <th className="py-3.5 px-4">Turma</th>
                <th className="py-3.5 px-3">Turno e Sala</th>
                <th className="py-3.5 px-3">Regente</th>
                <th className="py-3.5 px-3 text-center">Estudantes</th>
                <th className="py-3.5 px-3 text-center">Frequência</th>
                <th className="py-3.5 px-3 text-center">Faltas</th>
                <th className="py-3.5 px-4 text-right"></th>
              </tr>
            </thead>
            <tbody>
              {filteredClasses.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-[var(--text-muted)] text-sm">
                    Nenhuma turma encontrada.
                  </td>
                </tr>
              ) : (
                visibleClassesSlice.map((cls) => {
                  return (
                    <tr
                      key={cls.id}
                      onClick={() => onSelectClassForDetails(cls)}
                      className="glass-table-row cursor-pointer group"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
                            <Users className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div>
                            <span className="font-semibold text-sm text-[var(--text-primary)] block">
                              {cls.name}
                            </span>
                            {cls.classeSedCode && (
                              <span className="tabular-nums text-xs text-[var(--text-muted)]">
                                SED {cls.classeSedCode}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[var(--text-primary)]">
                        <span className="block font-medium text-xs sm:text-sm">{cls.shift.replace('Turno ', '')}</span>
                        <span className="text-xs text-[var(--text-muted)]">{cls.room}</span>
                      </td>
                      <td className="py-3.5 px-3">
                        {cls.isVaga || cls.teacherName === 'TURMA VAGA' ? (
                          <span className="text-[var(--accent-gold-fg)] font-medium">Turma vaga</span>
                        ) : (
                          <span className="text-[var(--text-secondary)] block break-words max-w-[260px] leading-snug">
                            {cls.teacherName || 'Regente a atribuir'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums font-semibold text-[var(--text-primary)]">
                        {cls.totalStudents}
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums font-semibold text-[var(--status-present-fg)]">
                        {cls.presenceRate}%
                      </td>
                      <td className="py-3 px-3 text-center tabular-nums">
                        <span className={cls.monthlyAbsences > 0 ? 'text-[var(--status-absent-fg)] font-semibold' : 'text-[var(--text-muted)]'}>
                          {cls.monthlyAbsences}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-[var(--action-primary-text)] group-hover:translate-x-0.5 transition-transform">
                          <span>Alunos</span>
                          <ChevronRight className="w-4 h-4" aria-hidden="true" />
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : (
        /* Cartões com Container Queries (Clique direto abre os estudantes) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 items-stretch">
          {filteredClasses.length === 0 ? (
            <div className="col-span-full">
              <EmptyState
                icon={<Users className="w-6 h-6" />}
                title="Nenhuma turma encontrada"
                description={
                  searchTerm
                    ? `Não encontramos turmas correspondentes a "${searchTerm}".`
                    : 'Nenhuma turma cadastrada para o filtro selecionado.'
                }
                actionLabel={searchTerm ? 'Limpar busca' : undefined}
                onAction={searchTerm ? () => setSearchTerm('') : undefined}
              />
            </div>
          ) : (
            visibleClassesSlice.map((cls) => {
              return (
                <button
                  key={cls.id}
                  type="button"
                  onClick={() => onSelectClassForDetails(cls)}
                  className="@container w-full min-w-0 text-left glass-surface hover:bg-[var(--surface-hover)] rounded-2xl p-3.5 card-interactive flex flex-col justify-between gap-3 cursor-pointer group min-h-[124px] transition-all"
                >
                  <div className="flex items-start justify-between gap-2.5 w-full min-w-0">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-[var(--action-primary-soft)] group-hover:bg-[var(--action-primary)] text-[var(--action-primary-text)] group-hover:text-[var(--text-on-primary)] flex items-center justify-center shrink-0 transition-colors">
                        <Users className="w-[18px] h-[18px]" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h2 className="font-display text-base @[280px]:text-[17px] font-bold text-[var(--text-primary)] group-hover:text-[var(--action-primary-text)] transition-colors leading-snug break-words tracking-tight">
                          {cls.name}
                        </h2>
                        <p className="text-xs sm:text-sm text-[var(--text-muted)] break-words leading-snug">
                          {cls.shift.replace('Turno ', '')} · {cls.room}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                      <span className="tabular-nums font-semibold text-xs sm:text-sm text-[var(--status-present-fg)]">
                        {cls.presenceRate}%
                      </span>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] group-hover:text-[var(--action-primary-text)] group-hover:translate-x-0.5 transition-all" aria-hidden="true" />
                    </div>
                  </div>

                  <div className="w-full min-w-0 space-y-1 pt-0.5">
                    {cls.isVaga || cls.teacherName === 'TURMA VAGA' ? (
                      <p className="text-xs sm:text-sm font-medium text-[var(--accent-gold-fg)] break-words leading-snug">
                        Turma vaga
                      </p>
                    ) : (
                      <p className="text-xs sm:text-sm text-[var(--text-secondary)] break-words leading-snug">
                        {cls.teacherName || 'Regente a atribuir'}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] font-medium tabular-nums">
                      <span>{cls.totalStudents} estudantes</span>
                      <span aria-hidden="true">·</span>
                      <span className={cls.monthlyAbsences > 0 ? 'text-[var(--status-absent-fg)] font-semibold' : ''}>
                        {formatFaltas(cls.monthlyAbsences)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
            )}

            {(filteredClasses.length > PAGE_SIZE || (hasMoreCloudClasses && onLoadMoreCloudClasses)) && (
              <div className="space-y-3">
                {filteredClasses.length > PAGE_SIZE && (
                  <PaginationBar
                    currentPage={showAllClasses ? 1 : safeClassPage}
                    totalItems={filteredClasses.length}
                    pageSize={showAllClasses ? filteredClasses.length : PAGE_SIZE}
                    onPageChange={handleClassPageChange}
                    itemLabel="turmas"
                    extraAction={
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowAllClasses((prev) => !prev)}
                      >
                        {showAllClasses ? `Paginar (${PAGE_SIZE} por página)` : `Ver todas (${filteredClasses.length})`}
                      </Button>
                    }
                  />
                )}

                {hasMoreCloudClasses && onLoadMoreCloudClasses && (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="secondary"
                      size="md"
                      disabled={isLoadingMoreCloudClasses}
                      isLoading={isLoadingMoreCloudClasses}
                      loadingText="Carregando mais turmas..."
                      onClick={onLoadMoreCloudClasses}
                    >
                      Carregar mais turmas da nuvem (+20)
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};

