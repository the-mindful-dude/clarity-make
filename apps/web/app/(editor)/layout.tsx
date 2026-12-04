import React from 'react';
import { Provider } from '@/app/(root)/Provider';
import { EditorProvider } from '@/app/(editor)/Provider';

export default function EditorRootLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <Provider>
            <EditorProvider>
                <div className="h-svh min-h-0 w-full min-w-0 overflow-hidden bg-background">
                    {children}
                </div>
            </EditorProvider>
        </Provider>
    );
}
