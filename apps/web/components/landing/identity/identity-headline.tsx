'use client'

import Link from 'next/link'
import { ArrowRight } from 'lucide-react'

interface Headline {
    title: string
    description: string
}

interface HeroContentProps {
    headlines: Headline[]
    activeIndex: number
}

export function IdentityHeadline({ headlines, activeIndex }: HeroContentProps) {

    return (
        // Added items-center for mobile, lg:items-start for desktop
        <div className="flex flex-col items-center lg:items-start w-full max-w-2xl z-10">

            {/* System Status Badge */}
            <div className="mb-8 flex w-fit items-center gap-2 rounded-full border border-border bg-card/30 px-3 py-1.5 text-xs font-mono uppercase tracking-widest text-muted-foreground backdrop-blur-sm">
                Workflow orchestration
            </div>

            {/* Crossfading Headline & Subheadline Wrapper */}
            {/* Increased mobile height slightly to account for text wrapping while centered */}
            <div className="relative h-[240px] sm:h-[200px] md:h-[240px] w-full">
                {headlines.map((item, index) => {
                    const isActive = index === activeIndex;

                    return (
                        <div
                            key={index}
                            // Added flex-col, items-center, and text-center for mobile layout
                            className={`absolute top-0 left-0 w-full flex flex-col items-center lg:items-start text-center lg:text-left transition-all duration-1000 ease-[cubic-bezier(0.16,1,0.3,1)]
                ${isActive
                                ? 'opacity-100 translate-y-0 blur-none pointer-events-auto'
                                : 'opacity-0 translate-y-4 blur-sm pointer-events-none'
                            }
              `}
                        >
                            <h1
                                className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-bold tracking-tight pb-6 leading-[1.1]"
                                style={{
                                    backgroundImage: 'linear-gradient(135deg, var(--muted-foreground) 0%, var(--foreground) 40%, var(--muted) 60%, var(--muted-foreground) 100%)',
                                    backgroundClip: 'text',
                                    WebkitBackgroundClip: 'text',
                                    WebkitTextFillColor: 'transparent',
                                    filter: 'drop-shadow(0px 2px 10px color-mix(in oklch, var(--foreground) 15%, transparent))'
                                }}
                            >
                                {item.title}
                            </h1>

                            <p className="max-w-lg text-base leading-relaxed text-muted-foreground md:text-lg">
                                {item.description}
                            </p>
                        </div>
                    )
                })}
            </div>

            {/* Call to Action Buttons */}
            {/* Added justify-center for mobile, lg:justify-start for desktop, and flex-wrap in case of narrow screens */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 mt-4">
                <Link
                    href="/auth"
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-foreground px-6 py-2.5 text-sm font-semibold text-background transition-colors hover:bg-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                    Get started
                    <ArrowRight size={16} strokeWidth={2.5} aria-hidden="true" />
                </Link>

                <span className="inline-flex min-h-11 items-center px-2 text-sm text-muted-foreground">
                    Documentation coming soon
                </span>
            </div>

        </div>
    )
}