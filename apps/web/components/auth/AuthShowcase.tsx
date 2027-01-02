'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  ArrowDown,
  ArrowRight,
  Bot,
  Check,
  CircleDot,
  GitBranch,
  GitCommitHorizontal,
  Layers3,
  Network,
  ShieldCheck,
  Sparkles,
  Workflow,
} from 'lucide-react';

const slides = [
  {
    eyebrow: '01 / COMPOSE WITH CLARITY',
    title: 'Turn complex systems into clear compositions.',
    description:
      'Shape a project from typed capabilities, connected inputs, and visible decisions. Keep the executable Assembly portable and understandable.',
    proof: 'Visual Assembly authoring',
  },
  {
    eyebrow: '02 / BUILD WITH INTELLIGENCE',
    title: 'Move from intent to an inspectable plan.',
    description:
      'Give your engineering agent project context. Review proposed changes, validate the result, and keep consequential actions under your control.',
    proof: 'AI-assisted engineering',
  },
  {
    eyebrow: '03 / WORK AS ONE',
    title: 'Bring people, projects, and access together.',
    description:
      'Organize work across teams and workspaces, with clear ownership and permissions that follow every operation.',
    proof: 'Organization collaboration',
  },
  {
    eyebrow: '04 / OPERATE WITH CONFIDENCE',
    title: 'See what changed. Know what is running.',
    description:
      'Connect source, manage deployments, and inspect execution history and events from one considered control plane.',
    proof: 'Source and operations visibility',
  },
];

function AssemblyScene() {
  const nodes = [
    { x: 26, y: 40, label: 'Trigger', icon: CircleDot, tone: 'text-sky-300' },
    { x: 50, y: 40, label: 'Transform', icon: Layers3, tone: 'text-violet-300' },
    { x: 74, y: 40, label: 'Decision', icon: Network, tone: 'text-emerald-300' },
  ];
  return (
    <div className="relative h-full min-h-[270px] overflow-hidden rounded-[26px] border border-white/10 bg-[#0c111a]/90 p-5 sm:p-7">
      <motion.div className="absolute inset-0 opacity-30 [background-image:linear-gradient(rgba(255,255,255,.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.06)_1px,transparent_1px)] [background-size:32px_32px]" animate={{ backgroundPosition: ["0px 0px", "32px 32px"] }} transition={{ duration: 8, repeat: Infinity, ease: "linear" }} />
      <div className="relative flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-medium tracking-wide text-white/65"><Workflow size={15} /> ASSEMBLY / CUSTOMER INTAKE</div>
        <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-2.5 py-1 text-[10px] text-emerald-200">VALID</span>
      </div>
      <div className="relative mt-10 h-[170px]">
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path d="M26 40 H74" fill="none" stroke="rgba(148,163,184,.5)" strokeWidth="0.7" strokeDasharray="2 2" />
          <path d="M74 40 C82 40 82 72 74 72 H50" fill="none" stroke="rgba(148,163,184,.38)" strokeWidth="0.7" strokeDasharray="2 2" />
          <motion.circle r="1.7" fill="#a5f3fc" animate={{ cx: [26, 50, 74], cy: [40, 40, 40] }} transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }} />
        </svg>
        {nodes.map(({ x, y, label, icon: Icon, tone }) => (
          <motion.div key={label} className="absolute z-10 w-[104px] -translate-x-1/2 -translate-y-1/2 sm:w-[126px]" style={{ left: `${x}%`, top: `${y}%` }} animate={{ y: [0, -4, 0] }} transition={{ duration: 3, repeat: Infinity, delay: x / 40 }}>
            <div className="rounded-2xl border border-white/12 bg-[#151d2a]/95 p-3 text-center shadow-none">
              <Icon className={`mx-auto mb-2 h-5 w-5 ${tone}`} />
              <div className="text-[11px] font-medium text-white/90">{label}</div>
              <div className="mt-1 text-[9px] text-white/40">Capability</div>
            </div>
          </motion.div>
        ))}
        <div className="absolute bottom-0 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/10 bg-white/[0.045] px-3 py-1.5 text-[10px] text-white/55">
          <GitBranch size={12} /> typed bindings <ArrowRight size={11} /> portable Assembly
        </div>
      </div>
      <div className="relative mt-3 flex items-center justify-between border-t border-white/8 pt-3 text-[10px] text-white/40">
        <span>3 capabilities connected</span><span>Schema checks passed</span>
      </div>
    </div>
  );
}

function AgentScene() {
  return (
    <div className="relative flex h-full min-h-[270px] flex-col overflow-hidden rounded-[26px] border border-white/10 bg-[#10111a]/95 p-5 sm:p-7">
      <div className="flex items-center justify-between text-xs text-white/60"><span className="flex items-center gap-2"><Bot size={15} /> EVE / ENGINEERING AGENT</span><span className="flex items-center gap-1.5 text-violet-200"><motion.span className="h-1.5 w-1.5 rounded-full bg-violet-300" animate={{ opacity: [0.45, 1, 0.45], scale: [0.85, 1.2, 0.85] }} transition={{ duration: 1.8, repeat: Infinity }} /> REVIEW REQUIRED</span></div>
      <div className="mt-7 flex gap-3">
        <motion.div animate={{ scale: [1, 1.07, 1], boxShadow: ["0 0 0 0 rgba(196,181,253,0)", "0 0 0 9px rgba(196,181,253,0.05)", "0 0 0 0 rgba(196,181,253,0)"] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-300/20 bg-violet-300/10 text-violet-200"><Sparkles size={17} /></motion.div>
        <div className="rounded-2xl rounded-tl-sm border border-white/10 bg-white/[0.045] px-4 py-3 text-xs leading-relaxed text-white/75">Add validation before a customer record is persisted.</div>
      </div>
      <div className="relative ml-12 mt-4 space-y-2 overflow-hidden rounded-2xl border border-white/10 bg-[#090d15]/75 p-4">
        <motion.div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-px origin-left bg-gradient-to-r from-transparent via-violet-200/80 to-transparent" animate={{ x: ["-100%", "100%"] }} transition={{ duration: 2.8, repeat: Infinity, ease: "linear" }} />
        <div className="mb-3 flex items-center justify-between text-[10px] text-white/45"><span>PROPOSED PLAN</span><span>3 steps</span></div>
        {['Inspect Assembly inputs', 'Add typed validation capability', 'Run checks and present diff'].map((item, index) => (
          <motion.div key={item} initial={{ opacity: 0, x: 8 }} animate={{ opacity: [0.58, 1, 0.58], x: [0, 3, 0] }} transition={{ delay: index * 0.22, duration: 2.6, repeat: Infinity, ease: "easeInOut" }} className="flex items-center gap-3 text-[11px] text-white/75">
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-violet-300/25 text-[9px] text-violet-200">{index + 1}</span>{item}
          </motion.div>
        ))}
      </div>
      <div className="mt-auto flex items-center justify-between pt-5 text-[10px] text-white/40"><span className="flex items-center gap-2"><ShieldCheck size={13} /> Permission-aware actions</span><span className="text-violet-200/80">Awaiting approval</span></div>
    </div>
  );
}

function CollaborationScene() {
  return (
    <div className="relative h-full min-h-[270px] overflow-hidden rounded-[26px] border border-white/10 bg-[#0d1518]/95 p-5 sm:p-7">
      <div className="flex items-center justify-between text-xs text-white/60"><span className="flex items-center gap-2"><Network size={15} /> ORGANIZATION / NORTHSTAR</span><span>WORKSPACE</span></div>
      <div className="relative mt-8 flex items-center justify-center">
        <div className="absolute h-44 w-44 rounded-full border border-emerald-200/10" />
        <div className="absolute h-32 w-32 rounded-full border border-emerald-200/15" />
        <motion.div className="absolute h-44 w-44 rounded-full border border-dashed border-emerald-200/20" animate={{ rotate: 360 }} transition={{ duration: 28, repeat: Infinity, ease: 'linear' }} />
        <div className="z-10 flex h-20 w-20 flex-col items-center justify-center rounded-[24px] border border-emerald-200/20 bg-emerald-200/10 text-emerald-100"><Layers3 size={20} /><span className="mt-1 text-[9px]">PROJECTS</span></div>
        {[
          { label: 'Owner', pos: 'left-0 top-8', tone: 'bg-amber-200/15 text-amber-100' },
          { label: 'Admin', pos: 'right-0 top-8', tone: 'bg-sky-200/15 text-sky-100' },
          { label: 'Editor', pos: 'left-1/2 bottom-0 -translate-x-1/2', tone: 'bg-violet-200/15 text-violet-100' },
        ].map((person) => (
          <motion.div key={person.label} className={`absolute ${person.pos} flex items-center gap-2 rounded-full border border-white/10 bg-[#182326] px-3 py-2 text-[10px] text-white/75`} animate={{ y: [0, -3, 0] }} transition={{ duration: 3.5, repeat: Infinity }}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[9px] ${person.tone}`}>{person.label[0]}</span>{person.label}
          </motion.div>
        ))}
      </div>
      <div className="mt-7 grid grid-cols-3 gap-2 border-t border-white/8 pt-4 text-center">
        {['Organization', 'Workspace', 'Project'].map((item, index) => <div key={item}><div className="text-[10px] text-white/75">{item}</div><div className="mt-1 text-[9px] text-white/35">{['Ownership', 'Membership', 'Inherited access'][index]}</div></div>)}
      </div>
    </div>
  );
}

function OperationsScene() {
  const events = [
    { title: 'Source revision verified', meta: 'github / main', icon: GitCommitHorizontal },
    { title: 'Deployment became ready', meta: 'production / v1.8', icon: Check },
    { title: 'Execution event recorded', meta: 'assembly / completed', icon: Activity },
  ];
  return (
    <div className="relative h-full min-h-[270px] overflow-hidden rounded-[26px] border border-white/10 bg-[#11131a]/95 p-5 sm:p-7">
      <div className="flex items-center justify-between text-xs text-white/60"><span className="flex items-center gap-2"><Activity size={15} /> OPERATIONS / PROJECT 042</span><span className="inline-flex items-center gap-2 rounded-full bg-emerald-300/10 px-2.5 py-1 text-[10px] text-emerald-200"><motion.span className="h-1.5 w-1.5 rounded-full bg-emerald-300" animate={{ opacity: [0.35, 1, 0.35], scale: [0.8, 1.25, 0.8] }} transition={{ duration: 1.6, repeat: Infinity }} />HEALTHY</span></div>
      <div className="mt-7 grid grid-cols-2 gap-3">
        <motion.div animate={{ borderColor: ["rgba(255,255,255,.10)", "rgba(110,231,183,.28)", "rgba(255,255,255,.10)"] }} transition={{ duration: 3.2, repeat: Infinity }} className="rounded-2xl border border-white/10 bg-white/[0.035] p-4"><div className="text-[10px] text-white/40">DEPLOYMENT</div><div className="mt-2 text-lg font-medium text-white/90">v1.8.0</div><div className="mt-1 flex items-center gap-2 text-[10px] text-emerald-200/80"><motion.span className="h-1 w-7 origin-left rounded-full bg-emerald-200/70" animate={{ scaleX: [0.35, 1, 0.35] }} transition={{ duration: 2.2, repeat: Infinity }} />Ready to serve</div></motion.div>
        <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4"><div className="text-[10px] text-white/40">SOURCE</div><div className="mt-2 flex items-center gap-2 text-lg font-medium text-white/90"><GitBranch size={15} /> main</div><div className="mt-1 text-[10px] text-white/45">Revision tracked</div></div>
      </div>
      <div className="mt-5 space-y-3">
        <div className="text-[10px] tracking-wide text-white/40">RECENT ACTIVITY</div>
        {events.map(({ title, meta, icon: Icon }, index) => (
          <motion.div key={title} initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.16 }} className="flex items-center gap-3 border-b border-white/[0.06] pb-2.5 last:border-0">
            <motion.div animate={{ y: [0, -2, 0], opacity: [0.65, 1, 0.65] }} transition={{ duration: 2.4, delay: index * 0.3, repeat: Infinity }} className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-200/10 text-emerald-200"><Icon size={13} /></motion.div><div className="min-w-0 flex-1"><div className="text-[11px] text-white/75">{title}</div><div className="mt-0.5 text-[9px] text-white/35">{meta}</div></div><motion.span animate={{ opacity: [0.25, 0.8, 0.25], y: [0, 3, 0] }} transition={{ duration: 2, delay: index * 0.25, repeat: Infinity }}><ArrowDown size={12} className="text-white/40" /></motion.span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

const scenes = [AssemblyScene, AgentScene, CollaborationScene, OperationsScene];

export function AuthShowcase() {
  const [activeIndex, setActiveIndex] = useState(0);
  const reduceMotion = useReducedMotion();
  const ActiveScene = scenes[activeIndex];

  useEffect(() => {
    if (reduceMotion) return;
    const timer = window.setInterval(() => setActiveIndex((current) => (current + 1) % slides.length), 2000);
    return () => window.clearInterval(timer);
  }, [reduceMotion]);

  return (
    <section aria-label="Clarity Make product highlights" className="relative flex min-h-[420px] w-full flex-col justify-between overflow-hidden rounded-[30px] border border-white/10 bg-[#080d14]/85 p-5 backdrop-blur-2xl sm:min-h-[520px] sm:p-8 lg:min-h-0 lg:h-full lg:p-9 xl:p-12">
      <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-sky-400/[0.08] blur-[90px]" />
      <div className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-violet-400/[0.08] blur-[100px]" />
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.2em] text-white/45"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> THE CLARITY WORKSPACE</div>
        <div className="text-[10px] tabular-nums text-white/35">01 — 04</div>
      </div>
      <div className="relative z-10 my-7 flex flex-1 flex-col justify-center">
        <div className="mb-5 min-h-[290px] sm:min-h-[340px]">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={activeIndex} initial={reduceMotion ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={reduceMotion ? undefined : { opacity: 0, y: -10 }} transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }} className="flex h-full flex-col">
              <div className="mb-4 text-[10px] font-semibold tracking-[0.2em] text-sky-200/75">{slides[activeIndex].eyebrow}</div>
              <h2 className="max-w-[560px] text-3xl font-medium leading-[1.12] tracking-[-0.045em] text-white sm:text-4xl xl:text-[46px]">{slides[activeIndex].title}</h2>
              <p className="mt-4 max-w-[490px] text-sm leading-6 text-white/50 sm:text-[15px]">{slides[activeIndex].description}</p>
              <div className="mt-7 flex-1">
                <AnimatePresence mode="wait">
                  <motion.div key={activeIndex} initial={reduceMotion ? false : { opacity: 0, scale: 0.985 }} animate={{ opacity: 1, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, scale: 0.985 }} transition={{ duration: 0.3 }}>
                    <ActiveScene />
                  </motion.div>
                </AnimatePresence>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <div className="relative z-10 flex items-center justify-between gap-4 border-t border-white/10 pt-4">
        <div className="flex min-w-0 items-center gap-2 text-[11px] text-white/55"><Check size={13} className="shrink-0 text-emerald-200" /><span className="truncate">{slides[activeIndex].proof}</span></div>
        <div className="flex shrink-0 items-center gap-1.5" aria-label="Choose product highlight">
          {slides.map((slide, index) => (
            <button key={slide.eyebrow} type="button" aria-label={`Show highlight ${index + 1}: ${slide.proof}`} aria-pressed={activeIndex === index} onClick={() => setActiveIndex(index)} className={`h-1.5 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-200 ${activeIndex === index ? 'w-7 bg-sky-200' : 'w-1.5 bg-white/25 hover:bg-white/50'}`} />
          ))}
        </div>
      </div>
    </section>
  );
}
