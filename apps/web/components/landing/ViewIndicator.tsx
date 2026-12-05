'use client';

import { motion } from 'motion/react';

const SECTIONS = [
  { id: 'identity', label: 'Identity' },
  { id: 'coordination', label: 'Coordination' },
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'system-elasticity', label: 'System Elasticity' },
];

interface ViewIndicatorProps {
  activeSection: string;
  onSectionChange: (sectionId: string) => void;
}

export function ViewIndicator({ activeSection, onSectionChange }: ViewIndicatorProps) {
  const activeIndex = Math.max(0, SECTIONS.findIndex((section) => section.id === activeSection));
  const fillHeight = (activeIndex / (SECTIONS.length - 1)) * 100;

  return (
    <>
      <div className="fixed right-7 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-center md:flex lg:right-10">
        <div className="relative flex flex-col items-center" style={{ height: (SECTIONS.length - 1) * 40 }}>
          <div className="absolute top-0 h-full w-px rounded-full bg-border/70" />
          <motion.div
            className="absolute top-0 w-px origin-top bg-foreground/70"
            initial={{ height: 0 }}
            animate={{ height: `${fillHeight}%` }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          />
          <div className="relative flex h-full flex-col justify-between">
            {SECTIONS.map((section, index) => {
              const active = activeIndex === index;
              return (
                <div key={section.id} className="relative flex items-center justify-center">
                  <motion.button
                    type="button"
                    onClick={() => onSectionChange(section.id)}
                    aria-label={`Go to ${section.label} section`}
                    aria-pressed={active}
                    className="relative z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <motion.span
                      initial={false}
                      animate={{
                        backgroundColor: active ? 'var(--foreground)' : 'var(--muted-foreground)',
                        borderColor: active ? 'var(--foreground)' : 'var(--border)',
                        scale: active ? 1.22 : 1,
                      }}
                      whileHover={{ scale: 1.34, borderColor: 'var(--foreground)' }}
                      className="rounded-full border"
                      style={{ width: 8, height: 8 }}
                    />
                    {active && (
                      <motion.span
                        layoutId="landing-indicator-glow"
                        className="pointer-events-none absolute size-4 rounded-full bg-foreground/20 blur-md"
                        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                      />
                    )}
                  </motion.button>
                  <motion.span
                    animate={{ opacity: active ? 0.85 : 0, x: active ? -22 : -18 }}
                    className="pointer-events-none absolute left-0 whitespace-nowrap text-[10px] font-mono text-muted-foreground"
                    aria-hidden="true"
                  >
                    0{index + 1}
                  </motion.span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-3 z-40 flex items-center justify-center gap-2 md:hidden">
        <div className="flex items-center gap-1 rounded-full border border-border/80 bg-background/75 px-2 py-1 shadow-lg backdrop-blur-xl">
          {SECTIONS.map((section, index) => {
            const active = activeIndex === index;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => onSectionChange(section.id)}
                aria-label={`Go to ${section.label} section`}
                aria-pressed={active}
                className="flex size-8 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <motion.span
                  animate={{
                    width: active ? 16 : 6,
                    backgroundColor: active ? 'var(--foreground)' : 'var(--muted-foreground)',
                    opacity: active ? 1 : 0.55,
                  }}
                  transition={{ type: 'spring', stiffness: 300, damping: 26 }}
                  className="h-1.5 rounded-full"
                />
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
