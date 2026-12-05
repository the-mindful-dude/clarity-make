'use client';

import { BookOpen, Blocks, Layers, Settings2, Workflow, GitBranch, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { SurfaceSheet } from '@/components/SurfaceSheet';
import type { PanelId } from '@/constants/editor-panel';

interface EditorHelpSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenPanel: (panelId: PanelId) => void;
  onOpenSettings: () => void;
}

export function EditorHelpSheet({
  open, onOpenChange, onOpenPanel, onOpenSettings,
}: EditorHelpSheetProps) {
  return (
    <SurfaceSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Editor help"
      description="Quick guidance and keyboard shortcuts for working with workflow projects."
      icon={BookOpen}
      className="w-full sm:max-w-lg"
    >
      <Tabs defaultValue="shortcuts" className="w-full">
        <TabsList className="grid w-full grid-cols-4">
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          <TabsTrigger value="canvas">Canvas</TabsTrigger>
          <TabsTrigger value="projects">Projects</TabsTrigger>
          <TabsTrigger value="guide">Guide</TabsTrigger>
        </TabsList>
        <TabsContent value="shortcuts" className="space-y-3 pt-4">
          {[
            ['Open command palette', 'Ctrl / ⌘ + K'],
            ['Undo', 'Ctrl / ⌘ + Z'],
            ['Redo', 'Ctrl / ⌘ + Shift + Z'],
            ['Redo (alternative)', 'Ctrl / ⌘ + Y'],
          ].map(([label, shortcut]) => (
            <div key={label} className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2">
              <span className="text-sm">{label}</span>
              <kbd className="rounded border border-border bg-muted px-2 py-1 text-xs text-muted-foreground">{shortcut}</kbd>
            </div>
          ))}
        </TabsContent>
        <TabsContent value="canvas" className="space-y-3 pt-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Add nodes from the component library, connect compatible handles, and use the graph navigator to jump to a node. Drag nodes to arrange the canvas; changes are tracked in the undo history.
          </p>
          <Button variant="outline" className="w-full justify-start" onClick={() => { onOpenChange(false); onOpenPanel('node-library'); }}>
            <Blocks className="mr-2 size-4" /> Open component library
          </Button>
          <Button variant="outline" className="w-full justify-start" onClick={() => { onOpenChange(false); onOpenPanel('graph-navigator'); }}>
            <Layers className="mr-2 size-4" /> Open graph navigator
          </Button>
        </TabsContent>
        <TabsContent value="projects" className="space-y-3 pt-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Save persists the current graph and global variables. Export downloads a portable JSON snapshot; import replaces the current editor state and marks it unsaved. Duplicate creates a separate private project.
          </p>
          <Button variant="outline" className="w-full justify-start" onClick={() => { onOpenChange(false); onOpenSettings(); }}>
            <Settings2 className="mr-2 size-4" /> Open project settings
          </Button>
        </TabsContent>
        <TabsContent value="guide" className="space-y-4 pt-4">
          <section className="rounded-lg border border-border bg-card/70 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Workflow className="size-4 text-muted-foreground" /> Workflow lifecycle</div>
            <p className="text-xs leading-relaxed text-muted-foreground">Create a project, add components, connect node outputs to compatible inputs, then configure each node before running the workflow. Save changes before deploying.</p>
          </section>
          <section className="rounded-lg border border-border bg-card/70 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><GitBranch className="size-4 text-muted-foreground" /> Data and configuration</div>
            <p className="text-xs leading-relaxed text-muted-foreground">Use the configuration inspector to edit node inputs. Reference upstream node outputs with the variable picker, and use global variables for values shared across multiple nodes.</p>
          </section>
          <section className="rounded-lg border border-border bg-card/70 p-3">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-muted-foreground" /> Validate and deploy</div>
            <p className="text-xs leading-relaxed text-muted-foreground">Resolve validation errors before deployment. Run the workflow to inspect execution traces and logs; use execution history to compare previous runs.</p>
          </section>
          <Button variant="outline" className="w-full justify-start" onClick={() => { onOpenChange(false); onOpenPanel('workflow-inspector'); }}>
            <ShieldCheck className="mr-2 size-4" /> Open workflow checks
          </Button>
        </TabsContent>
      </Tabs>
    </SurfaceSheet>
  );
}
