'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Pause, Play } from 'lucide-react';
import { AssemblyScene, AgentScene, CollaborationScene, OperationsScene } from './AuthShowcaseScenes';

const highlights = [
  {
    title: 'Make complex work easier to understand.',
    description: 'Compose workflows from connected capabilities, clear inputs, and decisions you can inspect.',
    proof: 'Visual workflow composition',
    Scene: AssemblyScene,
  },
  {
    title: 'Move from an idea to a reviewed plan.',
    description: 'Work with an engineering assistant that understands project context and keeps proposed changes visible.',
    proof: 'AI-assisted engineering',
    Scene: AgentScene,
  },
  {
    title: 'Keep people and projects connected.',
    description: 'Bring organizations, workspaces, and project access together with clear ownership.',
    proof: 'Team collaboration',
    Scene: CollaborationScene,
  },
  {
    title: 'Stay close to what is running.',
    description: 'Connect source, follow deployments, and understand project activity from one workspace.',
    proof: 'Source and operations visibility',
    Scene: OperationsScene,
  },
];

export function AuthShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [mounted, setMounted] = useState(false);
  const reduceMotionPreference = useReducedMotion();
  const reduceMotion = mounted && (reduceMotionPreference ?? false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const active = highlights[activeIndex];
  const Scene = active.Scene;

  useEffect(() => {
    if (!mounted || reduceMotion || paused || focusPaused) return;
    const timer = window.setInterval(() => setActiveIndex((current) => (current + 1) % highlights.length), 6200);
    return () => window.clearInterval(timer);
  }, [focusPaused, mounted, paused, reduceMotion]);

  return (
    <section
      aria-label="Clarity Make product highlights"
      onFocusCapture={() => setFocusPaused(true)}
      onBlurCapture={() => setFocusPaused(false)}
      className="relative flex min-h-[500px] w-full flex-col justify-between overflow-hidden rounded-[28px] border border-border bg-card p-5 text-card-foreground shadow-xl sm:min-h-[610px] sm:p-8 lg:min-h-0 lg:h-full lg:p-9 xl:p-11"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-signal/10 blur-[90px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-muted-foreground/10 blur-[100px]" />
      <div className="relative z-10 flex items-center justify-between gap-4">
        <span className="text-[10px] font-semibold tracking-[0.18em] text-muted-foreground">A MORE CONNECTED WAY TO WORK</span>
        {(!mounted || !reduceMotion) && <button type="button" onClick={() => setPaused((value) => !value)} aria-label={paused ? 'Resume highlight rotation' : 'Pause highlight rotation'} className="inline-flex h-8 items-center gap-2 rounded-full border border-border bg-secondary px-3 text-[10px] text-secondary-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {paused ? <Play size={12} /> : <Pause size={12} />}
          {paused ? 'Resume' : 'Pause'}
        </button>}
      </div>
      <div className="relative z-10 my-7 flex flex-1 flex-col justify-center">
        <div className="mb-5 min-h-[310px] sm:min-h-[355px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={activeIndex} initial={reduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -8 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }} className="flex h-full flex-col">
              <h2 className="max-w-[560px] text-[clamp(1.8rem,3vw,2.9rem)] font-medium leading-[1.12] tracking-[-0.045em] text-foreground">{active.title}</h2>
              <p className="mt-4 max-w-[490px] text-[13px] leading-6 text-muted-foreground sm:text-sm">{active.description}</p>
              <div className="mt-7 flex-1">
                <AnimatePresence mode="wait">
                  <motion.div key={activeIndex} initial={reduceMotion ? false : { opacity: 0, scale: 0.99 }} animate={{ opacity: 1, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, scale: 0.99 }} transition={{ duration: 0.25 }}>
                    <Scene reduceMotion={reduceMotion} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
        <div className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground"><Check size={13} className="shrink-0 text-success" /><span>{active.proof}</span></div>
        <div className="flex shrink-0 items-center gap-2" aria-label="Choose product highlight">
          {highlights.map((item, index) => (
            <button key={item.proof} type="button" aria-label={`Show highlight: ${item.proof}`} aria-pressed={activeIndex === index} onClick={() => { setActiveIndex(index); setPaused(true); }} className={`h-2 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card ${activeIndex === index ? 'w-7 bg-primary' : 'w-2 bg-muted-foreground/30 hover:bg-muted-foreground/60'}`} />
          ))}
        </div>
      </div>
    </section>
  );
}
