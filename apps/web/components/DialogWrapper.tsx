'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { X, Workflow } from 'lucide-react';

interface DialogWrapperProps {
  children?: React.ReactNode;
  triggerButton?: React.ReactNode | string;
  title?: React.ReactNode | string;
  description?: React.ReactNode | string;
  actionButton?: React.ReactNode;
  className?: string;
  contentClassName?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export const DialogWrapper = ({
  children,
  triggerButton = <Button variant="outline">Create new</Button>,
  title,
  description,
  actionButton,
  className,
  contentClassName,
  open,
  onOpenChange,
}: DialogWrapperProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        {triggerButton}
      </DialogTrigger>
      <DialogContent
        className={cn(
          'max-h-[85dvh] w-[min(38rem,calc(100vw-2rem))] rounded-xl border border-border bg-background p-0 shadow-xl',
          "[&_[data-state=open]]:animate-in [&_[data-state=open]]:fade-in-95 [&_[data-state=open]]:zoom-in-95",
          "[&_[data-state=closed]]:animate-out [&_[data-state=closed]]:fade-out-95 [&_[data-state=closed]]:zoom-out-95",
          className
        )}
      >
        {/* Header */}
        <DialogHeader className="relative border-b border-border px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                <Workflow size={16} aria-hidden="true" />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold tracking-tight text-foreground">
                  {title}
                </DialogTitle>
                {description && (
                  <DialogDescription className="mt-1 text-sm leading-relaxed text-muted-foreground">
                    {description}
                  </DialogDescription>
                )}
              </div>
            </div>
            <DialogClose asChild>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Close dialog"
                className="relative h-9 w-9 rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X size={14} aria-hidden="true" />
              </Button>
            </DialogClose>
          </div>
        </DialogHeader>

        {/* Content */}
        <div className={cn(
          "relative max-h-[60dvh] overflow-y-auto px-6 py-5",
          contentClassName
        )}>
          {children}
        </div>

        {/* Footer */}
        {actionButton && (
          <DialogFooter className="relative flex items-center justify-end gap-3 border-t border-border bg-muted/20 px-6 py-4">
            <DialogClose asChild>
              <Button variant="outline" className="h-9">
                <span>Cancel</span>
              </Button>
            </DialogClose>
            {actionButton}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
};