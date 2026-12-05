import React from 'react';
import { Eye, HeartHandshake, ShieldCheck, Users } from 'lucide-react';
import { AuthorizedUser, UserRole } from '../../types';
import { isOfficialSchoolAdminEmail } from '../../services/db';

export type AccessLevelKey = 'admin' | 'usuario' | 'peb2' | 'aee';

export interface AccessLevelMeta {
  key: AccessLevelKey;
  shortLabel: string;
  badgeLabel: string;
  description: string;
  badgeClass: string;
  activeSegmentClass: string;
}

export const ACCESS_LEVEL_META: Record<AccessLevelKey, AccessLevelMeta> = {
  admin: {
    key: 'admin',
    shortLabel: 'Equipe Adm.',
    badgeLabel: 'Equipe Administrativa',
    description: 'Acesso pleno administrativo',
    badgeClass: 'bg-[var(--action-primary)] text-[var(--text-on-primary)]',
    activeSegmentClass: 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs',
  },
  usuario: {
    key: 'usuario',
    shortLabel: 'PEB I',
    badgeLabel: 'PEB I (Usuário)',
    description: 'Regente · Sua turma',
    badgeClass: 'bg-[var(--feedback-success-bg)] text-[var(--feedback-success-fg)]',
    activeSegmentClass: 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)] shadow-xs',
  },
  peb2: {
    key: 'peb2',
    shortLabel: 'PEB II',
    badgeLabel: 'PEB II (Visualização)',
    description: 'Especialista · Leitura',
    badgeClass: 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]',
    activeSegmentClass: 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-xs',
  },
  aee: {
    key: 'aee',
    shortLabel: 'AEE',
    badgeLabel: 'AEE',
    description: 'Educação Especial · Leitura',
    badgeClass: 'bg-[var(--feedback-warning-bg)] text-[var(--feedback-warning-fg)]',
    activeSegmentClass: 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)] shadow-xs',
  },
};

export const ACCESS_LEVEL_ORDER: AccessLevelKey[] = ['admin', 'usuario', 'peb2', 'aee'];
export const NEW_USER_LEVEL_ORDER: AccessLevelKey[] = ['usuario', 'peb2', 'aee'];

export interface MatrixDraft {
  teacherName: string;
  teacherPronoun: string;
  teacherFirstName: string;
  room: string;
  shift: 'Turno Manhã' | 'Turno Tarde';
  turmaSedName: string;
  classeSedCode: string;
  artTeacher: string;
  peTeacher: string;
  englishTeacher: string;
}

export interface DraftUserEdit {
  role: UserRole;
  accessLevel: AccessLevelKey;
  assignedClassId: string;
  assignedClassName: string;
  assignedClassIds: string[];
  assignedClassNames: string[];
}

export const normalizeSearchText = (value?: string): string =>
  (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export const resolveAccessLevel = (
  u: Pick<AuthorizedUser, 'email' | 'role' | 'teacherRoleType' | 'subjectName'>,
  draftLevel?: AccessLevelKey
): AccessLevelKey => {
  if (draftLevel) {
    if (draftLevel === 'admin' && !isOfficialSchoolAdminEmail(u.email)) {
      return 'usuario';
    }
    return draftLevel;
  }
  if (isOfficialSchoolAdminEmail(u.email)) {
    return 'admin';
  }
  if (
    u.teacherRoleType === 'aee' ||
    (u.subjectName || '').toUpperCase().includes('AEE') ||
    (u.subjectName || '').toUpperCase().includes('EDUCAÇÃO ESPECIAL')
  ) {
    return 'aee';
  }
  if (u.role === 'peb2' || u.teacherRoleType === 'apoio') {
    return 'peb2';
  }
  return 'usuario';
};

export const renderAccessLevelIcon = (level: AccessLevelKey, className = 'w-3 h-3 shrink-0') => {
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

interface ToggleSwitchProps {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  activeText: string;
  inactiveText: string;
  ariaLabel: string;
  activeColorClass?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  disabled = false,
  onChange,
  activeText,
  inactiveText,
  ariaLabel,
  activeColorClass = 'bg-[var(--status-present-solid)]',
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={onChange}
    className={`inline-flex items-center gap-2 text-left transition-opacity duration-150 ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    }`}
  >
    <span
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 ${
        checked ? activeColorClass : 'bg-[var(--text-muted)]/30'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-[var(--text-on-primary)] shadow-xs transform transition-transform duration-150 ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </span>
    <span
      className={`text-xs font-semibold whitespace-nowrap ${
        checked ? 'text-[var(--feedback-success-fg)]' : 'text-[var(--feedback-danger-fg)]'
      }`}
    >
      {checked ? activeText : inactiveText}
    </span>
  </button>
);
