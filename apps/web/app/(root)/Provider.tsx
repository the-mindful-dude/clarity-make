'use client';

import { ReactNode } from 'react';
import { WorkflowProvider } from '@/providers/WorkflowProvider';
import { DashboardProvider } from '@/providers/DashboardContext';
import {WorkspaceProvider} from "@/providers/WorkspaceProvider";

export const Provider = ({ children }: { children: ReactNode }) => {
  return (
    <>
        <WorkflowProvider>
            <WorkspaceProvider>
                <DashboardProvider>{children}</DashboardProvider>
            </WorkspaceProvider>
        </WorkflowProvider>
    </>
  );
};
