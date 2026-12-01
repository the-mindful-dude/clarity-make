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
import { useWorkflowEditor } from '@/hooks/workflow/useWorkflowEditor';
import { AppButton } from "@/components/CustomButton";
import type { DeployedWorkflowV1 as DeployedWorkflow } from "@neuron/shared/client";
import { DeploymentHistoryItem } from "@/components/workflow/editor/Panel/deployment/DeploymentHistoryItem";
import { generateSecureKey } from "@neuron/shared";
import { cn } from "@/lib/utils";
import {Button} from "@/components/ui/button";

export function DeploymentPanel({
                                    isOpen,
                                    onOpenChange,
                                    workflowName = 'untitled',
                                }: {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    workflowName: string;
}) {
    const { editorState, deployW¶»§q«^