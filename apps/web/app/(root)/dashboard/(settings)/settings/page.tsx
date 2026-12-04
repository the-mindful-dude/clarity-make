'use client';

import { Settings2 } from 'lucide-react';
import { TooltipPreferencesSettings } from '@/components/settings/TooltipPreferencesSettings';

export default function SettingsPage() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-8 md:px-8">
      <header className="flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-card">
          <Settings2 className="size-5 text-muted-foreground" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-sm text-muted-foreground">Configure how Clarity Make behaves across your workspace.</p>
        </div>
      </header>
      <TooltipPreferencesSettings />
    </main>
  );
}
