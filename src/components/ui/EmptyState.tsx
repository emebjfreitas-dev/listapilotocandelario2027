import React from 'react';
import { Button } from './Button';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryAction?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryAction,
  className = '',
}) => {
  return (
    <div
      className={`rounded-[var(--radius-card)] bg-[var(--surface-base)] shadow-[var(--shadow-card)] px-5 py-8 sm:py-10 text-center flex flex-col items-center justify-center gap-3 ${className}`}
    >
      {icon && (
        <div
          className="w-12 h-12 rounded-2xl bg-[var(--surface-sunken)] text-[var(--text-muted)] flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md">
        <h3 className="font-display text-base font-bold text-[var(--text-primary)]">{title}</h3>
        {description && (
          <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {(actionLabel && onAction) || secondaryAction ? (
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          {actionLabel && onAction && (
            <Button variant="primary" size="sm" onClick={onAction}>
              {actionLabel}
            </Button>
          )}
          {secondaryAction}
        </div>
      ) : null}
    </div>
  );
};
