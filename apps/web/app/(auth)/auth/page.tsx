'use client';

import { motion } from 'motion/react';
import { AuthForm } from '@/components/auth/AuthForm';
import { AuthShowcase } from '@/components/auth/AuthShowcase';

export default function Auth() {
  return (
    <main className="relative isolate min-h-svh overflow-hidden bg-[#080b11] text-white">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute inset-0 opacity-[0.22] [background-image:radial-gradient(rgba(255,255,255,.24)_0.65px,transparent_0.65px)] [background-size:22px_22px]" />
        <motion.div
          className="absolute -left-48 top-[-18rem] h-[42rem] w-[42rem] rounded-full bg-sky-500/[0.09] blur-[110px]"
          animate={{ x: [0, 80, 0], y: [0, 55, 0], scale: [1, 1.08, 1] }}
          transition={{ duration: 24, repeat: Infinity, ease: 'easeInOut' }}
        />
        <motion.div
          className="absolute -bottom-72 right-[18%] h-[40rem] w-[40rem] rounded-full bg-violet-500/[0.07] blur-[120px]"
          animate={{ x: [0, -65, 0], y: [0, -45, 0], scale: [1, 1.12, 1] }}
          transition={{ duration: 30, repeat: Infinity, ease: 'easeInOut' }}
        />
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      </div>

      <div className="relative mx-auto grid min-h-svh w-full max-w-[1800px] grid-cols-1 lg:grid-cols-[minmax(390px,0.82fr)_minmax(0,1.18fr)]">
        <section className="relative z-10 flex min-h-[680px] items-center justify-center px-5 py-12 sm:px-10 lg:min-h-svh lg:px-12 xl:px-20">
          <div className="w-full max-w-[430px]">
            <AuthForm />
          </div>
        </section>

        <aside className="relative z-10 min-h-[560px] px-3 pb-3 sm:px-5 sm:pb-5 lg:min-h-svh lg:py-3 lg:pr-3 lg:pl-0">
          <AuthShowcase />
        </aside>
      </div>
    </main>
  );
}
