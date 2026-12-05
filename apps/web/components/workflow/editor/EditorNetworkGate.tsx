'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Cloud, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { loadGraph } from '@/stores/workflow/commands/workflowCommandApi';

interface EditorNetworkGateProps {
  children: ReactNode;
}

const CONNECTION_PROBE_INTERVAL_MS = 30_000;
const CONNECTION_PROBE_TIMEOUT_MS = 5_000;

export function EditorNetworkGate({ children }: EditorNetworkGateProps) {
  const isOnline = useStore(sessionStore, (state) => state.isOnline);
  const isOfflineMode = useStore(sessionStore, (state) => state.isOfflineMode);
  const localPersistenceAvailable = useStore(
    sessionStore,
    (state) => state.localPersistenceAvailable
  );
  const bootstrapStatus = useStore(sessionStore, (state) => state.bootstrapStatus);
  const workflowId = useStore(graphStore, (state) => state.workflowId);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isChecking, setIsChecking] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLElement | null>(null);
  const probeInFlightRef = useRef<Promise<boolean> | null>(null);

  const canContinueOffline =
    bootstrapStatus === 'ready' && localPersistenceAvailable;
  const showDialog =
    isBlocked || (isOfflineMode && !localPersistenceAvailable);

  const probeConnection = useCallback((): Promise<boolean> => {
    if (probeInFlightRef.current) return probeInFlightRef.current;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const current = sessionStore.getState();
      sessionStore.getState().setNetworkState(false, current.isOfflineMode);
      if (!current.isOfflineMode) setIsBlocked(true);
      return Promise.resolve(false);
    }

    const probe = (async (): Promise<boolean> => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(
        () => controller.abort(),
        CONNECTION_PROBE_TIMEOUT_MS
      );

      try {
        // navigator.onLine only reflects interface state. This uncached,
        // same-origin request also verifies that the app server is reachable.
        const response = await fetch(
          `${window.location.origin}/favicon.ico?connection-check=${Date.now()}`,
          {
            method: 'HEAD',
            cache: 'no-store',
            signal: controller.signal,
          }
        );

        // A request started before a disconnect must not win a race against
        // the browser's offline event and restore a stale online state.
        if (navigator.onLine === false || response.status >= 500) {
          throw new Error('The application server is not reachable.');
        }

        const current = sessionStore.getState();
        if (current.isOfflineMode && !current.localPersistenceAvailable) {
          // Keep the storage-failure dialog open after reconnect. The user
          // must acknowledge the recovered connection explicitly.
          setIsBlocked(true);
        }
        if (!current.isOnline || current.isOfflineMode) {
          sessionStore.getState().setNetworkState(true, false);
        }
        return true;
      } catch {
        const current = sessionStore.getState();
        sessionStore.getState().setNetworkState(false, current.isOfflineMode);
        if (!current.isOfflineMode) setIsBlocked(true);
        return false;
      } finally {
        window.clearTimeout(timeoutId);
        probeInFlightRef.current = null;
      }
    })();

    probeInFlightRef.current = probe;
    return probe;
  }, []);

  useEffect(() => {
    const handleOffline = () => {
      const current = sessionStore.getState();
      sessionStore.getState().setNetworkState(false, current.isOfflineMode);
      if (!current.isOfflineMode) setIsBlocked(true);
    };

    const handleOnline = () => {
      void probeConnection();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void probeConnection();
    };

    let initialBlockTimer: number | undefined;
    const initialProbeTimer =
      navigator.onLine === false
        ? undefined
        : window.setTimeout(() => void probeConnection(), 0);
    if (navigator.onLine === false) {
      const current = sessionStore.getState();
      sessionStore.getState().setNetworkState(false, current.isOfflineMode);
      if (!current.isOfflineMode) {
        // Defer the React state transition out of the effect body.
        initialBlockTimer = window.setTimeout(() => setIsBlocked(true), 0);
      }
    }

    // Some devices retain Wi-Fi while losing Internet routing and never emit
    // an offline event, so periodically check while the tab is visible.
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void probeConnection();
    }, CONNECTION_PROBE_INTERVAL_MS);

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (initialBlockTimer !== undefined) {
        window.clearTimeout(initialBlockTimer);
      }
      if (initialProbeTimer !== undefined) {
        window.clearTimeout(initialProbeTimer);
      }
      window.clearInterval(intervalId);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [probeConnection]);

  useEffect(() => {
    if (!showDialog) return;

    const firstAvailableAction =
      dialogRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)');
    firstAvailableAction?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showDialog, isOnline, canContinueOffline]);

  const checkConnection = async () => {
    if (isChecking) return;
    setIsChecking(true);
    setConnectionError(null);

    const reachable = await probeConnection();
    if (!reachable) {
      setConnectionError(
        'Clarity Make still cannot reach its server. Check your connection and try again.'
      );
      setIsChecking(false);
      return;
    }

    if (sessionStore.getState().bootstrapStatus !== 'ready' && workflowId) {
      await loadGraph(workflowId);
    }

    if (sessionStore.getState().bootstrapStatus === 'ready') {
      setIsBlocked(false);
    } else {
      setConnectionError(
        sessionStore.getState().lastError ??
          'The connection is back, but this workflow could not be loaded.'
      );
    }
    setIsChecking(false);
  };

  const continueOffline = () => {
    if (!canContinueOffline) return;
    sessionStore.getState().setNetworkState(false, true);
    setIsBlocked(false);
  };

  const handleBlockedKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const handleDialogKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }

    if (event.key !== 'Tab') return;
    const actions = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        'button:not(:disabled)'
      )
    );
    if (actions.length === 0) {
      event.preventDefault();
      return;
    }

    const first = actions[0];
    const last = actions[actions.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const dialog = showDialog ? (
    <div className="fixed inset-0 z-[200]">
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-background/55 backdrop-blur-[2px]"
      />
      <div className="relative flex justify-center px-4 pt-[max(4.5rem,env(safe-area-inset-top))]">
        <section
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="editor-network-dialog-title"
          aria-describedby="editor-network-dialog-description"
          tabIndex={-1}
          onKeyDown={handleDialogKeyDown}
          className="w-full max-w-xl rounded-2xl border border-border bg-card p-5 shadow-2xl sm:p-6"
        >
          <div className="flex items-start gap-4">
            <div
              className={
                isOnline
                  ? 'flex size-12 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600'
                  : 'flex size-12 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive'
              }
            >
              {isOnline ? <Wifi size={23} /> : <WifiOff size={23} />}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                Editor connection
              </p>
              <h2
                id="editor-network-dialog-title"
                className="mt-1 text-lg font-semibold text-foreground"
              >
                {isOfflineMode && !localPersistenceAvailable
                  ? 'Local save unavailable'
                  : isOnline
                    ? 'Connection restored'
                    : 'You’re offline'}
              </h2>
              <p
                id="editor-network-dialog-description"
                className="mt-2 text-sm leading-6 text-muted-foreground"
              >
                {isOfflineMode && !localPersistenceAvailable
                  ? 'The browser could not save your latest workflow change locally. Your most recent edit may only exist in this open tab. Reconnect now, keep this tab open, and do not refresh or close it until the server has received your changes.'
                  : canContinueOffline
                    ? 'Your connection is unavailable. You can continue editing from this browser. Changes are saved on this device and automatically queued for sync when your connection returns. Running and deploying workflows require an internet connection.'
                    : 'This workflow cannot safely be edited offline in the current browser session because a durable local copy is not available. Reconnect and load the workflow before continuing.'}
              </p>
            </div>
          </div>

          {connectionError ? (
            <p
              role="alert"
              className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {connectionError}
            </p>
          ) : null}

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => void checkConnection()}
              disabled={isChecking}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              <RefreshCw size={15} className={isChecking ? 'animate-spin' : ''} />
              {isChecking ? 'Checking connection…' : 'Check connection'}
            </button>

            {isOnline ? (
              <button
                type="button"
                onClick={() => void checkConnection()}
                disabled={isChecking}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Cloud size={15} />
                {bootstrapStatus === 'ready' ? 'Continue to editor' : 'Load workflow'}
              </button>
            ) : (
              <button
                type="button"
                onClick={continueOffline}
                disabled={!canContinueOffline}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <WifiOff size={15} />
                Continue offline
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  ) : null;

  const offlineNotice =
    !isBlocked && !isOnline && isOfflineMode ? (
      <div
        role="status"
        className="fixed top-3 left-1/2 z-[120] flex max-w-[calc(100%-2rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-border bg-card/95 px-3 py-2 text-xs text-foreground shadow-lg"
      >
        <WifiOff size={14} className="shrink-0 text-destructive" />
        <span className="truncate">
          Offline editing · changes saved on this device and queued to sync
        </span>
      </div>
    ) : null;

  return (
    <>
      <div
        className={
          showDialog
            ? 'h-full min-h-0 w-full pointer-events-none select-none'
            : 'h-full min-h-0 w-full'
        }
        aria-hidden={showDialog}
        onKeyDownCapture={showDialog ? handleBlockedKeyDown : undefined}
      >
        {children}
      </div>
      {typeof document !== 'undefined'
        ? createPortal(
            <>
              {dialog}
              {offlineNotice}
            </>,
            document.body
          )
        : null}
    </>
  );
}
