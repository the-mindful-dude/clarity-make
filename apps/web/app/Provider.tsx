'use client';

import { AuthProvider } from '@/providers/AuthProvider';
import React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { VaultProvider } from '@/providers/VaultProvider';
import { MotionConfig } from 'motion/react';

export function Providers({ children }: { children: React.ReactNode }) {
    return (
        <MotionConfig reducedMotion="user">
        <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
        >
            <AuthProvider>
                <VaultProvider>
                    <TooltipProvider>{children}</TooltipProvider>
                </VaultProvider>
            </AuthProvider>
        </ThemeProvider>
        </MotionConfig>
    );
}
