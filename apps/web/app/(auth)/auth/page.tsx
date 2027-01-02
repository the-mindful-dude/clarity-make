'use client';

import { motion, useReducedMotion, useSpring } from 'motion/react';
import { useCallback, useEffect, useState } from 'react';
import { AuthForm } from '@/components/auth/AuthForm';
import { AuthShowcase } from '@/components/auth/AuthShowcase';

export default function Auth() {
  const [mounted, setMounted] = useState(false);
  const reduceMotionPreference = useReducedMotion();
  const reduceMotion = mounted && (reduceMotionPreference ?? false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const glowX = useSpring(-500, { stiffness: 45, damping: 22, mass: 0.8 });
  const glowY = useSpring(-500, { stiffness: 45, damping: 22, mass: 0.8 });
  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (reduceMotion || event.pointerType === 'touch') return;
    glowX.set(event.clientX - 190);
    glowY.set(event.clientY - 190);
  }, [glowX, glowY, reduceMotion]);

  return (
    <main onPointerMove={handlePointerMove} className="relative isolate min-h-svh overflow-hidden bg-background text-foreground">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 opacity-[0.35] [background-image:radial-gradient(var(--border)_0.6px,transparent_0.6px)] [background-size:24px_24px]" />
        <motion.div
          className="absolute -left-48 top-[-18rem] h-[42rem] w-[42rem] rounded-full bg-signal/10 blur-[110px]"
          animate={reduceMotion ? undefined : { x: [0, 65, 0], y: [0, 42, 0], scale: [1, 1.06, 1] }}
          transition={{ duration: 26, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -bottom-72 right-[18%] h-[40rem] w-[40rem] rounded-full bg-muted-foreground/10 blur-[120px]"
          animate={reduceMotion ? undefined : { x: [0, -50, 0], y: [0, -38, 0], scale: [1, 1.08, 1] }}
          transition={{ duration: 30, repeat: Infinity, ease: 'easeInOut' }}
        />
        {mounted && !reduceMotion && <motion.div style={{ x: glowX, y: glowY }} className="absolute left-0 top-0 h-[380px] w-[380px] rounded-full bg-signal/5 blur-[85px]" />}
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
      </div>

      <div className="relative mx-auto grid min-h-svh w-full max-w-[1800px] grid-cols-1 lg:grid-cols-[minmax(390px,0.82fr)_minmax(0,1.18fr)]">
        <section className="relative z-10 flex items-center justify-center px-5 py-14 sm:px-10 lg:min-h-svh lg:px-12 xl:px-20">
          <div className="w-full max-w-[430px]">
            <AuthForm />
          </div>
        </section>
        <aside className="relative z-10 min-h-[540px] px-3 pb-3 sm:px-5 sm:pb-5 lg:min-h-svh lg:py-3 lg:pr-3 lg:pl-0">
          <AuthShowcase />
        </aside>
      </div>
    </main>
  );
}
