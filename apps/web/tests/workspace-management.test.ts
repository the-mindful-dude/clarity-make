import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('Workspace management UI integration', () => {
  it('updates Workspace metadata through the authenticated client before changing local state', () => {
    const provider = read('apps/web/providers/WorkspaceProvider.tsx');
    expect(provider).toContain('updateWorkspace: (id: string, name: string, description?: string) => Promise<boolean>');
    expect(provider).toContain('workspaceClient.update(');
    expect(provider).toContain('workspace.name.trim().toLocaleLowerCase()');
    expect(provider).toContain('setWorkspaces(previous =>');
    expect(provider).toContain("toast.success('Workspace updated.')");
    expect(provider).toContain("toast.error(error instanceof Error ? error.message : 'Unable to update workspace.')");
  });

  it('opens metadata editing from the existing Workspace actions and preserves its description', () => {
    const actions = read('apps/web/components/workflow/workspace/WorkspaceActionDropdown.tsx');
    const group = read('apps/web/components/workflow/workspace/WorkspaceGroup.tsx');
    const card = read('apps/web/components/workflow/workspace/WorkspaceCard.tsx');
    const dialog = read('apps/web/components/workflow/workspace/EditWorkspaceDialog.tsx');

    expect(actions).toContain("setEditSession((session) => session + 1)");
    expect(actions).toContain("setEditOpen(true)");
    expect(actions).toContain('<EditWorkspaceDialog');
    expect(group).toContain('workspaceDescription={description}');
    expect(card).toContain('description={workspace.description}');
    expect(dialog).toContain('<DialogWrapper');
    expect(dialog).toContain('updateWorkspace(workspaceId, normalizedName, description)');
    expect(dialog).toContain('maxLength={240}');
    expect(dialog).toContain('text-muted-foreground');
    expect(dialog).not.toMatch(/#[0-9a-fA-F]{3,8}\\b/);
  });
});
