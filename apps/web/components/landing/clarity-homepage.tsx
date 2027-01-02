'use client';

import Link from 'next/link';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Boxes,
  Check,
  Code2,
  GitBranch,
  Layers3,
  LockKeyhole,
  Network,
  Workflow,
} from 'lucide-react';
import { AppBrand } from '@/components/brand/AppBrand';

const ease = [0.16, 1, 0.3, 1] as const;

const capabilities = [
  {
    icon: Layers3,
    title: 'Compose visually',
    description:
      'Shape a clear Assembly from typed Capabilities. Understand the structure, connections, and data moving through your system.',
  },
  {
    icon: Bot,
    title: 'Build with assistance',
    description:
      'Work with an AI engineering agent that can understand project context, propose changes, and keep you in control of the result.',
  },
  {
    icon: GitBranch,
    title: 'Keep your work portable',
    description:
      'Connect project source to GitHub and keep the work reviewable, versioned, and independent of the Clarity interface.',
  },
  {
    icon: Network,
    title: 'Operate with context',
    description:
      'Manage deployments and follow execution activity from the same place you shape and maintain your software.',
  },
];

const principles = [
  {
    title: 'A visual workspace',
    description:
      'See how each Capability fits into the wider Assembly. Edit the composition without losing sight of the whole.',
    icon: Workflow,
  },
  {
    title: 'A shared place to work',
    description:
      'Bring projects, people, and decisions together with organization and workspace access controls.',
    icon: Boxes,
  },
  {
    title: 'A clear path to production',
    description:
      'Keep source, deployment context, and execution visibility connected as your software moves forward.',
    icon: Code2,
  },
];

export function ClarityHomepage() {
  const reduceMotion = useReducedMotion();

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-background text-foreground">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[900px] overflow-hidden">
        <div className="absolute left-1/2 top-[-26rem] h-[52rem] w-[72rem] -translate-x-1/2 rounded-full bg-foreground/[0.055] blur-[120px]" />
        <div className="absolute left-[8%] top-44 h-72 w-72 rounded-full bg-foreground/[0.035] blur-[100px]" />
        <div className="absolute right-[5%] top-[28rem] h-80 w-80 rounded-full bg-foreground/[0.03] blur-[110px]" />
      </div>

      <header className="sticky top-0 z-50 border-b border-border/70 bg-background/80 backdrop-blur-2xl">
        <nav aria-label="Main navigation" className="mx-auto flex h-[4.5rem] w-full max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12">
          <Link href="/" aria-label="Clarity Make home" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <AppBrand size="lg" showDescriptor={false} />
          </Link>

          <div className="hidden items-center gap-8 md:flex">
            <a href="#platform" className="text-sm text-muted-foreground transition-colors hover:text-foreground">Platform</a>
            <a href="#how-it-works" className="text-sm text-muted-foreground transition-colors hover:text-foreground">How it works</a>
            <a href="#principles" className="text-sm text-muted-foreground transition-colors hover:text-foreground">Why Clarity</a>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/auth" className="hidden min-h-10 items-center rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:inline-flex">
              Sign in
            </Link>
            <Link href="/auth" className="group inline-flex min-h-10 items-center gap-2 rounded-lg bg-foreground px-4 text-sm font-semibold text-background shadow-lg shadow-foreground/10 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
              Get started
              <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative mx-auto grid min-h-[calc(100svh-4.5rem)] w-full max-w-[1440px] items-center gap-14 px-5 py-20 sm:px-8 md:py-24 lg:grid-cols-[0.92fr_1.08fr] lg:gap-10 lg:px-12 lg:py-28">
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease }}
          className="relative z-10 mx-auto w-full max-w-[640px] lg:mx-0"
        >
          <p className="mb-7 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            <span className="h-px w-8 bg-foreground/50" />
            A visual studio for software systems
          </p>
          <h1 className="max-w-[13ch] text-[clamp(3.2rem,7vw,6.6rem)] font-semibold leading-[0.98] tracking-[-0.065em] text-foreground">
            Build with clarity. <span className="text-foreground/48">Move with confidence.</span>
          </h1>
          <p className="mt-8 max-w-[570px] text-base leading-8 text-muted-foreground sm:text-lg sm:leading-9">
            Clarity Make is where teams compose Neuron Capabilities into portable Assemblies, shape projects together, and stay close to the software they operate.
          </p>
          <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link href="/auth" className="group inline-flex min-h-12 items-center justify-center gap-3 rounded-xl bg-foreground px-6 text-sm font-semibold text-background shadow-xl shadow-foreground/10 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background">
              Start building
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
            </Link>
            <a href="#platform" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border/80 bg-card/40 px-6 text-sm font-medium text-foreground/85 backdrop-blur transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Explore the platform
              <ArrowDown className="size-4" aria-hidden="true" />
            </a>
          </div>
          <div className="mt-12 flex flex-wrap items-center gap-x-7 gap-y-3 border-t border-border/70 pt-6 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2"><Check className="size-3.5 text-foreground/70" /> Visual Assembly authoring</span>
            <span className="inline-flex items-center gap-2"><Check className="size-3.5 text-foreground/70" /> Team workspaces</span>
            <span className="inline-flex items-center gap-2"><Check className="size-3.5 text-foreground/70" /> Source control</span>
          </div>
        </motion.div>

        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 28, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 1, delay: reduceMotion ? 0 : 0.12, ease }}
          className="relative mx-auto w-full max-w-[760px]"
        >
          <AssemblyIllustration reduceMotion={Boolean(reduceMotion)} />
        </motion.div>
      </section>

      <section id="platform" className="scroll-mt-24 border-y border-border/70 bg-card/35">
        <div className="mx-auto grid w-full max-w-[1440px] gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[0.72fr_1.28fr] lg:gap-20 lg:px-12 lg:py-32">
          <div className="max-w-xl">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">The Clarity platform</p>
            <h2 className="text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl">
              Everything connected to the work.
            </h2>
            <p className="mt-6 text-base leading-8 text-muted-foreground">
              Move from a clear composition to a well-managed project without splitting the work across disconnected tools.
            </p>
          </div>
          <div className="grid gap-x-10 gap-y-12 sm:grid-cols-2">
            {capabilities.map((item, index) => {
              const Icon = item.icon;
              return (
                <motion.article
                  key={item.title}
                  initial={reduceMotion ? false : { opacity: 0, y: 18 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.25 }}
                  transition={{ duration: 0.65, delay: reduceMotion ? 0 : (index % 2) * 0.08, ease }}
                  className="group relative border-t border-border/80 pt-6"
                >
                  <div className="mb-5 flex size-11 items-center justify-center rounded-xl border border-border/80 bg-background/80 text-foreground shadow-lg shadow-foreground/[0.035] transition-all duration-300 group-hover:-translate-y-1 group-hover:shadow-xl">
                    <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-semibold tracking-tight">{item.title}</h3>
                  <p className="mt-3 max-w-md text-sm leading-7 text-muted-foreground">{item.description}</p>
                </motion.article>
              );
            })}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="scroll-mt-24 mx-auto w-full max-w-[1440px] px-5 py-24 sm:px-8 lg:px-12 lg:py-32">
        <div className="mx-auto max-w-3xl text-center">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">From composition to operation</p>
          <h2 className="text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl">
            A considered way to build and run software.
          </h2>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-8 text-muted-foreground">
            Clarity keeps the important parts of the product lifecycle in view, while Neuron provides the composition and execution foundation.
          </p>
        </div>
        <div className="mt-16 grid overflow-hidden rounded-[1.75rem] border border-border/80 bg-card/55 shadow-2xl shadow-foreground/[0.045] md:grid-cols-3">
          {principles.map((item, index) => {
            const Icon = item.icon;
            return (
              <motion.article
                key={item.title}
                initial={reduceMotion ? false : { opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.7, delay: reduceMotion ? 0 : index * 0.1, ease }}
                className="relative min-h-[250px] border-b border-border/80 p-7 last:border-b-0 sm:p-9 md:border-b-0 md:border-r md:last:border-r-0"
              >
                <div className="absolute inset-0 -z-10 bg-gradient-to-br from-foreground/[0.035] via-transparent to-transparent opacity-0 transition-opacity duration-500 hover:opacity-100" />
                <div className="flex size-12 items-center justify-center rounded-2xl border border-border bg-background text-foreground shadow-lg shadow-foreground/[0.04]">
                  <Icon className="size-5" strokeWidth={1.6} aria-hidden="true" />
                </div>
                <h3 className="mt-8 text-xl font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-3 text-sm leading-7 text-muted-foreground">{item.description}</p>
              </motion.article>
            );
          })}
        </div>
      </section>

      <section id="principles" className="scroll-mt-24 relative overflow-hidden border-y border-border/70 bg-card/35">
        <div aria-hidden="true" className="pointer-events-none absolute -right-36 top-1/2 size-[34rem] -translate-y-1/2 rounded-full border border-foreground/[0.06]">
          <div className="absolute inset-10 rounded-full border border-foreground/[0.06]" />
          <div className="absolute inset-24 rounded-full border border-foreground/[0.06]" />
        </div>
        <div className="relative mx-auto grid w-full max-w-[1440px] items-center gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[1fr_auto] lg:px-12 lg:py-32">
          <div className="max-w-3xl">
            <p className="mb-5 text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">Built on clear boundaries</p>
            <h2 className="text-4xl font-semibold leading-[1.08] tracking-[-0.045em] sm:text-5xl">
              Your software. Your source. Your control.
            </h2>
            <p className="mt-6 max-w-2xl text-base leading-8 text-muted-foreground">
              Clarity is the place to shape and manage your work—not a lock-in layer around it. Assemblies are designed to remain portable, and connected source stays reviewable in your own repository.
            </p>
            <div className="mt-8 flex flex-wrap gap-x-8 gap-y-4 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-2"><LockKeyhole className="size-4" /> Access governed by your team</span>
              <span className="inline-flex items-center gap-2"><GitBranch className="size-4" /> Source stays reviewable</span>
            </div>
          </div>
          <Link href="/auth" className="group inline-flex min-h-12 items-center justify-center gap-3 self-start rounded-xl bg-foreground px-6 text-sm font-semibold text-background shadow-xl shadow-foreground/10 transition-all duration-300 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:self-center">
            Get started with Clarity
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-5 py-9 text-sm text-muted-foreground sm:px-8 md:flex-row md:items-center md:justify-between lg:px-12">
        <Link href="/" aria-label="Clarity Make home" className="w-fit rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <AppBrand size="md" showDescriptor={false} />
        </Link>
        <p>Compose thoughtfully. Build with confidence.</p>
        <Link href="/auth" className="inline-flex min-h-10 items-center gap-2 self-start font-medium text-foreground/80 transition-colors hover:text-foreground md:self-auto">
          Open Clarity <ArrowUpRight className="size-4" aria-hidden="true" />
        </Link>
      </footer>
    </main>
  );
}

function AssemblyIllustration({ reduceMotion }: { reduceMotion: boolean }) {
  return (
    <div className="relative isolate aspect-[1.08/1] w-full min-h-[360px] sm:min-h-[470px]">
      <div aria-hidden="true" className="absolute inset-[8%] rounded-[2.5rem] bg-gradient-to-br from-foreground/[0.09] via-foreground/[0.025] to-transparent blur-2xl" />
      <div className="absolute inset-[3%] overflow-hidden rounded-[2rem] border border-border/80 bg-card/65 shadow-[0_35px_100px_-45px_oklch(0_0_0/0.55)] backdrop-blur-2xl">
        <div className="absolute inset-0 bg-[radial-gradient(var(--muted-foreground)_0.7px,transparent_0.7px)] [background-size:22px_22px] opacity-[0.13]" />
        <div className="absolute inset-x-0 top-0 h-20 border-b border-border/70 bg-background/35 backdrop-blur-xl" />
        <div className="absolute left-6 top-6 flex items-center gap-3 sm:left-8">
          <div className="flex size-9 items-center justify-center rounded-xl border border-border bg-background shadow-md">
            <Layers3 className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">Customer onboarding</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Assembly composition</p>
          </div>
        </div>
        <div className="absolute right-6 top-7 flex items-center gap-2 text-[11px] text-muted-foreground sm:right-8">
          <span className="size-1.5 rounded-full bg-success shadow-[0_0_12px_var(--success)]" />
          Ready to build
        </div>

        <svg viewBox="0 0 640 500" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <linearGradient id="assembly-flow" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.08" />
              <stop offset="50%" stopColor="currentColor" stopOpacity="0.55" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.12" />
            </linearGradient>
          </defs>
          <path d="M170 220 C230 220 230 180 290 180" stroke="url(#assembly-flow)" strokeWidth="2" fill="none" />
          <path d="M170 330 C230 330 230 350 290 350" stroke="url(#assembly-flow)" strokeWidth="2" fill="none" />
          <path d="M390 180 C445 180 445 250 490 250" stroke="url(#assembly-flow)" strokeWidth="2" fill="none" />
          <path d="M390 350 C445 350 445 250 490 250" stroke="url(#assembly-flow)" strokeWidth="2" fill="none" />
          {!reduceMotion && (
            <>
              <motion.circle r="4" fill="currentColor" animate={{ cx: [170, 290], cy: [220, 180], opacity: [0, 1, 0] }} transition={{ duration: 3.8, repeat: Infinity, ease: 'linear' }} />
              <motion.circle r="4" fill="currentColor" animate={{ cx: [170, 290], cy: [330, 350], opacity: [0, 1, 0] }} transition={{ duration: 4.2, repeat: Infinity, delay: 1.1, ease: 'linear' }} />
              <motion.circle r="4" fill="currentColor" animate={{ cx: [390, 490], cy: [180, 250], opacity: [0, 1, 0] }} transition={{ duration: 3.6, repeat: Infinity, delay: 0.7, ease: 'linear' }} />
            </>
          )}
        </svg>

        <div className="absolute left-[5%] top-[35%] flex w-[25%] flex-col gap-4 sm:left-[7%] sm:w-[23%]">
          <AssemblyNode title="Request" detail="Incoming event" icon={<Network className="size-4" />} delay={0} reduceMotion={reduceMotion} />
          <AssemblyNode title="Customer data" detail="Retrieve records" icon={<Boxes className="size-4" />} delay={0.8} reduceMotion={reduceMotion} />
        </div>

        <motion.div
          animate={reduceMotion ? undefined : { y: [0, -5, 0], boxShadow: ['0 18px 40px -24px oklch(0 0 0 / 0.5)', '0 24px 48px -22px oklch(0 0 0 / 0.65)', '0 18px 40px -24px oklch(0 0 0 / 0.5)'] }}
          transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute left-[45%] top-[43%] z-10 flex w-[29%] -translate-y-1/2 flex-col items-center rounded-2xl border border-foreground/20 bg-background/95 px-2 py-5 text-center shadow-2xl backdrop-blur-xl sm:px-4 sm:py-6"
        >
          <div className="flex size-10 items-center justify-center rounded-xl bg-foreground text-background shadow-lg sm:size-12">
            <Layers3 className="size-5" />
          </div>
          <p className="mt-3 text-xs font-semibold sm:text-sm">Assembly</p>
          <p className="mt-1 text-[9px] leading-relaxed text-muted-foreground sm:text-[11px]">Composed logic</p>
          <div className="mt-4 h-px w-full bg-border" />
          <p className="mt-3 text-[9px] text-muted-foreground sm:text-[10px]">Clarity Make</p>
        </motion.div>

        <div className="absolute right-[5%] top-[43%] z-10 flex w-[23%] -translate-y-1/2 flex-col items-center rounded-2xl border border-border bg-background/90 px-2 py-5 text-center shadow-xl backdrop-blur-xl sm:right-[7%] sm:px-4 sm:py-6">
          <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-card sm:size-12">
            <Network className="size-5" />
          </div>
          <p className="mt-3 text-xs font-semibold sm:text-sm">Neuron</p>
          <p className="mt-1 text-[9px] leading-relaxed text-muted-foreground sm:text-[11px]">Composition & execution</p>
        </div>

        <div className="absolute inset-x-6 bottom-6 flex items-center justify-between border-t border-border/70 pt-4 sm:inset-x-8">
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground sm:text-xs">
            <span className="size-1.5 rounded-full bg-success" />
            A portable composition
          </div>
          <span className="text-[10px] text-muted-foreground sm:text-xs">Designed to stay yours</span>
        </div>
      </div>
    </div>
  );
}

function AssemblyNode({
  title,
  detail,
  icon,
  delay,
  reduceMotion,
}: {
  title: string;
  detail: string;
  icon: React.ReactNode;
  delay: number;
  reduceMotion: boolean;
}) {
  return (
    <motion.div
      animate={reduceMotion ? undefined : { y: [0, -3, 0], borderColor: ['var(--border)', 'var(--muted-foreground)', 'var(--border)'] }}
      transition={{ duration: 4.5, delay, repeat: Infinity, ease: 'easeInOut' }}
      className="relative rounded-xl border border-border bg-background/90 p-2.5 shadow-lg backdrop-blur-xl sm:p-3.5"
    >
      <div className="flex items-center gap-2">
        <div className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-card sm:size-8">{icon}</div>
        <div className="min-w-0">
          <p className="truncate text-[10px] font-semibold sm:text-xs">{title}</p>
          <p className="mt-0.5 truncate text-[8px] text-muted-foreground sm:text-[10px]">{detail}</p>
        </div>
      </div>
    </motion.div>
  );
}
