'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useScroll, useSpring, useTransform } from 'motion/react';
import { ChevronDown, Menu, X, ArrowUpRight } from 'lucide-react';
import { ModeToggle } from '@/components/ModeToggle';

interface LandingNavigationItem {
  id: string;
  label: string;
  description: string;
}

interface NavigationGroup {
  label: string;
  description: string;
  items: LandingNavigationItem[];
}

const NAV_GROUPS: NavigationGroup[] = [
  {
    label: 'Platform',
    description: 'Explore the coordination and infrastructure layers.',
    items: [
      { id: 'coordination', label: 'Coordination', description: 'Deterministic orchestration across connected systems.' },
      { id: 'infrastructure', label: 'Infrastructure', description: 'Composable integrations and infrastructure services.' },
    ],
  },
  {
    label: 'Operations',
    description: 'See how workflows adapt and maintain runtime continuity.',
    items: [
      { id: 'system-elasticity', label: 'System Elasticity', description: 'Runtime state, reconciliation, and adaptive execution.' },
    ],
  },
];

const OVERVIEW_ITEM: LandingNavigationItem = {
  id: 'identity',
  label: 'Identity',
  description: 'The Clarity Make platform overview.',
};

interface NavigationOverlayProps {
  activeSection: string;
  onSectionChange: (sectionId: string) => void;
}

export function NavigationOverlay({
  activeSection,
  onSectionChange,
}: NavigationOverlayProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [expandedMobileGroup, setExpandedMobileGroup] = useState<string | null>('Platform');

  const { scrollY } = useScroll();
  const smoothedScroll = useSpring(scrollY, { stiffness: 180, damping: 30, mass: 0.35 });
  const navScale = useTransform(smoothedScroll, [0, 140], [1, 0.965]);
  const navY = useTransform(smoothedScroll, [0, 140], [0, -3]);
  const navBlur = useTransform(smoothedScroll, [0, 140], ['blur(12px)', 'blur(25px)']);

  const navigateTo = (sectionId: string) => {
    onSectionChange(sectionId);
    setIsMobileMenuOpen(false);
  };

  return (
    <nav
      aria-label="Primary navigation"
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] px-3 pt-3 sm:px-5 sm:pt-4"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setIsMobileMenuOpen(false);
          setExpandedMobileGroup(null);
        }
      }}
    >
      <motion.div
        style={{
          scale: navScale,
          y: navY,
          backdropFilter: navBlur,
          WebkitBackdropFilter: navBlur,
        }}
        className="pointer-events-auto mx-auto flex w-full max-w-7xl items-center justify-between gap-3 rounded-2xl border border-foreground/10 bg-background/65 px-3 py-2.5 shadow-[0_12px_42px_-26px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] sm:rounded-full sm:px-5 sm:py-3"
      >
        <button
          type="button"
          onClick={() => navigateTo('identity')}
          aria-label="Clarity Make home"
          className="min-h-10 shrink-0 rounded-lg px-1 text-sm font-bold tracking-tight text-foreground transition-colors hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-base"
        >
          CLARITY MAKE
        </button>

        <div className="hidden items-center gap-1 lg:flex">
          <button
            type="button"
            onClick={() => navigateTo(OVERVIEW_ITEM.id)}
            aria-current={activeSection === OVERVIEW_ITEM.id ? 'location' : undefined}
            className={navItemClass(activeSection === OVERVIEW_ITEM.id)}
          >
            {OVERVIEW_ITEM.label}
          </button>

          {NAV_GROUPS.map((group) => (
            <NavigationFlyout
              key={group.label}
              group={group}
              activeSection={activeSection}
              onNavigate={navigateTo}
            />
          ))}
        </div>

        <div className="hidden items-center gap-2 lg:flex">
          <ModeToggle />
          <Link
            href="/auth"
            className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-foreground px-4 text-xs font-semibold text-background transition-all hover:-translate-y-0.5 hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Get started
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setIsMobileMenuOpen((open) => !open)}
          aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={isMobileMenuOpen}
          aria-controls="landing-mobile-navigation"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-background/40 text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
        >
          {isMobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
        </button>
      </motion.div>

      <AnimatePresence initial={false}>
        {isMobileMenuOpen && (
          <motion.div
            id="landing-mobile-navigation"
            initial={{ opacity: 0, y: -8, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-auto mx-auto mt-2 w-full max-w-7xl overflow-hidden rounded-2xl border border-border/80 bg-background/90 shadow-2xl backdrop-blur-2xl lg:hidden"
          >
            <div className="space-y-2 p-3">
              <button
                type="button"
                onClick={() => navigateTo('identity')}
                aria-current={activeSection === 'identity' ? 'location' : undefined}
                className={mobileNavItemClass(activeSection === 'identity')}
              >
                Identity
              </button>

              {NAV_GROUPS.map((group) => {
                const expanded = expandedMobileGroup === group.label;
                return (
                  <div key={group.label} className="overflow-hidden rounded-xl border border-border/70 bg-card/40">
                    <button
                      type="button"
                      onClick={() => setExpandedMobileGroup(expanded ? null : group.label)}
                      aria-expanded={expanded}
                      className="flex min-h-10 w-full items-center justify-between px-3 text-left text-xs font-semibold text-foreground transition-colors hover:bg-accent/70"
                    >
                      <span>{group.label}</span>
                      <ChevronDown className={`size-4 text-muted-foreground transition-transform ${expanded ? 'rotate-180' : ''}`} />
                    </button>
                    <AnimatePresence initial={false}>
                      {expanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-1 border-t border-border/70 p-2">
                            {group.items.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => navigateTo(item.id)}
                                aria-current={activeSection === item.id ? 'location' : undefined}
                                className={mobileNavItemClass(activeSection === item.id)}
                              >
                                <span>{item.label}</span>
                                <span className="block text-[11px] font-normal text-muted-foreground">{item.description}</span>
                              </button>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}

              <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
                <ModeToggle />
                <Link
                  href="/auth"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-foreground px-4 text-xs font-semibold text-background"
                >
                  Get started
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </nav>
  );
}

function NavigationFlyout({
  group,
  activeSection,
  onNavigate,
}: {
  group: NavigationGroup;
  activeSection: string;
  onNavigate: (sectionId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const groupIsActive = group.items.some((item) => item.id === activeSection);

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        onFocus={() => setOpen(true)}
        className={`${navItemClass(groupIsActive)} inline-flex items-center gap-1.5`}
      >
        {group.label}
        <ChevronDown className={`size-3.5 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 7, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 5, scale: 0.985 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute left-1/2 top-full z-[120] mt-3 w-72 -translate-x-1/2 overflow-hidden rounded-2xl border border-border/80 bg-popover/95 p-2 text-popover-foreground shadow-2xl backdrop-blur-2xl"
          >
            <div className="px-3 pb-2 pt-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">{group.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{group.description}</p>
            </div>
            <div className="space-y-1">
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { onNavigate(item.id); setOpen(false); }}
                  aria-current={activeSection === item.id ? 'location' : undefined}
                  className="group flex w-full flex-col rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-xs font-semibold text-foreground">{item.label}</span>
                  <span className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground transition-colors group-hover:text-foreground/80">{item.description}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function navItemClass(active: boolean) {
  return `inline-flex min-h-9 items-center rounded-xl px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-accent/80 font-semibold text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`;
}

function mobileNavItemClass(active: boolean) {
  return `flex min-h-10 w-full flex-col items-start justify-center rounded-lg px-3 py-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-accent font-semibold text-foreground' : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'}`;
}
