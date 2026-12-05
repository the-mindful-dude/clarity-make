'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  Activity,
  CalendarClock,
  Check,
  ChevronDown,
  Command,
  Home,
  KeyRound,
  Layers,
  LogOut,
  Menu,
  Monitor,
  Moon,
  MoreHorizontal,
  Search,
  Settings2,
  Sun,
  Workflow,
  Zap,
} from 'lucide-react';

import { useAuth } from '@/hooks/useAuth';
import { useWorkspaces } from '@/hooks/workspace/useWorkspace';
import { useWorkflows } from '@/hooks/workflow/useWorkflows';
import { getBreadcrumbLabel } from '@/lib/navigation/breadcrumbs';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';

const primaryRoutes = [
  { label: 'Overview', href: '/dashboard', icon: Home },
  { label: 'Workflows', href: '/dashboard/workflows', icon: Workflow },
  { label: 'Executions', href: '/dashboard/executions', icon: Activity },
  { label: 'Schedules', href: '/dashboard/schedules', icon: CalendarClock },
] as const;

const resourceRoutes = [
  { label: 'Integrations', href: '/dashboard/settings/integrations', icon: Zap },
  { label: 'Vault', href: '/dashboard/settings/vault', icon: KeyRound },
] as const;

function isRouteActive(pathname: string, href: string) {
  if (href === '/dashboard') return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

function routeButtonClass(active: boolean) {
  return cn(
    'inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-xs font-semibold transition-colors',
    active
      ? 'bg-accent text-accent-foreground shadow-sm'
      : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
  );
}

export function AppNavigationShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { workspaces, isLoading: workspacesLoading } = useWorkspaces();
  const { workflows } = useWorkflows();
  const { theme, setTheme } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const workspaceList = useMemo(
    () =>
      Object.values(workspaces).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      ),
    [workspaces],
  );

  const navigate = useCallback(
    (href: string) => {
      router.push(href);
      setSearchOpen(false);
      setMobileOpen(false);
    },
    [router],
  );

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  const displayName =
    (typeof user?.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
    user?.email?.split('@')[0] ||
    'Account';
  const avatar =
    typeof user?.user_metadata?.avatar_url === 'string' ? user.user_metadata.avatar_url : undefined;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase();

  const pathSegments = pathname.split('/').filter(Boolean);
  const breadcrumbs = pathSegments.map((segment, index) => ({
    href: `/${pathSegments.slice(0, index + 1).join('/')}`,
    label: getBreadcrumbLabel(segment, pathSegments[index - 1]),
    isLast: index === pathSegments.length - 1,
  }));

  const AccountMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Open account menu"
          className="flex min-h-10 max-w-[190px] items-center gap-2 rounded-xl border border-border/80 bg-card/70 px-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-7 rounded-lg">
            <AvatarImage src={avatar} alt={displayName} />
            <AvatarFallback className="rounded-lg bg-muted text-[10px] font-semibold">
              {initials}
            </AvatarFallback>
          </Avatar>
          <span className="hidden min-w-0 flex-1 sm:block">
            <span className="block truncate text-xs font-semibold text-foreground">{displayName}</span>
            <span className="block truncate text-[10px] text-muted-foreground">{user?.email}</span>
          </span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-xs font-semibold">{displayName}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{user?.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            {theme === 'dark' ? <Moon /> : theme === 'light' ? <Sun /> : <Monitor />}
            Appearance
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup value={theme ?? 'system'} onValueChange={setTheme}>
              <DropdownMenuRadioItem value="light"><Sun />Light</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark"><Moon />Dark</DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="system"><Monitor />System</DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => navigate('/dashboard/settings')}>
          <Settings2 />Settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            void signOut();
          }}
        >
          <LogOut />Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const WorkspaceLinks = (
    <div className="space-y-1">
      <p className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
        Workspaces
      </p>
      {workspacesLoading ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">Loading workspaces…</p>
      ) : workspaceList.length ? (
        workspaceList.map((workspace) => (
          <Link
            key={workspace.id}
            href={`/dashboard/workflows/${workspace.id}`}
            onClick={() => setMobileOpen(false)}
            className={cn(
              'flex min-h-10 items-center justify-between gap-3 rounded-lg px-3 text-xs transition-colors hover:bg-accent',
              pathname.includes(workspace.id) ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Layers className="size-3.5 shrink-0" />
              <span className="truncate">{workspace.name}</span>
            </span>
            <span className="text-[10px] tabular-nums text-muted-foreground">
              {Object.keys(workspace.workflows || {}).length}
            </span>
          </Link>
        ))
      ) : (
        <p className="px-3 py-2 text-xs text-muted-foreground">No workspaces yet</p>
      )}
      <Link
        href="/dashboard/workflows"
        onClick={() => setMobileOpen(false)}
        className="flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <MoreHorizontal className="size-3.5" />All workspaces
      </Link>
    </div>
  );

  return (
    <div className="app-shell min-h-dvh bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/88 backdrop-blur-2xl">
        <div className="mx-auto flex min-h-[4.25rem] w-full max-w-[1920px] items-center gap-3 px-3 sm:px-5 lg:px-8">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="size-10 shrink-0 border-border/80 md:hidden"
                aria-label="Open navigation"
              >
                <Menu className="size-4" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-[min(88vw,360px)] gap-0 border-r-border bg-background p-0 md:hidden">
              <SheetHeader className="border-b border-border px-5 py-5 text-left">
                <SheetTitle className="flex items-center gap-3 text-sm">
                  <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <Workflow className="size-4" />
                  </span>
                  Clarity Make
                </SheetTitle>
                <SheetDescription>Navigate your workspace and platform</SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto p-3">
                <MobileNavGroup title="Workspace">
                  {primaryRoutes.map(({ label, href, icon: Icon }) => (
                    <MobileNavLink key={href} href={href} active={isRouteActive(pathname, href)} onClick={() => navigate(href)}>
                      <Icon className="size-4" />{label}
                    </MobileNavLink>
                  ))}
                </MobileNavGroup>
                {WorkspaceLinks}
                <MobileNavGroup title="Resources">
                  {resourceRoutes.map(({ label, href, icon: Icon }) => (
                    <MobileNavLink key={href} href={href} active={isRouteActive(pathname, href)} onClick={() => navigate(href)}>
                      <Icon className="size-4" />{label}
                    </MobileNavLink>
                  ))}
                  <MobileNavLink href="/dashboard/settings" active={isRouteActive(pathname, '/dashboard/settings')} onClick={() => navigate('/dashboard/settings')}>
                    <Settings2 className="size-4" />Settings
                  </MobileNavLink>
                </MobileNavGroup>
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-border p-4">
                <div className="flex min-w-0 items-center gap-2">
                  <Avatar className="size-8 rounded-lg">
                    <AvatarImage src={avatar} alt={displayName} />
                    <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
                  </Avatar>
                  <span className="truncate text-xs font-medium">{displayName}</span>
                </div>
                <Button variant="ghost" size="icon" aria-label="Log out" onClick={() => void signOut()}>
                  <LogOut className="size-4" />
                </Button>
              </div>
            </SheetContent>
          </Sheet>

          <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Workflow className="size-4" />
            </span>
            <span className="hidden leading-tight sm:block">
              <span className="block text-sm font-bold tracking-tight">Clarity Make</span>
              <span className="block text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">Workflow platform</span>
            </span>
          </Link>

          <div className="mx-1 hidden h-7 w-px bg-border sm:block" />
          <nav aria-label="Breadcrumb" className="hidden min-w-0 flex-1 items-center gap-2 overflow-hidden md:flex">
            {breadcrumbs.map((crumb, index) => (
              <span key={crumb.href} className="flex min-w-0 items-center gap-2">
                {index > 0 && <span className="text-xs text-muted-foreground/60">/</span>}
                {crumb.isLast ? (
                  <span className="truncate text-xs font-semibold text-foreground">{crumb.label}</span>
                ) : (
                  <Link href={crumb.href} className="truncate text-xs text-muted-foreground transition-colors hover:text-foreground">{crumb.label}</Link>
                )}
              </span>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              onClick={() => setSearchOpen(true)}
              className="h-10 w-10 justify-center border-border/80 px-0 text-muted-foreground sm:w-auto sm:justify-start sm:px-3"
              aria-label="Search Clarity Make"
            >
              <Search className="size-4" />
              <span className="hidden text-xs sm:inline">Search</span>
              <kbd className="ml-3 hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground lg:inline-flex">
                <Command className="mr-1 size-2.5" />K
              </kbd>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-10 border-border/80" aria-label="Open global menu">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Quick navigation</DropdownMenuLabel>
                <DropdownMenuItem onSelect={() => navigate('/dashboard/workflows')}>
                  <Workflow />Open workflows
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate('/dashboard/executions')}>
                  <Activity />Execution activity
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => navigate('/dashboard/settings/integrations')}>
                  <Zap />Manage integrations
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => setSearchOpen(true)}>
                  <Search />Search everything
                  <span className="ml-auto text-[10px] text-muted-foreground">⌘ K</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {AccountMenu}
          </div>
        </div>
      </header>

      <nav aria-label="Main navigation" className="sticky top-[4.25rem] z-30 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex min-h-14 w-full max-w-[1920px] items-center gap-2 overflow-x-auto px-3 sm:px-5 lg:px-8">
          <Link href="/dashboard" className={routeButtonClass(isRouteActive(pathname, '/dashboard'))}>
            <Home className="size-3.5" />Overview
          </Link>
          <div className="mx-1 h-6 w-px shrink-0 bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(routeButtonClass(isRouteActive(pathname, '/dashboard/workflows')), 'shrink-0')}>
              <Workflow className="size-3.5" />Build<ChevronDown className="size-3 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
              <DropdownMenuLabel>Build and organize</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => navigate('/dashboard/workflows')}><Workflow />All workflows</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">Workspaces</DropdownMenuLabel>
              {workspaceList.slice(0, 8).map((workspace) => (
                <DropdownMenuItem key={workspace.id} onSelect={() => navigate(`/dashboard/workflows/${workspace.id}`)}>
                  <Layers />{workspace.name}
                  {pathname.includes(workspace.id) && <Check className="ml-auto size-3.5" />}
                </DropdownMenuItem>
              ))}
              {workspaceList.length === 0 && <DropdownMenuItem disabled>No workspaces yet</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="mx-1 h-6 w-px shrink-0 bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(routeButtonClass(isRouteActive(pathname, '/dashboard/executions') || isRouteActive(pathname, '/dashboard/schedules')), 'shrink-0')}>
              <Activity className="size-3.5" />Operations<ChevronDown className="size-3 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onSelect={() => navigate('/dashboard/executions')}><Activity />Executions</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate('/dashboard/schedules')}><CalendarClock />Schedules</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="mx-1 h-6 w-px shrink-0 bg-border" />
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(routeButtonClass(resourceRoutes.some((route) => isRouteActive(pathname, route.href))), 'shrink-0')}>
              <Layers className="size-3.5" />Resources<ChevronDown className="size-3 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {resourceRoutes.map(({ label, href, icon: Icon }) => (
                <DropdownMenuItem key={href} onSelect={() => navigate(href)}><Icon />{label}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="mx-1 h-6 w-px shrink-0 bg-border" />
          <Link href="/dashboard/settings" className={routeButtonClass(isRouteActive(pathname, '/dashboard/settings'))}>
            <Settings2 className="size-3.5" />Settings
          </Link>
        </div>
      </nav>

      <main className="mx-auto w-full max-w-[1920px] px-0 pb-6 md:px-5 md:pt-5 lg:px-8 lg:pb-8">
        <div className="app-content-frame min-h-[calc(100dvh-9.5rem)] overflow-hidden rounded-none border-0 md:rounded-[1.75rem] md:border md:border-border/80">
          <div className="min-h-[calc(100dvh-9.5rem)] p-4 sm:p-5 md:p-6 lg:p-7">
            {children}
          </div>
        </div>
      </main>

      <CommandDialog open={searchOpen} onOpenChange={setSearchOpen} title="Search Clarity Make" description="Jump to a page or workspace.">
        <CommandInput placeholder="Search pages, workspaces, and tools…" />
        <CommandList>
          <CommandEmpty>No matching destination found.</CommandEmpty>
          <CommandGroup heading="Navigation">
            {primaryRoutes.map(({ label, href, icon: Icon }) => (
              <CommandItem key={href} value={label} onSelect={() => navigate(href)}>
                <Icon />{label}<CommandShortcut>↵</CommandShortcut>
              </CommandItem>
            ))}
            {resourceRoutes.map(({ label, href, icon: Icon }) => (
              <CommandItem key={href} value={label} onSelect={() => navigate(href)}>
                <Icon />{label}
              </CommandItem>
            ))}
            <CommandItem value="Settings" onSelect={() => navigate('/dashboard/settings')}>
              <Settings2 />Settings
            </CommandItem>
          </CommandGroup>
          {workflows.length > 0 && (
            <CommandGroup heading="Projects">
              {workflows.map((workflow) => (
                <CommandItem
                  key={workflow.id}
                  value={`${workflow.name || 'Untitled project'} project`}
                  onSelect={() => navigate(`/editor/${workflow.id}`)}
                >
                  <Workflow />{workflow.name || 'Untitled project'}
                  <CommandShortcut>Project</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {workspaceList.length > 0 && (
            <CommandGroup heading="Workspaces">
              {workspaceList.map((workspace) => (
                <CommandItem
                  key={workspace.id}
                  value={`${workspace.name} workspace`}
                  onSelect={() => navigate(`/dashboard/workflows/${workspace.id}`)}
                >
                  <Layers />{workspace.name}
                  <CommandShortcut>Workspace</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </div>
  );
}

function MobileNavGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-3 border-b border-border/70 pb-3">
      <h2 className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{title}</h2>
      <div className="space-y-1">{children}</div>
    </section>
  );
}

function MobileNavLink({
  href,
  active,
  onClick,
  children,
}: {
  href: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-h-10 items-center gap-3 rounded-lg px-3 text-xs font-medium transition-colors',
        active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
    </Link>
  );
}
