'use client';

import * as React from 'react';
import Link from 'next/link';
import {
    Activity,
    CalendarClock,
    KeyRound,
    LayoutDashboard,
    Settings2,
    Workflow,
    Zap,
} from 'lucide-react';

import { NavUser } from '@/components/navigation/nav-user';
import { NavRoutes } from '@/components/navigation/nav-routes';
import { NavWorkspaces } from '@/components/navigation/nav-workspace';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarRail,
} from '@/components/ui/sidebar';
import { useAuth } from '@/hooks/useAuth';

const routes = [
    { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { name: 'Workflows', href: '/dashboard/workflows', icon: Workflow },
    { name: 'Executions', href: '/dashboard/executions', icon: Activity },
    { name: 'Schedules', href: '/dashboard/schedules', icon: CalendarClock },
    { name: 'Integrations', href: '/dashboard/settings/integrations', icon: Zap },
    { name: 'Vault', href: '/dashboard/settings/vault', icon: KeyRound },
    { name: 'Settings', href: '/dashboard/settings', icon: Settings2 },
];

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
    const { user, signOut } = useAuth();

    return (
        <Sidebar collapsible="icon" {...props}>
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton asChild size="lg" tooltip="Clarity Make">
                            <Link href="/dashboard" aria-label="Clarity Make dashboard">
                                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                                    <Workflow className="size-4" aria-hidden="true" />
                                </span>
                                <span className="grid min-w-0 flex-1 text-left leading-tight">
                                    <span className="truncate text-sm font-semibold">Clarity Make</span>
                                    <span className="truncate text-xs text-muted-foreground">Workflow workspace</span>
                                </span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <NavRoutes routes={routes} />
                <NavWorkspaces />
            </SidebarContent>
            <SidebarFooter>
                <NavUser user={user} logout={signOut} />
            </SidebarFooter>
            <SidebarRail />
        </Sidebar>
    );
}
