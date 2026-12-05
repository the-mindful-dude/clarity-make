'use client'

import React, { useState, useEffect } from 'react'
import { motion, AnimatePresence, type Variants, type Transition } from 'motion/react'
import { Cloud, BrainCircuit, Database, MessageSquare, ShieldCheck, Activity } from 'lucide-react'

const INTEGRATIONS = [
    {
        id: 'cloud',
        title: 'Cloud Providers',
        icon: Cloud,
        description: 'Provides a unified abstraction layer for AWS, GCP, and Azure. It translates high-level infrastructure intent into native CloudFormation or Terraform primitives, managing lifecycle and regional state automatically.',
        metrics: ['Auto-scaling Policies', 'IAM Role Federation', 'Cross-Region Failover']
    },
    {
        id: 'ai',
        title: 'AI Systems',
        icon: BrainCircuit,
        description: 'Integrates LLMs and vector search as native execution nodes. Handles context window management, token budget estimation, and RAG-based retrieval pipelines with minimal latency overhead.',
        metrics: ['Inference Optimization', 'Vector Indexing', 'Context Window Tuning']
    },
    {
        id: 'data',
        title: 'Databases',
        icon: Database,
        description: 'Manages stateful persistence with integrated read/write splitting and transaction logging. Supports ACID-compliant operations across heterogeneous data sources for reliable system state.',
        metrics: ['SQL/NoSQL Clustering', 'Consistent Replication', 'Batch Operation Logic']
    },
    {
        id: 'messaging',
        title: 'Messaging',
        icon: MessageSquare,
        description: 'Enables decoupled asynchronous communication using event-driven architectures. Handles message durability, exponential backoff retries, and automated dead-letter queue routing for complex event flows.',
        metrics: ['Pub/Sub Topology', 'Eventual Consistency', 'Backpressure Handling']
    }
]

// Define transitions explicitly to fix TS1117 and Type mismatches
const cardTransition: Transition = { type: 'spring', stiffness: 80, damping: 20 }
const exitTransition: Transition = { duration: 0.3 }

const cardVariants: Variants = {
    hidden: (direction: number) => ({ opacity: 0, x: direction * 50 }),
    visible: {
        opacity: 1,
        x: 0,
        transition: cardTransition
    },
    exit: (direction: number) => ({
        opacity: 0,
        x: direction * -50,
        transition: exitTransition
    })
}

const listVariants: Variants = {
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { staggerChildren: 0.15, delayChildren: 0.2 } }
}

const itemVariants: Variants = {
    hidden: { y: 20, opacity: 0 },
    visible: { y: 0, opacity: 1, transition: { type: 'spring', stiffness: 100 } }
}

export function InfrastructureView() {
    const [activeTab, setActiveTab] = useState(INTEGRATIONS[0])

    useEffect(() => {
        const interval = setInterval(() => {
            setActiveTab((prev) => {
                const idx = INTEGRATIONS.findIndex((i) => i.id === prev.id)
                return INTEGRATIONS[(idx + 1) % INTEGRATIONS.length]
            })
        }, 4500)
        return () => clearInterval(interval)
    }, [])

    return (
        <div className="mx-auto flex min-h-[100svh] w-full max-w-6xl flex-col items-center justify-center overflow-x-clip px-4 py-24 sm:px-6 md:py-28">

            {/* Header */}
            <div className="text-center mb-10">
                <h1 className="text-4xl md:text-5xl font-bold text-silver-gradient mb-3">
                    Integration Architecture
                </h1>
                <p className="mx-auto max-w-lg text-sm text-muted-foreground md:text-base">
                    The Runtime Kernel treats infrastructure as composable, deterministic execution nodes.
                </p>
            </div>

            <div className="flex-1 flex flex-col md:flex-row items-center justify-center gap-8 md:gap-12 w-full">

                {/* Left: Capability Card */}
                <AnimatePresence mode="wait" custom={-1}>
                    <motion.div
                        key={`left-${activeTab.id}`}
                        custom={-1}
                        variants={cardVariants}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="flex w-full flex-col justify-between rounded-3xl border border-border bg-card/85 p-6 backdrop-blur-md md:h-auto md:min-h-[19rem] md:w-96 md:p-8"
                    >
                        <div>
                            <div className="flex items-center gap-4 mb-6">
                                <div className="rounded-xl border border-border bg-accent/60 p-3">
                                    <activeTab.icon className="text-signal" size={28} />
                                </div>
                                <h2 className="text-2xl font-bold text-foreground">{activeTab.title}</h2>
                            </div>
                            <p className="text-sm leading-relaxed text-muted-foreground">
                                {activeTab.description}
                            </p>
                        </div>
                    </motion.div>
                </AnimatePresence>

                {/* Center: Simplified Flow Diagram */}
                <div className="hidden md:flex relative w-45 h-45 items-center justify-center shrink-0">
                    <div className="absolute inset-0 animate-spin-slow rounded-full border border-border" />
                    <div className="flex h-20 w-20 items-center justify-center rounded-full border border-border bg-card shadow-2xl">
                        <Activity className="animate-pulse text-signal" size={24} />
                    </div>
                    {/* Decorative nodes */}
                    <motion.div
                        animate={{ rotate: 360 }}
                        transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                        className="absolute inset-0"
                    >
                        <div className="absolute top-0 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-signal/60" />
                        <div className="absolute bottom-0 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-signal/60" />
                    </motion.div>
                </div>

                {/* Right: Metrics Card */}
                <AnimatePresence mode="wait" custom={1}>
                    <motion.div
                        key={`right-${activeTab.id}`}
                        custom={1}
                        variants={cardVariants}
                        initial="hidden"
                        animate="visible"
                        exit="exit"
                        className="flex w-full flex-col rounded-3xl border border-border bg-card/70 p-6 backdrop-blur-md md:h-auto md:min-h-[19rem] md:w-96 md:p-8"
                    >
                        <h3 className="mb-6 text-xs font-bold uppercase tracking-widest text-muted-foreground">Runtime Properties</h3>
                        <motion.div
                            variants={listVariants}
                            initial="hidden"
                            animate="visible"
                            className="flex flex-col gap-3"
                        >
                            {activeTab.metrics.map(m => (
                                <motion.div
                                    key={m}
                                    variants={itemVariants}
                                    className="flex items-center gap-3 rounded-xl border border-border bg-muted/70 px-4 py-3"
                                >
                                    <ShieldCheck size={16} className="text-emerald-500/50" />
                                    <span className="font-mono text-sm text-foreground">{m}</span>
                                </motion.div>
                            ))}
                        </motion.div>
                    </motion.div>
                </AnimatePresence>

            </div>
        </div>
    )
}