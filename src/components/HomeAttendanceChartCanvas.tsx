import React from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
  ReferenceLine,
} from 'recharts';
import { ClassGroup } from '../types';
import type { HomeChartClassDatum } from './HomeAttendanceChart';

interface HomeAttendanceChartCanvasProps {
  chartData: HomeChartClassDatum[];
  onSelectClass: (cls: ClassGroup) => void;
}

const HomeAttendanceChartCanvas: React.FC<HomeAttendanceChartCanvasProps> = ({
  chartData,
  onSelectClass,
}) => {
  return (
    <div className="w-full overflow-x-auto pb-1 no-scrollbar">
      <div className="min-w-[1120px] w-full h-[290px] sm:h-[330px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 16, right: 36, left: -8, bottom: 18 }}
            barCategoryGap="18%"
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--text-muted)"
              strokeOpacity={0.22}
              strokeDasharray="3 3"
            />
            <XAxis
              dataKey="shortName"
              interval={0}
              axisLine={{ stroke: 'var(--text-muted)', strokeOpacity: 0.3 }}
              tickLine={false}
              height={72}
              tick={(props: any) => {
                const { x, y, payload } = props;
                const item = chartData.find((d) => d.shortName === payload?.value);
                const isBelow = item ? item.presence < 75 : false;
                return (
                  <g transform={`translate(${x},${y})`}>
                    <text
                      x={0}
                      y={0}
                      dy={10}
                      textAnchor="end"
                      fill={isBelow ? 'var(--status-absent-fg)' : 'var(--text-muted)'}
                      fontSize={10}
                      fontWeight={isBelow ? 700 : 500}
                      transform="rotate(-38)"
                    >
                      {payload?.value}
                    </text>
                  </g>
                );
              }}
            />
            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              axisLine={false}
              tickLine={false}
              width={44}
              tick={{
                fontSize: 11,
                fill: 'var(--text-muted)',
                fontWeight: 500,
              }}
              unit="%"
            />
            <Tooltip
              cursor={{ fill: 'var(--action-primary-soft)' }}
              content={({ active, payload }) => {
                if (active && payload && payload.length) {
                  const data = payload[0].payload;
                  const statusText =
                    data.presence < 75
                      ? 'Abaixo da meta LDB'
                      : data.presence < 85
                      ? 'Em atenção'
                      : 'Frequência regular';
                  const statusColor =
                    data.presence < 75
                      ? 'text-[var(--status-absent-fg)]'
                      : data.presence < 85
                      ? 'text-[var(--status-justified-fg)]'
                      : 'text-[var(--status-present-fg)]';
                  return (
                    <div className="bg-[var(--surface-base)] text-[var(--text-primary)] px-4 py-3 rounded-2xl text-xs sm:text-[13px] shadow-[var(--shadow-elevated)] space-y-1.5 min-w-[200px]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-semibold text-[var(--text-primary)]">{data.name}</span>
                        <span className={`font-semibold tabular-nums ${statusColor}`}>
                          {data.presence}%
                        </span>
                      </div>
                      <div className="text-[var(--text-muted)] text-xs">
                        {data.shift} · {data.teacherName}
                      </div>
                      <div className="pt-1.5 bg-[var(--surface-sunken)] -mx-2 px-2.5 py-1.5 rounded-xl flex items-center justify-between gap-3 text-[11px]">
                        <span className={`font-medium ${statusColor}`}>{statusText}</span>
                        <span className="text-[var(--text-muted)] tabular-nums">
                          {data.studentsCount} estudantes
                        </span>
                      </div>
                    </div>
                  );
                }
                return null;
              }}
            />
            <ReferenceLine
              y={75}
              stroke="var(--status-absent-solid)"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              label={{
                value: 'Meta 75%',
                fill: 'var(--status-absent-fg)',
                fontSize: 11,
                fontWeight: 600,
                position: 'right',
              }}
            />
            <Bar
              dataKey="presence"
              radius={[6, 6, 0, 0]}
              maxBarSize={24}
              className="cursor-pointer"
              onClick={(barEntry: any) => {
                const cls = barEntry?.payload?.classRef || barEntry?.classRef;
                if (cls) onSelectClass(cls);
              }}
            >
              {chartData.map((entry) => {
                let barColor = 'var(--status-present-solid)';
                if (entry.presence < 75) barColor = 'var(--status-absent-solid)';
                else if (entry.presence < 85) barColor = 'var(--status-justified-solid)';
                return (
                  <Cell
                    key={`cell-${entry.id}`}
                    fill={barColor}
                    className="hover:opacity-80 transition-opacity"
                  />
                );
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default HomeAttendanceChartCanvas;
