'use client';

import { EditorLeftSidebar, EditorRightSidebar } from './Sidebar';
import React from 'react';
import { EditorLeftMenu } from '@/components/workflow/editor/menu/EditorLeftMenu';
import { EditorRightMenu } from '../menu/EditorRightMenu';
import { EditorBottomMenu } from '@/components/workflow/editor/menu/EditorBottomMenu';

export interface EditorLayoutProps {
    children?: React.ReactNode;
}

export function EditorLayout({ children }: EditorLayoutProps) {
    return (
        <div className="relative flex h-full min-h-0 w-full min-w-0 gap-1.5 overflow-hidden bg-background p-1.5 text-foreground">
            <div className="z-50 h-full shrink-0">
                <EditorLeftMenu />
            </div>

            <main className="relative h-full min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-card/20">
                {children}
            </main>

            <div className="z-50 h-full shrink-0">
                <EditorRightMenu />
            </div>

            <EditorLeftSidebar />
            <EditorRightSidebar />
            <div className="pointer-events-none absolute bottom-3 left-14 z-30">
                <div className="pointer-events-auto"><EditorBottomMenu /></div>
            </div>
        </div>
    );
}
