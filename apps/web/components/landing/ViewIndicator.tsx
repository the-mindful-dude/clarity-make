'use client';

import { motion } from 'motion/react';
import { useSceneRuntimeContext } from '@/hooks/landing/useSceneRuntime';

const SCENES = ['Identity', 'Coordination', 'Infrastructure', 'System Elasticity'];
const DOT_SIZE = 8;
const DOT_SPACING = 40;

interface ViewIndicatorProps {
    onSceneChange: (index: number) => void;
}

export function ViewIndicator({ onSceneChange }: ViewIndicatorProps) {
    const { runtime } = useSceneRuntimeContext();
    const sceneIndex = runtime.current.index;
    const fillHeight = (sceneIndex / (SCENES.length - 1)) * 100;

    return (
        <div className="fixed right-12 top-1/2 z-50 hidden -translate-y-1/2 flex-col items-center md:flex">
            <div className="relative flex flex-col items-center" style={{ height: (SCENES.length - 1) * DOT_SPACING }}>
                <div className="absolute top-0 w-px rounded-full bg-border" style={{ height: '100%' }} />
                <motion.div
                    className="absolute top-0 w-px origin-top bg-foreground/70"
                    initial={{ height: 0 }}
                    animate={{ height: `${fillHeight}%` }}
                    transition={{ type: 'spring', stiffness: 260, damping: 20 }}
                />

                <div className="relative flex h-full flex-col justify-between">
                    {SCENES.map((scene, index) => {
                        const isActive = sceneIndex === index;
                        return (
                            <div key={scene} className="relative flex items-center justify-center">
                                <motion.button
                                    type="button"
                                    onClick={() => onSceneChange(index)}
                                    aria-label={`Go to ${scene} scene`}
                                    aria-pressed={isActive}
                                    className="relative z-10 flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                                >
                                    <motion.span
                                        initial={false}
                                        animate={{
                                            backgroundColor: isActive ? 'var(--foreground)' : 'var(--muted-foreground)',
                                            borderColor: isActive ? 'var(--foreground)' : 'var(--border)',
                                            scale: isActive ? 1.2 : 1,
                                        }}
                                        whileHover={{
                                            borderColor: 'var(--foreground)',
                                            scale: 1.3,
                                        }}
                                        className="rounded-full border backdrop-blur-lg"
                                        style={{ width: DOT_SIZE, height: DOT_SIZE }}
                                    />
                                    {isActive && (
                                        <motion.span
                                            layoutId="indicator-glow"
                                            className="pointer-events-none absolute size-3 rounded-full bg-foreground/20 blur-md"
                                            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                                        />
                                    )}
                                </motion.button>

                                <motion.span
                                    animate={{
                                        opacity: isActive ? 0.7 : 0,
                                        x: isActive ? -24 : -20,
                                    }}
                                    className="pointer-events-none absolute left-0 text-xs font-mono text-muted-foreground"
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
    );
}
