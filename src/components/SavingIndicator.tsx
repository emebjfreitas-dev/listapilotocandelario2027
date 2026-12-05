import React, { useState, useEffect, useRef } from 'react';
import { SyncQueueManager, SyncQueueManagerSnapshot } from '../services/syncQueueManager';
import { ModalPortal } from './ui/ModalPortal';
import { SFSymbol } from './ui/SFSymbol';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export const SavingIndicator: React.FC = () => {
  const [snapshot, setSnapshot] = useState<SyncQueueManagerSnapshot>(() =>
    SyncQueueManager.getSnapshot()
  );
  const [feedbackMode, setFeedbackMode] = useState<'none' | 'saved' | 'offline_saved'>('none');
  const [timedOutSafeguard, setTimedOutSafeguard] = useState<boolean>(false);
  const initialActive =
    snapshot.isOnline && (snapshot.isVisibleProcessing || snapshot.visibleActiveTasksCount > 0);
  const prevSavingRef = useRef<boolean>(initialActive);
  const prevVisiblePendingRef = useRef<number>(snapshot.visiblePendingTasksCount);
  const hideTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const scheduleAutoHide = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      hideTimerRef.current = window.setTimeout(() => {
        setFeedbackMode('none');
        hideTimerRef.current = null;
      }, 2200);
    };

    const syncStateFromSnapshot = (nextSnap: SyncQueueManagerSnapshot) => {
      setSnapshot(nextSnap);

      const isCurrentlySaving =
        nextSnap.isOnline &&
        (nextSnap.isVisibleProcessing || nextSnap.visibleActiveTasksCount > 0);
      const wasSaving = prevSavingRef.current;
      prevSavingRef.current = isCurrentlySaving;

      const prevPending = prevVisiblePendingRef.current;
      prevVisiblePendingRef.current = nextSnap.visiblePendingTasksCount;

      if (isCurrentlySaving && !wasSaving) {
        setTimedOutSafeguard(false);
        if (safetyTimerRef.current !== null) {
          window.clearTimeout(safetyTimerRef.current);
        }
        safetyTimerRef.current = window.setTimeout(() => {
          setTimedOutSafeguard(true);
          safetyTimerRef.current = null;
        }, 16000);
      } else if (!isCurrentlySaving && safetyTimerRef.current !== null) {
        window.clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
        setTimedOutSafeguard(false);
      }

      if (isCurrentlySaving) {
        if (hideTimerRef.current !== null) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        setFeedbackMode('none');
      } else if (!nextSnap.isOnline && nextSnap.visiblePendingTasksCount > prevPending) {
        setFeedbackMode('offline_saved');
        scheduleAutoHide();
      } else if (
        wasSaving &&
        !isCurrentlySaving &&
        nextSnap.retryingTasksCount === 0 &&
        nextSnap.failedTasksCount === 0
      ) {
        setFeedbackMode('saved');
        scheduleAutoHide();
      }
    };

    const unsubscribe = SyncQueueManager.subscribe(syncStateFromSnapshot);

    return () => {
      unsubscribe();
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (safetyTimerRef.current !== null) window.clearTimeout(safetyTimerRef.current);
    };
  }, []);

  const isSaving =
    !timedOutSafeguard &&
    snapshot.isOnline &&
    (snapshot.isVisibleProcessing || snapshot.visibleActiveTasksCount > 0);
  const isVisible = isSaving || feedbackMode !== 'none';

  const statusAttr = isSaving
    ? 'saving'
    : feedbackMode === 'offline_saved'
    ? 'warning'
    : 'success';

  const bgStyle: React.CSSProperties = isSaving
    ? { backgroundColor: 'var(--action-primary)' }
    : feedbackMode === 'offline_saved'
    ? { backgroundColor: 'var(--status-justified-solid)' }
    : { backgroundColor: 'var(--status-present-solid)' };

  return (
    <ModalPortal>
      <AnimatePresence mode="wait">
        {isVisible && (
          <motion.div
            key={isSaving ? 'saving' : feedbackMode}
            aria-live="polite"
            role="status"
            data-status={statusAttr}
            style={bgStyle}
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="pointer-events-none fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] right-4 lg:bottom-[calc(1.25rem+env(safe-area-inset-bottom,0px))] lg:right-6 z-[var(--z-status)] flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold shadow-lg select-none text-white"
          >
            {isSaving ? (
              <>
                <SFSymbol
                  name="sync"
                  size={16}
                  weight={500}
                  className={prefersReducedMotion ? 'text-white' : 'animate-spin text-white'}
                />
                <span className="tracking-tight text-white">Salvando na nuvem...</span>
              </>
            ) : feedbackMode === 'offline_saved' ? (
              <>
                <SFSymbol name="cloud_off" size={16} weight={500} className="text-white" />
                <span className="tracking-tight text-white">Salvo offline (fila segura)</span>
              </>
            ) : (
              <>
                <SFSymbol name="check_circle" filled size={16} weight={500} className="text-white" />
                <span className="tracking-tight text-white">Salvo na nuvem</span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </ModalPortal>
  );
};
