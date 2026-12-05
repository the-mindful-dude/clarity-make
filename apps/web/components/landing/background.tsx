'use client';

import { useEffect } from 'react';
import Image from 'next/image';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from 'motion/react';
import neuronBackground from '@/assets/neuron-background.png';

export function RuntimeBackground() {
  const pointerX = useMotionValue(50);
  const pointerY = useMotionValue(50);
  const springX = useSpring(pointerX, { stiffness: 50, damping: 20 });
  const springY = useSpring(pointerY, { stiffness: 50, damping: 20 });

  const { scrollYProgress } = useScroll();
  const targetScale = useTransform(
    scrollYProgress,
    [0, 0.33, 0.66, 1],
    [1, 1.2, 1, 1.25],
  );
  const springScale = useSpring(targetScale, { stiffness: 40, damping: 20 });
  const cursorMask = useMotionTemplate`radial-gradient(circle 300px at ${springX}% ${springY}%, black 0%, transparent 100%)`;

  useEffect(() => {
    const handleMouseMove = (event: MouseEvent) => {
      pointerX.set((event.clientX / window.innerWidth) * 100);
      pointerY.set((event.clientY / window.innerHeight) * 100);
    };

    const supportsHover = window.matchMedia('(pointer: fine)').matches;
    if (!supportsHover) return;

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [pointerX, pointerY]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-background"
    >
      <motion.div
        style={{ scale: springScale }}
        className="absolute inset-0 opacity-[0.12] grayscale transition-opacity duration-1000"
      >
        <Image
          src={neuronBackground}
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
      </motion.div>

      <motion.div
        style={{
          scale: springScale,
          WebkitMaskImage: cursorMask,
          maskImage: cursorMask,
        }}
        className="absolute inset-0 opacity-[0.22] grayscale-0 transition-opacity duration-300"
      >
        <Image
          src={neuronBackground}
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover"
        />
      </motion.div>

      <div className="pointer-events-none absolute inset-0 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] opacity-[0.05]" />
    </div>
  );
}
