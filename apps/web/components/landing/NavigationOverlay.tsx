'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import { useSceneRuntimeContext } from '@/hooks/landing/useSceneRuntime';
import { ModeToggle } from '@/components/ModeToggle';

interface NavigationOverlayProps {
    onSceneChange: (index: number) => void;
}

const NAV_ITEMS = [
    { label: 'Identity', index: 0 },
    { label: 'Coordination', index: 1 },
    { label: 'Infrastructure', index: 2 },
    { label: 'System Elasticity', index: 3 },
];

export function NavigationOverlay({ onSceneChange }: NavigationOverlayProps) {
    const { runtime } = useSceneRuntimeContext();
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

    const handleNavClick = (index: number) => {
        onSceneChange(index);
        setIsMobileMenuOpen(false);
    };

    return (
        <nav
            aria-label="Primary navigation"
            className="fixed left-0 right-0 top-0 z-50 px-4 py-4 md:px-8 md:py-6"
            onKeyDown={(event) => {
                if (event.key === 'Escape') setIsMobileMenuOpen(false);
            }}
        >
            <div className="mx-auto flex max-w-7xl items-center justify-between">
                <button
                    type="button"
                    onClick={() => handleNavClick(0)}
                    aria-label="Clarity Make home scene"
                    className="min-h-11 shrink-0 rounded-md text-lg font-bold tracking-tight text-foreground transition-colors hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:text-xl"
                >
                    CLARITY MAKE
                </button>

                <div className="hidden items-center gap-6 md:flex lg:gap-8">
                    {NAV_ITEMS.map((item) => {
                        const isActive = runtime.current.index === item.index;
                        return (
                            <button
                                key={item.index}
                                type="button"
                                onClick={() => handleNavClick(item.index)}
                                aria-pressed={isActive}
                                className={`min-h-11 rounded-md px-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                                    isActive
                                        ? 'font-semibold text-foreground'
                                        : 'text-muted-foreground hover:text-foreground'
                                }`}
                            >
                                {item.label}
                            </button>
                        );
                    })}
                </div>

                <div className="hidden items-center gap-3 md:flex">
                    <ModeToggle />
                    <Link
                        href="/auth"
                        className="inline-flex min-h-11 items-center rounded-lg bg-foreground px-6 py-2 text-sm font-semibold text-background transition-colors hover:bg-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                    >
                        Get started
                    </Link>
                </div>

                <button
                    type="button"
                    onClick={() => setIsMobileMenuOpen((open) => !open)}
                    aria-label={isMobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                    aria-expanded={isMobileMenuOpen}
                    aria-controls="landing-mobile-navigation"
                    className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background md:hidden"
                >
                    {isMobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
                </button>
            </div>

            {isMobileMenuOpen && (
                <div
                    id="landing-mobile-navigation"
                    className="absolute left-0 right-0 top-full mt-2 border-b border-border bg-background shadow-lg md:hidden"
                >
                    <div className="flex flex-col gap-2 p-4">
                        {NAV_ITEMS.map((item) => {
                            const isActive = runtime.current.index === item.index;
                            return (
                                <button
                                    key={item.index}
                                    type="button"
                                    onClick={() => handleNavClick(item.index)}
                                    aria-pressed={isActive}
                                    className={`min-h-11 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                                        isActive
                                            ? 'bg-accent font-semibold text-accent-foreground'
                                            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                                    }`}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                        <Link
                            href="/auth"
                            onClick={() => setIsMobileMenuOpen(false)}
                            className="mt-2 inline-flex min-h-11 items-center justify-center rounded-lg bg-foreground px-4 py-2 text-sm font-semibold text-background transition-colors hover:bg-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                            Get started
                        </Link>
                        <div className="flex justify-end pt-2">
                            <ModeToggle />
                        </div>
                    </div>
                </div>
            )}
        </nav>
    );
}
