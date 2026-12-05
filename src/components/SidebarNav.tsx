import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ScreenType } from '../types';
import { NavGroupConfig, NavItemConfig } from '../utils/navigation';
import { SFSymbol } from './ui/SFSymbol';
import { SyncElapsedTimeBadge } from './SyncElapsedTimeBadge';
import { triggerMenuHaptic } from '../utils/haptics';

interface SidebarNavProps {
  currentScreen: ScreenType;
  groups: NavGroupConfig[];
  pinned: boolean;
  onTogglePin: () => void;
  onExpandedChange?: (expanded: boolean) => void;
  onChangeScreen: (screen: ScreenType) => void;
  onQuickAttendance?: () => void;
  showQuickAttendance: boolean;
  onOpenSearch?: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  currentScreen,
  groups,
  pinned,
  onTogglePin,
  onExpandedChange,
  onChangeScreen,
  onQuickAttendance: _onQuickAttendance,
  showQuickAttendance: _showQuickAttendance,
  onOpenSearch,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const navRef = useRef<HTMLElement>(null);
  const collapseTimerRef = useRef<number | null>(null);
  const [isAutoExpanded, setIsAutoExpanded] = useState(false);

  const collapsed = !pinned && !isAutoExpanded;

  useEffect(() => {
    onExpandedChange?.(!collapsed);
  }, [collapsed, onExpandedChange]);

  const clearCollapseTimer = () => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearCollapseTimer();
  }, []);

  const handleMouseEnter = () => {
    clearCollapseTimer();
    if (!pinned) {
      setIsAutoExpanded(true);
    }
  };

  const handleMouseLeave = () => {
    clearCollapseTimer();
    if (!pinned) {
      collapseTimerRef.current = window.setTimeout(() => {
        setIsAutoExpanded(false);
      }, 140);
    }
  };

  const handleFocusCapture = () => {
    clearCollapseTimer();
    if (!pinned) {
      setIsAutoExpanded(true);
    }
  };

  const handleBlurCapture = (e: React.FocusEvent<HTMLElement>) => {
    if (!pinned && !e.currentTarget.contains(e.relatedTarget as Node | null)) {
      clearCollapseTimer();
      setIsAutoExpanded(false);
    }
  };

  const collapseAfterSelection = () => {
    clearCollapseTimer();
    if (!pinned) {
      setIsAutoExpanded(false);
      const active = document.activeElement as HTMLElement | null;
      if (active && navRef.current?.contains(active) && !active.matches(':focus-visible')) {
        active.blur();
      }
    }
  };

  const isItemActive = (item: NavItemConfig): boolean => {
    if (!item.screen) return false;
    if (item.screen === 'turmas') {
      return currentScreen === 'turmas' || currentScreen === 'detalhes';
    }
    return currentScreen === item.screen;
  };

  const handleNavKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const buttons = Array.from(
      navRef.current?.querySelectorAll<HTMLButtonElement>('button[data-sidebar-item="true"]') || []
    );
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIndex === -1) return;

    e.preventDefault();
    let nextIndex = currentIndex;
    if (e.key === 'ArrowDown') nextIndex = (currentIndex + 1) % buttons.length;
    else if (e.key === 'ArrowUp') nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = buttons.length - 1;
    buttons[nextIndex]?.focus();
  };

  return (
    <aside
      aria-label="Menu Lateral de Navegação"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocusCapture={handleFocusCapture}
      onBlurCapture={handleBlurCapture}
      className={`hidden lg:flex flex-col fixed top-[calc(4rem+env(safe-area-inset-top,0px))] left-0 bottom-0 z-[var(--z-sticky)] bg-[var(--surface-base)] transition-[width,box-shadow] duration-200 ease-out select-none ${
        collapsed
          ? 'w-[76px] shadow-[var(--shadow-card)]'
          : !pinned
          ? 'w-[256px] shadow-[var(--shadow-elevated)]'
          : 'w-[256px] shadow-[var(--shadow-card)]'
      }`}
    >
      <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4 space-y-5">

        {onOpenSearch && (
          <div>
            <button
              type="button"
              onClick={() => {
                triggerMenuHaptic('light');
                collapseAfterSelection();
                onOpenSearch();
              }}
              title={collapsed ? 'Busca Rápida (Ctrl+K)' : undefined}
              className={`w-full min-h-[40px] rounded-xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors flex items-center cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'justify-between px-3'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <SFSymbol name="search" size={17} className="shrink-0" />
                {!collapsed && <span className="truncate">Buscar aluno, turma...</span>}
              </span>
              {!collapsed && (
                <kbd className="px-1.5 py-0.5 text-[10px] rounded bg-[var(--surface-base)] text-[var(--text-muted)] font-mono font-semibold shrink-0">
                  ⌘K
                </kbd>
              )}
            </button>
          </div>
        )}

        <nav
          ref={navRef}
          aria-label="Navegação por tarefas"
          onKeyDown={handleNavKeyDown}
          className="space-y-5"
        >
          {groups.map((group) => (
            <div key={group.id} className="space-y-1">
              {!collapsed && (
                <p className="px-3 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)] truncate">
                  {group.groupLabel}
                </p>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const active = isItemActive(item);
                  return (
                    <button
                      key={item.id}
                      data-sidebar-item="true"
                      type="button"
                      onClick={() => {
                        triggerMenuHaptic('light');
                        collapseAfterSelection();
                        if (item.screen) {
                          onChangeScreen(item.screen);
                        }
                      }}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? item.label : item.description}
                      className={`relative w-full min-h-[42px] rounded-xl flex items-center transition-colors cursor-pointer ${
                        collapsed ? 'justify-center px-0' : 'justify-start gap-2.5 px-3'
                      } ${
                        active
                          ? 'text-[var(--action-primary-text)] font-semibold'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] font-medium'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId={prefersReducedMotion ? undefined : 'sidebarActiveHighlight'}
                          transition={{ type: 'spring', stiffness: 460, damping: 35, mass: 0.7 }}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-xl bg-[var(--action-primary-soft)]"
                        />
                      )}
                      <SFSymbol
                        name={item.symbolName}
                        filled={active}
                        size={19}
                        weight={active ? 540 : 420}
                        className="relative z-10 shrink-0"
                      />
                      {!collapsed && (
                        <span className="relative z-10 text-[13px] truncate text-left flex-1">
                          {item.label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] space-y-2 bg-[var(--surface-sunken)]">
        {!collapsed && (
          <div className="px-0.5">
            <SyncElapsedTimeBadge variant="subtle" className="w-full justify-start" />
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            triggerMenuHaptic('light');
            clearCollapseTimer();
            setIsAutoExpanded(false);
            onTogglePin();
          }}
          aria-pressed={pinned}
          aria-label={pinned ? 'Ativar recolhimento automático do menu' : 'Fixar menu lateral aberto'}
          title={pinned ? 'Voltar para recolhimento automático' : 'Fixar menu aberto'}
          className={`w-full min-h-[38px] rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-base)] transition-colors flex items-center cursor-pointer ${
            collapsed ? 'justify-center px-0' : 'justify-between px-3'
          }`}
        >
          {!collapsed && (
            <span>{pinned ? 'Recolhimento automático' : 'Fixar menu aberto'}</span>
          )}
          <SFSymbol
            name={pinned ? 'dock_to_left' : 'dock_to_right'}
            size={18}
            weight={440}
          />
        </button>
      </div>
    </aside>
  );
};
