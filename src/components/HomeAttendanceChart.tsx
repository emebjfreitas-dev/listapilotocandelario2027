import React, { useEffect, useRef, useState, Suspense } from 'react';
import { ClassGroup } from '../types';
import { SFSymbol } from './ui/SFSymbol';
import { Button, Card, Tabs } from './ui';
import { triggerMenuHaptic } from '../utils/haptics';

const LazyHomeAttendanceChartCanvas = React.lazy(() => import('./HomeAttendanceChartCanvas'));

export interface HomeChartClassDatum {
  id: string;
  classRef: ClassGroup;
  name: string;
  shortName: string;
  presence: number;
  studentsCount: number;
  shift: string;
  teacherName: string;
}

interface HomeAttendanceChartProps {
  chartData: HomeChartClassDatum[];
  chartBandSummary: {
    avg: number;
    regular: number;
    attention: number;
    below: number;
  };
  chartSortMode: 'default' | 'asc';
  onToggleSortMode: () => void;
  chartFilterShift: 'all' | 'MANHÃ' | 'TARDE';
  onChangeFilterShift: (next: 'all' | 'MANHÃ' | 'TARDE') => void;
  totalClassesCount: number;
  morningCount: number;
  afternoonCount: number;
  onSelectClass: (cls: ClassGroup) => void;
}

const ChartPlaceholder: React.FC<{ hasData: boolean }> = ({ hasData }) => (
  <div className="w-full h-[290px] sm:h-[330px] rounded-2xl bg-[var(--surface-sunken)] flex items-center justify-center px-4 text-center">
    <p className="text-xs sm:text-sm text-[var(--text-muted)]">
      {hasData ? 'Preparando gráfico de frequência...' : 'Sem dados de frequência para o filtro selecionado.'}
    </p>
  </div>
);

export const HomeAttendanceChart: React.FC<HomeAttendanceChartProps> = ({
  chartData,
  chartBandSummary,
  chartSortMode,
  onToggleSortMode,
  chartFilterShift,
  onChangeFilterShift,
  totalClassesCount,
  morningCount,
  afternoonCount,
  onSelectClass,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isNearViewport, setIsNearViewport] = useState<boolean>(false);

  const hasData = chartData.length > 0;

  useEffect(() => {
    if (!hasData || isNearViewport) return;

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '140px 0px', threshold: 0.01 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasData, isNearViewport]);

  return (
    <Card variant="glass" noPadding className="p-3.5 sm:p-7 space-y-5 min-w-0">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[var(--action-primary-soft)] text-[var(--action-primary)] flex items-center justify-center shrink-0">
              <SFSymbol name="bar_chart" filled size={20} weight={500} />
            </span>
            <span>Frequência das Turmas — Meta LDB</span>
          </h2>
          <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-1 break-words">
            Comparativo por turma com referência mínima de 75% · Toque em uma barra para abrir a turma
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant={chartSortMode === 'asc' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              triggerMenuHaptic('light');
              onToggleSortMode();
            }}
            leftIcon={<SFSymbol name="swap_vert" size={15} weight={500} className="shrink-0" />}
            title="Alternar entre ordem das turmas e menor frequência primeiro"
          >
            {chartSortMode === 'asc' ? 'Menor % primeiro' : 'Ordem das turmas'}
          </Button>

          <Tabs
            ariaLabel="Filtrar gráfico por turno"
            value={chartFilterShift}
            onChange={(next) => {
              triggerMenuHaptic('light');
              onChangeFilterShift(next);
            }}
            items={[
              { id: 'all', label: `Todas (${totalClassesCount})` },
              { id: 'MANHÃ', label: `Manhã (${morningCount})` },
              { id: 'TARDE', label: `Tarde (${afternoonCount})` },
            ]}
          />
        </div>
      </div>

      {/* Faixa de Indicadores Quantitativos */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-[var(--surface-sunken)] text-xs sm:text-[13px]">
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-2.5">
          <span className="text-[var(--text-muted)] font-medium">Média do recorte</span>
          <span className="font-display font-semibold text-[var(--text-primary)] text-sm sm:text-base tabular-nums">
            {chartBandSummary.avg}%
          </span>
        </div>
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-2.5">
          <span className="text-[var(--text-muted)] font-medium">Regular (≥ 85%)</span>
          <span className="font-display font-semibold text-[var(--status-present-fg)] text-sm sm:text-base tabular-nums">
            {chartBandSummary.regular}
          </span>
        </div>
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-2.5">
          <span className="text-[var(--text-muted)] font-medium">Atenção (75–84%)</span>
          <span className="font-display font-semibold text-[var(--status-justified-fg)] text-sm sm:text-base tabular-nums">
            {chartBandSummary.attention}
          </span>
        </div>
        <div className="flex items-baseline justify-between sm:justify-start sm:gap-2.5">
          <span className="text-[var(--text-muted)] font-medium">Abaixo de 75%</span>
          <span className="font-display font-semibold text-[var(--status-absent-fg)] text-sm sm:text-base tabular-nums">
            {chartBandSummary.below}
          </span>
        </div>
      </div>

      <div ref={containerRef}>
        {hasData && isNearViewport ? (
          <Suspense fallback={<ChartPlaceholder hasData={hasData} />}>
            <LazyHomeAttendanceChartCanvas chartData={chartData} onSelectClass={onSelectClass} />
          </Suspense>
        ) : (
          <ChartPlaceholder hasData={hasData} />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between text-xs text-[var(--text-muted)] pt-1 gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-present-solid)] shrink-0" aria-hidden="true" />
            ≥ 85% (Regular)
          </span>
          <span className="flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-justified-solid)] shrink-0" aria-hidden="true" />
            75% a 84% (Atenção)
          </span>
          <span className="flex items-center gap-2 font-medium">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--status-absent-solid)] shrink-0" aria-hidden="true" />
            &lt; 75% (Abaixo da Meta)
          </span>
        </div>
        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
          {chartData.length} turma(s) exibida(s)
        </span>
      </div>
    </Card>
  );
};
export default HomeAttendanceChart;
