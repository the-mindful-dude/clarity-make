'use client';

import { ReactNode } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from '@radix-ui/react-context-menu';
import { cn } from '@/lib/utils';

interface ContextMenuWrapperProps {
  trigger: ReactNode;
  children: ReactNode;
  className?: string;
  open?: boolean;
}

export const ContextMenuWrapper = ({
  trigger,
  children,
  className,
}: ContextMenuWrapperProps) => {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{trigger}</ContextMenuTrigger>
      <ContextMenuContent
        className={cn(
          'nopan nodrag rounded-lg border border-border bg-popover p-1 text-xs text-popover-foreground shadow-xl',
          className
        )}
      >
        {children}
      </ContextMenuContent>
    </ContextMenu>
  );
};
