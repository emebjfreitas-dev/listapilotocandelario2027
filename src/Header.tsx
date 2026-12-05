// @ts-nocheck
import React, { useState, useEffect, useRef } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AttendanceWindowConfig,
  AuthorizedUser,
  ClassGroup,
  ScreenType,
  UserRole,
} from '../types';
import { APP_LOGO_URL, APP_LOGO_FALLBACK_URL, SCHOOL_NAME } from '../data/mockData';
import { StudentAvatar } from './StudentAvatar';
import { PushNotificationCenter } from './PushNotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { subscribeToSyncStatus, SyncStatusSnapshot } from '../services/firebaseSync';
import { flushPendingOfflineQueue, isStrictSchoolAdmin } from '../services/db';
import { SyncQueueManager, SyncQueueManagerSnapshot } from '../services/syncQueueManager';
import { ModalPortal } from './ui/ModalPortal';
import { SFSymbol } from './ui/SFSymbol';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { triggerMenuHaptic } from '../utils/haptics';

interface HeaderProps {
  currentScreen: ScreenType;
  userEmail?: string;
  userName?: string;
  userRole?: UserRole;
  teacherRoleType?: AuthorizedUser['teacherRoleType'];
  assignedClassIds?: string[];
  attendanceWindowConfig?: AttendanceWindowConfig;
  visibleClasses?: ClassGroup[];
  allClasses?: ClassGroup[];
  instantSheetSyncStatus?: 'idle' | 'syncing' | 'synced';
  onRestoreAdminRole?: () => void;
  onChangeScreen?: (screen: ScreenType) => void;
  onSelectClassById?: (classId: string) => void;
  onQuickAttendance?: () => void;
  onLogout: () => void;
  highContrast?: boolean;
  onToggleHighContrast?: () => void;
  onOpenCommandPalette?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentScreen,
  userEmail,
  userName,
  userRole = 'admin',
  teacherRoleType,
  assignedClassIds = [],
  attendanceWindowConfig,
  visibleClasses = [],
  allClasses = [],
  instantSheetSyncStatus = 'idle',
  onRestoreAdminRole,
  onChangeScreen,
  onSelectClassById,
  onQuickAttendance,
  onLogout,
  highContrast = false,
  onToggleHighContrast,
  onOpenCommandPalette,
}) => {
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showLogoutSheet, setShowLogoutSheet] = useState(false);
  useModalScrollLock(showLogoutSheet);
  const prefersReducedMotion = useReducedMotion();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const profileMenuRef = useRef<HTMLDivElement>(null);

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
    const handleOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowProfileMenu(false);
      }
    };
    if (showProfileMenu) {
      document.addEventListener('mousedown', handleOutside);
      window.addEventListener('keydown', handleEsc);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [showProfileMenu]);

  const unifiedPendingCount = Math.max(syncSnapshot.pendingCount, queueSnapshot.pendingTasksCount);
  const unifiedIsSyncing =
    syncSnapshot.status === 'syncing' ||
    queueSnapshot.isProcessing ||
    instantSheetSyncStatus === 'syncing';

  const handleConfirmLogoutWithFlush = async () => {
    if (isLoggingOut) return;
    triggerMenuHaptic('medium');
    setIsLoggingOut(true);
    try {
      if (unifiedPendingCount > 0) {
        await Promise.race([
          Promise.all([SyncQueueManager.flushNow(), flushPendingOfflineQueue()]),
          new Promise((resolve) => setTimeout(resolve, 1800)),
        ]);
      }
    } catch {
      // safe fallback
    } finally {
      setIsLoggingOut(false);
      setShowLogoutSheet(false);
      setShowProfileMenu(false);
      onLogout();
    }
  };

  if (currentScreen === 'login') return null;

  const isAdmin = isStrictSchoolAdmin(userRole, teacherRoleType, userEmail);

  const navigateTo = (screen: ScreenType) => {
    triggerMenuHaptic('light');
    setShowProfileMenu(false);
    onChangeScreen?.(screen);
  };

  const roleShortLabel = isAdmin
    ? 'Equipe Administrativa'
    : teacherRoleType === 'aee'
    ? 'AEE'
    : teacherRoleType === 'apoio'
    ? 'Apoio'
    : userRole === 'usuario'
    ? 'PEB I'
    : 'PEB II';

  const tapAnimation = prefersReducedMotion ? undefined : { scale: 0.96 };
  const canShowQuickAttendance =
    userRole !== 'peb2' && currentScreen !== 'frequencia_mensal' && Boolean(onQuickAttendance);

  return (
    <>
      <header className="fixed top-0 left-0 right-0 w-full z-[var(--z-header)] pt-safe bg-[var(--surface-glass-strong)] backdrop-blur-2xl shadow-[var(--shadow-card)]">
        <div className="relative h-14 sm:h-16 px-3 sm:px-5 lg:px-6 max-w-[1680px] mx-auto flex items-center justify-between gap-2 sm:gap-4 min-w-0">
          {/* Zona 1: Identidade Institucional */}
          <motion.button
            type="button"
            whileTap={tapAnimation}
            onClick={() => navigateTo('home')}
            className="flex items-center gap-2 sm:gap-3 cursor-pointer group select-none min-w-0 shrink text-left min-h-[44px]"
            title="Ir para o Início"
          >
            <span className="w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
              <img loading="lazy" decoding="async"
                src={APP_LOGO_URL}
                alt="Brasão de Jundiaí"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = APP_LOGO_FALLBACK_URL;
                }}
                className="w-full h-full object-contain drop-shadow-xs"
              />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-display text-[14px] sm:text-[15px] xl:text-[16px] font-bold tracking-[-0.02em] text-[var(--text-primary)] group-hover:text-[var(--action-primary)] transition-colors truncate leading-tight whitespace-nowrap">
                <span className="sm:hidden">Lista Piloto 2027</span>
                <span className="hidden sm:inline">Lista Piloto Candelário 2027</span>
              </span>
              <span className="hidden md:block text-[10.5px] font-medium text-[var(--text-muted)] tracking-wide truncate whitespace-nowrap">
                EMEB Prof. Joaquim Candelário de Freitas · Jundiaí
              </span>
            </div>
          </motion.button>

          {/* Zona 2: Ações Rápidas, Chamada Contextual, Busca & Perfil */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onOpenCommandPalette && (
              <motion.button
                type="button"
                whileTap={tapAnimation}
                onClick={onOpenCommandPalette}
                aria-label="Abrir busca rápida de alunos, turmas e comandos (Ctrl+K)"
                title="Busca Rápida (Ctrl+K)"
                className="flex items-center justify-center gap-2 h-10 w-10 sm:w-auto sm:px-3.5 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[12.5px] font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <SFSymbol name="search" size={17} />
                <span className="hidden md:inline">Buscar</span>
                <kbd className="hidden lg:inline px-1.5 py-0.5 text-[10px] bg-[var(--surface-base)] rounded text-[var(--text-muted)] font-mono font-semibold">
                  ⌘K
                </kbd>
              </motion.button>
            )}

            {canShowQuickAttendance && (
              <motion.button
                type="button"
                whileTap={tapAnimation}
                onClick={() => {
                  triggerMenuHaptic('medium');
                  onQuickAttendance?.();
                }}
                className="hidden sm:inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-[12.5px] font-semibold shadow-sm transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <SFSymbol name="fact_check" filled size={16} />
                <span>Fazer chamada</span>
              </motion.button>
            )}

            <PushNotificationCenter
              visibleClasses={visibleClasses}
              allClasses={allClasses}
              userRole={userRole}
              teacherRoleType={teacherRoleType}
              userEmail={userEmail}
              userName={userName}
              assignedClassIds={assignedClassIds}
              attendanceWindowConfig={attendanceWindowConfig}
              onNavigateScreen={(targetScreen, targetClassId) => {
                if (targetClassId && onSelectClassById) {
                  onSelectClassById(targetClassId);
                }
                navigateTo(targetScreen);
              }}
            />

            <div className="relative" ref={profileMenuRef}>
              <motion.button
                type="button"
                whileTap={tapAnimation}
                onClick={() => {
                  triggerMenuHaptic('light');
                  setShowProfileMenu((prev) => !prev);
                }}
                aria-expanded={showProfileMenu}
                aria-label="Menu do perfil, tema e sair"
                className="h-10 pl-1.5 pr-2 sm:pr-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-hover)] flex items-center gap-1.5 sm:gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <StudentAvatar
                  name={userName || userEmail || 'Educador'}
                  size="xs"
                  expandableOnClick={false}
                  className="w-7 h-7 text-[11px] rounded-full bg-[var(--action-primary)] text-[var(--text-on-primary)]"
                />
                <span className="hidden sm:inline text-[13px] font-medium text-[var(--text-primary)] max-w-[150px] truncate">
                  {roleShortLabel}
                </span>
                <SFSymbol
                  name="keyboard_arrow_down"
                  size={16}
                  weight={440}
                  className={`hidden sm:inline-flex text-[var(--text-muted)] transition-transform duration-150 ${
                    showProfileMenu ? 'rotate-180 text-[var(--text-primary)]' : ''
                  }`}
                />
              </motion.button>

              {showProfileMenu && (
                <>
                  <div className="fixed inset-0 z-[var(--z-header)]" onClick={() => setShowProfileMenu(false)} />
                  <div
                    role="menu"
                    aria-label="Opções do usuário"
                    className="absolute right-0 mt-2.5 w-[min(21rem,calc(100vw-1.5rem))] modal-shell rounded-[22px] p-3 z-[var(--z-dropdown)] animate-apple-pop space-y-2"
                  >
                    <div className="p-3 rounded-xl bg-[var(--surface-sunken)] border border-[var(--border-subtle)] flex items-center gap-3 min-w-0">
                      <StudentAvatar
                        name={userName || userEmail || 'Educador'}
                        size="sm"
                        expandableOnClick={false}
                        className="w-10 h-10 text-sm shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-[var(--text-primary)] break-words leading-snug">
                          {userName || 'Professor(a)'}
                        </p>
                        <p className="text-xs font-medium text-[var(--action-primary-text)] break-all leading-snug mt-0.5">
                          {userEmail || ''}
                        </p>
                        <p className="text-xs text-[var(--text-muted)] mt-0.5">
                          {isAdmin
                            ? 'Equipe Administrativa'
                            : teacherRoleType === 'aee'
                            ? 'Educação Especial (AEE)'
                            : teacherRoleType === 'apoio'
                            ? 'Apoio Pedagógico'
                            : userRole === 'usuario'
                            ? 'Docente Regente (PEB I)'
                            : 'Docente Especialista (PEB II)'}
                        </p>
                      </div>
                    </div>

                    {!isAdmin &&
                      onRestoreAdminRole &&
                      userEmail?.trim().toLowerCase().startsWith('emebjfreitas@') && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            triggerMenuHaptic('light');
                            setShowProfileMenu(false);
                            onRestoreAdminRole();
                          }}
                          className="w-full min-h-[40px] text-left px-3 py-2 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--surface-sunken)] flex items-center gap-2.5 cursor-pointer font-medium transition-colors"
                        >
                          <SFSymbol name="manage_accounts" filled size={18} />
                          <span>Voltar para Equipe Administrativa</span>
                        </button>
                      )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        triggerMenuHaptic('light');
                        setShowProfileMenu(false);
                        onOpenCommandPalette?.();
                      }}
                      className="w-full min-h-[40px] text-left px-3 py-2 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--surface-sunken)] flex items-center justify-between cursor-pointer font-medium transition-colors"
                    >
                      <span className="flex items-center gap-2.5">
                        <SFSymbol name="search" size={18} />
                        <span>Busca Rápida</span>
                      </span>
                      <span className="text-xs px-2 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-mono font-semibold border border-[var(--border-subtle)]">
                        Ctrl+K
                      </span>
                    </button>

                    {onToggleHighContrast && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          triggerMenuHaptic('light');
                          onToggleHighContrast();
                        }}
                        className="w-full min-h-[40px] text-left px-3 py-2 rounded-xl text-sm text-[var(--text-primary)] hover:bg-[var(--surface-sunken)] flex items-center justify-between cursor-pointer font-medium transition-colors"
                      >
                        <span className="flex items-center gap-2.5">
                          <SFSymbol name="visibility" size={18} />
                          <span>Alto Contraste</span>
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded bg-[var(--surface-sunken)] text-[var(--text-secondary)] font-semibold border border-[var(--border-subtle)]">
                          {highContrast ? 'Ativo' : 'Desativado'}
                        </span>
                      </button>
                    )}

                    <PWAInstallButton variant="menu" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        triggerMenuHaptic('medium');
                        setShowProfileMenu(false);
                        setShowLogoutSheet(true);
                      }}
                      className="w-full min-h-[40px] text-left px-3 py-2 rounded-xl text-sm text-[var(--status-absent-fg)] hover:bg-[var(--status-absent-bg)] flex items-center gap-2.5 cursor-pointer font-medium transition-colors"
                    >
                      <SFSymbol name="logout" filled size={18} />
                      <span>Encerrar Sessão</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Modal de Saída Segura */}
      {showLogoutSheet && (
        <ModalPortal onClose={() => !isLoggingOut && setShowLogoutSheet(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Encerrar sessão institucional"
            className="fixed inset-0 z-[var(--z-modal)] overflow-hidden bg-black/48 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4 animate-backdrop-in"
            onClick={() => !isLoggingOut && setShowLogoutSheet(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[380px] modal-shell overflow-hidden text-center p-3.5 space-y-2.5 animate-apple-pop"
            >
              <div className="mx-auto w-14 h-14 rounded-full bg-[var(--surface-sunken)] flex items-center justify-center">
                <StudentAvatar
                  name={userName || userEmail || 'Educador'}
                  size="md"
                  expandableOnClick={false}
                  className="w-14 h-14 text-base"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <h2 className="text-lg font-semibold text-[var(--text-primary)] break-words">
                  Encerrar Sessão Institucional?
                </h2>
                <p className="text-sm text-[var(--text-muted)] break-words leading-snug">
                  {(() => {
                    const displayIdentity = (userName || userEmail || '').trim();
                    if (!displayIdentity) return SCHOOL_NAME;
                    const norm = displayIdentity.toLowerCase();
                    if (
                      norm.includes('emeb') ||
                      norm.includes('candelário') ||
                      norm.includes('candelario')
                    ) {
                      return displayIdentity;
                    }
                    return `${displayIdentity} · ${SCHOOL_NAME}`;
                  })()}
                </p>
              </div>

              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={handleConfirmLogoutWithFlush}
                  className="w-full min-h-[46px] text-sm font-semibold rounded-full bg-[var(--status-absent-solid)] hover:opacity-90 text-white transition-opacity flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <SFSymbol name="logout" filled size={18} />
                  <span>{isLoggingOut ? 'Salvando e Saindo...' : 'Sim, Encerrar Sessão'}</span>
                </button>

                <button
                  type="button"
                  disabled={isLoggingOut}
                  onClick={() => {
                    triggerMenuHaptic('light');
                    setShowLogoutSheet(false);
                  }}
                  className="w-full min-h-[44px] text-sm font-medium rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  Continuar Conectado
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </>
  );
};
