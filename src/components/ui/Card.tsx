import React from 'react';

export type CardVariant = 'base' | 'elevated' | 'glass' | 'sunken';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  interactive?: boolean;
  containerQuery?: boolean;
  noPadding?: boolean;
}

const CARD_VARIANT_CLASSES: Record<CardVariant, string> = {
  base: 'bg-[var(--surface-base)] shadow-[var(--shadow-card)] text-[var(--text-primary)]',
  elevated: 'glass-elevated text-[var(--text-primary)]',
  glass: 'glass-surface text-[var(--text-primary)]',
  sunken:
    'bg-[var(--surface-sunken)] text-[var(--text-primary)]',
};

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  (
    {
      variant = 'base',
      interactive = false,
      containerQuery = false,
      noPadding = false,
      className = '',
      children,
      ...rest
    },
    ref
  ) => {
    return (
      <div
        ref={ref}
        className={`rounded-[var(--radius-card)] min-w-0 ${CARD_VARIANT_CLASSES[variant]} ${
          interactive ? 'card-interactive cursor-pointer' : ''
        } ${containerQuery ? '@container' : ''} ${noPadding ? '' : 'p-4 sm:p-3.5'} ${className}`}
        {...rest}
      >
        {children}
      </div>
    );
  }
);

Card.displayName = 'Card';

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div
    className={`flex items-start justify-between gap-3 pb-3 min-w-0 ${className}`}
    {...rest}
  >
    {children}
  </div>
);

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div className={`min-w-0 ${className}`} {...rest}>
    {children}
  </div>
);

export const CardFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...rest
}) => (
  <div
    className={`pt-3 mt-3 flex items-center justify-between gap-3 flex-wrap min-w-0 ${className}`}
    {...rest}
  >
    {children}
  </div>
);
