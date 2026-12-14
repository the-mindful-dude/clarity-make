'use client';

import { memo, type ReactNode } from 'react';
import { EditorLeftSidebar, EditorRightSidebar } from './Sidebar';
import { EditorLeftMenu } from '@/components/workflow/editor/menu/EditorLeftMenu';
import { EditorRightMenu } from '../menu/EditorRightMenu';
import { TooltipProvider } from '@/components/ui/tooltip';

export interface EditorLayoutProps {
    children?: ReactNode;
}

function EditorLayoutComponent({ children }: EditorLayoutProps) {
    return (
        <TooltipProvider delayDuration={350} skipDelayDuration={150}>
            <div className="relative isolate flex h-full min-h-0 w-full min-w-0 gap-1.5 overflow-hidden bg-background p-1.5 text-foreground">
                <div className="pointer-events-auto relative z-50 h-full shrink-0">
                    <EditorLeftMenu />
                </div>

                <main className="pointer-events-auto relative z-0 h-full min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-card/20">
                    {children}
                </main>

                <div className="pointer-events-auto relative z-50 h-full shrink-0">
                    <EditorRightMenu />
                </div>

                <EditorLeftSidebar />
                <EditorRightSidebar />
            </div>
        </TooltipProvider>
    );
}

export const EditorLayout = memo(EditorLayoutComponent);
EditorLayout.displayName = 'EditorLayout';
