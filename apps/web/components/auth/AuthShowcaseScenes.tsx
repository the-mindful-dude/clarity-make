'use client';

import { motion } from 'motion/react';
import {
  Activity, ArrowRight, Bot, Check, CircleDot, GitBranch, GitCommitHorizontal,
  Layers3, Network, ShieldCheck, Sparkles, Workflow,
} from 'lucide-react';

type SceneProps = { reduceMotion: boolean };

export function AssemblyScene({ reduceMotion }: SceneProps) {
  const nodes = [
    { label: 'Trigger', detail: 'Start an operation', icon: CircleDot, tone: 'text-signal' },
    { label: 'Transform', detail: 'Shape the data', icon: Layers3, tone: 'text-primary' },
    { label: 'Decision', detail: 'Choose a path', icon: Network, tone: 'text-success' },
  ];
  return (
    <div className="relative min-h-[270px] overflow-hidden rounded-[24px] border border-border bg-card p-5 sm:p-7">
      <div className="absolute inset-0 opacity-25 [background-image:linear-gradient(var(--border)_1px,transparent_1px),linear-gradient(90deg,var(--border)_1px,transparent_1px)] [background-size:34px_34px]" />
      <div className="relative flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-2"><Workflow size={15} /> CUSTOMER INTAKE</span>
        <span className="flex items-center gap-2 text-success"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Ready</span>
      </div>
      <div className="relative mt-9 grid grid-cols-1 items-center gap-3 sm:grid-cols-3 sm:gap-4">
        {nodes.map(({ label, detail, icon: Icon, tone }, index) => (
          <div key={label} className="relative">
            {index > 0 && <div className="absolute -left-4 top-1/2 hidden h-px w-4 bg-white/20 sm:block" />}
            <motion.div
              animate={reduceMotion ? undefined : { y: [0, -3, 0] }}
              transition={{ duration: 3.2, repeat: Infinity, delay: index * 0.3, ease: 'easeInOut' }}
              className="relative flex items-center gap-3 rounded-2xl border border-border bg-muted/70 p-3.5 sm:min-h-[112px] sm:flex-col sm:justify-center sm:text-center"
            >
              <Icon className={`h-5 w-5 shrink-0 ${tone}`} />
              <div><div className="text-[12px] font-medium text-foreground">{label}</div><div className="mt-1 text-[10px] text-muted-foreground">{detail}</div></div>
            </motion.div>
          </div>
        ))}
      </div>
      <div className="relative mt-6 flex items-center justify-center gap-2 border-t border-border pt-4 text-[10px] text-white/50">
        <GitBranch size={12} /> Connected capabilities <ArrowRight size={11} /> Portable Assembly
      </div>
    </div>
  );
}

export function AgentScene({ reduceMotion }: SceneProps) {
  const steps = ['Review the Assembly inputs', 'Add the requested validation', 'Run checks and present the changes'];
  return (
    <div className="flex min-h-[270px] flex-col overflow-hidden rounded-[24px] border border-border bg-card p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-2"><Bot size={15} /> EVE · ENGINEERING ASSISTANT</span>
        <span className="text-primary">Review before applying</span>
      </div>
      <div className="mt-7 flex items-start gap-3">
        <motion.div animate={reduceMotion ? undefined : { scale: [1, 1.06, 1] }} transition={{ duration: 2.8, repeat: Infinity }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary"><Sparkles size={17} /></motion.div>
        <div className="rounded-2xl rounded-tl-sm border border-border bg-muted/50 px-4 py-3 text-[12px] leading-5 text-foreground/80">Add validation before a customer record is saved.</div>
      </div>
      <div className="ml-12 mt-4 rounded-2xl border border-border bg-muted/70 p-4">
        <div className="mb-3 text-[10px] text-muted-foreground">PROPOSED CHANGES</div>
        <div className="space-y-3">
          {steps.map((step, index) => <div key={step} className="flex items-center gap-3 text-[11px] text-foreground/80"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-primary/25 text-[9px] text-primary">{index + 1}</span>{step}</div>)}
        </div>
      </div>
      <div className="mt-auto flex items-center gap-2 pt-5 text-[10px] text-muted-foreground"><ShieldCheck size={13} className="text-primary" /> Changes remain under your control</div>
    </div>
  );
}

export function CollaborationScene({ reduceMotion }: SceneProps) {
  const roles = [
    { name: 'Owner', tone: 'bg-muted text-muted-foreground' },
    { name: 'Admin', tone: 'bg-muted text-muted-foreground' },
    { name: 'Editor', tone: 'bg-muted text-muted-foreground' },
  ];
  return (
    <div className="min-h-[270px] overflow-hidden rounded-[24px] border border-border bg-card p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-2"><Network size={15} /> ORGANIZATION</span><span>Shared workspace</span></div>
      <div className="relative mt-7 flex min-h-[142px] items-center justify-center">
        <div className="absolute h-36 w-36 rounded-full border border-success/15" />
        <motion.div className="absolute h-36 w-36 rounded-full border border-dashed border-success/20" animate={reduceMotion ? undefined : { rotate: 360 }} transition={{ duration: 32, repeat: Infinity, ease: 'linear' }} />
        <div className="z-10 flex h-[76px] w-[76px] flex-col items-center justify-center rounded-[22px] border border-success/20 bg-success/10 text-success"><Layers3 size={20} /><span className="mt-1 text-[9px]">PROJECTS</span></div>
        {roles.map((role, index) => <motion.div key={role.name} className={`absolute flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-2 text-[10px] text-foreground/80 ${index === 0 ? 'left-0 top-2' : index === 1 ? 'right-0 top-2' : 'bottom-0 left-1/2 -translate-x-1/2'}`} animate={reduceMotion ? undefined : { y: [0, -2, 0] }} transition={{ duration: 3.5, repeat: Infinity, delay: index * 0.25 }}><span className={`flex h-6 w-6 items-center justify-center rounded-full text-[9px] ${role.tone}`}>{role.name[0]}</span>{role.name}</motion.div>)}
      </div>
      <div className="mt-6 grid grid-cols-3 gap-2 border-t border-border pt-4 text-center">
        {['Organization', 'Workspace', 'Project'].map((item, index) => <div key={item}><div className="text-[10px] text-foreground/80">{item}</div><div className="mt-1 text-[9px] text-muted-foreground">{['Ownership', 'Membership', 'Access'][index]}</div></div>)}
      </div>
    </div>
  );
}

export function OperationsScene({ reduceMotion }: SceneProps) {
  const events = [
    { title: 'Source revision verified', meta: 'GitHub · main', icon: GitCommitHorizontal },
    { title: 'Deployment is ready', meta: 'Production · latest release', icon: Check },
    { title: 'Execution recorded', meta: 'Assembly · completed', icon: Activity },
  ];
  return (
    <div className="min-h-[270px] overflow-hidden rounded-[24px] border border-border bg-card p-5 sm:p-7">
      <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-2"><Activity size={15} /> PROJECT ACTIVITY</span><span className="flex items-center gap-2 text-success"><span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> Operational</span></div>
      <div className="mt-7 grid grid-cols-2 gap-3">
        <motion.div animate={reduceMotion ? undefined : { opacity: [0.85, 1, 0.85] }} transition={{ duration: 4, repeat: Infinity }} className="rounded-2xl border border-border bg-muted/50 p-4"><div className="text-[10px] text-muted-foreground">DEPLOYMENT</div><div className="mt-2 text-lg font-medium text-foreground">Ready</div><div className="mt-1 text-[10px] text-success/75">Available to serve</div></motion.div>
        <div className="rounded-2xl border border-border bg-muted/50 p-4"><div className="text-[10px] text-muted-foreground">SOURCE</div><div className="mt-2 flex items-center gap-2 text-lg font-medium text-foreground"><GitBranch size={15} /> main</div><div className="mt-1 text-[10px] text-muted-foreground">Revision tracked</div></div>
      </div>
      <div className="mt-5 space-y-3">
        <div className="text-[10px] tracking-wide text-muted-foreground">RECENT ACTIVITY</div>
        {events.map(({ title, meta, icon: Icon }, index) => <div key={title} className="flex items-center gap-3 border-b border-border pb-2.5 last:border-0"><motion.div animate={reduceMotion ? undefined : { opacity: [0.65, 1, 0.65] }} transition={{ duration: 2.8, delay: index * 0.25, repeat: Infinity }} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success"><Icon size={13} /></motion.div><div className="min-w-0 flex-1"><div className="text-[11px] text-foreground/80">{title}</div><div className="mt-0.5 text-[9px] text-muted-foreground">{meta}</div></div></div>)}
      </div>
    </div>
  );
}
