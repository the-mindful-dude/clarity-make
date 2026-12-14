import { authorizedFetch, safeTask } from '@neuron/shared';

const URL = process.env.NEXT_PUBLIC_API_ENDPOINT!;

export interface WorkflowTemplateV1 {
  id: string;
  name: string;
  description: string | null;
  workflowId: string | null;
  isWorkspaceScoped: boolean;
  workspaceIds: string[];
  createdAt: string;
  updatedAt: string;
}

export const workflowTemplates = {
  list: (token: string) =>
    safeTask(() => authorizedFetch<{ data: WorkflowTemplateV1[] }>(`${URL}/workflows/templates`, { method: 'GET' }, token)),
  create: (data: {
    workflowId: string;
    name: string;
    description?: string;
    snapshot?: {
      graph: { nodes: Record<string, unknown>; edges: Record<string, unknown> };
      globalVariables: Record<string, unknown>;
    };
    isWorkspaceScoped?: boolean;
    workspaceIds?: string[];
  }, token: string) =>
    safeTask(() => authorizedFetch<WorkflowTemplateV1>(`${URL}/workflows/templates`, {
      method: 'POST',
      body: JSON.stringify(data),
    }, token)),
  update: (templateId: string, data: {
    name?: string;
    description?: string;
    isWorkspaceScoped?: boolean;
    workspaceIds?: string[];
  }, token: string) =>
    safeTask(() => authorizedFetch<WorkflowTemplateV1>(`${URL}/workflows/templates/${templateId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }, token)),
  delete: (templateId: string, token: string) =>
    safeTask(() => authorizedFetch<void>(`${URL}/workflows/templates/${templateId}`, {
      method: 'DELETE',
    }, token)),
};
