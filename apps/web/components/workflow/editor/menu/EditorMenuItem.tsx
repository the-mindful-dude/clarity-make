'use client';

import type { LucideIcon } from 'lucide-react';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';

interface EditorMenuItemProps {
  icon: LucideIcon;
  label: string;
  description: string;
  onSelect?: () => void;
  disabled?: boolean;
  side?: 'left' | 'right' | 'top' | 'bottom';
}

export function EditorMenuItem({
  icon: Icon, label, description, onSelect, disabled = false, side = 'left',
}: EditorMenuItemProps) {
  return (
    <DropdownMenuItem
      disabled={disabled}
      onSelect={onSelect}
      title={description}
      data-tooltip-side={side}
      aria-label={label}
      className="min-h-9 w-full gap-2"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{label}</span>
    </DropdownMenuItem>
  );
}
