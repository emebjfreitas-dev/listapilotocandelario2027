import React from 'react';
import { ChevronRight } from 'lucide-react';

export interface MenuItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: React.ReactNode;
  label: string;
  description?: string;
  rightSlot?: React.ReactNode;
  showChevron?: boolean;
  tone?: 'default' | 'danger' | 'primary';
  active?: boolean;
}

export const MenuItem = React.forwardRef<HTMLButtonElement, MenuItemProps>(
  (
    {
      icon,
      label,
      description,
      rightSlot,
      showChevron = false,
      tone = 'default',
      active = false,
      className = '',
      type = 'button',
      ...rest
    },
    ref
  ) => {
    const toneClasses =
      tone === 'danger'
        ? 'text-[var(--feedback-danger-fg)] hover:bg-[var(--feedback-danger-bg)]'
        : tone === 'primary'
        ? 'text-[var(--action-primary-text)] hover:bg-[var(--action-primary-soft)]'
        : active
        ? 'bg-[var(--action-primary-soft)] text-[var(--action-primary-text)]'
        : 'text-[var(--text-primary)] hover:bg-[var(--surface-hover)]';

    return (
      <button
        ref={ref}
        type={type}
        className={`w-full min-h-[44px] px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${toneClasses} ${className}`}
        {...rest}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <span className="w-8 h-8 rounded-lg bg-[var(--surface-sunken)] flex items-center justify-center shrink-0">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <span className="block text-sm font-semibold truncate">{label}</span>
            {description && (
              <span className="block text-xs text-[var(--text-muted)] truncate mt-0.5">
                {description}
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {rightSlot}
          {showChevron && (
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
          )}
        </div>
      </button>
    );
  }
);

MenuItem.displayName = 'MenuItem';
