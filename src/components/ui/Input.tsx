import React, { useId } from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightSlot?: React.ReactNode;
  containerClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      error,
      leftIcon,
      rightSlot,
      id,
      className = '',
      containerClassName = '',
      ...rest
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || generatedId;
    const errorId = `${inputId}-error`;
    const helperId = `${inputId}-helper`;

    return (
      <div className={`min-w-0 ${containerClassName}`}>
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5"
          >
            {label}
          </label>
        )}
        <div className="relative flex items-center">
          {leftIcon && (
            <span
              className="pointer-events-none absolute left-3 inline-flex items-center text-[var(--text-muted)]"
              aria-hidden="true"
            >
              {leftIcon}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? errorId : helperText ? helperId : undefined}
            className={`w-full min-h-[44px] sm:min-h-[40px] rounded-[var(--radius-control)] ${
              error
                ? 'bg-[var(--feedback-danger-bg)]'
                : 'bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-base)] focus:shadow-[var(--shadow-card)]'
            } text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-all ${
              leftIcon ? 'pl-9' : 'pl-3.5'
            } ${rightSlot ? 'pr-10' : 'pr-3.5'} py-2 ${className}`}
            {...rest}
          />
          {rightSlot && (
            <div className="absolute right-2 inline-flex items-center">{rightSlot}</div>
          )}
        </div>
        {error ? (
          <p id={errorId} className="mt-1 text-xs font-medium text-[var(--feedback-danger-fg)]">
            {error}
          </p>
        ) : helperText ? (
          <p id={helperId} className="mt-1 text-xs text-[var(--text-muted)]">
            {helperText}
          </p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
