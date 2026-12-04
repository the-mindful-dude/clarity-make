import React from 'react';
import { Provider } from '@/app/(root)/Provider';
import { EditorProvider } from '@/app/(editor)/Provider';
import { AppSidebar } from '@/components/navigation/app-sidebar';
import { SidebarInset } from '@/components/ui/sidebar';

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
                        {children}
                    </div>
                </EditorProvider>
            </SidebarInset>
        </Provider>
    );
}
