'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';

import {
  useFloating,
  offset,
  flip,
  shift,
  autoUpdate,
  useDismiss,
  useInteractions,
  FloatingPortal,
} from '@floating-ui/react';

import getCaretCoordinates from 'textarea-caret';
import { cn, getVariableQuery, insertVariable } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { UpstreamNodePicker } from '@/components/workflow/editor/UpstreamNodePicker';
import { WorkflowNode } from '@neuron/shared';

interface Props {
  value: string;
  variables: WorkflowNode[];
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  label?: string;
  disabled?: boolean;
}

export function TemplateTextarea({
  value,
  variables,
  onChange,
  placeholder,
  className,
  label,
  disabled,
}: Props) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [query, setQuery] = useState<string | null>(null);
  const [startIndex, setStartIndex] = useState<number | null>(null);

  const { x, y, strategy, refs, update, context } = useFloating({
    open: query !== null && variables.length > 0,
    onOpenChange: (open) => {
      if (!open) {
        setQuery(null);
        setStartIndex(null);
      }
    },
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [offset(6), flip({ padding: 12 }), shift({ padding: 12 })],
  });
  const dismiss = useDismiss(context, { outsidePress: true, escapeKey: true });
  const { getFloatingProps } = useInteractions([dismiss]);

  useEffect(() => {
    if (!refs.reference.current || !refs.floating.current) return;

    return autoUpdate(refs.reference.current, refs.floating.current, update);
  }, [refs, update, query]);

  const setFloatingRef = useCallback(
    (node: HTMLDivElement | null) => {
      refs.setFloating(node);
    },
    [refs]
  );

  function handleInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const text = e.target.value;
    const cursor = e.target.selectionStart;

    onChange(text);

    const result = getVariableQuery(text, cursor);

    if (!result) {
      setQuery(null);
      setStartIndex(null);
      return;
    }

    setQuery(result.query);
    setStartIndex(result.startIndex);

    // 1. Get caret position relative to the textarea
    const coords = getCaretCoordinates(e.target, cursor);

    // 2. Get the textarea's position relative to the viewport
    const rect = e.target.getBoundingClientRect();

    // 3. Combine them to get the absolute viewport position
    refs.setReference({
      getBoundingClientRect() {
        return {
          width: 0,
          height: 0,
          x: rect.left + coords.left,
          y: rect.top + coords.top,
          top: rect.top + coords.top,
          left: rect.left + coords.left,
          right: rect.left + coords.left,
          bottom: rect.top + coords.top,
        };
      },
    });
  }

  function selectVariable(variable: string) {
    if (startIndex === null || !textareaRef.current) return;

    const cursor = textareaRef.current.selectionStart;

    const next = insertVariable(value, cursor, startIndex, variable);

    onChange(next);

    setQuery(null);
  }

  const filtered =
    query === null
      ? []
      : variables.filter((v) =>
          v.id.toLowerCase().includes(query.toLowerCase())
        );

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Escape') {
      setQuery(null);
    }
  }

  return (
    <div className="relative flex w-full flex-col gap-2.5">
      {label && (
        <div
          className={cn(
            `grid w-full grid-cols-3 items-start justify-start gap-1 py-2`
          )}
        >
          <div className="space-y-1">
            <Label className="text-secondary-foreground text-sm font-medium">
              {label}
            </Label>
          </div>
        </div>
      )}

      <Textarea
        ref={(node) => {
          textareaRef.current = node;
        }}
        value={value}
        disabled={disabled}
        onKeyDown={handleKeyDown}
        onChange={handleInput}
        placeholder={placeholder}
        className={cn(
          'w-full ' +
            ' min-h-[120px] ' +
            ' resize-y ' +
            ' rounded-lg ' +
            ' border ' +
            ' border-input ' +
            ' bg-background ' +
            ' px-3 ' +
            ' py-2 ' +
            ' text-xs ' +
            ' text-foreground ' +
            ' placeholder:text-muted-foreground ' +
            ' outline-none ' +
            ' focus-visible:ring-0 ' +
            ' focus:border-ring ' +
            ' transition-all ' +
            ' duration-200',
          className
        )}
      />

      {query !== null && filtered.length > 0 && (
        <FloatingPortal>
        <div
          {...getFloatingProps()}
          ref={setFloatingRef}
          style={{
            position: strategy,
            top: y ?? 0,
            left: x ?? 0,
            zIndex: 2147483000
          }}
          className="z-[2147483000] w-64"
        >
          <UpstreamNodePicker
            nodes={variables}
            isLoading={false}
            onSelect={(id) => {
              selectVariable(id);
            }}
          />
        </div>
        </FloatingPortal>
      )}
    </div>
  );
}
