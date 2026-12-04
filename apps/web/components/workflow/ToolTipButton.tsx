'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useTooltipPreferences } from '@/providers/TooltipPreferencesProvider';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface EditorTooltipProps {
  label: string;
  description?: string;
  children: ReactNode;
  side?: 'left' | 'right' | 'top' | 'bottom';
  className?: string;
}

/** Shared tooltip contract for editor controls and nested menu actions. */
export function EditorTooltip({
  label,
  description,
  children,
  side = 'top',
  className,
}: EditorTooltipProps) {
  const { preference } = useTooltipPreferences();
  if (preference === 'off') return <>{children}</>;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align="center" className={cn('max-w-72', className)}>
        <div className="space-y-1">
          <p className="text-xs font-medium">{label}</p>
          {preference === 'verbose' && description ? (
            <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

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
    <EditorTooltip label={label} description={description} side={side}>
      <span className="inline-flex" tabIndex={disabled ? 0 : undefined} aria-label={disabled ? label : undefined}>
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={pressed}
          className={controlClassName}
        >
          <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>
      </span>
    </EditorTooltip>
  );
}
