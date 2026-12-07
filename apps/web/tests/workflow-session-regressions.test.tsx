// @vitest-environment happy-dom
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftRow } from '../lib/graphMappers';
import { graphStore } from '../stores/workflow/graphStore';
import { runtimeStore } from '../stores/workflow/runtimeStore';
import { sessionStore } from '../stores/workflow/sessionStore';
import { uiStore } from '../stores/workflow/uiStore';
import { createWorkflowCommands } from '../stores/workflow/commands/workflowCommands';
import {
  workflowCommands,
  loadGraph,
  saveGraph,
  runWorkflow,
  deployWorkflow,
  deleteDeployment,
  getExecutionLogs,
} from '../stores/workflow/commands/workflowCommandApi';
import { createWorkflowDraftAdapter } from '../stores/workflow/adapters/workflowDraft';

const mocks = vi.hoisted(() => ({
  workflows: {
    getGraph: vi.fn(),
    saveGraph: vi.fn(),
    run: vi.fn(),
    deploy: vi.fn(),
    getAllDeployment: vi.fn(),
    deleteDeployment: vi.fn(),
  },
  executions: { getLogs: vi.fn() },
  toastError: vi.fn(),
  toastMessage: vi.fn(),
  toastSuccess: vi.fn(),
  consoleError: vi.fn(),
  draftGet: vi.fn(),
  draftPut: vi.fn(),
  draftUpdate: vi.fn(),
  getSession: vi.fn(),
  channelOn: vi.fn(),
  channelSubscribe: vi.fn(),
  removeChannel: vi.fn(),
  liveDraft: { current: null as unknown as DraftRow | null },
  toResult: (tuple: [unknown, unknown]) => {
    const [value, error] = tuple;
    return error
      ? {
          ok: false,
          error: {
            code: 'api_transport.network_failure',
            message: error instanceof Error ? error.message : String(error),
          },
        }
      : { ok: true, value };
  },
}));

vi.mock('@/lib/application', () => ({
  webApplication: {
    workflows: {
      getGraph: async (...args: unknown[]) => mocks.toResult(await mocks.workflows.getGraph(...args)),
      saveGraph: async (workflowId: string, payload: unknown, token: string) =>
        mocks.toResult(await mocks.workflows.saveGraph(workflowId, token, payload)),
      run: async (...args: unknown[]) => mocks.toResult(await mocks.workflows.run(...args)),
      deploy: async (...args: unknown[]) => mocks.toResult(await mocks.workflows.deploy(...args)),
      getAllDeployments: async (...args: unknown[]) =>
        mocks.toResult(await mocks.workflows.getAllDeployment(...args)),
      deleteDeployment: async (...args: unknown[]) =>
        mocks.toResult(await mocks.workflows.deleteDeployment(...args)),
    },
    executions: {
      getLogs: async (...args: unknown[]) => mocks.toResult(await mocks.executions.getLogs(...args)),
    },
  },
  getWebApplicationErrorMessage: (error: { message?: string }) => error.message ?? 'api request failed',
}));

vi.mock('sonner', () => ({
  toast: {
    error: mocks.toastError,
    message: mocks.toastMessage,
    success: mocks.toastSuccess,
  },
}));

vi.mock('next/navigation', () => ({ useParams: () => ({ workflowId: 'wf-1' }) }));

vi.mock('reactflow', () => ({
  ReactFlowProvider: ({ children }: { children: React.ReactNode }) => children,
  useReactFlow: () => ({
    fitView: vi.fn(),
    addNodes: vi.fn(),
    addEdges: vi.fn(),
  }),
}));

vi.mock('dexie-react-hooks', () => ({
  useLiveQuery: () => mocks.liveDraft.current,
}));

vi.mock('../lib/supabase/client', () => {
  const channel = { on: mocks.channelOn, subscribe: mocks.channelSubscribe };
  mocks.channelOn.mockReturnValue(channel);
  mocks.channelSubscribe.mockReturnValue(channel);
  return {
    createClient: () => ({
      auth: { getSession: mocks.getSession },
      channel: () => channel,
      removeChannel: mocks.removeChannel,
    }),
  };
});

vi.mock('../lib/db/workflow.db', () => ({
  db: {
    drafts: {
      get: mocks.draftGet,
      put: mocks.draftPut,
      update: mocks.draftUpdate,
    },
  },
}));

vi.mock('@/providers/NodeOutputContext', () => ({
  NodeOutputProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@/providers/ValidationContext', () => ({
  ValidationProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('@/stores/workflow/bootstrap', async () =>
  import('../stores/workflow/bootstrap')
);

let EditorProvider: typeof import('../app/(editor)/Provider')['EditorProvider'];

const roots: Root[] = [];

function draft(synced = true): DraftRow {
  return {
    id: 'wf-1',
    graph: { nodes: {}, edges: {} },
    globalVariables: {},
    updatedAt: 1,
    synced,
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

async function renderEditor(children?: React.ReactNode): Promise<void> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(<EditorProvider>{children ?? null}</EditorProvider>);
    await flushMicrotasks();
  });
}

beforeAll(async () => {
  ({ EditorProvider } = await import('../app/(editor)/Provider'));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  graphStore.getState().resetGraph();
  runtimeStore.getState().clearRuntime();
  uiStore.getState().resetUI();
  sessionStore.getState().resetSession();
  document.body.innerHTML = '';
  roots.length = 0;

  mocks.liveDraft.current = draft();
  mocks.getSession.mockResolvedValue({
    data: { session: { access_token: 'token' } },
    error: null,
  });
  mocks.workflows.getGraph.mockResolvedValue([
    { graph: { nodes: [], edges: [] }, globalVariables: [], executions: [] },
    null,
  ]);
  mocks.workflows.getAllDeployment.mockResolvedValue([[], null]);
  mocks.workflows.saveGraph.mockResolvedValue([undefined, null]);
  mocks.executions.getLogs.mockResolvedValue([[], null]);
  mocks.draftGet.mockResolvedValue(draft());
  mocks.draftPut.mockResolvedValue(undefined);
  mocks.draftUpdate.mockResolvedValue(undefined);
  mocks.removeChannel.mockReturnValue(undefined);
  vi.spyOn(console, 'error').mockImplementation(mocks.consoleError);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.innerHTML = '';
  roots.length = 0;
});

describe('workflow composition regressions', () => {
  it('loads cloud state and caches a durable local snapshot without autosaving', async () => {
    const order: string[] = [];
    const session = sessionStore.getState();
    const beginBootstrap = session.beginBootstrap;
    const completeBootstrap = session.completeBootstrap;
    vi.spyOn(session, 'beginBootstrap').mockImplementation(() => {
      order.push('beginBootstrap');
      beginBootstrap();
    });
    vi.spyOn(session, 'completeBootstrap').mockImplementation(() => {
      order.push('completeBootstrap');
      completeBootstrap();
    });

    const graph = graphStore.getState();
    const setWorkflowId = graph.setWorkflowId;
    const setGraph = graph.setGraph;
    const updateGlobalVars = graph.updateGlobalVars;
    const setDeployment = graph.setDeployment;
    vi.spyOn(graph, 'setWorkflowId').mockImplementation((id) => {
      order.push('setWorkflowId');
      setWorkflowId(id);
    });
    vi.spyOn(graph, 'setGraph').mockImplementation((next) => {
      order.push('setGraph');
      setGraph(next);
    });
    vi.spyOn(graph, 'updateGlobalVars').mockImplementation((vars) => {
      order.push('updateGlobalVars');
      updateGlobalVars(vars);
    });
    vi.spyOn(graph, 'setDeployment').mockImplementation((deployment) => {
      order.push('setDeployment');
      setDeployment(deployment);
    });

    mocks.workflows.getGraph.mockImplementation(async () => {
      order.push('getGraph');
      return [
        { graph: { nodes: [], edges: [] }, globalVariables: [], executions: [] },
        null,
      ];
    });
    mocks.workflows.getAllDeployment.mockImplementation(async () => {
      order.push('getAllDeployment');
      return [[], null];
    });

    await renderEditor();

    expect(order).toEqual([
      'beginBootstrap',
      'setWorkflowId',
      'getGraph',
      'setGraph',
      'updateGlobalVars',
      'getAllDeployment',
      'setDeployment',
      'completeBootstrap',
    ]);
    expect(sessionStore.getState().bootstrapStatus).toBe('ready');
    expect(graphStore.getState().isDirty).toBe(false);
    expect(mocks.draftPut).toHaveBeenCalledTimes(1);
    expect(mocks.draftPut).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'wf-1', synced: false })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3500);
      await flushMicrotasks();
    });
    expect(mocks.workflows.saveGraph).not.toHaveBeenCalled();
  });

  it('logs load failures without showing a toast', async () => {
    mocks.draftGet.mockResolvedValueOnce(undefined);
    mocks.workflows.getGraph.mockResolvedValueOnce([null, new Error('load failed')]);

    await renderEditor();

    expect(sessionStore.getState().bootstrapStatus).toBe('error');
    expect(sessionStore.getState().lastError).toBe('load failed');
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.consoleError).toHaveBeenCalledWith('load failed');
  });

  it('restores an unsynced IndexedDB revision instead of overwriting it with cloud state', async () => {
    mocks.draftGet.mockResolvedValueOnce(draft(false));

    await renderEditor();

    expect(sessionStore.getState().bootstrapStatus).toBe('ready');
    expect(sessionStore.getState().localPersistenceAvailable).toBe(true);
    expect(graphStore.getState().workflowId).toBe('wf-1');
    expect(graphStore.getState().isDirty).toBe(false);
    expect(mocks.workflows.getGraph).not.toHaveBeenCalled();
    expect(mocks.draftPut).not.toHaveBeenCalled();
  });

  it('returns save to the local queue without contacting cloud while offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    await expect(saveGraph('wf-1')).resolves.toBe(false);
    expect(mocks.workflows.saveGraph).not.toHaveBeenCalled();
    expect(sessionStore.getState().saveStatus).toBe('idle');
  });

  it('logs execution-log failures without showing a toast', async () => {
    mocks.consoleError.mockClear();
    mocks.executions.getLogs.mockResolvedValueOnce([null, new Error('logs failed')]);

    let result: Record<string, unknown> = {};
    await act(async () => {
      result = await getExecutionLogs('exec-1');
      await flushMicrotasks();
    });

    expect(result).toEqual({});
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.consoleError).toHaveBeenCalledWith('logs failed');
  });

  it('returns saveStatus from saved to idle after the legacy delay', async () => {
    const commands = createWorkflowCommands({
      graph: graphStore,
      runtime: runtimeStore,
      session: sessionStore,
      workflowClient: mocks.workflows,
      executionsClient: mocks.executions,
      getAccessToken: mocks.getSession as unknown as () => Promise<string>,
      draft: createWorkflowDraftAdapter({
        get: mocks.draftGet,
        put: mocks.draftPut,
        update: mocks.draftUpdate,
      }),
      onError: mocks.consoleError,
    });

    await commands.saveGraph('wf-1');
    expect(sessionStore.getState().saveStatus).toBe('saved');

    await vi.advanceTimersByTimeAsync(2999);
    expect(sessionStore.getState().saveStatus).toBe('saved');

    await vi.advanceTimersByTimeAsync(1);
    expect(sessionStore.getState().saveStatus).toBe('idle');
  });
});

describe('D3 module command API', () => {
  it('exports the single bound module command instance directly', () => {
    expect(loadGraph).toBe(workflowCommands.loadGraph);
    expect(saveGraph).toBe(workflowCommands.saveGraph);
    expect(runWorkflow).toBe(workflowCommands.runWorkflow);
    expect(deployWorkflow).toBe(workflowCommands.deployWorkflow);
    expect(deleteDeployment).toBe(workflowCommands.deleteDeployment);
    expect(getExecutionLogs).toBe(workflowCommands.getExecutionLogs);

    expect(workflowCommands).toBeDefined();
  });

  it('logs exported loadGraph and getExecutionLogs failures without toasts', async () => {
    mocks.draftGet.mockResolvedValueOnce(undefined);
    mocks.workflows.getGraph.mockResolvedValueOnce([
      null,
      new Error('api load failed'),
    ]);

    await act(async () => {
      await loadGraph('wf-1');
      await flushMicrotasks();
    });

    expect(sessionStore.getState().bootstrapStatus).toBe('error');
    expect(mocks.consoleError).toHaveBeenCalledWith('api load failed');
    expect(mocks.toastError).not.toHaveBeenCalled();

    mocks.consoleError.mockClear();
    mocks.executions.getLogs.mockResolvedValueOnce([
      null,
      new Error('api logs failed'),
    ]);
    let result: Record<string, unknown> = {};

    await act(async () => {
      result = await getExecutionLogs('exec-2');
      await flushMicrotasks();
    });

    expect(result).toEqual({});
    expect(mocks.consoleError).toHaveBeenCalledWith('api logs failed');
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it('keeps the unchanged generic toast for exported command failures', async () => {
    mocks.workflows.run.mockResolvedValueOnce([null, new Error('run failed')]);

    await expect(runWorkflow('wf-1')).resolves.toBe(false);

    expect(mocks.toastError).toHaveBeenCalledWith('run failed');
    expect(mocks.consoleError).not.toHaveBeenCalledWith('run failed');
  });

  it('keeps the unchanged save toast for the exported save command', async () => {
    mocks.workflows.saveGraph.mockResolvedValue([null, new Error('save failed')]);

    const pending = saveGraph('wf-1');
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(57000);
    await pending;

    expect(mocks.toastError).toHaveBeenCalledWith(
      'Cloud sync failed after multiple attempts. Working offline.'
    );
    expect(mocks.consoleError).not.toHaveBeenCalledWith('save failed');
  }, 10000);
});
