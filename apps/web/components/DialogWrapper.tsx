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
import { X, Workflow, type LucideIcon } from 'lucide-react';

interface DialogWrapperProps {
  children?: React.ReactNode;
  triggerButton?: React.ReactNode | string;
  title?: React.ReactNode | string;
  description?: React.ReactNode | string;
  actionButton?: React.ReactNode;
  /** Optional slot for tabs, menus, badges, or secondary header controls. */
  headerContent?: React.ReactNode;
  /** Replaces the default action row when a custom footer layout is needed. */
  footerContent?: React.ReactNode;
  icon?: LucideIcon;
  showCancelButton?: boolean;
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
  headerContent,
  footerContent,
  icon: HeaderIcon = Workflow,
  showCancelButton = true,
  className,
  contentClassName,
  open,
  onOpenChange,
}: DialogWrapperProps) => {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {triggerButton ? <DialogTrigger asChild>{triggerButton}</DialogTrigger> : null}
      <DialogContent
        showCloseButton={false}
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
                <HeaderIcon size={16} aria-hidden="true" />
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
              {headerContent ? <div className="ml-auto flex items-center gap-2">{headerContent}</div> : null}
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
        {(footerContent || actionButton) ? (
          <DialogFooter className={cn(
            "relative flex items-center gap-3 border-t border-border bg-muted/20 px-6 py-4",
            footerContent ? "justify-between" : "justify-end"
          )}>
            {footerContent ?? (
              <>
                {showCancelButton ? (
                  <DialogClose asChild>
                    <Button variant="outline" className="h-9">Cancel</Button>
                  </DialogClose>
                ) : null}
                {actionButton}
              </>
            )}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};