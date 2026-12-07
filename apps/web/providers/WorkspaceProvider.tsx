'use client';

import React, { createContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import { useWorkflows } from "@/hooks/workflow/useWorkflows";
import { WorkflowActionType } from "@/constants";
import { WorkflowV1 as WorkflowType } from "@neuron/shared/client";
import { webApplication, getWebApplicationErrorMessage } from "@/lib/application";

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

    const token = session?.accessToken;

    const loadWorkspaces = useCallback(async (): Promise<boolean> => {
        if (!token) return false;

        setIsLoading(true);
        try {
            const result = await webApplication.workspaces.list<WorkspaceListResponse>(token);

            if (result.ok === false) {
                toast.error(getWebApplicationErrorMessage(result.error));
                return false;
            }

            const data = result.value;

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
            const result = await webApplication.workspaces.create<
                { name: string; description?: string },
                WorkspaceSummary
            >(
                { name: normalizedName, description: normalizedDescription },
                token
            );

            if (result.ok === false) {
                toast.error(getWebApplicationErrorMessage(result.error));
                return false;
            }
            data = result.value;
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

    const removeWorkspace = useCallback(async (id: string): Promise<boolean> => {
        if (!token) return false;

        try {
            const result = await webApplication.workspaces.delete<{ message?: string }>(id, token);
            if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
            const data = result.value;

            toast.success(data?.message ?? 'Workspace deleted. Its workflows are now unassigned.');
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
            const result = await webApplication.workspaces.assignWorkflow<{
                workflowId: string;
                workspaceId: string | null;
            }>({ workflowId, workspaceId }, token);
            if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));
        } catch (error) {
            setWorkflowInWorkspace(workflowId, currentWorkspaceId, workflow);
            toast.error(error instanceof Error ? error.message : 'Unable to move workflow.');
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
        deleteWorkspace: removeWorkspace,
        removeWorkflowFromWorkspaces,
        assignWorkflow,
        setWorkflowInWorkspace,
    }), [
        workspaces,
        isLoading,
        loadWorkspaces,
        createWorkspace,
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