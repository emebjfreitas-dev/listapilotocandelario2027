// @ts-nocheck
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AuthorizedUser, ClassGroup, ScreenType, UserRole } from '../types';
import { subscribeToSyncStatus, SyncStatusSnapshot } from '../services/firebaseSync';
import { isStrictSchoolAdmin } from '../services/db';
import {
  SyncQueueManager,
  SyncQueueManagerSnapshot,
  getUnifiedPendingDetails,
} from '../services/syncQueueManager';
import {
  ADMIN_ONLY_SCREENS,
  getNavigationConfigForRole,
  NavItemConfig,
} from '../utils/navigation';
import { ModalPortal } from './ui/ModalPortal';
import { SFSymbol } from './ui/SFSymbol';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { triggerMenuHaptic } from '../utils/haptics';

interface BottomNavProps {
  currentScreen: ScreenType;
  userRole?: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  assignedClassCount?: number;
  visibleClasses?: ClassGroup[];
  selectedClassId?: string;
  onSelectClass?: (cls: ClassGroup) => void;
  onChangeScreen: (screen: ScreenType) => void;
  onOpenCommandPalette?: (mode?: 'all' | 'students') => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
}

const normalize = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const BottomNav: React.FC<BottomNavProps> = ({
  currentScreen,
  userRole = 'admin',
  teacherRoleType,
  assignedClassCount = 1,
  visibleClasses = [],
  selectedClassId,
  onSelectClass,
  onChangeScreen,
  onOpenCommandPalette,
  highContrast = false,
  onToggleHighContrast,
}) => {
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [sheetSearch, setSheetSearch] = useState('');
  const sheetSearchRef = useRef<HTMLInputElement>(null);
  useModalScrollLock(showMoreMenu);
  const prefersReducedMotion = useReducedMotion();
  const [syncSnapshot, setSyncSnapshot] = useState<SyncStatusSnapshot>({
    status: 'synced',
    pendingCount: 0,
    lastSyncedAtISO: null,
    lastError: null,
    queue: [],
  });
  const [queueSnapshot, setQueueSnapshot] = useState<SyncQueueManagerSnapshot>(() =>
    SyncQueueManager.getSnapshot()
  );

  useEffect(() => {
    const unsubSync = subscribeToSyncStatus((snap) => setSyncSnapshot(snap));
    const unsubQueue = SyncQueueManager.subscribe((snap) => setQueueSnapshot(snap));
    return () => {
      unsubSync();
      unsubQueue();
    };
  }, []);

  useEffect(() => {
    if (!showMoreMenu) {
      setSheetSearch('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowMoreMenu(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMoreMenu]);

  const isAdmin = isStrictSchoolAdmin(userRole, teacherRoleType);

  const navConfig = useMemo(
    () =>
      getNavigationConfigForRole({
        userRole,
        teacherRoleType,
        isStrictAdmin: isAdmin,
        assignedClassCount,
      }),
    [userRole, teacherRoleType, isAdmin, assignedClassCount]
  );

  if (currentScreen === 'login') {
    return null;
  }

  const getIsItemActive = (item: NavItemConfig) => {
    if (item.action === 'open_more') {
      return showMoreMenu || (isAdmin && ADMIN_ONLY_SCREENS.includes(currentScreen));
    }
    if (!item.screen) return false;
    if (item.screen === 'turmas' || item.screen === 'detalhes') {
      return currentScreen === 'turmas' || currentScreen === 'detalhes';
    }
    return currentScreen === item.screen && !showMoreMenu;
  };

  const unifiedPendingCount = Math.max(syncSnapshot.pendingCount, queueSnapshot.pendingTasksCount);
  const unifiedPendingDetails =
    unifiedPendingCount > 0 || queueSnapshot.failedTasksCount > 0
      ? getUnifiedPendingDetails(syncSnapshot, queueSnapshot)
      : [];
  const hasPendingCloud = unifiedPendingCount > 0;
  const isActivelySyncing =
    syncSnapshot.status === 'syncing' || queueSnapshot.isProcessing;

  const q = normalize(sheetSearch);
  const filteredAdminGroups = navConfig.moreSheetGroups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          !q ||
          normalize(`${item.label} ${item.description || ''} ${group.groupLabel}`).includes(q)
      ),
    }))
    .filter((group) => group.items.length > 0);

  const quickTools = [
    ...(userRole !== 'peb2'
      ? [
          {
            id: 'tool-chamada',
            label: 'Fazer chamada de hoje',
            description: 'Ir direto ao registro de frequência',
            symbolName: 'fact_check',
            onRun: () => {
              setShowMoreMenu(false);
              onChangeScreen('frequencia_mensal');
            },
          },
        ]
      : []),
    ...(onOpenCommandPalette
      ? [
          {
            id: 'tool-busca',
            label: 'Busca Rápida de Alunos e Turmas',
            description: 'Localizar estudante, turma ou módulo',
            symbolName: 'search',
            onRun: () => {
              setShowMoreMenu(false);
              onOpenCommandPalette('all');
            },
          },
        ]
      : []),
    ...(onToggleHighContrast
      ? [
          {
            id: 'tool-hc',
            label: `Alto Contraste: ${highContrast ? 'Ativo' : 'Desativado'}`,
            description: 'Reforçar bordas e contraste para máxima legibilidade',
            symbolName: 'visibility',
            onRun: () => {
              onToggleHighContrast();
            },
          },
        ]
      : []),
  ].filter((t) => !q || normalize(`${t.label} ${t.description}`).includes(q));

  const gridColsClass =
    navConfig.bottomItems.length <= 4 ? 'grid-cols-4' : 'grid-cols-5';

  const tapAnimation = prefersReducedMotion ? undefined : { scale: 0.94 };

  return (
    <>
      <nav
        aria-label="Barra de Navegação Inferior"
        className="fixed bottom-0 left-0 right-0 w-full z-[var(--z-header)] pb-safe bg-[var(--surface-glass-strong)] backdrop-blur-2xl shadow-[0_-10px_28px_-10px_rgba(17,24,33,0.12)] lg:hidden"
      >
        <div className={`grid ${gridColsClass} items-center h-[64px] px-1.5 max-w-lg mx-auto gap-1`}>
          {navConfig.bottomItems.map((item) => {
            const isActive = getIsItemActive(item);
            const showPendingBadge = item.action === 'open_more' && hasPendingCloud;

            return (
              <motion.button
                key={item.id}
                type="button"
                whileTap={tapAnimation}
                transition={{ duration: 0.15 }}
                onClick={() => {
                  triggerMenuHaptic('light');
                  if (item.action === 'open_more') {
                    setShowMoreMenu((prev) => !prev);
                    return;
                  }
                  if (item.action === 'open_student_search') {
                    setShowMoreMenu(false);
                    onOpenCommandPalette?.('students');
                    return;
                  }
                  setShowMoreMenu(false);
                  if (item.screen) {
                    onChangeScreen(item.screen);
                  }
                }}
                aria-current={isActive && item.action !== 'open_more' ? 'page' : undefined}
                aria-expanded={item.action === 'open_more' ? showMoreMenu : undefined}
                className="group relative flex flex-col items-center justify-center w-full min-w-0 min-h-[48px] h-full py-1 px-1 cursor-pointer select-none rounded-2xl"
              >
                <div className="relative flex items-center justify-center w-12 h-7 rounded-full">
                  {isActive && (
                    <motion.span
                      layoutId={prefersReducedMotion ? undefined : 'bottomNavActivePill'}
                      transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[var(--action-primary-soft)] border border-[var(--border-hover)] shadow-[var(--glass-rim)]"
                    />
                  )}
                  <SFSymbol
                    name={item.symbolName}
                    filled={isActive}
                    size={21}
                    weight={isActive ? 540 : 410}
                    className={`relative z-10 transition-colors ${
                      isActive
                        ? 'text-[var(--action-primary-text)]'
                        : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
                    }`}
                  />
                  {showPendingBadge && (
                    <span
                      aria-label={`${unifiedPendingCount} pendência(s) de sincronização`}
                      className="absolute -top-0.5 right-0.5 z-20 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--status-justified-solid)] text-white text-[9px] font-bold flex items-center justify-center tabular-nums"
                    >
                      {unifiedPendingCount > 9 ? '9+' : unifiedPendingCount}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[11px] tracking-tight leading-none mt-1 whitespace-nowrap truncate max-w-full transition-colors ${
                    isActive
                      ? 'font-semibold text-[var(--action-primary-text)]'
                      : 'font-medium text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                  }`}
                >
                  {item.shortLabel || item.label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </nav>

      {showMoreMenu && (
        <ModalPortal onClose={() => setShowMoreMenu(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Menu Mais e Ferramentas"
            className="fixed inset-0 z-[var(--z-sheet)] overflow-hidden lg:hidden flex flex-col justify-end"
          >
            <div
              className="fixed inset-0 bg-black/48 backdrop-blur-sm animate-backdrop-in"
              onClick={() => {
                triggerMenuHaptic('light');
                setShowMoreMenu(false);
              }}
            />
            <div className="relative modal-shell rounded-t-[28px] rounded-b-none px-5 pt-3 pb-7 space-y-3.5 max-h-[88dvh] modal-scroll-body animate-ios-sheet min-w-0">
              <div
                aria-hidden="true"
                className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto"
              />

              <div className="flex items-center justify-between gap-3 pt-0.5 min-w-0">
                <div className="min-w-0 flex-1">
                  <h2 className="text-[18px] font-semibold tracking-tight text-[var(--text-primary)] break-words">
                    {isAdmin ? 'Equipe Administrativa & Ferramentas' : 'Mais Opções & Atalhos'}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] break-words mt-0.5">
                    {isAdmin
                      ? 'Programas, importações, calendário e sistema'
                      : 'Ações rápidas, aparência e sincronização'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    triggerMenuHaptic('light');
                    setShowMoreMenu(false);
                  }}
                  className="w-10 h-10 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-colors shrink-0"
                  aria-label="Fechar menu"
                >
                  <SFSymbol name="close" size={19} weight={500} />
                </button>
              </div>

              <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[var(--surface-sunken)] focus-within:bg-[var(--surface-base)] focus-within:shadow-[var(--shadow-card)] transition-all">
                <SFSymbol name="search" size={18} className="text-[var(--text-muted)] shrink-0" />
                <input
                  ref={sheetSearchRef}
                  type="text"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const firstModule = filteredAdminGroups[0]?.items[0];
                      if (firstModule?.screen) {
                        e.preventDefault();
                        triggerMenuHaptic('light');
                        setShowMoreMenu(false);
                        onChangeScreen(firstModule.screen);
                        return;
                      }
                      const firstTool = quickTools[0];
                      if (firstTool) {
                        e.preventDefault();
                        triggerMenuHaptic('light');
                        firstTool.onRun();
                      }
                    }
                  }}
                  placeholder="Filtrar ferramentas e módulos..."
                  aria-label="Filtrar opções do menu Mais"
                  className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:shadow-none"
                />
                {sheetSearch && (
                  <button
                    type="button"
                    onClick={() => setSheetSearch('')}
                    aria-label="Limpar filtro"
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                  >
                    <SFSymbol name="close" size={16} />
                  </button>
                )}
              </div>

              {(hasPendingCloud || unifiedPendingDetails.length > 0) && (
                <div className="p-3.5 rounded-2xl bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)] border border-[var(--border-subtle)] space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-3 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-xl bg-[var(--status-justified-solid)] text-white flex items-center justify-center shrink-0">
                        <SFSymbol
                          name={isActivelySyncing ? 'sync' : 'cloud_upload'}
                          filled
                          size={18}
                          className={isActivelySyncing ? 'animate-spin' : ''}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="text-xs font-semibold block leading-snug">
                          {unifiedPendingCount} pendência(s) na fila
                        </span>
                        <span className="text-[11px] opacity-85 block">
                          Dados salvos neste dispositivo • Toque em qualquer ação para reenviar
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {!q && visibleClasses.length > 1 && userRole === 'usuario' && onSelectClass && (
                <div className="space-y-1.5">
                  <span className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                    Alternar Turma Atribuída
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {visibleClasses.map((cls) => {
                      const isSelected = cls.id === selectedClassId;
                      return (
                        <button
                          key={cls.id}
                          type="button"
                          onClick={() => {
                            onSelectClass(cls);
                            setShowMoreMenu(false);
                          }}
                          className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer border border-[var(--border-subtle)] ${
                            isSelected
                              ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                              : 'bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                          }`}
                        >
                          {cls.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredAdminGroups.map((group) => (
                <div key={group.id} className="space-y-1.5">
                  <span className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                    {group.groupLabel}
                  </span>
                  <div className="space-y-2">
                    {group.items.map((item) => {
                      const isActive = item.screen ? currentScreen === item.screen : false;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            triggerMenuHaptic('light');
                            setShowMoreMenu(false);
                            if (item.screen) onChangeScreen(item.screen);
                          }}
                          className={`w-full p-3 rounded-2xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer min-w-0 border border-[var(--border-subtle)] ${
                            isActive
                              ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)]'
                              : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                                isActive
                                  ? 'bg-white/20 text-white'
                                  : 'bg-[var(--surface-base)] text-[var(--action-primary-text)]'
                              }`}
                            >
                              <SFSymbol name={item.symbolName} filled size={20} weight={500} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <span className="font-semibold text-[14px] block break-words leading-snug">
                                {item.label}
                              </span>
                              {item.description && (
                                <span
                                  className={`text-xs block break-words leading-snug mt-0.5 ${
                                    isActive ? 'text-white/85' : 'text-[var(--text-muted)]'
                                  }`}
                                >
                                  {item.description}
                                </span>
                              )}
                            </div>
                          </div>
                          <SFSymbol
                            name="chevron_right"
                            size={18}
                            className={isActive ? 'text-white/85' : 'text-[var(--text-muted)]'}
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {quickTools.length > 0 && (
                <div className="space-y-1.5">
                  <span className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                    Ações & Preferências
                  </span>
                  <div className="space-y-2">
                    {quickTools.map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          tool.onRun();
                        }}
                        className="w-full p-3 rounded-2xl bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] flex items-center justify-between gap-3 text-left transition-colors cursor-pointer min-w-0"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="w-10 h-10 rounded-xl bg-[var(--surface-base)] text-[var(--action-primary-text)] flex items-center justify-center shrink-0">
                            <SFSymbol name={tool.symbolName} size={20} weight={500} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-[14px] block break-words leading-snug">
                              {tool.label}
                            </span>
                            <span className="text-xs text-[var(--text-muted)] block break-words leading-snug mt-0.5">
                              {tool.description}
                            </span>
                          </div>
                        </div>
                        <SFSymbol name="chevron_right" size={18} className="text-[var(--text-muted)]" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {q && filteredAdminGroups.length === 0 && quickTools.length === 0 && (
                <p className="py-6 text-center text-sm text-[var(--text-muted)]">
                  Nenhuma opção encontrada para &ldquo;{sheetSearch}&rdquo;.
                </p>
              )}
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
};
