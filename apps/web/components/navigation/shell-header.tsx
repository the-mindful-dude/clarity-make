'use client';

import React from 'react';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Separator } from '@/components/ui/separator';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { usePathname } from 'next/navigation';
import { ModeToggle } from '@/components/ModeToggle';
import { getBreadcrumbLabel } from '@/lib/navigation/breadcrumbs';


export function ShellHeader() {
    const pathname = usePathname();
    const pathSegments = pathname.split('/').filter(Boolean);

    return (
        <header className="sticky top-0 z-40 flex h-15 shrink-0 items-center gap-2 border-b border-border bg-background/80 px-4 backdrop-blur-md transition-colors">
            <div className="flex w-full items-center justify-between">
                <div className="flex min-w-0 items-center gap-3">
                    <SidebarTrigger className="min-h-11 min-w-11 text-muted-foreground hover:bg-accent hover:text-accent-foreground" />
                    <Separator orientation="vertical" className="h-4 bg-border" />

                    <Breadcrumb>
                        <BreadcrumbList aria-label="Breadcrumb">
                            {pathSegments.map((segment, index) => {
                                const isLast = index === pathSegments.length - 1;
                                const href = `/${pathSegments.slice(0, index + 1).join('/')}`;
                                const label = getBreadcrumbLabel(segment, pathSegments[index - 1]);

                                return (
                                    <React.Fragment key={href}>
                                        <BreadcrumbItem>
                                            {isLast ? (
                                                <BreadcrumbPage
                                                    title={label !== segment ? segment : undefined}
                                                    className="text-sm font-semibold tracking-wide text-foreground"
                                                >
                                                    {label}
                                                </BreadcrumbPage>
                                            ) : (
                                                <BreadcrumbLink
                                                    href={href}
                                                    title={label !== segment ? segment : undefined}
                                                    className="text-sm font-medium tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                                                >
                                                    {label}
                                                </BreadcrumbLink>
                                            )}
                                        </BreadcrumbItem>
                                        {!isLast && (
                                            <BreadcrumbSeparator className="text-muted-foreground">
                                                <span className="text-xs">/</span>
                                            </BreadcrumbSeparator>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                    <ModeToggle />
                </div>
            </div>
        </header>
    );
}
