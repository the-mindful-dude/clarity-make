'use client';

import { useCallback, useMemo, useRef, useState, useEffect } from 'react';
import { getValueAtPath, removeValueByPath, setValueAtPath } from '@/lib/config/path';

interface UseNodeConfigStateProps<T> {
    initialValues: T;
    onChange?: (values: T) => void;
}

interface PendingConfigUpdate<T> {
    values: T;
    commit?: (values: T) => void;
}

export function useNodeConfigState<T extends Record<string, unknown>>({
    initialValues,
    onChange,
}: UseNodeConfigStateProps<T>) {
    const [values, setLocalValues] = useState<T>(initialValues);
    const [prevInitialValues, setPrevInitialValues] = useState<T>(initialValues);
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pendingRef = useRef<PendingConfigUpdate<T> | null>(null);
    const onChangeRef = useRef(onChange);
    const valuesRef = useRef(values);

    // When the selected node changes, discard the local draft only after
    // committing any pending edit to the callback captured for that node.
    // This prevents a fast node switch from silently losing a final keystroke.
    if (initialValues !== prevInitialValues) {
        setPrevInitialValues(initialValues);
        valuesRef.current = initialValues;
        setLocalValues(initialValues);
    }

    useEffect(() => {
        onChangeRef.current = onChange;
    }, [onChange]);

    const flushPending = useCallback(() => {
        if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
        }

        const pending = pendingRef.current;
        pendingRef.current = null;
        pending?.commit?.(pending.values);
    }, []);

    useEffect(() => {
        return () => flushPending();
    }, [initialValues, flushPending]);

    const setValues = useCallback((newValues: T) => {
        valuesRef.current = newValues;
        setLocalValues(newValues);
    }, []);

    const updateValue = useCallback((path: string, value: unknown) => {
        const next = setValueAtPath({ ...valuesRef.current }, path, value);
        valuesRef.current = next;
        setLocalValues(next);

        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        pendingRef.current = {
            values: next,
            commit: onChangeRef.current,
        };
        timeoutRef.current = setTimeout(() => {
            timeoutRef.current = null;
            const pending = pendingRef.current;
            pendingRef.current = null;
            pending?.commit?.(pending.values);
        }, 150);
    }, []);

    const removeValue = useCallback((path: string) => {
        flushPending();
        const next = removeValueByPath({ ...valuesRef.current }, path);
        valuesRef.current = next;
        setLocalValues(next);
        onChangeRef.current?.(next);
    }, [flushPending]);

    const getValue = useCallback(<TValue = unknown>(path: string): TValue | undefined => {
        return getValueAtPath<TValue>(values, path);
    }, [values]);

    const reset = useCallback(() => {
        flushPending();
        valuesRef.current = initialValues;
        setLocalValues(initialValues);
        onChangeRef.current?.(initialValues);
    }, [flushPending, initialValues]);

    return useMemo(() => ({
        values,
        getValue,
        updateValue,
        removeValue,
        reset,
        setValues,
    }), [values, getValue, updateValue, removeValue, reset, setValues]);
}
