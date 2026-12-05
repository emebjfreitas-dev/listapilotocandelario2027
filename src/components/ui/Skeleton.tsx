import React from 'react';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: 'sm' | 'md' | 'lg' | 'full';
}

const ROUNDED_CLASSES = {
  sm: 'rounded-md',
  md: 'rounded-xl',
  lg: 'rounded-[var(--radius-card)]',
  full: 'rounded-full',
};

export const Skeleton: React.FC<SkeletonProps> = ({
  rounded = 'md',
  className = '',
  ...rest
}) => (
  <div
    aria-hidden="true"
    className={`animate-pulse bg-[var(--surface-sunken)] ${ROUNDED_CLASSES[rounded]} ${className}`}
    {...rest}
  />
);

export const SkeletonCard: React.FC<{ lines?: number; className?: string }> = ({
  lines = 3,
  className = '',
}) => (
  <div
    aria-hidden="true"
    className={`rounded-[var(--radius-card)] bg-[var(--surface-base)] shadow-[var(--shadow-card)] p-4 sm:p-3.5 space-y-3 ${className}`}
  >
    <Skeleton className="h-5 w-2/5" />
    {Array.from({ length: lines }).map((_, idx) => (
      <Skeleton key={idx} className={`h-3.5 ${idx === lines - 1 ? 'w-3/5' : 'w-full'}`} />
    ))}
  </div>
);
