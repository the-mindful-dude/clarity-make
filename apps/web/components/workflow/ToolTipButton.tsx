'use client';

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface TooltipButtonProps {
  icon: LucideIcon;
  label: string;
  description?: string;
  onClick: () => void;
  className?: string;
  side?: 'left' | 'right' | 'top' | 'bottom';
  disabled?: boolean;
  pressed?: boolean;
}

export function TooltipButton({
  icon: Icon,
  label,
  description,
  onClick,
  className,
  side = 'right',
  disabled = false,
  pressed,
}: TooltipButtonProps) {
  const controlClassName = cn(
    'flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors',
    'hover:border-border hover:bg-accent hover:text-accent-foreground',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
    pressed && 'border-border bg-accent text-accent-foreground',
    disabled && 'cursor-not-allowed opacity-40',
    className,
  );

  return (
    <TooltipProvider delayDuration={350}>
      <Tooltip>
        <TooltipTrigger asChild>
          {disabled ? (
            <span
              tabIndex={0}
              aria-label={label}
              aria-disabled="true"
              className={controlClassName}
            >
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
            </span>
          ) : (
            <button
              type="button"
              onClick={onClick}
              aria-label={label}
              aria-pressed={pressed}
              className={controlClassName}
            >
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
          )}
        </TooltipTrigger>
        <TooltipContent side={side} align="center" className="max-w-64">
          <div className="space-y-1">
            <p className="text-xs font-medium">{label}</p>
            {description ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
            ) : null}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
