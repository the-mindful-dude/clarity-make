import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const css = readFileSync(resolve(root, 'apps/web/app/globals.css'), 'utf8');

type Oklch = [number, number, number];

function readThemeToken(theme: 'light' | 'dark', token: string): Oklch {
    const start = theme === 'light' ? css.indexOf(':root {') : css.indexOf('\n.dark {');
    if (start < 0) throw new Error(`Missing ${theme} theme block`);

    const blockEnd = css.indexOf('\n}', start);
    const block = css.slice(start, blockEnd);
    const match = block.match(new RegExp(`--${token}:\\s*oklch\\(([^)]+)\\)`));
    if (!match) throw new Error(`Missing OKLCH token --${token} in ${theme} theme`);

    const values = match[1].trim().split(/\s+/).map(Number);
    if (values.length !== 3 || values.some((value) => !Number.isFinite(value))) {
        throw new Error(`Invalid OKLCH token --${token} in ${theme} theme`);
    }

    return values as Oklch;
}

function oklchToSrgb([lightness, chroma, hue]: Oklch): [number, number, number] {
    const angle = (hue * Math.PI) / 180;
    const a = chroma * Math.cos(angle);
    const b = chroma * Math.sin(angle);

    const lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
    const mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
    const sRoot = lightness - 0.0894841775 * a - 1.291485548 * b;

    const l = lRoot ** 3;
    const m = mRoot ** 3;
    const s = sRoot ** 3;

    const linear = [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];

    const gamma = (value: number) => {
        const bounded = Math.min(1, Math.max(0, value));
        return bounded <= 0.0031308
            ? 12.92 * bounded
            : 1.055 * bounded ** (1 / 2.4) - 0.055;
    };

    return linear.map(gamma) as [number, number, number];
}

function relativeLuminance(rgb: [number, number, number]): number {
    const linearize = (value: number) => (
        value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4
    );

    const red = linearize(rgb[0]);
    const green = linearize(rgb[1]);
    const blue = linearize(rgb[2]);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground: Oklch, background: Oklch): number {
    const first = relativeLuminance(oklchToSrgb(foreground));
    const second = relativeLuminance(oklchToSrgb(background));
    const lighter = Math.max(first, second);
    const darker = Math.min(first, second);
    return (lighter + 0.05) / (darker + 0.05);
}

describe('semantic theme contrast', () => {
    it.each(['light', 'dark'] as const)('meets WCAG AA text contrast in the %s theme', (theme) => {
        const background = readThemeToken(theme, 'background');
        const foreground = readThemeToken(theme, 'foreground');
        const mutedForeground = readThemeToken(theme, 'muted-foreground');
        const primary = readThemeToken(theme, 'primary');
        const primaryForeground = readThemeToken(theme, 'primary-foreground');
        const accent = readThemeToken(theme, 'accent');
        const accentForeground = readThemeToken(theme, 'accent-foreground');
        const ring = readThemeToken(theme, 'ring');
        const success = readThemeToken(theme, 'success');
        const warning = readThemeToken(theme, 'warning');
        const destructive = readThemeToken(theme, 'destructive');

        expect(contrastRatio(foreground, background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(mutedForeground, background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(primaryForeground, primary)).toBeGreaterThanOrEqual(4.5);
        expect(accent[1]).toBe(0);
        expect(accentForeground[1]).toBe(0);
        expect(ring[1]).toBe(0);
        expect(contrastRatio(success, background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(warning, background)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(destructive, background)).toBeGreaterThanOrEqual(4.5);
    });
});
