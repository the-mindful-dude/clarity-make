'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  Compass,
  ExternalLink,
  KeyRound,
  Layers3,
  Link2,
  LockKeyhole,
  Search,
  ShieldCheck,
  Workflow,
} from 'lucide-react';

import { SUPPORTED_PLATFORMS, type IntegrationPlatform } from '@/constants';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SheetWrapper } from '@/components/workflow/editor/SheetWrapper';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

const CATEGORIES = ['All', 'Communication', 'DevTools', 'Productivity', 'Data'] as const;

function RoadmapItem({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-card/50 p-4">
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <Clock3 className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-xs font-semibold text-foreground">{title}</h3>
          <Badge variant="outline" className="border-border text-[9px] font-medium text-muted-foreground">Planned</Badge>
        </div>
        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}

function PlatformCard({
  platform,
  onOpen,
}: {
  platform: IntegrationPlatform;
  onOpen: (platform: IntegrationPlatform) => void;
}) {
  const Icon = platform.icon;

  return (
    <button
      type="button"
      onClick={() => onOpen(platform)}
      className={cn(
        'group relative flex min-h-52 w-full flex-col rounded-2xl border border-border bg-card/75 p-5 text-left shadow-sm transition-all',
        'hover:border-foreground/30 hover:bg-muted/50 hover:shadow-md',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
      )}
      aria-label={`View ${platform.name} connector details`}
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div
          className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-muted/70"
          style={{ color: platform.color }}
        >
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <Badge variant="outline" className="border-border bg-background/70 text-[9px] font-medium text-muted-foreground">
          {platform.category}
        </Badge>
      </div>

      <div className="mt-5 flex-1 space-y-1.5">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">{platform.name}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{platform.description}</p>
      </div>

      <div className="mt-5 flex w-full items-center justify-between border-t border-border/70 pt-3">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-muted-foreground">
          {platform.authMethod === 'oauth' ? <ShieldCheck className="size-3.5" /> : <KeyRound className="size-3.5" />}
          {platform.authMethod === 'oauth' ? 'OAuth authorization' : 'API key'}
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-foreground transition-transform group-hover:translate-x-0.5">
          Details <ArrowRight className="size-3.5" />
        </span>
      </div>
    </button>
  );
}

function ConnectionSheet({
  platform,
  open,
  onOpenChange,
}: {
  platform: IntegrationPlatform;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const Icon = platform.icon;

  return (
    <SheetWrapper
      open={open}
      onOpenChange={onOpenChange}
      title={`${platform.name} connector`}
      className="w-[min(520px,100vw)] border-l border-border bg-background/95 backdrop-blur-2xl"
    >
      <div className="flex h-full flex-col gap-6 overflow-y-auto p-5 pt-8 sm:p-7">
        <div className="flex items-start gap-4">
          <div
            className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-border bg-card shadow-sm"
            style={{ color: platform.color }}
          >
            <Icon className="size-7" />
          </div>
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">{platform.name}</h2>
              <Badge variant="outline" className="border-border text-[9px] text-muted-foreground">{platform.category}</Badge>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{platform.description}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Authorization</p>
            <p className="mt-2 text-xs font-semibold text-foreground">
              {platform.authMethod === 'oauth' ? 'OAuth 2.0' : 'API key'}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-card/70 p-3">
            <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Availability</p>
            <p className="mt-2 text-xs font-semibold text-foreground">Catalog entry</p>
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-muted/35 p-4">
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
              <LockKeyhole className="size-4" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-foreground">Connection flow not enabled yet</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                This platform is currently listed in the connector catalog. The account authorization, credential persistence, and connection health APIs are not available yet, so no credentials will be collected or stored from this screen.
              </p>
            </div>
          </div>
          <Button type="button" disabled className="mt-4 w-full" variant="outline">
            <ExternalLink className="size-4" />
            Connection setup planned
          </Button>
        </div>

        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Planned connection lifecycle</h3>
          <ul className="space-y-2.5">
            {[
              'Authorize with the provider or securely enter an API key',
              'Choose workspace scope and permitted actions',
              'Test the connection before using it in a workflow',
              'Monitor health and rotate credentials without editing every workflow',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/70" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-auto border-t border-border pt-4">
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            Connector availability and authorization support will be shown here when the integration API is implemented. This catalog entry does not imply an active connection.
          </p>
        </div>
      </div>
    </SheetWrapper>
  );
}

export default function IntegrationPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>('All');
  const [selectedPlatform, setSelectedPlatform] = useState<IntegrationPlatform | null>(null);

  const filteredPlatforms = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return SUPPORTED_PLATFORMS.filter((platform) => {
      const matchesSearch =
        !query ||
        platform.name.toLowerCase().includes(query) ||
        platform.description.toLowerCase().includes(query) ||
        platform.category.toLowerCase().includes(query);
      const matchesCategory = category === 'All' || platform.category === category;
      return matchesSearch && matchesCategory;
    });
  }, [category, searchQuery]);

  return (
    <div className="space-y-7 bg-transparent text-foreground">
      <header className="flex flex-col justify-between gap-5 border-b border-border/70 pb-6">
        <div className="max-w-2xl space-y-2">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <Workflow className="size-3.5" />
            Platform
            <span className="text-muted-foreground/50">/</span>
            Connectivity
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Integrations</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Browse available service connectors and review their planned authorization requirements. Live connection management is not enabled yet.
          </p>
        </div>
      </header>

      <section aria-label="Integration catalog overview" className="grid gap-3 sm:grid-cols-3">
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Layers3 className="size-4" /> Connector catalog
          </div>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-foreground">{SUPPORTED_PLATFORMS.length}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Services listed for future setup</p>
        </Card>
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <ShieldCheck className="size-4" /> Authorization types
          </div>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-foreground">2</p>
          <p className="mt-1 text-[11px] text-muted-foreground">OAuth and API key patterns</p>
        </Card>
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Link2 className="size-4" /> Managed connections
          </div>
          <p className="mt-3 text-lg font-semibold text-foreground">Not enabled</p>
          <p className="mt-1 text-[11px] text-muted-foreground">No live connection records are exposed</p>
        </Card>
      </section>

      <Tabs defaultValue="discover" className="w-full">
        <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <TabsList className="h-10 border border-border bg-muted/50 p-1">
            <TabsTrigger value="discover" className="gap-2 px-4 text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              <Compass className="size-3.5" /> Discover
            </TabsTrigger>
            <TabsTrigger value="managed" className="gap-2 px-4 text-xs data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
              <Link2 className="size-3.5" /> Managed
            </TabsTrigger>
          </TabsList>
          <p className="text-[11px] text-muted-foreground">Catalog information only · Connection flows planned</p>
        </div>

        <TabsContent value="discover" className="mt-5 space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap gap-1.5" aria-label="Filter integrations by category">
              {CATEGORIES.map((item) => (
                <Button
                  key={item}
                  type="button"
                  size="sm"
                  variant={category === item ? 'secondary' : 'ghost'}
                  onClick={() => setCategory(item)}
                  aria-pressed={category === item}
                  className={cn(
                    'h-8 rounded-full px-3 text-[11px]',
                    category === item && 'border border-border bg-muted text-foreground shadow-sm',
                  )}
                >
                  {item}
                </Button>
              ))}
            </div>
            <div className="relative w-full lg:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search connectors"
                aria-label="Search connectors"
                className="h-9 border-input bg-card/70 pl-9 text-xs"
              />
            </div>
          </div>

          {filteredPlatforms.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {filteredPlatforms.map((platform) => (
                <PlatformCard
                  key={platform.id}
                  platform={platform}
                  onOpen={setSelectedPlatform}
                />
              ))}
            </div>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 p-8 text-center">
              <Search className="mb-3 size-6 text-muted-foreground" />
              <h2 className="text-sm font-semibold text-foreground">No connectors match your search</h2>
              <p className="mt-1 text-xs text-muted-foreground">Try another name or category.</p>
              <Button type="button" size="sm" variant="outline" className="mt-4" onClick={() => { setCategory('All'); setSearchQuery(''); }}>
                Clear filters
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="managed" className="mt-5">
          <div className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/40 px-6 py-12 text-center">
            <div className="mb-4 flex size-12 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
              <Link2 className="size-5" />
            </div>
            <h2 className="text-sm font-semibold text-foreground">No managed connections</h2>
            <p className="mt-2 max-w-md text-xs leading-relaxed text-muted-foreground">
              Managed connections will appear here after provider authorization and credential persistence are implemented. The current catalog does not contain live or sample connection records.
            </p>
            <Badge variant="outline" className="mt-4 border-border text-[10px] text-muted-foreground">Connection management planned</Badge>
          </div>
        </TabsContent>
      </Tabs>

      {selectedPlatform ? (
        <ConnectionSheet
          platform={selectedPlatform}
          open
          onOpenChange={(open) => !open && setSelectedPlatform(null)}
        />
      ) : null}

      <section className="space-y-3 border-t border-border/70 pt-6">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-foreground">Connection management roadmap</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">The following capabilities are planned and are not currently available as active controls.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <RoadmapItem
            title="Workspace-scoped access"
            description="Choose which workspaces and team members can use each provider account."
          />
          <RoadmapItem
            title="Connection health"
            description="Test authorization, monitor provider status, and detect expired credentials."
          />
          <RoadmapItem
            title="Audit and rotation"
            description="Review connection activity and rotate credentials with a traceable history."
          />
        </div>
      </section>
    </div>
  );
}
