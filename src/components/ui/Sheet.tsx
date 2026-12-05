import React, { useId } from 'react';
import { X } from 'lucide-react';
import { ModalPortal } from './ModalPortal';
import { useModalScrollLock } from '../../hooks/useModalScrollLock';

export interface SheetProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  side?: 'bottom' | 'right';
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

export const Sheet: React.FC<SheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  side = 'bottom',
  children,
  footer,
  className = '',
}) => {
  const titleId = useId();
  useModalScrollLock(isOpen);

  if (!isOpen) return null;

  const containerPosition =
    side === 'right'
      ? 'items-stretch justify-end'
      : 'items-end justify-center sm:p-4';

  const panelGeometry =
    side === 'right'
      ? 'w-full max-w-md h-full rounded-none sm:rounded-l-[var(--radius-modal)]'
      : 'w-full max-w-2xl max-h-[88dvh] rounded-t-[var(--radius-modal)] sm:rounded-[var(--radius-modal)] pb-safe';

  return (
    <ModalPortal onClose={onClose}>
      <div
        className={`fixed inset-0 z-[var(--z-modal)] bg-slate-950/45 backdrop-blur-xs flex ${containerPosition} animate-backdrop-in`}
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={title ? titleId : undefined}
          onClick={(e) => e.stopPropagation()}
          className={`modal-shell flex flex-col overflow-hidden ${panelGeometry} ${
            side === 'bottom' ? 'animate-ios-sheet' : 'animate-apple-pop'
          } ${className}`}
        >
          {side === 'bottom' && (
            <div className="pt-2.5 pb-1 flex justify-center sm:hidden shrink-0" aria-hidden="true">
              <span className="w-10 h-1 rounded-full bg-[var(--text-muted)]/35" />
            </div>
          )}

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
                aria-label="Fechar painel"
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
