import React from 'react';

export interface NavItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  collapsed?: boolean;
  badge?: number | string;
}

export const NavItem = React.forwardRef<HTMLButtonElement, NavItemProps>(
  (
    {
      icon,
      label,
      active = false,
      collapsed = false,
      badge,
      className = '',
      type = 'button',
      ...rest
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={`w-full min-h-[42px] px-3 py-2 rounded-xl flex items-center ${
          collapsed ? 'justify-center' : 'justify-between'
        } gap-2.5 text-sm font-semibold transition-colors cursor-pointer ${
          active
            ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-card)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-hover)]'
        } ${className}`}
        {...rest}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex shrink-0" aria-hidden="true">
            {icon}
          </span>
          {!collapsed && <span className="truncate">{label}</span>}
        </span>
        {!collapsed && badge !== undefined && (
          <span
            className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums shrink-0 ${
              active
                ? 'bg-white/20 text-white'
                : 'bg-[var(--surface-sunken)] text-[var(--text-muted)]'
            }`}
          >
            {badge}
          </span>
        )}
      </button>
    );
  }
);

NavItem.displayName = 'NavItem';
