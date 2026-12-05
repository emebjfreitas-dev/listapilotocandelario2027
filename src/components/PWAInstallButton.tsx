import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { X } from 'lucide-react';
import { ModalPortal } from './ui/ModalPortal';
import { SFSymbol } from './ui/SFSymbol';
import { useModalScrollLock } from '../hooks/useModalScrollLock';
import { triggerMenuHaptic } from '../utils/haptics';

export const PWAInstallButton: React.FC<{ variant?: 'header' | 'menu' }> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  useModalScrollLock(showIOSGuide);

  // Se já estiver rodando instalado como PWA, oculta o botão
  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    setIsInstalling(true);
    try {
      await install();
    } finally {
      setIsInstalling(false);
    }
  };

  // Botão em menu lateral ou dropdown do perfil
  if (variant === 'menu') {
    if (isInstallable) {
      return (
        <button
          type="button"
          onClick={() => {
            triggerMenuHaptic('light');
            void handleInstallClick();
          }}
          disabled={isInstalling}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer text-left active:scale-[0.98]"
        >
          <SFSymbol name="download" filled size={18} className="text-[var(--action-primary)]" />
          <span>Instalar Aplicativo (PWA)</span>
        </button>
      );
    }

    if (isIOS) {
      return (
        <>
          <button
            type="button"
            onClick={() => {
              triggerMenuHaptic('light');
              setShowIOSGuide(true);
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer text-left active:scale-[0.98]"
          >
            <SFSymbol name="smartphone" filled size={18} className="text-[var(--action-primary)]" />
            <span>Instalar no iPhone / iPad</span>
          </button>

          {showIOSGuide && (
            <ModalPortal onClose={() => setShowIOSGuide(false)}>
              <div
                className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center bg-slate-950/40 backdrop-blur-xs p-4 animate-backdrop-in"
                onClick={() => setShowIOSGuide(false)}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="Instalar no iPhone ou iPad"
                  className="w-full max-w-sm modal-shell p-3.5 space-y-2.5 animate-apple-pop"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between pb-1">
                    <div className="flex items-center gap-2">
                      <SFSymbol name="smartphone" filled size={20} className="text-[var(--action-primary)]" />
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">Instalar no iPhone / iPad</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowIOSGuide(false)}
                      className="p-1.5 rounded-full bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                    <p className="flex items-start gap-2">
                      <span className="font-bold text-[var(--action-primary)] shrink-0">1.</span>
                      <span>No navegador <strong>Safari</strong>, toque no botão <strong>Compartilhar</strong> (ícone de quadrado com seta para cima).</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <span className="font-bold text-[var(--action-primary)] shrink-0">2.</span>
                      <span>Role para baixo e selecione <strong>&ldquo;Adicionar à Tela de Início&rdquo;</strong>.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <span className="font-bold text-[var(--action-primary)] shrink-0">3.</span>
                      <span>Toque em <strong>&ldquo;Adicionar&rdquo;</strong> no canto superior direito para fixar o ícone oficial.</span>
                    </p>
                    <p className="rounded-xl bg-[var(--surface-sunken)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                      Dica: caso o modo Tela de Início do iOS restrinja a janela de login Google no seu aparelho, acesse o portal diretamente pelo navegador Safari.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="w-full py-2.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Entendi
                  </button>
                </div>
              </div>
            </ModalPortal>
          )}
        </>
      );
    }

    return null;
  }

  // Botão no Header
  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => {
          triggerMenuHaptic('light');
          void handleInstallClick();
        }}
        disabled={isInstalling}
        title="Instalar Lista Piloto como aplicativo no seu dispositivo"
        className="h-9 px-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-semibold text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
      >
        <SFSymbol name="download" size={17} weight={480} className="text-[var(--action-primary)]" />
        <span className="hidden xl:inline">Instalar App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            triggerMenuHaptic('light');
            setShowIOSGuide(true);
          }}
          title="Instalar no iPhone / iPad"
          className="h-9 px-3 rounded-full bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-[var(--text-primary)] font-medium text-xs flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-95"
        >
          <SFSymbol name="smartphone" size={17} weight={460} className="text-[var(--action-primary)]" />
          <span className="hidden xl:inline">Instalar iOS</span>
        </button>

        {showIOSGuide && (
          <ModalPortal onClose={() => setShowIOSGuide(false)}>
            <div
              className="fixed inset-0 z-[var(--z-modal)] overflow-hidden flex items-center justify-center bg-slate-950/40 backdrop-blur-xs p-4 animate-backdrop-in"
              onClick={() => setShowIOSGuide(false)}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label="Instalar no iPhone ou iPad"
                className="w-full max-w-sm modal-shell p-3.5 space-y-2.5 text-left animate-apple-pop"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <SFSymbol name="smartphone" filled size={20} className="text-[var(--action-primary)]" />
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">Instalar no iPhone / iPad</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="p-1.5 rounded-full bg-[var(--surface-sunken)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="space-y-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-[var(--action-primary)] shrink-0">1.</span>
                    <span>No <strong>Safari</strong>, toque no ícone <strong>Compartilhar</strong> (quadrado com seta para cima).</span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-[var(--action-primary)] shrink-0">2.</span>
                    <span>Role as opções e toque em <strong>&ldquo;Adicionar à Tela de Início&rdquo;</strong>.</span>
                  </p>
                  <p className="flex items-start gap-2">
                    <span className="font-bold text-[var(--action-primary)] shrink-0">3.</span>
                    <span>Confirme tocando em <strong>&ldquo;Adicionar&rdquo;</strong> para abrir em tela cheia como aplicativo.</span>
                  </p>
                  <p className="rounded-xl bg-[var(--surface-sunken)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                    Dica: caso o modo Tela de Início do iOS restrinja a janela de login Google no seu aparelho, acesse o portal diretamente pelo navegador Safari.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full py-2.5 rounded-full bg-[var(--action-primary)] hover:bg-[var(--action-primary-hover)] text-[var(--text-on-primary)] text-xs font-semibold transition-colors cursor-pointer"
                >
                  Entendi
                </button>
              </div>
            </div>
          </ModalPortal>
        )}
      </>
    );
  }

  return null;
};
