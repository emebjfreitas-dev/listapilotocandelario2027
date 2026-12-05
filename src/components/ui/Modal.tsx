import React, { useId } from 'react';
import { X } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { useModalScrollLock } from '../../hooks/useModalScrollLock';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  size?: ModalSize;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

const SIZE_CLASSES: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
  className = '',
}) => {
  const titleId = useId();
  useModalScrollLock(isOpen);

  if (!isOpen) return null;

  return (
    <ModalPortal onClose={onClose}>
      <div
        className="fixed inset-0 z-[var(--z-modal)] bg-slate-950/45 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-backdrop-in"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          onClick={(e) => e.stopPropagation()}
          className={`modal-shell w-full ${SIZE_CLASSES[size]} max-h-[90dvh] flex flex-col overflow-hidden animate-apple-pop ${className}`}
        >
          {(title || subtitle) && (
            <div className="modal-header-surface px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                {title && (
                  <h2
                    id={titleId}
                    className="font-display text-base sm:text-lg font-bold text-[var(--text-primary)] truncate"
                  >
                    {title}
                  </h2>
                )}
                {subtitle && (
                  <p className="text-xs text-[var(--text-muted)] truncate mt-0.5">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar janela"
                className="w-9 h-9 rounded-full bg-[var(--surface-base)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] flex items-center justify-center shrink-0 cursor-pointer shadow-[var(--shadow-card)]"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="modal-scroll-body flex-1 p-4 sm:p-3.5">{children}</div>

          {footer && (
            <div className="modal-footer-surface px-4 sm:px-5 py-3.5 shrink-0">{footer}</div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
