import React from 'react';
import { ClassGroup, ScreenType } from '../types';
import { BreadcrumbItem } from '../utils/navigation';
import { SFSymbol } from './ui/SFSymbol';
import { triggerMenuHaptic } from '../utils/haptics';

interface BreadcrumbsProps {
  items: BreadcrumbItem[];
  canGoBack: boolean;
  onBack: () => void;
  onNavigate: (screen: ScreenType, classId?: string) => void;
  currentScreen?: ScreenType;
  selectedClass?: ClassGroup;
  availableClasses?: ClassGroup[];
  onSelectClass?: (cls: ClassGroup) => void;
  canLaunchAttendance?: boolean;
}

export const Breadcrumbs: React.FC<BreadcrumbsProps> = ({
  items,
  canGoBack,
  onBack,
  onNavigate,
  currentScreen,
  selectedClass,
  availableClasses = [],
  onSelectClass,
  canLaunchAttendance = false,
}) => {
  if (items.length <= 1 && !canGoBack) return null;

  const showClassSwitcher =
    Boolean(onSelectClass) &&
    availableClasses.length > 1 &&
    (currentScreen === 'detalhes' ||
      currentScreen === 'frequencia_mensal' ||
      currentScreen === 'faltas_consecutivas');

  const showSwitchToDetails = currentScreen === 'frequencia_mensal';

  return (
    <div className="mb-4 glass-surface rounded-2xl px-3 py-2 flex flex-wrap items-center justify-between gap-2.5 min-w-0">
      <nav
        aria-label="Caminho de navegação"
        className="flex items-center gap-1.5 min-w-0 overflow-x-auto py-0.5 text-xs sm:text-[13px] no-scrollbar"
      >
        {canGoBack && (
          <button
            type="button"
            onClick={() => {
              triggerMenuHaptic('light');
              onBack();
            }}
            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold shadow-[var(--shadow-card)] transition-colors cursor-pointer shrink-0 mr-1"
            aria-label="Voltar para a tela anterior"
          >
            <SFSymbol name="arrow_back" size={16} weight={520} />
            <span>Voltar</span>
          </button>
        )}

        <ol className="flex items-center gap-1 min-w-0 flex-wrap">
          {items.map((item, idx) => {
            const isLast = item.isCurrent || idx === items.length - 1;
            return (
              <li key={item.id} className="inline-flex items-center gap-1 min-w-0">
                {idx > 0 && (
                  <SFSymbol
                    name="chevron_right"
                    size={15}
                    className="text-[var(--text-muted)] shrink-0"
                    aria-hidden="true"
                  />
                )}
                {isLast || !item.screen ? (
                  <span
                    aria-current={isLast ? 'page' : undefined}
                    className="font-semibold text-[var(--text-primary)] truncate max-w-[180px] sm:max-w-[280px] px-1.5 py-0.5"
                  >
                    {item.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      triggerMenuHaptic('light');
                      onNavigate(item.screen!, item.classId);
                    }}
                    className="font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)] rounded-lg px-2 py-0.5 transition-colors cursor-pointer truncate max-w-[150px] sm:max-w-[220px]"
                  >
                    {item.label}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {(showClassSwitcher || showSwitchToDetails) && (
        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {showClassSwitcher && selectedClass && onSelectClass && (
            <div className="relative flex items-center">
              <label htmlFor="breadcrumb-class-switcher" className="sr-only">
                Trocar rapidamente de turma
              </label>
              <select
                id="breadcrumb-class-switcher"
                value={selectedClass.id}
                onChange={(e) => {
                  const found = availableClasses.find((c) => c.id === e.target.value);
                  if (found) {
                    triggerMenuHaptic('light');
                    onSelectClass(found);
                  }
                }}
                aria-label="Trocar rapidamente de turma"
                className="min-h-[34px] pl-3 pr-8 py-1 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--text-primary)] shadow-[var(--shadow-card)] transition-colors max-w-[175px] truncate"
              >
                {availableClasses.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showSwitchToDetails && (
            <button
              type="button"
              onClick={() => {
                triggerMenuHaptic('light');
                onNavigate('detalhes', selectedClass?.id);
              }}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-xl bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--action-primary-text)] text-xs font-semibold shadow-[var(--shadow-card)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <SFSymbol name="groups" size={15} />
              <span>Ver Turma</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
