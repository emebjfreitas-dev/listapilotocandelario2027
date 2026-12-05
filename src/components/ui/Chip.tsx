import React from 'react';

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  icon?: React.ReactNode;
  count?: number | string;
}

export const Chip: React.FC<ChipProps> = ({
  selected = false,
  icon,
  count,
  className = '',
  children,
  type = 'button',
  ...rest
}) => {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={`min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-150 ${
        selected
          ? 'bg-[var(--action-primary)] text-[var(--text-on-primary)] shadow-[var(--shadow-card)]'
          : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
      } ${className}`}
      {...rest}
    >
      {icon && <span className="inline-flex shrink-0" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
      {count !== undefined && (
        <span
          className={`text-[11px] tabular-nums ${
            selected ? 'opacity-90' : 'text-[var(--text-muted)]'
          }`}
        >
          ({count})
        </span>
      )}
    </button>
  );
};
