import { authorizedFetch, safeTask } from '@neuron/shared';

const URL = process.env.NEXT_PUBLIC_API_ENDPOINT!;

export interface WorkflowTemplateV1 {
  id: string;
  name: string;
  description: string | null;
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
  }, token: string) =>
    safeTask(() => authorizedFetch<WorkflowTemplateV1>(`${URL}/workflows/templates`, {
      method: 'POST',
      body: JSON.stringify(data),
    }, token)),
};
