'use client';

import { AuthProvider } from '@/providers/AuthProvider';
import React from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/providers/ThemeProvider';
import { VaultProvider } from '@/providers/VaultProvider';
import { MotionConfig } from 'motion/react';
import { TooltipPreferencesProvider } from '@/providers/TooltipPreferencesProvider';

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
                    <TooltipPreferencesProvider><TooltipProvider>{children}</TooltipProvider></TooltipPreferencesProvider>
                </VaultProvider>
            </AuthProvider>
        </ThemeProvider>
        </MotionConfig>
    );
}
