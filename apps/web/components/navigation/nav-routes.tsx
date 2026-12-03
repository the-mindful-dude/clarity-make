'use client';

import type { LucideIcon } from 'lucide-react';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { usePathname, useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';

export function NavRoutes({
  routes,
}: {
  routes: {
    name: string;
    href: string;
    icon: LucideIcon;
  }[];
}) {
  const path = usePathname();
  const router = useRouter();
  const { state } = useSidebar();

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Routes</SidebarGroupLabel>
      <SidebarMenu>
        {routes.map((item) => {
          const hasMoreSpecificMatch = routes.some(
            (route) => route.href.length > item.href.length && (path === route.href || path.startsWith(`${route.href}/`))
          );
          const isActive = path === item.href || (
            item.href !== '/dashboard' && path.startsWith(`${item.href}/`) && !hasMoreSpecificMatch
          );

          return (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                onClick={() => router.push(item.href)}
                className={cn(
                  'min-h-11 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-sidebar',
                  isActive && 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                )}
                tooltip={item.name}
              >
                {item.icon && (
                  <item.icon
                    className={cn(
                      'h-4 w-4',
                      isActive ? 'text-sidebar-accent-foreground' : 'text-muted-foreground'
                    )}
                  />
                )}

                {state === 'expanded' && (
                  <span className="text-xs tracking-tight">{item.name}</span>
                )}
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </SidebarGroup>
  );
}
