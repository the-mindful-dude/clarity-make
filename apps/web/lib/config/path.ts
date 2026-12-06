import {
    ConfigField,
    ObjectFieldSchema
} from "@neuron/shared";
import toPath from 'lodash/toPath';
import get from 'lodash/get';
import has from 'lodash/has';
import cloneDeep from 'lodash/cloneDeep';
import unset from 'lodash/unset';

export function getValueAtPath<T = unknown>(obj: unknown, path: string, defaultValue?: T): T {
    return get(obj, path, defaultValue);
}

export function setValueAtPath<T extends Record<string, unknown>>(obj: T, path: string, value: unknown): T {
    if (!path) return obj;

    const keys = toPath(path);
    if (keys.length === 0) return obj;

    const cloneContainer = (source: unknown): Record<string, unknown> | unknown[] => {
        if (Array.isArray(source)) return [...source];
        if (source && typeof source === 'object') {
            return { ...(source as Record<string, unknown>) };
        }
        return {};
    };

    // Clone only the containers along the updated path. Config edits usually
    // touch one leaf; deep-cloning the entire node config on every keystroke
    // created unnecessary allocations and made large forms noticeably sluggish.
    const result = cloneContainer(obj) as T;
    let source: unknown = obj;
    let target: Record<string, unknown> | unknown[] = result;

    for (const key of keys.slice(0, -1)) {
        const sourceChild = source && typeof source === 'object'
            ? (source as Record<string, unknown>)[key]
            : undefined;
        const nextTarget = cloneContainer(sourceChild);
        (target as Record<string, unknown>)[key] = nextTarget;
        target = nextTarget;
        source = sourceChild;
    }

    (target as Record<string, unknown>)[keys[keys.length - 1]] = value;
    return result;
}

export function removeValueByPath<T extends Record<string, unknown>>(obj: T, path: string): T {
    if (!path) return obj;
    const result = cloneDeep(obj);
    unset(result, path);
    return result;
}

export function hasPath(obj: unknown, path: string): boolean {
    return has(obj, path);
}

export function buildDefaultValues(fields: ConfigField[]): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const field of fields) {
        if (field.defaultValue !== undefined) {
            result[field.path] = field.defaultValue;
        }

        if (field.type === "object") {
            const objectField = field as ObjectFieldSchema;
            result[field.path] = buildDefaultValues(objectField.fields);
        }

        if (field.type === "array") {
            result[field.path] = [];
        }
    }

    return result;
}

export function isFieldHidden(
    hidden: boolean | ((values: Record<string, unknown>) => boolean) | undefined,
    values: Record<string, unknown>
): boolean {
    if (typeof hidden === "function") {
        return hidden(values);
    }
    return hidden === true;
}