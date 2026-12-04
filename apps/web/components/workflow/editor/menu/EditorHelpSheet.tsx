'use client';

import { BookOpen, Blocks, Layers, Settings2 } from 'lucide-react';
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
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          <TabsTrigger value="canvas">Canvas</TabsTrigger>
          <TabsTrigger value="projects">Projects</TabsTrigger>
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
      </Tabs>
    </SurfaceSheet>
  );
}
