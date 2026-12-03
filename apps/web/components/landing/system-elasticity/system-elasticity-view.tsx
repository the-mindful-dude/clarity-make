'use client'

import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { GitCommit, Cpu, CheckCircle2, Zap, RefreshCw } from 'lucide-react'

// Initial state for dynamic logs
const INITIAL_LOGS = [
    { id: 1, event: 'Scaled Replica Count', status: 'success', time: '12:04:02' },
    { id: 2, event: 'Reconciled State', status: 'success', time: '12:03:45' },
    { id: 3, event: 'Optimization Policy', status: 'pending', time: '12:03:10' },
]

export function SystemElasticityView() {
    const [load, setLoad] = useState(45)
    const [logs, setLogs] = useState(INITIAL_LOGS)
    const [isReconciling, setIsReconciling] = useState(false)

    // Simulate passive demo values
    useEffect(() => {
        if (isReconciling) return // Pause the demo while a manual reconciliation is running

        const interval = setInterval(() => {
            setLoad(prev => Math.min(Math.max(prev + (Math.random() * 8 - 4), 20), 85))
        }, 2500)
        return () => clearInterval(interval)
    }, [isReconciling])

    // Run the local reconciliation simulation
    const handleForceReconcile = () => {
        if (isReconciling) return

        setIsReconciling(true)
        setLoad(95) // Raise the simulated load

        setTimeout(() => {
            setLoad(45) // Restore the simulated baseline
            setIsReconciling(false)

            const newLog = {
                id: Date.now(),
                event: 'Manual Override Sync',
                status: 'success',
                time: new Date().toLocaleTimeString('en-US', { hour12: false }),
            }
            // Keep only the latest 3 logs to prevent overflow
            setLogs(prev => [newLog, ...prev].slice(0, 3))
        }, 1500)
    }

    return (
        // Locked height to viewport, pt-24 clears the floating navbar
        <div className="w-full h-screen pt-20 pb-6 px-4 md:px-6 flex flex-col items-center justify-center max-w-5xl mx-auto overflow-hidden">

            {/* Centered Header */}
            <header className="text-center mb-6 md:mb-10 shrink-0">
                <h1 className="text-2xl md:text-4xl font-bold text-silver-gradient mb-2 tracking-tight">Runtime Elasticity Demo</h1>
                <p className="text-muted-foreground text-xs md:text-sm max-w-2xl mx-auto">
                    Interactive client-side simulation of adaptive thresholds and state reconciliation. Load values and event entries are synthetic and do not represent live infrastructure telemetry.
                </p>
            </header>

            {/* Main Dashboard - Stacks tightly on mobile, spreads on desktop  */}
            <div className="flex w-full flex-col md:flex-row gap-4 md:gap-6 min-h-0 items-center justify-center">

                {/* Left: Simulated state alignment */}
                <motion.div
                    whileHover={{ scale: 1.02 }}
                    className="w-full md:w-1/3 flex flex-col rounded-2xl border border-border bg-card/80 p-4 md:p-6 backdrop-blur-md cursor-default"
                >
                    <h2 className="text-xs font-semibold text-muted-foreground mb-4 uppercase tracking-wider">Simulated state alignment</h2>
                    <div className="space-y-3 md:space-y-4">
                        <StateIndicator label="Configuration" status="Synchronized" active={!isReconciling} />
                        <StateIndicator label="Orchestration" status={isReconciling ? "Syncing..." : "Converged"} active={!isReconciling} />
                        <StateIndicator label="Persistence" status="Consistency OK" active={true} />
                    </div>
                </motion.div>

                {/* Center: Adaptive Heuristics & Controls */}
                <motion.div
                    whileHover={{ scale: 1.02 }}
                    className="w-full md:w-1/3 flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-4 md:p-8 backdrop-blur-md shadow-xl cursor-default relative overflow-hidden"
                >
                    <h2 className="text-xs font-semibold text-muted-foreground mb-4 uppercase tracking-wider hidden md:block">Adaptive thresholds (demo)</h2>

                    {/* Gauge - Hidden on very small screens to save vertical space */}
                    <div className="relative mb-4 hidden h-32 w-32 items-center justify-center rounded-full sm:flex md:mb-6 md:h-40 md:w-40" role="meter" aria-label="Simulated runtime load" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(load)}>
                        <svg className="absolute inset-0 w-full h-full -rotate-90 drop-shadow-lg">
                            <circle cx="50%" cy="50%" r="42%" fill="none" stroke="currentColor" strokeWidth="6" className="text-muted-foreground/10" />
                            <motion.circle
                                cx="50%" cy="50%" r="42%" fill="none" stroke={isReconciling ? "var(--signal)" : "var(--foreground)"} strokeWidth="6"
                                strokeDasharray="264" // Approximate circumference for 42% radius
                                animate={{
                                    strokeDashoffset: 264 - (264 * load) / 100,
                                    stroke: isReconciling ? "var(--signal)" : load > 80 ? "var(--destructive)" : "var(--foreground)"
                                }}
                                transition={{ type: "spring", stiffness: 60, damping: 15 }}
                                strokeLinecap="round"
                            />
                        </svg>
                        <div className="absolute text-center flex flex-col items-center">
                            <motion.span className="text-2xl md:text-3xl font-bold text-foreground tabular-nums">
                                {Math.round(load)}%
                            </motion.span>
                            <p className="mt-1 text-xs font-mono uppercase tracking-widest text-muted-foreground">Simulated load</p>
                        </div>
                    </div>

                    {/* Interactive Button */}
                    <motion.button
                        whileHover={{ scale: 1.05 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={handleForceReconcile}
                        disabled={isReconciling}
                        type="button"
                        aria-busy={isReconciling}
                        aria-label="Run simulated reconciliation"
                        className={`flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold uppercase tracking-wide transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                            isReconciling
                                ? 'bg-primary/10 border-primary/30 text-primary'
                                : 'bg-primary text-primary-foreground border-border hover:bg-accent'
                        }`}
                    >
                        {isReconciling ? (
                            <><RefreshCw size={14} className="animate-spin" /> Reconciling...</>
                        ) : (
                            <><Zap size={14} /> Run reconciliation demo</>
                        )}
                    </motion.button>
                </motion.div>

                {/* Right: Reconciliation Log */}
                <motion.div
                    whileHover={{ scale: 1.02 }}
                    className="w-full md:w-1/3 flex flex-col rounded-2xl border border-border bg-card/80 p-4 md:p-6 cursor-default"
                >
                    <h2 className="text-xs font-semibold text-muted-foreground mb-4 uppercase tracking-wider">Demo event log</h2>
                    <div className="flex flex-col gap-2">
                        <AnimatePresence mode="popLayout">
                            {logs.map((log) => (
                                <motion.div
                                    key={log.id}
                                    layout
                                    initial={{ opacity: 0, y: -20, scale: 0.95 }}
                                    animate={{ opacity: 1, y: 0, scale: 1 }}
                                    exit={{ opacity: 0, scale: 0.9 }}
                                    transition={{ type: 'spring', stiffness: 200, damping: 20 }}
                                    className="flex items-center justify-between p-2.5 rounded-lg bg-muted/30 border border-border"
                                >
                                    <div className="flex items-center gap-2.5 truncate pr-2">
                                        <GitCommit size={14} className="text-muted-foreground shrink-0" />
                                        <span className="text-xs text-foreground truncate">{log.event}</span>
                                    </div>
                                    <div className={`px-1.5 py-0.5 rounded text-xs font-bold tracking-wider shrink-0 ${
                                        log.status === 'success' ? 'bg-success/10 text-success' : 'bg-warning/10 text-warning'
                                    }`}>
                                        {log.time}
                                    </div>
                                </motion.div>
                            ))}
                        </AnimatePresence>
                    </div>
                </motion.div>

            </div>
        </div>
    )
}

function StateIndicator({ label, status, active }: { label: string, status: string, active: boolean }) {
    return (
        <div className="flex items-center justify-between group">
            <span className="text-xs md:text-sm text-muted-foreground group-hover:text-foreground transition-colors">{label}</span>
            <div className="flex items-center gap-2">
                <span className="text-xs md:text-xs font-mono text-foreground/70">{status}</span>
                {active ? (
                    <CheckCircle2 size={14} className="text-foreground" />
                ) : (
                    <RefreshCw size={14} className="text-primary animate-spin" />
                )}
            </div>
        </div>
    )
}