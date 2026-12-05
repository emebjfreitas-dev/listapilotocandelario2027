import React from 'react';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'gold';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  solid?: boolean;
  icon?: React.ReactNode;
}

const SOFT_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--surface-sunken)] text-[var(--text-secondary)]',
  info: 'bg-[var(--feedback-info-bg)] text-[var(--feedback-info-fg)]',
  success: 'bg-[var(--status-present-bg)] text-[var(--status-present-fg)]',
  warning: 'bg-[var(--status-justified-bg)] text-[var(--status-justified-fg)]',
  danger: 'bg-[var(--status-absent-bg)] text-[var(--status-absent-fg)]',
  gold: 'bg-[var(--accent-gold-bg)] text-[var(--accent-gold-fg)]',
};

const SOLID_TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--text-muted)] text-[var(--text-on-primary)]',
  info: 'bg-[var(--action-primary)] text-[var(--text-on-primary)]',
  success: 'bg-[var(--status-present-solid)] text-[var(--text-on-primary)]',
  warning: 'bg-[var(--status-justified-solid)] text-[var(--text-on-primary)]',
  danger: 'bg-[var(--status-absent-solid)] text-[var(--text-on-primary)]',
  gold: 'bg-[var(--accent-gold)] text-[var(--text-on-primary)]',
};

export const Badge: React.FC<BadgeProps> = ({
  tone = 'neutral',
  solid = false,
  icon,
  className = '',
  children,
  ...rest
}) => {
  const toneClasses = solid ? SOLID_TONE_CLASSES[tone] : SOFT_TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center tracking-tight gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-semibold leading-tight whitespace-nowrap shrink-0 tabular-nums ${toneClasses} ${className}`}
      {...rest}
    >
      {icon && <span className="inline-flex shrink-0" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </span>
  );
};
