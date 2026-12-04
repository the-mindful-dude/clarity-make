import React from 'react';
import { Provider } from '@/app/(root)/Provider';
import { EditorProvider } from '@/app/(editor)/Provider';
import { AppSidebar } from '@/components/navigation/app-sidebar';
import { SidebarInset, SidebarTrigger } from '@/components/ui/sidebar';

export default function EditorRootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <Provider>
            <AppSidebar />
            <SidebarInset className="h-svh min-h-0 overflow-hidden">
                <EditorProvider>
                    <div className="relative h-full min-h-0 w-full min-w-0 overflow-hidden">
                        <div className="absolute left-3 top-3 z-[80] md:hidden">
                            <SidebarTrigger className="border border-border bg-background/90 text-foreground shadow-sm backdrop-blur" />
                        </div>
                        {children}
                    </div>
                </EditorProvider>
            </SidebarInset>
        </Provider>
    );
}
