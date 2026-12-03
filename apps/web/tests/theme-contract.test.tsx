import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("semantic theme contract", () => {
    it("allows system and user-selected themes instead of forcing dark mode", () => {
        const layout = read("apps/web/app/layout.tsx");
        const providers = read("apps/web/app/Provider.tsx");

        expect(layout).not.toMatch(/className={[^}]*\bdark\b/);
        expect(providers).toContain('defaultTheme="system"');
        expect(providers).toContain("enableSystem");
    });

    it("exposes the existing theme toggle in the app, landing and editor shells", () => {
        for (const path of [
            "apps/web/components/navigation/shell-header.tsx",
            "apps/web/components/landing/NavigationOverlay.tsx",
            "apps/web/components/workflow/editor/menu/EditorTopMenu.tsx",
        ]) {
            const source = read(path);
            expect(source).toContain("ModeToggle");
        }
    });

    it("uses OKLCH semantic tokens in the global theme stylesheet", () => {
        const css = read("apps/web/app/globals.css");
        expect(css).toContain("--background: oklch(");
        expect(css).toContain("--foreground: oklch(");
        expect(css).toContain("--signal: oklch(");
        expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(css).not.toMatch(/rgba?\(/);
        expect(css.match(/\.text-silver-gradient\s*\{/g)).toHaveLength(1);
        expect(css.match(/@apply border-border outline-ring\/50;/g)).toHaveLength(1);
    });

    it("provides a global reduced-motion override for non-essential animation", () => {
        const css = read("apps/web/app/globals.css");
        expect(css).toContain("@media (prefers-reduced-motion: reduce)");
        expect(css).toContain("animation-duration: 0.01ms !important");
        expect(css).toContain("transition-duration: 0.01ms !important");
        expect(css).toContain("scroll-behavior: auto !important");
    });

    it("uses semantic status and chart colors instead of hard-coded palette values", () => {
        const css = read("apps/web/app/globals.css");
        const status = read("apps/web/components/ui/status-indicator.tsx");
        const chart = read("apps/web/components/dashboard/DashboardChart.tsx");

        expect(css).toContain("--success: oklch(");
        expect(css).toContain("--warning: oklch(");
        expect(status).toContain("bg-success");
        expect(status).toContain("bg-warning");
        expect(status).toContain("bg-destructive");
        expect(chart).toContain("var(--success)");
        expect(chart).toContain("var(--destructive)");
        expect(chart).not.toMatch(/#[0-9a-fA-F]{3,8}\\b/);
        expect(chart).not.toMatch(/bg-(white|black|emerald|red|neutral|zinc)-/);
        expect(chart).toContain("<caption>Daily workflow execution counts</caption>");
    });

    it("uses unique scrollbar data attributes rather than duplicate DOM ids", () => {
        const layout = read("apps/web/app/layout.tsx");
        const sidebar = read("apps/web/components/ui/sidebar.tsx");
        const jsonViewer = read("apps/web/components/ui/json-viewer.tsx");
        const css = read("apps/web/app/globals.css");

        expect(layout).toContain('data-scrollbar="hidden"');
        expect(sidebar).toContain('data-scrollbar="hidden"');
        expect(jsonViewer).toContain('data-scrollbar="hidden"');
        expect(layout + sidebar + jsonViewer).not.toContain("id={'hide-scrollbar'}");
        expect(css).toContain("[data-scrollbar='hidden']");
        expect(css).not.toContain("#hide-scrollbar");
    });

    it("loads Tailwind v4 plugins and theme animation from CSS, not a legacy config", () => {
        const css = read("apps/web/app/globals.css");
        expect(css).toContain("@plugin '@tailwindcss/typography'");
        expect(css).toContain("--animate-indeterminate-progress");
        expect(existsSync(resolve(root, "apps/web/tailwind.config.ts"))).toBe(false);
    });
});
