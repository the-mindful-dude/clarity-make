'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion, type Variants } from 'motion/react';
import { IdentityView } from '@/components/landing/identity/identity-view';
import { CoordinationView } from '@/components/landing/coordination/coordination-view';
import { InfrastructureView } from '@/components/landing/infrastructure/infrastructure-view';
import { SystemElasticityView } from '@/components/landing/system-elasticity/system-elasticity-view';
import { NavigationOverlay } from '@/components/landing/NavigationOverlay';
import { RuntimeBackground } from '@/components/landing/background';
import { ViewIndicator } from '@/components/landing/ViewIndicator';

const LANDING_SECTIONS = [
  { id: 'identity', label: 'Identity' },
  { id: 'coordination', label: 'Coordination' },
  { id: 'infrastructure', label: 'Infrastructure' },
  { id: 'system-elasticity', label: 'System Elasticity' },
] as const;

const sectionMotion: Variants = {
  hidden: { opacity: 0, y: 34, scale: 0.99 },
  visible: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.75, ease: [0.16, 1, 0.3, 1] as const },
  },
};

export default function Page() {
  const [activeSection, setActiveSection] = useState<string>('identity');

  const scrollToSection = useCallback((sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (!target) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }, []);

  useEffect(() => {
    const elements = LANDING_SECTIONS
      .map(({ id }) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);

    if (!elements.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];

        if (visible) setActiveSection(visible.target.id);
      },
      {
        root: null,
        rootMargin: '-18% 0px -42% 0px',
        threshold: [0, 0.1, 0.25, 0.5, 0.75],
      },
    );

    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, []);

  return (
    <main className="relative isolate min-h-screen overflow-x-clip bg-background font-landing text-foreground">
      <RuntimeBackground />
      <NavigationOverlay
        activeSection={activeSection}
        onSectionChange={scrollToSection}
      />

      <div className="relative z-10">
        <motion.section
          id="identity"
          aria-label="Clarity Make overview"
          data-landing-section
          className="relative flex min-h-[100svh] scroll-mt-0 items-center justify-center"
          variants={sectionMotion}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.16 }}
        >
          <IdentityView />
        </motion.section>

        <motion.section
          id="coordination"
          aria-label="Workflow coordination"
          data-landing-section
          className="relative flex min-h-[100svh] scroll-mt-0 items-center justify-center"
          variants={sectionMotion}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.16 }}
        >
          <CoordinationView />
        </motion.section>

        <motion.section
          id="infrastructure"
          aria-label="Integration infrastructure"
          data-landing-section
          className="relative flex min-h-[100svh] scroll-mt-0 items-center justify-center"
          variants={sectionMotion}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.16 }}
        >
          <InfrastructureView />
        </motion.section>

        <motion.section
          id="system-elasticity"
          aria-label="System elasticity demonstration"
          data-landing-section
          className="relative flex min-h-[100svh] scroll-mt-0 items-center justify-center"
          variants={sectionMotion}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, amount: 0.16 }}
        >
          <SystemElasticityView />
        </motion.section>
      </div>

      <ViewIndicator
        activeSection={activeSection}
        onSectionChange={scrollToSection}
      />
    </main>
  );
}
