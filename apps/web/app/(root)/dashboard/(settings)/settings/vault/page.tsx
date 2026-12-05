'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Database,
  KeyRound,
  LockKeyhole,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

import { useVault } from '@/hooks/useVault';
import type { Vault as Secret } from '@neuron/shared/client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

function CreateSecretDialog({
  onCreate,
}: {
  onCreate: (name: string, value: string) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const resetForm = () => {
    setName('');
    setValue('');
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (isSaving) return;
    setOpen(nextOpen);
    if (!nextOpen) resetForm();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving || !name.trim() || !value.trim()) return;

    setIsSaving(true);
    try {
      const saved = await onCreate(name, value);
      if (saved) {
        resetForm();
        setOpen(false);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button className="min-h-10 gap-2 px-4">
          <Plus className="size-4" />
          Add secret
        </Button>
      </DialogTrigger>
      <DialogContent className="border-border bg-popover sm:max-w-lg">
        <DialogHeader>
          <div className="mb-2 flex size-10 items-center justify-center rounded-xl border border-border bg-muted text-foreground">
            <KeyRound className="size-5" />
          </div>
          <DialogTitle className="text-base font-semibold">Add a vault secret</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            Add a credential for use by workflow integrations. The value is encrypted before storage and cannot be revealed again from this page.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          <div className="space-y-2">
            <label htmlFor="vault-secret-name" className="text-xs font-medium text-foreground">
              Secret name
            </label>
            <Input
              id="vault-secret-name"
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. OPENAI_API_KEY"
              maxLength={100}
              required
              className="h-10 border-input bg-background font-mono text-xs"
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Use a clear identifier. Avoid including the secret value in its name.
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="vault-secret-value" className="text-xs font-medium text-foreground">
              Secret value
            </label>
            <Input
              id="vault-secret-value"
              type="password"
              autoComplete="new-password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder="Paste your API key or credential"
              required
              className="h-10 border-input bg-background font-mono text-xs"
            />
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 p-3">
            <LockKeyhole className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              For security, plaintext values are write-only in the dashboard. Keep a secure source copy so you can rotate or replace the credential later.
            </p>
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={isSaving}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSaving || !name.trim() || !value.trim()}>
              {isSaving ? <RefreshCw className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {isSaving ? 'Saving…' : 'Save secret'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SecretRow({
  secret,
  onDelete,
}: {
  secret: Secret;
  onDelete: (secret: Secret) => void;
}) {
  return (
    <div className="group flex flex-col gap-4 rounded-xl border border-border bg-background/75 p-4 transition-colors hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-muted text-muted-foreground">
          <KeyRound className="size-4" />
        </div>
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-semibold text-foreground">{secret.name}</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] text-muted-foreground">
              ID · {secret.id.slice(0, 8)}
            </span>
            <span className="text-muted-foreground/50">·</span>
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <LockKeyhole className="size-3" />
              Value hidden
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 sm:justify-end">
        <Badge variant="outline" className="gap-1.5 border-border bg-muted/40 text-[10px] font-medium text-muted-foreground">
          <CheckCircle2 className="size-3 text-success" />
          Stored
        </Badge>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`Delete secret ${secret.name}`}
          title="Delete secret"
          onClick={() => onDelete(secret)}
          className="size-9 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    </div>
  );
}

function EmptyVault({ hasSearch }: { hasSearch: boolean }) {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl border border-border bg-muted text-muted-foreground">
        {hasSearch ? <Search className="size-6" /> : <KeyRound className="size-6" />}
      </div>
      <h2 className="text-sm font-semibold text-foreground">
        {hasSearch ? 'No matching secrets' : 'Your vault is empty'}
      </h2>
      <p className="mt-2 max-w-sm text-xs leading-relaxed text-muted-foreground">
        {hasSearch
          ? 'Try another name or clear the search to see all stored credentials.'
          : 'Add API keys and credentials here. They can be selected by supported workflow configuration fields when secret references are available.'}
      </p>
    </div>
  );
}

function PlannedCapability({
  icon: Icon,
  title,
  description,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-dashed border-border bg-card/50 p-4">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
        <Icon className="size-4" />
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

export default function VaultPage() {
  const { secrets, isLoading, addSecret, removeSecret, refreshSecrets } = useVault();
  const [searchQuery, setSearchQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Secret | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filteredSecrets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return secrets;
    return secrets.filter((secret) => secret.name.toLowerCase().includes(query));
  }, [secrets, searchQuery]);

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      const deleted = await removeSecret(deleteTarget.id);
      if (deleted) setDeleteTarget(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-7 bg-transparent text-foreground">
      <header className="flex flex-col justify-between gap-5 border-b border-border/70 pb-6 sm:flex-row sm:items-end">
        <div className="max-w-2xl space-y-2">
          <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <ShieldCheck className="size-3.5" />
            Security
            <span className="text-muted-foreground/50">/</span>
            Credentials
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">Secrets vault</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Store sensitive credentials centrally and keep plaintext values out of the dashboard after saving.
          </p>
        </div>
        <CreateSecretDialog onCreate={addSecret} />
      </header>

      <section aria-label="Vault overview" className="grid gap-3 sm:grid-cols-3">
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <Database className="size-4" /> Saved credentials
          </div>
          <p className="mt-3 text-2xl font-semibold tabular-nums text-foreground">{secrets.length}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Secrets associated with this account</p>
        </Card>
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <LockKeyhole className="size-4" /> Storage model
          </div>
          <p className="mt-3 text-lg font-semibold text-foreground">Write-only</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Plaintext is not returned to the browser</p>
        </Card>
        <Card className="border-border bg-card/70 p-4 shadow-none">
          <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
            <ShieldCheck className="size-4" /> Encryption
          </div>
          <p className="mt-3 text-lg font-semibold text-foreground">AES-256-GCM</p>
          <p className="mt-1 text-[11px] text-muted-foreground">Encrypted by the API before persistence</p>
        </Card>
      </section>

      <Card className="overflow-hidden border-border bg-card/75 shadow-none">
        <div className="flex flex-col gap-3 border-b border-border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">Stored credentials</h2>
            <p className="text-[11px] text-muted-foreground">Manage names and lifecycle. Secret values remain hidden after creation.</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search by secret name"
                aria-label="Search secrets by name"
                className="h-9 border-input bg-background pl-9 text-xs"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Refresh secrets"
              title="Refresh secrets"
              onClick={() => void refreshSecrets()}
              disabled={isLoading}
              className="size-9 shrink-0"
            >
              <RefreshCw className={`size-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {isLoading ? (
            <div role="status" aria-live="polite" className="flex min-h-56 items-center justify-center gap-3 text-xs text-muted-foreground">
              <RefreshCw className="size-4 animate-spin" />
              Loading vault entries…
            </div>
          ) : filteredSecrets.length === 0 ? (
            <EmptyVault hasSearch={Boolean(searchQuery.trim())} />
          ) : (
            <ScrollArea className="max-h-[min(560px,65dvh)]">
              <div className="space-y-2 pr-3">
                {filteredSecrets.map((secret) => (
                  <SecretRow key={secret.id} secret={secret} onDelete={setDeleteTarget} />
                ))}
              </div>
            </ScrollArea>
          )}
        </div>

        <footer className="flex flex-col gap-1 border-t border-border bg-muted/25 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="inline-flex items-center gap-2 text-[10px] font-medium text-muted-foreground">
            <LockKeyhole className="size-3" />
            Values are write-only in the dashboard
          </span>
          <span className="text-[10px] tabular-nums text-muted-foreground">
            {filteredSecrets.length} of {secrets.length} shown
          </span>
        </footer>
      </Card>

      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold text-foreground">Credential governance</h2>
          <p className="text-xs leading-relaxed text-muted-foreground">Additional controls are planned for larger teams and production workflows.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <PlannedCapability
            icon={RefreshCw}
            title="Rotation reminders"
            description="Track expiry dates and plan safe credential rotation before integrations are interrupted."
          />
          <PlannedCapability
            icon={Clock3}
            title="Access history"
            description="Review when credentials were last referenced and which workflow used them."
          />
          <PlannedCapability
            icon={AlertTriangle}
            title="Workspace policies"
            description="Scope secrets to selected workspaces and enforce access rules for collaborators."
          />
        </div>
      </section>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && !isDeleting && setDeleteTarget(null)}>
        <AlertDialogContent className="border-border bg-popover">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base">Delete this secret?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed">
              {deleteTarget
                ? `“${deleteTarget.name}” will be permanently removed. Workflows that depend on this credential may stop working.`
                : 'This secret will be permanently removed.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={isDeleting}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isDeleting ? 'Deleting…' : 'Delete secret'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
