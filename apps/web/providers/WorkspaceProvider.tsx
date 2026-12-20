'use client';

import React, { createContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { useWorkflows } from "@/hooks/workflow/useWorkflows";
import { WorkflowActionType } from "@/constants";
import { WorkflowV1 as WorkflowType } from "@neuron/shared/client";
import { workspaces as workspaceClient } from "@neuron/client";

interface Workspace {
    id: string;
    name: string;
    description?: string;
    workflows: Record<string, WorkflowType>;
    createdAt: Date;
}

type WorkspaceRecord = Record<string, Workspace>;

type WorkspaceSummary = Omit<Workspace, 'workflows'> & { workflows?: WorkflowType[] };

interface WorkspaceListResponse {
    workflows?: WorkflowType[];
    workspaces?: WorkspaceSummary[];
}

interface WorkspaceContextType {
    workspaces: WorkspaceRecord;
    isLoading: boolean;
    refreshWorkspaces: () => Promise<boolean>;
    createWorkspace: (name: string, description?: string) => Promise<boolean>;
    updateWorkspace: (id: string, name: string, description?: string) => Promise<boolean>;
    deleteWorkspace: (id: string) => Promise<boolean>;
    removeWorkflowFromWorkspaces: (workflowId: string) => void;
    assignWorkflow: (workflowId: string, workspaceId: string | null, workflow: WorkflowType) => Promise<void>;
    setWorkflowInWorkspace: (workflowId: string, workspaceId: string | null, workflow: WorkflowType) => void;
}

export const WorkspaceContext = createContext<WorkspaceContextType | undefined>(undefined);

export const WorkspaceProvider = ({ children }: { children: React.ReactNode }) => {
    const [workspaces, setWorkspaces] = useState<WorkspaceRecord>({});
    const { workflowsDispatcher } = useWorkflows();
    const [isLoading, setIsLoading] = useState(false);
    const { user, session } = useAuth();

    const initializedToken = useRef<string | null>(null);

    const token = session?.access_token;

    const loadWorkspaces = useCallback(async (): Promise<boolean> => {
        if (!token) return false;

        setIsLoading(true);
        try {
            const [data, error] = (await workspaceClient.list(token)) as [
                WorkspaceListResponse | null,
                Error | null,
                boolean
            ];

            if (error) {
                toast.error('Unable to load workspace data.');
                return false;
            }

            if (data?.workflows) {
                workflowsDispatcher({
                    type: WorkflowActionType.SET_WORKFLOWS,
                    payload: data.workflows ?? [],
                });
            }

            if (data?.workspaces) {
                const record = data.workspaces.reduce(
                    (acc: WorkspaceRecord, ws: WorkspaceSummary) => {
                        const workflowRecord = (ws.workflows || []).reduce(
                            (wAcc: Record<string, WorkflowType>, wf: WorkflowType) => {
                                wAcc[wf.id] = wf;
                                return wAcc;
                            },
                            {} as Record<string, WorkflowType>
                        );

                        acc[ws.id] = { ...ws, workflows: workflowRecord };
                        return acc;
                    },
                    {} as WorkspaceRecord
                );

                setWorkspaces(record);
                return true;
            }

            return false;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to load workspaces.');
            return false;
        } finally {
            setIsLoading(false);
        }
    }, [token, workflowsDispatcher]);

    const createWorkspace = useCallback(async (name: string, description?: string) => {
        const normalizedName = name.trim();
        const normalizedDescription = description?.trim() || undefined;
        if (!token || !normalizedName) return false;

        const nameExists = Object.values(workspaces).some(
            ws => ws.name.trim().toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        );

        if (nameExists) {
            toast.error(`A workspace named "${normalizedName}" already exists.`);
            return false;
        }

        let data: WorkspaceSummary | null;
        try {
            const [response, error] = (await workspaceClient.create(
                { name: normalizedName, description: normalizedDescription },
                token
            )) as [WorkspaceSummary | null, Error | null, boolean];

            if (error) {
                toast.error(error.message);
                return false;
            }
            data = response;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to create workspace.');
            return false;
        }

        if (data) {
            toast.success('Workspace created.');
            setWorkspaces(prev => ({
                ...prev,
                [data.id]: { ...data, workflows: {} }
            }));
            return true;
        }

        return false;
    }, [token, workspaces]);

    const updateWorkspace = useCallback(async (id: string, name: string, description?: string): Promise<boolean> => {
        const normalizedName = name.trim();
        const normalizedDescription = description?.trim();
        if (!token || !id || !normalizedName) return false;

        const duplicate = Object.values(workspaces).some(
            workspace => workspace.id !== id &&
                workspace.name.trim().toLocaleLowerCase() === normalizedName.toLocaleLowerCase()
        );
        if (duplicate) {
            toast.error(`A workspace named "${normalizedName}" already exists.`);
            return false;
        }

        try {
            const [response, error] = await workspaceClient.update(
                id,
                { name: normalizedName, description: normalizedDescription },
                token
            ) as [WorkspaceSummary | null, Error | null, boolean];
            if (error) throw error;
            if (!response) throw new Error('The workspace service returned no updated workspace.');

            setWorkspaces(previous => {
                const current = previous[id];
                if (!current) return previous;
                return {
                    ...previous,
                    [id]: {
                        ...current,
                        name: response.name ?? normalizedName,
                        description: response.description ?? normalizedDescription,
                    },
                };
            });
            toast.success('Workspace updated.');
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to update workspace.');
            return false;
        }
    }, [token, workspaces]);

    const removeWorkspace = useCallback(async (id: string): Promise<boolean> => {
        if (!token) return false;

        try {
            const [data, error] = (await workspaceClient.delete(id, token)) as [
                { message?: string } | null,
                Error | null,
                boolean
            ];

            if (error) throw error;

            toast.success(data?.message ?? 'Workspace deleted. Its projects are now unassigned.');
            for (const workflow of Object.values(workspaces[id]?.workflows ?? {})) {
                workflowsDispatcher({
                    type: WorkflowActionType.UPDATE_WORKFLOW,
                    id: workflow.id,
                    payload: { workspaceId: null },
                });
            }
            setWorkspaces(prev => {
                const next = { ...prev };
                delete next[id];
                return next;
            });
            return true;
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Unable to delete workspace.');
            return false;
        }
    }, [token, workspaces, workflowsDispatcher]);

    const removeWorkflowFromWorkspaces = useCallback((workflowId: string) => {
        setWorkspaces(prev => {
            let changed = false;
            const next = { ...prev };

            for (const [workspaceId, workspace] of Object.entries(prev)) {
                if (!workspace.workflows[workflowId]) continue;
                const workflows = { ...workspace.workflows };
                delete workflows[workflowId];
                next[workspaceId] = { ...workspace, workflows };
                changed = true;
            }

            return changed ? next : prev;
        });
    }, []);

    const setWorkflowInWorkspace = useCallback((
        workflowId: string,
        workspaceId: string | null,
        workflow: WorkflowType
    ) => {
        const updatedWorkflow = { ...workflow, workspaceId };
        setWorkspaces(prev => {
            const next = { ...prev };

            Object.keys(next).forEach(id => {
                if (next[id].workflows[workflowId]) {
                    const newWorkflows = { ...next[id].workflows };
                    delete newWorkflows[workflowId];
                    next[id] = { ...next[id], workflows: newWorkflows };
                }
            });

            if (workspaceId && next[workspaceId]) {
                next[workspaceId] = {
                    ...next[workspaceId],
                    workflows: {
                        [workflowId]: updatedWorkflow,
                        ...next[workspaceId].workflows
                    }
                };
            }

            return next;
        });
        workflowsDispatcher({
            type: WorkflowActionType.UPDATE_WORKFLOW,
            id: workflowId,
            payload: { workspaceId },
        });
    }, [workflowsDispatcher]);

    const assignWorkflow = useCallback(async (
        workflowId: string,
        workspaceId: string | null,
        workflow: WorkflowType
    ) => {
        if (!token) return;

        const currentWorkspaceId = Object.values(workspaces).find(
            workspace => Boolean(workspace.workflows[workflowId])
        )?.id ?? null;

        if (currentWorkspaceId === workspaceId) return;

        setWorkflowInWorkspace(workflowId, workspaceId, workflow);

        try {
            const [, error] = await workspaceClient.assignWorkflow({ workflowId, workspaceId }, token);
            if (error) throw error;
        } catch (error) {
            setWorkflowInWorkspace(workflowId, currentWorkspaceId, workflow);
            toast.error(error instanceof Error ? error.message : 'Unable to move project.');
        }
    }, [token, workspaces, setWorkflowInWorkspace]);

    useEffect(() => {
        if (!user || !token) {
            initializedToken.current = null;
            const resetTimer = window.setTimeout(() => {
                setWorkspaces({});
                workflowsDispatcher({
                    type: WorkflowActionType.SET_WORKFLOWS,
                    payload: [],
                });
            }, 0);
            return () => window.clearTimeout(resetTimer);
        }

        if (initializedToken.current === token) return;
        initializedToken.current = token;

        void loadWorkspaces().then((loaded) => {
            if (!loaded && initializedToken.current === token) {
                initializedToken.current = null;
            }
        });
    }, [token, user, loadWorkspaces, workflowsDispatcher]);

    const value = useMemo(() => ({
        workspaces,
        isLoading,
        refreshWorkspaces: loadWorkspaces,
        createWorkspace,
        updateWorkspace,
        deleteWorkspace: removeWorkspace,
        removeWorkflowFromWorkspaces,
        assignWorkflow,
        setWorkflowInWorkspace,
    }), [
        workspaces,
        isLoading,
        loadWorkspaces,
        createWorkspace,
        updateWorkspace,
        removeWorkspace,
        removeWorkflowFromWorkspaces,
        assignWorkflow,
        setWorkflowInWorkspace]);

    return (
        <WorkspaceContext.Provider value={value}>
            {children}
        </WorkspaceContext.Provider>
    );
};