'use client';

import { Skeleton } from '@/components/ui/skeleton';

export const WorkflowLoadingSkeleton = () => {
    return (
        <div role="status" aria-label="Loading workspaces and projects" className="flex flex-1 flex-col gap-10 py-5">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {Array.from({ length: 3 }, (_, index) => (
                    <div key={index} className="flex min-w-0 flex-col gap-3">
                        <div className="aspect-[4/3] rounded-2xl border border-border bg-card/60 p-3">
                            <div className="grid h-full grid-cols-2 grid-rows-2 gap-2">
                                {Array.from({ length: 4 }, (_, itemIndex) => (
                                    <Skeleton key={itemIndex} className="rounded-lg bg-muted" />
                                ))}
                            </div>
                        </div>
                        <div className="flex min-h-11 items-center gap-2 px-1">
                            <Skeleton className="size-4 rounded-sm" />
                            <Skeleton className="h-4 w-32" />
                        </div>
                    </div>
                ))}
            </div>

            <section className="space-y-4">
                <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-36" />
                    <Skeleton className="h-4 w-20" />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {Array.from({ length: 4 }, (_, index) => (
                        <div key={index} className="flex h-40 flex-col gap-4 rounded-xl border border-border bg-card/60 p-4">
                            <div className="flex items-start gap-3">
                                <Skeleton className="size-9 rounded-lg" />
                                <div className="flex flex-1 flex-col gap-2">
                                    <Skeleton className="h-4 w-28" />
                                    <Skeleton className="h-3 w-full max-w-36" />
                                </div>
                            </div>
                            <div className="mt-auto flex gap-3">
                                <Skeleton className="h-3 w-16" />
                                <Skeleton className="h-3 w-14" />
                            </div>
                        </div>
                    ))}
                </div>
            </section>
        </div>
    );
};
