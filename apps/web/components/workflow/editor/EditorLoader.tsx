'use client';

import { Workflow, GitBranch, CircleDot } from 'lucide-react';

export function EditorLoader() {
    return (
        <div
            role="status"
            aria-live="polite"
            aria-label="Loading workflow editor"
            className="absolute inset-0 z-30 flex min-h-0 items-center justify-center overflow-hidden bg-background px-6 py-10 text-foreground"
        >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--color-muted)_0%,transparent_58%)] opacity-35" />

            <div className="relative flex w-full max-w-md flex-col items-center text-center">
                <div className="relative mb-8 flex h-48 w-full max-w-[18rem] items-center justify-center">
                    <svg
                        aria-hidden="true"
                        viewBox="0 0 288 176"
                        className="absolute inset-0 h-full w-full text-border"
                        fill="none"
                    >
                        <path d="M144 38 C144 76 72 72 72 112" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 6" />
                        <path d="M144 38 C144 76 216 72 216 112" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 6" />
                        <path d="M72 128 C72 156 216 156 216 128" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 6" />
                        <circle cx="144" cy="38" r="3" className="fill-primary" />
                        <circle cx="72" cy="112" r="3" className="fill-primary/70" />
                        <circle cx="216" cy="112" r="3" className="fill-primary/70" />
                    </svg>

                    <div className="absolute top-3 flex size-12 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary shadow-sm">
                        <Workflow className="size-5" aria-hidden="true" />
                    </div>
                    <div className="absolute bottom-8 left-5 flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm">
                        <GitBranch className="size-5" aria-hidden="true" />
                    </div>
                    <div className="absolute right-5 bottom-8 flex size-11 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground shadow-sm">
                        <CircleDot className="size-5" aria-hidden="true" />
                    </div>
                    <div className="absolute bottom-0 left-1/2 size-2 -translate-x-1/2 rounded-full bg-primary/70 motion-safe:animate-pulse" />
                </div>

                <div className="space-y-2">
                    <p className="text-sm font-semibold tracking-tight">Opening workflow</p>
                    <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
                        Preparing the graph, node configuration and editor workspace.
                    </p>
                </div>

                <div className="mt-6 h-1 w-40 overflow-hidden rounded-full bg-muted">
                    <div className="h-full w-2/5 rounded-full bg-primary motion-safe:animate-[loading-progress_1.6s_ease-in-out_infinite]" />
                </div>
                <p className="mt-3 text-xs text-muted-foreground">This may take a moment for larger workflows.</p>
            </div>
        </div>
    );
}
