'use client';

import { Info } from 'lucide-react';
import { useTooltipPreferences, type TooltipPreference } from '@/providers/TooltipPreferencesProvider';
import { Label } from '@/components/ui/label';

const options: Array<{ value: TooltipPreference; label: string; description: string }> = [
  { value: 'off', label: 'Off', description: 'Hide tooltips throughout the application.' },
  { value: 'standard', label: 'Standard', description: 'Show concise labels when hovering controls and menu items.' },
  { value: 'verbose', label: 'Verbose', description: 'Show labels and extended explanations where available.' },
];

export function TooltipPreferencesSettings() {
  const { preference, setPreference } = useTooltipPreferences();

  return (
    <section className="rounded-xl border border-border bg-card p-5">
      <div className="mb-4 flex items-start gap-3">
        <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted">
          <Info className="size-4 text-muted-foreground" />
        </div>
        <div>
          <h2 className="text-sm font-semibold">Tooltips</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Control how much guidance appears when hovering buttons, icons, and menu options.
          </p>
        </div>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="sr-only">Tooltip display preference</legend>
        {options.map((option) => (
          <label key={option.value}
            className="flex cursor-pointer gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-accent/40 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input type="radio" name="tooltip-preference" value={option.value}
              checked={preference === option.value}
              onChange={() => setPreference(option.value)}
              className="mt-0.5 accent-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{option.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </section>
  );
}
