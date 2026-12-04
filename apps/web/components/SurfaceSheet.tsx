'use client';

import * as React from 'react';
import type { LucideIcon } from 'lucide-react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet';
import { cn } from '@/lib/utils';

interface SurfaceSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  side?: 'top' | 'right' | 'bottom' | 'left';
  headerContent?: React.ReactNode;
  footerContent?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
}

export function SurfaceSheet({
  open, onOpenChange, title, description, icon: Icon, side = 'right',
  headerContent, footerContent, children, className, contentClassName,
}: SurfaceSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={side} className={cn('gap-0 border-border bg-background p-0', className)}>
        <SheetHeader className="border-b border-border px-5 py-4 pr-12 text-left">
          <div className="flex items-start gap-3">
            {Icon ? <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-muted"><Icon className="size-4 text-muted-foreground" /></span> : null}
            <div className="min-w-0 flex-1 space-y-1">
              <SheetTitle className="text-base">{title}</SheetTitle>
              {description ? <SheetDescription className="leading-relaxed">{description}</SheetDescription> : null}
            </div>
            {headerContent}
          </div>
        </SheetHeader>
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-5', contentClassName)}>{children}</div>
        {footerContent ? <SheetFooter className="border-t border-border bg-muted/20 px-5 py-4">{footerContent}</SheetFooter> : null}
      </SheetContent>
    </Sheet>
  );
}
