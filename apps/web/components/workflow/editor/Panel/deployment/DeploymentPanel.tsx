'use client';

import React, { useState } from "react";
import {
    Rocket,
    History,
    Settings2,
    EyeOff,
    Copy,
    AlertTriangle,
    Activity,
    Eye,
    X
} from "lucide-react";

// Shadcn UI Imports
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogOverlay,
    DialogPortal
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Accordion } from "@/components/ui/accordion";

// Your Custom Imports
import { useStore } from 'zustand';
import { graphStore } from '@/stores/workflow/graphStore';
import { sessionStore } from '@/stores/workflow/sessionStore';
import { deployWorkflow, deleteDeployment } from '@/stores/workflow/commands/workflowCommandApi';
import { AppButton } from "@/components/CustomButton";
import type { DeployedWorkflowV1 as DeployedWorkflow } from "@neuron/shared/client";
import { DeploymentHistoryItem } from "@/components/workflow/editor/Panel/deployment/DeploymentHistoryItem";
import { generateSecureKey } from "@neuron/shared";
import { cn } from "@/lib/utils";
import {Button} from "@/components/ui/button";
import { toast } from "sonner";

export function DeploymentPanel({
                                    isOpen,
                                    onOpenChange,
                                    workflowName = 'untitled',
                                }: {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    workflowName: string;
}) {
    const workflowId = useStore(graphStore, (state) => state.workflowId);
    const graph = useStore(graphStore, (state) => state.graph);
    const deployments = useStore(graphStore, (state) => state.deployment);
    const isDeploying = useStore(sessionStore, (state) => state.isDeploying);
    const [isPrivate, setIsPrivate] = useState(true);
    const [secretKey, setSecretKey] = useState<string | null>(null);
    const [showKey, setShowKey] = useState(false);

    const handleDeploy = async () => {
        const ok = await deployWorkflow(workflowId, { secretKey: secretKey ?? '', private: isPrivate });
        if (ok) toast.success('Workflow deployed.');
    };

    const handleDeleteDeployment = async (_deploymentId: string) => {
        const ok = await deleteDeployment(workflowId);
        if (ok) toast.success('Deployment terminated.');
    };

    const generateKey = () => {
        const key = generateSecureKey();
        setSecretKey(key);
        setShowKey(true);
    };

    const deploymentsArray = Object.values(deployments || {});

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogPortal>

                <DialogContent
                    className={cn(
                        "z-[9999]! p-0 gap-0 overflow-hidden border-2 border-border bg-background shadow-2xl",
                        "h-[85vh] w-full max-w-[850px] flex flex-col no-scrollbar",
                        "fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                    )}
                >
                    {/* Header Section - Matches your EditorPanel exactly */}
                    <header className="flex flex-col gap-1 border-b border-border/50 p-6">
                        <div className="flex items-center justify-between">
                            <div className="flex items-center gap-4">
                                <div className="rounded-2xl border border-border bg-muted/50 p-3 text-primary">
                                    <Rocket size={18} />
                                </div>
                                <div className="flex flex-col">
                                    <DialogTitle className="text-sm font-semibold tracking-tight text-foreground">
                                        Mesh Orchestration
                                    </DialogTitle>
                                    <DialogDescription className="text-[11px] leading-relaxed text-muted-foreground mt-1">
                                        Deploy and manage production-grade instances of your workflow.
                                    </DialogDescription>
                                </div>
                            </div>
                            {/* Shadcn handles close, but we can style the button or rely on the primitive */}
                        </div>
                    </header>

                    <Tabs defaultValue="deploy" className="w-full flex flex-col flex-1 overflow-hidden">
                        <TabsList className="bg-muted/40 border border-border p-1 h-12 self-start ml-6 mt-4 mb-2">
                            <TabsTrigger value="deploy" className="gap-2 px-6 data-[state=active]:bg-accent/70 text-[11px] font-bold uppercase tracking-wider">
                                <Rocket size={14} /> Deploy
                            </TabsTrigger>
                            <TabsTrigger value="history" className="gap-2 px-6 data-[state=active]:bg-accent/70 text-[11px] font-bold uppercase tracking-wider">
                                <History size={14} /> Deployment History
                                {deploymentsArray.length > 0 && (
                                    <span className="ml-1 bg-primary text-primary-foreground px-1.5 py-0.5 rounded-full text-[8px]">
                                        {deploymentsArray.length}
                                    </span>
                                )}
                            </TabsTrigger>
                        </TabsList>

                        <div className="flex-1 overflow-y-auto px-6 pb-7 no-scrollbar">
                            <TabsContent value="deploy" className="m-0 focus-visible:outline-none">
                                <div className="grid grid-cols-1 md:grid-cols-5 gap-7">
                                    {/* Left Column: Config */}
                                    <div className="md:col-span-3 space-y-8">
                                        <section className="space-y-4">
                                            <div className="flex items-center gap-2 mb-4">
                                                <Settings2 size={14} className="text-muted-foreground" />
                                                <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Environment Setup</h3>
                                            </div>

                                            <div className="space-y-4 bg-muted/30 border border-border/50 p-6 rounded-2xl">
                                                <div className="flex items-center justify-between">
                                                    <div className="space-y-1">
                                                        <Label className="text-sm font-semibold text-foreground">Security Protocol</Label>
                                                        <p className="text-[11px] text-muted-foreground">Enable private execution for production APIs.</p>
                                                    </div>
                                                    <Switch checked={isPrivate} onCheckedChange={setIsPrivate} />
                                                </div>

                                                {isPrivate && (
                                                    <div className="pt-4 border-t border-border/60 space-y-4">
                                                        <div className="flex items-center justify-between">
                                                            <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Access Token</Label>
                                                            {secretKey && (
                                                                <Button variant={'default'} size={'sm'} onClick={() => setShowKey(!showKey)} className="text-muted-foreground hover:text-foreground transition-colors">
                                                                    {showKey ? <EyeOff size={12} /> : <Eye size={12} />}
                                                                </Button>
                                                            )}
                                                        </div>
                                                        <div className="flex gap-2">
                                                            <Input
                                                                type={showKey ? "text" : "password"}
                                                                value={secretKey || ''}
                                                                readOnly
                                                                placeholder="No key generated..."
                                                                className="bg-background/40 border-border/60 font-mono text-xs text-primary"
                                                            />
                                                            {!secretKey ? (
                                                                <AppButton label="Generate" onClick={generateKey} className="bg-primary text-primary-foreground px-4 text-[10px] uppercase font-bold" />
                                                            ) : (
                                                                <AppButton
                                                                    icon={<Copy size={14}/>}
                                                                    onClick={() => {navigator.clipboard.writeText(secretKey || '')}}
                                                                    className="bg-muted/50 border border-border px-4"
                                                                />
                                                            )}
                                                        </div>
                                                        <div className="flex gap-3 items-center p-3 rounded-lg bg-amber-500/5 border border-amber-500/10">
                                                            <AlertTriangle size={14} className="text-warning shrink-0" />
                                                            <p className="text-[10px] text-amber-200/50 leading-tight">Key cannot be recovered after this session. Copy and store it in your secrets vault immediately.</p>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </section>
                                    </div>

                                    {/* Right Column: Info/Summary */}
                                    <div className="md:col-span-2 space-y-6">
                                        <div className="rounded-2xl bg-primary/[0.03] border border-primary/10 p-6 space-y-4">
                                            <div className="flex items-center gap-2">
                                                <Activity size={16} className="text-primary" />
                                                <span className="text-[11px] font-black uppercase tracking-widest text-primary">Deployment Summary</span>
                                            </div>
                                            <div className="space-y-3 h-full">
                                                <SummaryItem label="Workflow" value={workflowName || "Untitled"} />
                                                <SummaryItem label="Nodes" value={Object.keys(graph.nodes).length} />
                                                <SummaryItem label="Mode" value={isPrivate ? "Private" : "Public"} />
                                            </div>
                                            <AppButton
                                                icon={<Rocket size={16} />}
                                                label="Deploy Production"
                                                loading={isDeploying}
                                                disabled={isDeploying || (isPrivate && !secretKey)}
                                                onClick={() => void handleDeploy()}
                                                className="w-full h-12 mt-4 bg-primary text-primary-foreground font-black uppercase tracking-[0.2em] text-[10px] rounded-xl hover:scale-[1.02] transition-transform"
                                            />
                                        </div>
                                    </div>
                                </div>
                            </TabsContent>

                            <TabsContent value="history" className="m-0 focus-visible:outline-none">
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 mb-4 ml-1">
                                        <History size={14} className="text-muted-foreground" />
                                        <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Live Active Instances</h3>
                                    </div>

                                    {deploymentsArray.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center py-20 border border-dashed border-border/60 rounded-3xl">
                                            <Rocket size={40} className="text-muted-foreground/70 mb-4" />
                                            <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest">No active deployments found</p>
                                        </div>
                                    ) : (
                                        <Accordion type="multiple" className="space-y-3">
                                            {deploymentsArray.map((deployment: DeployedWorkflow) => (
                                                <DeploymentHistoryItem
                                                    key={deployment.id}
                                                    deployment={deployment}
                                                    onDelete={handleDeleteDeployment}
                                                />
                                            ))}
                                        </Accordion>
                                    )}
                                </div>
                            </TabsContent>
                        </div>
                    </Tabs>
                </DialogContent>
            </DialogPortal>
        </Dialog>
    );
}

function SummaryItem({ label, value }: { label: string, value: string | number }) {
    return (
        <div className="flex justify-between items-center py-1">
            <span className="text-[10px] text-muted-foreground font-bold uppercase">{label}</span>
            <span className="text-xs font-mono text-foreground">{value}</span>
        </div>
    );
}