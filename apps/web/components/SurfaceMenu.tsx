'use client';

import type { ReactNode } from 'react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { EditorTooltip } from '@/components/workflow/ToolTipButton';
import { cn } from '@/lib/utils';

interface SurfaceMenuProps {
  trigger: ReactNode;
  label: string;
  description: string;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'right' | 'bottom' | 'left';
  contentClassName?: string;
}

export function SurfaceMenu({
  trigger, label, description, children, open, onOpenChange,
  align = 'end', side = 'bottom', contentClassName,
}: SurfaceMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <EditorTooltip label={label} description={description} side={side}>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      </EditorTooltip>
      <DropdownMenuContent align={align} className={cn('border-border bg-popover text-popover-foreground', contentClassName)}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
