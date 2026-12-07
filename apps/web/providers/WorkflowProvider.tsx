'use client';

import {
    createContext,
    Dispatch,
    ReactNode,
    SetStateAction,
    useCallback,
    useReducer,
    useState,
} from 'react';
import type { NewWorkflowV1 as NewWorkflowType, WorkflowV1 as WorkflowType } from '@neuron/shared/client';
import { WorkflowActionType } from '@/constants';
import type { WorkflowAction } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { toWorkflowTableSchema } from '@/lib/utils';
import { webApplication, getWebApplicationErrorMessage } from "@/lib/application";
import { toast } from 'sonner';

export const CreateWorkflowTabs = {
    general: 'General',
    execution: 'Execution',
    runtime: 'Runtime',
    advanceSetting: 'AdvanceSetting',
};

type WorkflowContextType = {
    workflows: WorkflowType[];
    workflowsDispatcher: (action: WorkflowAction) => void;
    newWorkflow: INewWorkflow;
    setNewWorkflow: Dispatch<SetStateAction<INewWorkflow>>;
    isWorkflowLoading: boolean;
    workflowErrors: string | null;
    refetch: () => Promise<void>;
    createWorkflow: (workspaceId?: string | null) => Promise<WorkflowType | null>;
    deleteWorkflow: (id: string) => Promise<boolean>;
    AddNewWorkflow: (newWorkflow: WorkflowType) => Promise<void>;
};

interface INewWorkflow {
    general: {
        name: string;
        description: string;
        category: string;
        template: string;
        workspaceId: string | null;
    };
}

export const WorkflowContext = createContext<WorkflowContextType | undefined>(
    undefined
);

export function WorkflowProvider({ children }: { children: ReactNode }) {
    const { user, session } = useAuth();

    const [workflows, workflowsDispatcher] = useReducer(
        workflowsReducer,
        [] as WorkflowType[]
    );

    const [newWorkflow, setNewWorkflow] = useState<INewWorkflow>({
        general: {
            name: '',
            description: '',
            category: '',
            template: 'blank',
            workspaceId: null,
        },
    });

    const [isWorkflowLoading, setIsWorkflowLoading] = useState(true);
    const [workflowErrors, setWorkflowErrors] = useState<string | null>(null);

    const accessToken = session?.access_token;

    function workflowsReducer(
        state: WorkflowType[],
        action: WorkflowAction
    ): WorkflowType[] {
        switch (action.type) {
            case WorkflowActionType.SET_WORKFLOWS:
                return action.payload;
            case WorkflowActionType.ADD_WORKFLOW:
                return [action.payload, ...state];
            case WorkflowActionType.UPDATE_WORKFLOW:
                return state.map((w) =>
                    w.id === action.id ? { ...w, ...action.payload } : w
                );
            case WorkflowActionType.DELETE_WORKFLOW:
                return state.filter((w) => w.id !== action.id);
            case WorkflowActionType.UPDATE_STATUS:
                return state.map((w) =>
                    w.id === action.id ? { ...w, status: action.status } : w
                );
            default:
                return state;
        }
    }

    /** Syncs all workflows belonging to the authenticated user */
    const fetchWorkflows = useCallback(async () => {
        if (!accessToken) return;

        try {
            setIsWorkflowLoading(true);
            const result = await webApplication.workflows.list<
                WorkflowType[] | { data?: WorkflowType[] }
            >(accessToken);

            if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));

            const response = result.value;
            const data = Array.isArray(response) ? response : response?.data;

            if (!Array.isArray(data)) {
                throw new Error('The workflow service returned an invalid response.');
            }

            workflowsDispatcher({
                type: WorkflowActionType.SET_WORKFLOWS,
                payload: data as WorkflowType[],
            });
        } catch (err) {
            setWorkflowErrors(err instanceof Error ? err.message : String(err));
        } finally {
            setIsWorkflowLoading(false);
        }
    }, [accessToken, setIsWorkflowLoading, workflowsDispatcher, setWorkflowErrors]);

    /** Creates a workflow and immediately reconciles the local collection. */
    const createWorkflow = useCallback(async (workspaceId?: string | null): Promise<WorkflowType | null> => {
        const name = newWorkflow.general.name.trim();
        if (!session?.access_token || !user || !name) return null;

        try {
            const data: NewWorkflowType = {
                name,
                description: newWorkflow.general.description.trim(),
                userId: user.id,
                status: 'draft',
                isActive: false,
                runs: 0,
            };

            const convertedData = toWorkflowTableSchema(data);
            const payload = {
                ...convertedData,
                ...(newWorkflow.general.template && newWorkflow.general.template !== 'blank'
                    ? { templateId: newWorkflow.general.template }
                    : {}),
                ...((workspaceId !== undefined ? workspaceId : newWorkflow.general.workspaceId)
                    ? { workspaceId: workspaceId !== undefined ? workspaceId : newWorkflow.general.workspaceId }
                    : {}),
            };
            const result = await webApplication.workflows.create<typeof payload, WorkflowType>(
                payload,
                session.access_token
            );

            if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));

            const createdWorkflow = result.value;
            if (createdWorkflow?.id) {
                workflowsDispatcher({
                    type: WorkflowActionType.ADD_WORKFLOW,
                    payload: createdWorkflow,
                });
            } else {
                await fetchWorkflows();
            }

            toast.success('Project created.');
            setWorkflowErrors(null);
            setNewWorkflow({
                general: {
                    name: '',
                    description: '',
                    category: '',
                    template: 'blank',
                    workspaceId: null,
                },
            });
            return createdWorkflow?.id ? createdWorkflow : null;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            setWorkflowErrors(message);
            toast.error(message || 'Unable to create project.');
            return null;
        }
    }, [newWorkflow, session, user, workflowsDispatcher, fetchWorkflows, setWorkflowErrors, setNewWorkflow]);

    /** Updates the local state with a newly created workflow */
    const AddNewWorkflow = useCallback(async (newWorkflow: WorkflowType) => {
        workflowsDispatcher({
            type: WorkflowActionType.ADD_WORKFLOW,
            payload: newWorkflow,
        });
    }, [workflowsDispatcher]);

    /** Removes a workflow from both the database and local state */
    const deleteWorkflow = useCallback(async (id: string): Promise<boolean> => {
        if (!session?.access_token) return false;

        try {
            const result = await webApplication.workflows.delete(id, session.access_token);
            if (result.ok === false) throw new Error(getWebApplicationErrorMessage(result.error));

            workflowsDispatcher({
                type: WorkflowActionType.DELETE_WORKFLOW,
                id,
            });
            toast.success('Project deleted.');
            return true;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Unable to delete project.');
            return false;
        }
    }, [session, workflowsDispatcher]);

    return (
        <WorkflowContext.Provider
            value={{
                workflows,
                workflowsDispatcher,
                newWorkflow,
                setNewWorkflow,
                isWorkflowLoading,
                workflowErrors,
                refetch: fetchWorkflows,
                createWorkflow,
                deleteWorkflow,
                AddNewWorkflow,
            }}
        >
            {children}
        </WorkflowContext.Provider>
    );
}