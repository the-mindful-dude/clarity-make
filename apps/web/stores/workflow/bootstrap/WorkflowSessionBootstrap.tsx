'use client';

import React, { useEffect, useMemo, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { useLiveQuery } from 'dexie-react-hooks';
import { createClient } from '../../../lib/supabase/client';
import { db } from '../../../lib/db/workflow.db';
import { graphStore } from '../graphStore';
import { sessionStore } from '../sessionStore';
import {
  createWorkflowDraftAdapter,
  type DraftTable,
} from '../adapters/workflowDraft';
import {
  subscribeToWorkflowRealtime,
  type RealtimeClientLike,
} from '../adapters/workflowRealtime';
import { workflowCommands } from '../commands/workflowCommandApi';
import { createRealtimeStoreDispatchers } from '../commands/realtimeDispatch';
import { createGraphSyncTimers } from '../commands/workflowSync';

/**
 * Composition-only component. It wires realtime, the Dexie draft observer and
 * the initial cloud load, then renders children. Commands are available from
 * the module-level command API.
 */
export interface WorkflowSessionBootstrapProps {
  workflowId: string;
  children: ReactNode;
  realtimeClient?: RealtimeClientLike;
  draftTable?: DraftTable;
}

export function WorkflowSessionBootstrap({
  workflowId,
  children,
  realtimeClient,
  draftTable,
}: WorkflowSessionBootstrapProps) {
  const setRunId = useStore(sessionStore, (state) => state.setRunId);
  const bootstrapStatus = useStore(sessionStore, (state) => state.bootstrapStatus);
  const draftAdapter = useMemo(
    () => createWorkflowDraftAdapter(draftTable ?? db.drafts),
    [draftTable]
  );
  const dispatchers = useMemo(() => createRealtimeStoreDispatchers(), []);
  const realtime = useMemo(
    () => realtimeClient ?? (createClient() as unknown as RealtimeClientLike),
    [realtimeClient]
  );
  const localDraft = useLiveQuery(
    () => draftAdapter.get(workflowId),
    [workflowId, draftAdapter]
  );

  const timers = useMemo(
    () =>
      createGraphSyncTimers({
        setTimeout: (cb, ms) => setTimeout(cb, ms),
        clearTimeout: (handle) =>
          clearTimeout(handle as ReturnType<typeof setTimeout>),
      }),
    []
  );

  const hasUnsyncedDraft = Boolean(localDraft && !localDraft.synced);
  const localDraftRevision = localDraft?.updatedAt ?? null;

  useEffect(() => {
    setRunId(workflowId);
    void workflowCommands.loadGraph(workflowId);
  }, [workflowId, setRunId]);

  useEffect(() => {
    if (!workflowId) return;
    return subscribeToWorkflowRealtime(realtime, workflowId, dispatchers);
  }, [workflowId, realtime, dispatchers]);

  useEffect(() => {
    const unsubscribe = graphStore.subscribe((state) => {
      if (!workflowId || !state.isDirty) return;
      if (sessionStore.getState().bootstrapStatus === 'loading') return;

      void draftAdapter
        .put(workflowId, state.graph, state.globalVariables)
        .then(() => sessionStore.getState().setLocalPersistenceAvailable(true))
        .catch((error: unknown) => {
          sessionStore.getState().setLocalPersistenceAvailable(false);
          const message = error instanceof Error ? error.message : String(error);
          sessionStore.getState().setError(
            `Unable to save the local workflow copy: ${message}`
          );
          console.error('Unable to persist the local workflow draft.', error);

          // Don't strand a dirty in-memory graph when the app is online.
          if (sessionStore.getState().isOnline) {
            void workflowCommands.saveGraph(workflowId);
          }
        });
    });
    return unsubscribe;
  }, [workflowId, draftAdapter]);

  useEffect(() => {
    if (!workflowId) return;

    const syncPendingDraft = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!sessionStore.getState().isOnline) return;
      try {
        const draft = await draftAdapter.get(workflowId);
        if ((draft && !draft.synced) || graphStore.getState().isDirty) {
          await workflowCommands.saveGraph(workflowId);
        }
      } catch (error) {
        console.error('Unable to resume workflow sync after reconnecting.', error);
        // Reading the draft can fail for the same quota/IndexedDB reasons as
        // writing it. If the in-memory graph is still dirty, attempt its cloud
        // save directly rather than letting the local-storage failure strand it.
        if (
          sessionStore.getState().isOnline &&
          graphStore.getState().isDirty
        ) {
          await workflowCommands.saveGraph(workflowId);
        }
      }
    };

    let wasOnline = sessionStore.getState().isOnline;
    const unsubscribeNetwork = sessionStore.subscribe((state) => {
      if (!wasOnline && state.isOnline) void syncPendingDraft();
      wasOnline = state.isOnline;
    });

    const handleOffline = () => {
      const current = sessionStore.getState();
      sessionStore.getState().setNetworkState(false, current.isOfflineMode);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') void syncPendingDraft();
    };

    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (!online) {
      const current = sessionStore.getState();
      sessionStore.getState().setNetworkState(false, current.isOfflineMode);
    }
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unsubscribeNetwork();
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [workflowId, draftAdapter]);

  useEffect(() => {
    if (!workflowId || !hasUnsyncedDraft || bootstrapStatus !== 'ready') return;

    const autosave = timers.autosave(() => {
      if (sessionStore.getState().bootstrapStatus !== 'ready') return;
      void workflowCommands.saveGraph(workflowId);
    });

    autosave();
    return () => autosave.cancel();
  }, [workflowId, hasUnsyncedDraft, localDraftRevision, timers, bootstrapStatus]);

  return <>{children}</>;
}
