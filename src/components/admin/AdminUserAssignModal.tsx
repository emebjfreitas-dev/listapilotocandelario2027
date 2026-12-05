import React from 'react';
import {
  CalendarClock,
  Check,
  Eye,
  HeartHandshake,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AuthorizedUser, ClassGroup } from '../../types';
import {
  formatAccessExpirationDateBR,
  isOfficialSchoolAdminEmail,
  isUserAccessEffectivelyActive,
  isUserAccessExpired,
} from '../../services/db';
import { ModalPortal } from '../ui/ModalPortal';
import { useModalScrollLock } from '../../hooks/useModalScrollLock';

export type AccessLevelKey = 'admin' | 'usuario' | 'peb2' | 'aee';

const LEVEL_META: Record<
  AccessLevelKey,
  {
    badgeLabel: string;
    badgeClass: string;
    activeSegmentClass: string;
  }
> = {
  admin: {
    badgeLabel: 'Equipe Administrativa',
    badgeClass: 'bg-[var(--text-primary)] text-[var(--surface-base)]',
    activeSegmentClass: 'bg-[var(--text-primary)] text-[var(--surface-base)] shadow-xs',
  },
  usuario: {
    badgeLabel: 'PEB I (Usuário)',
    badgeClass: 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]',
    activeSegmentClass: 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)] shadow-xs',
  },
  peb2: {
    badgeLabel: 'PEB II (Visualização)',
    badgeClass: 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]',
    activeSegmentClass: 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs',
  },
  aee: {
    badgeLabel: 'AEE',
    badgeClass: 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]',
    activeSegmentClass: 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] shadow-xs',
  },
};

const renderLevelIcon = (level: AccessLevelKey, className = 'w-3 h-3 shrink-0') => {
  switch (level) {
    case 'admin':
      return <ShieldCheck className={className} />;
    case 'usuario':
      return <Users className={className} />;
    case 'peb2':
      return <Eye className={className} />;
    case 'aee':
      return <HeartHandshake className={className} />;
  }
};

interface AdminUserAssignModalProps {
  user: AuthorizedUser | null;
  classes: ClassGroup[];
  canManage: boolean;
  searchQuery: string;
  onChangeSearchQuery: (val: string) => void;
  resolveAccessLevel: (u: AuthorizedUser) => AccessLevelKey;
  getUserEffectiveClassIds: (u: AuthorizedUser) => string[];
  onToggleActive: (userId: string) => void;
  onUpdateExpiration: (userId: string, nextDate: string) => void;
  onSetFunctionPreset: (
    userId: string,
    preset: 'admin' | 'regente' | 'especialista' | 'aee' | 'apoio'
  ) => void;
  onToggleExtraClass: (userId: string, classId: string) => void;
  onClose: () => void;
}

export const AdminUserAssignModal: React.FC<AdminUserAssignModalProps> = ({
  user,
  classes,
  canManage,
  searchQuery,
  onChangeSearchQuery,
  resolveAccessLevel,
  getUserEffectiveClassIds,
  onToggleActive,
  onUpdateExpiration,
  onSetFunctionPreset,
  onToggleExtraClass,
  onClose,
}) => {
  useModalScrollLock(Boolean(user));

  if (!user) return null;

  const currentLevel = resolveAccessLevel(user);
  const isExpired = isUserAccessExpired(user);
  const isEffectivelyActive = isUserAccessEffectivelyActive(user);

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] bg-slate-950/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 sm:p-3.5 overflow-hidden animate-backdrop-in"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="modal-shell animate-apple-pop rounded-3xl w-full max-w-lg max-h-[86dvh] flex flex-col overflow-hidden min-w-0"
        >
        <div className="modal-header-surface p-4 sm:p-3.5 flex items-start justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)] break-words leading-snug">
              {user.name}
            </h2>
            <p className="text-xs text-[var(--feedback-success-fg)] font-medium break-all mt-0.5">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer transition-all duration-150 active:scale-[0.95] shadow-xs"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-3.5 flex-1 min-h-0 modal-scroll-body space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-[var(--surface-sunken)]">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold ${
                  LEVEL_META[currentLevel].badgeClass
                }`}
              >
                {renderLevelIcon(currentLevel)}
                <span>{LEVEL_META[currentLevel].badgeLabel}</span>
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isEffectivelyActive}
              aria-label={`Alternar acesso de ${user.name}`}
              disabled={!canManage}
              onClick={() => onToggleActive(user.id)}
              className={`inline-flex items-center gap-2 text-left transition-opacity duration-150 ${
                !canManage ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
                  isEffectivelyActive ? 'bg-[var(--status-present-solid)]' : 'bg-[var(--text-muted)]/30'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-[var(--text-on-primary)] shadow-xs transform transition-transform duration-150 ${
                    isEffectivelyActive ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </span>
              <span
                className={`text-xs font-semibold whitespace-nowrap ${
                  isEffectivelyActive ? 'text-[var(--feedback-success-fg)]' : 'text-[var(--feedback-danger-fg)]'
                }`}
              >
                {isEffectivelyActive ? 'Acesso Liberado' : isExpired ? 'Expirado' : 'Bloqueado'}
              </span>
            </button>
          </div>

          {/* Validade / Expiração Automática */}
          <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[var(--action-primary)]" />
                <span>Validade do Acesso (Temporários / Substitutos)</span>
              </span>
              {user.accessExpiresAt && (
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                    isExpired ? 'bg-[var(--feedback-danger-bg)] text-[var(--feedback-danger-fg)]' : 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]'
                  }`}
                >
                  {isExpired
                    ? `Expirado (${formatAccessExpirationDateBR(user.accessExpiresAt)})`
                    : `Até ${formatAccessExpirationDateBR(user.accessExpiresAt)}`}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={user.accessExpiresAt || ''}
                disabled={!canManage}
                onChange={(e) => onUpdateExpiration(user.id, e.target.value)}
                className="min-h-[38px] px-3 rounded-xl bg-[var(--surface-elevated)] focus:bg-[var(--surface-base)] text-xs font-medium text-[var(--text-primary)] tabular-nums shadow-2xs"
              />
              {canManage && user.accessExpiresAt && (
                <button
                  type="button"
                  onClick={() => onUpdateExpiration(user.id, '')}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-xs font-semibold text-[var(--action-primary)] cursor-pointer transition-all duration-150 active:scale-[0.97] shadow-xs"
                >
                  Tornar Permanente
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              O usuário mantém acesso até o fim da data selecionada; após essa data, o sistema
              revoga o acesso automaticamente.
            </p>
          </div>

          {/* Presets de Função */}
          <div className="space-y-2">
            <span className="text-xs font-semibold text-[var(--text-muted)] block">
              Nível de Permissão e Função Institucional
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'admin', label: 'Equipe Administrativa (Acesso Pleno)', lvl: 'admin' as AccessLevelKey },
                  { id: 'regente', label: 'PEB I (Usuário)', lvl: 'usuario' as AccessLevelKey },
                  { id: 'especialista', label: 'PEB II (Visualização)', lvl: 'peb2' as AccessLevelKey },
                  { id: 'aee', label: 'AEE (Educação Especial)', lvl: 'aee' as AccessLevelKey },
                  { id: 'apoio', label: 'Apoio Pedagógico (Leitura)', lvl: 'peb2' as AccessLevelKey },
                ] as const
              ).map((preset) => {
                const isSchoolAdmin = isOfficialSchoolAdminEmail(user.email);
                const isLockedAdmin = preset.id === 'admin' && !isSchoolAdmin;
                const isLockedSchoolAdmin = isSchoolAdmin && preset.id !== 'admin';
                const isDisabled = !canManage || isLockedAdmin || isLockedSchoolAdmin;
                const isCurrent =
                  (preset.id === 'admin' && currentLevel === 'admin') ||
                  (preset.id === 'regente' && currentLevel === 'usuario') ||
                  (preset.id === 'aee' && user.teacherRoleType === 'aee') ||
                  (preset.id === 'apoio' && user.teacherRoleType === 'apoio') ||
                  (preset.id === 'especialista' &&
                    currentLevel === 'peb2' &&
                    user.teacherRoleType !== 'apoio');

                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isDisabled}
                    title={
                      isLockedAdmin
                        ? 'Perfil Equipe Administrativa é exclusivo de emebjfreitas@jundiai.sp.gov.br'
                        : isLockedSchoolAdmin
                        ? 'A conta da escola é titular da Equipe Administrativa'
                        : undefined
                    }
                    onClick={() => onSetFunctionPreset(user.id, preset.id)}
                    className={`min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold text-left inline-flex items-center gap-1.5 transition-all duration-150 whitespace-normal ${
                      isCurrent
                        ? LEVEL_META[preset.lvl].activeSegmentClass
                        : isLockedAdmin || isLockedSchoolAdmin
                        ? 'bg-[var(--surface-sunken)] text-[var(--text-muted)] opacity-50 cursor-not-allowed'
                        : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] cursor-pointer active:scale-[0.97]'
                    }`}
                  >
                    {renderLevelIcon(preset.lvl)}
                    <span className="break-words leading-snug text-left">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Seleção de Turmas */}
          {user.role === 'usuario' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  Turma(s) Atribuída(s) (<span className="tabular-nums">{getUserEffectiveClassIds(user).length}</span>)
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onChangeSearchQuery(e.target.value)}
                  placeholder="Filtrar turma (ex: G4A, 1º ANO)..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-[var(--surface-sunken)] focus:bg-[var(--surface-elevated)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors shadow-2xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pb-28 pr-1">
                {classes
                  .filter((c) => {
                    const q = searchQuery.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      c.name.toLowerCase().includes(q) ||
                      (c.turmaAbrev || '').toLowerCase().includes(q)
                    );
                  })
                  .map((cls) => {
                    const selectedIds = getUserEffectiveClassIds(user);
                    const isAssigned = selectedIds.includes(cls.id);
                    return (
                      <button
                        key={cls.id}
                        type="button"
                        onClick={() => onToggleExtraClass(user.id, cls.id)}
                        className={`min-w-0 min-h-[40px] px-3 py-2 rounded-xl text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors duration-150 whitespace-normal ${
                          isAssigned
                            ? 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)] font-semibold'
                            : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-elevated)] text-[var(--text-primary)] font-medium'
                        }`}
                      >
                        <span className="break-words leading-snug text-left min-w-0 flex-1">
                          {cls.turmaAbrev || cls.name} · {cls.name} (
                          {cls.shift.replace('Turno ', '')})
                        </span>
                        {isAssigned && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            </div>
          ) : (
            <div className="p-3.5 rounded-2xl bg-[var(--surface-sunken)] text-xs text-[var(--text-secondary)]">
              {user.role === 'admin'
                ? `Perfil Equipe Administrativa possui acesso pleno a todas as ${classes.length} turmas e módulos administrativos.`
                : `Perfil ${
                    user.teacherRoleType === 'aee'
                      ? 'Educação Especial (AEE)'
                      : 'PEB II / Especialista'
                  } visualiza turmas e estudantes sem acesso às telas exclusivas da Equipe Administrativa (Diagnóstico BD e Importações em Lote).`}
            </div>
          )}
        </div>

        <div className="p-4 modal-header-surface flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold cursor-pointer transition-colors shadow-xs"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
};
