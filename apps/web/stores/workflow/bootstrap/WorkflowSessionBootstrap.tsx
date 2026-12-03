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
 * the initial cloud load, then renders children. Commands are available from the module-level command API.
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
      void draftAdapter.put(workflowId, state.graph, state.globalVariables);
    });
    return unsubscribe;
  }, [workflowId, draftAdapter]);

    useEffect(() => {
        if (!workflowId || !hasUnsyncedDraft) return;
        // Legacy suppressed autosave for the whole bootstrap, including a draft
        // that was already unsynced when the cloud load started.
        if (sessionStore.getState().bootstrapStatus === 'loading') return;

        const autosave = timers.autosave(() => {
            if (sessionStore.getState().bootstrapStatus === 'loading') return;
            void workflowCommands.saveGraph(workflowId);
        });

        autosave();
        return () => autosave.cancel();
    }, [workflowId, hasUnsyncedDraft, timers]);

  return <>{children}</>;
}
