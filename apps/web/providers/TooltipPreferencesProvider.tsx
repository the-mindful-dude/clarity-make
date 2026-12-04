'use client';

import * as React from 'react';

export type TooltipPreference = 'off' | 'standard' | 'verbose';

interface TooltipPreferencesContextValue {
  preference: TooltipPreference;
  setPreference: (preference: TooltipPreference) => void;
}

const TooltipPreferencesContext = React.createContext<TooltipPreferencesContextValue | null>(null);
const STORAGE_KEY = 'clarity-make:tooltip-preference';

export function TooltipPreferencesProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = React.useState<TooltipPreference>('standard');

  React.useEffect(() => {
    let cancelled = false;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored === 'off' || stored === 'standard' || stored === 'verbose') {
        void Promise.resolve().then(() => {
          if (!cancelled) setPreferenceState(stored);
        });
      }
    } catch {
      // Storage may be unavailable in private browsing or restricted environments.
    }
    return () => { cancelled = true; };
  }, []);

  const setPreference = React.useCallback((next: TooltipPreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The preference remains active for this session when storage is unavailable.
    }
  }, []);

  const value = React.useMemo(() => ({ preference, setPreference }), [preference, setPreference]);
  return (
    <TooltipPreferencesContext.Provider value={value}>
      {children}
    </TooltipPreferencesContext.Provider>
  );
}

export function useTooltipPreferences() {
  const context = React.useContext(TooltipPreferencesContext);
  return context ?? {
    preference: 'standard' as const,
    setPreference: (_preference: TooltipPreference) => undefined,
  };
}
