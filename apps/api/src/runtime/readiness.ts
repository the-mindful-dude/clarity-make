export interface ReadinessProbe {
  isReady(): boolean;
  markDraining(): void;
}

/** Process-local readiness state. Once draining starts, readiness never reopens. */
export function createReadinessProbe(): ReadinessProbe {
  let ready = true;
  return {
    isReady: () => ready,
    markDraining: () => { ready = false; }
  };
}
