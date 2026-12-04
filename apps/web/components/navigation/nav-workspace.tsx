'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MoreHorizontal, Layers } from 'lucide-react';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuItem,
    SidebarMenuButton,
} from '@/components/ui/sidebar';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { WorkspaceActionsDropdown } from '../workflow/workspace/WorkspaceActionDropdown';
import { Skeleton } from '@/components/ui/skeleton';

export function NavWorkspaces() {
    const { workspaces, isLoading } = useWorkspaces();
    const pathname = usePathname();

    // Convert Record to Array and take the last 5
    const workspaceList = React.useMemo(() => {
        return Object.values(workspaces)
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, 5);
    }, [workspaces]);

    if (isLoading) {
        return (
            <SidebarGroup>
                <SidebarGroupLabel>Workspaces</SidebarGroupLabel>
                <SidebarMenu>
                    {[...Array(3)].map((_, i) => (
                        <SidebarMenuItem key={i} className="px-2 py-1">
                            <Skeleton className="h-8 w-full bg-muted rounded-md" />
                        </SidebarMenuItem>
                    ))}
                </SidebarMenu>
            </SidebarGroup>
        );
    }

    return (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel className="text-muted-foreground font-bold tracking-widest uppercase text-xs">
                Workspaces
            </SidebarGroupLabel>
            <SidebarMenu>
                {workspaceList.map((workspace) => (
                    <SidebarMenuItem key={workspace.id} className="group/item">
                        <SidebarMenuButton asChild isActive={pathname === `/dashboard/workflows/${workspace.id}` || pathname.startsWith(`/dashboard/workflows/${workspace.id}/`)}>
                            <Link href={`/dashboard/workflows/${workspace.id}`} className="flex min-h-11 items-center justify-between" aria-label={`Open workspace ${workspace.name}`}>
                                <div className="flex items-center gap-2">
                                    <Layers className="h-4 w-4 text-muted-foreground transition-colors group-hover/item:text-foreground" aria-hidden="true" />
                                    <span className="truncate max-w-[80%] font-medium text-foreground group-hover/item:text-foreground">
                    {workspace.name}
                  </span>
                                </div>
                                {/* Counter for workflows */}
                                <span className="mr-8 text-xs font-medium tabular-nums text-muted-foreground transition-colors group-hover/item:text-foreground" aria-label={`${Object.keys(workspace.workflows || {}).length} projects`}>
                  {Object.keys(workspace.workflows || {}).length}
                </span>
                            </Link>
                        </SidebarMenuButton>

                        {/* Custom Workspace Actions */}
                        <div className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-within/item:opacity-100">
                            <WorkspaceActionsDropdown
                                workspaceId={workspace.id}
                                workspaceName={workspace.name}
                            />
                        </div>
                    </SidebarMenuItem>
                ))}

                {workspaceList.length === 0 && (
                    <div className="px-4 py-2 text-xs text-muted-foreground italic">
                        No workspaces yet
                    </div>
                )}

                <SidebarMenuItem>
                    <SidebarMenuButton asChild className="min-h-11 text-muted-foreground hover:text-foreground transition-colors">
                        <Link href="/dashboard/workflows">
                            <MoreHorizontal className="h-4 w-4" />
                            <span className="text-xs">View all workspaces</span>
                        </Link>
                    </SidebarMenuButton>
                </SidebarMenuItem>
            </SidebarMenu>
        </SidebarGroup>
    );
}