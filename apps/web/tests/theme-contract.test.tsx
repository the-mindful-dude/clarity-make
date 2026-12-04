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
        expect(chart).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(chart).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
        expect(chart).toContain("<caption>Daily workflow execution counts</caption>");
    });

    it("derives dashboard summaries from API metrics instead of placeholder telemetry", () => {
        const dashboard = read("apps/web/components/dashboard/Dashboard.tsx");

        expect(dashboard).toContain("getMetricSnapshot(metrics)");
        expect(dashboard).toContain("execution.status === 'running'");
        expect(dashboard).toContain("Auto-refresh · 30s");
        expect(dashboard).not.toContain("3 Operators Active");
        expect(dashboard).not.toContain("North America");
        expect(dashboard).not.toContain("2.4");
        expect(dashboard).toContain("Percentages are calculated from the execution metrics returned by the API.");
    });

    it("configures Motion to respect the operating system reduced-motion setting", () => {
        const providers = read("apps/web/app/Provider.tsx");
        expect(providers).toContain('<MotionConfig reducedMotion="user">');
    });

    it("keeps primary dashboard and workflow surfaces on semantic tokens", () => {
        const dashboard = read("apps/web/components/dashboard/Dashboard.tsx");
        const metrics = read("apps/web/components/dashboard/MetricGrid.tsx");
        const card = read("apps/web/components/workflow/WorkflowCard.tsx");
        const auth = read("apps/web/components/auth/AuthForm.tsx");

        for (const source of [dashboard, metrics, card, auth]) {
            expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(source).not.toMatch(/rgba?\(/);
            expect(source).not.toMatch(/(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc|green|yellow)-/);
        }

        expect(metrics).not.toContain("+12%");
        expect(metrics).not.toContain("+0.2%");
        expect(metrics).not.toContain("-4%");
        expect(metrics).toContain("text-success");
        expect(metrics).toContain("text-destructive");
        expect(card).toContain('<button');
        expect(card).toContain('aria-label={`Open workflow');
        expect(auth).toContain("Clarity Make");
        expect(auth).toContain("signInWithGithub");
        expect(auth).not.toContain('href="#"');
        expect(auth).not.toContain("Continue with Google");
        expect(auth).not.toContain("AES-256 Encrypted Connection");
        expect(auth).not.toContain("Privacy Policy");
        expect(auth).toContain("GitHub is the currently supported sign-in provider.");
    });

    it("keeps sidebar navigation tied to real application routes and workspaces", () => {
        const sidebar = read("apps/web/components/navigation/app-sidebar.tsx");
        const routes = read("apps/web/components/navigation/nav-routes.tsx");
        const workspaces = read("apps/web/components/navigation/nav-workspace.tsx");
        const workflowActions = read("apps/web/components/workflow/WorkflowActionsDropdown.tsx");
        const workflowCard = read("apps/web/components/workflow/WorkflowCard.tsx");
        const workspaceActions = read("apps/web/components/workflow/workspace/WorkspaceActionDropdown.tsx");
        const userMenu = read("apps/web/components/navigation/nav-user.tsx");

        expect(sidebar).toContain("Clarity Make");
        expect(existsSync(resolve(root, "apps/web/components/sidebar/Sidebar.tsx"))).toBe(false);
        for (const unusedDemo of [
            "apps/web/components/navigation/nav-main.tsx",
            "apps/web/components/navigation/nav-projects.tsx",
            "apps/web/components/navigation/team-switcher.tsx",
        ]) {
            expect(existsSync(resolve(root, unusedDemo))).toBe(false);
        }
        expect(sidebar).not.toContain("Acme Corp.");
        expect(sidebar).not.toContain("Evil Corp.");
        expect(sidebar).not.toContain("NavMain");
        expect(sidebar).not.toContain("TeamSwitcher");
        expect(sidebar).not.toContain("url: '#'");
        expect(routes).toContain("hasMoreSpecificMatch");
        expect(routes).toContain("focus-visible:ring-2");
        expect(workspaces).toContain('Link href="/dashboard/workflows"');
        expect(workspaces).toContain("group-focus-within/item:opacity-100");
        expect(routes).toContain("min-h-11");
        expect(workspaces).toContain("min-h-11");
        expect(workflowCard).toContain('triggerClassName="h-11 w-11');
        expect(workflowActions).toContain("Actions for");
        expect(workspaceActions).toContain("h-11 w-11");
        expect(workspaceActions).toContain("Actions for workspace");
        expect(workflowActions).toContain("min-h-11");
        expect(workspaceActions).toContain("min-h-11");
        expect(workflowActions).not.toMatch(/(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc|green|yellow)-/);
        expect(workspaceActions).not.toMatch(/(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc|green|yellow)-/);
        expect(userMenu).toContain('Link href="/dashboard/settings"');
        expect(userMenu).toContain("onSelect={() => logout?.()}");
        expect(userMenu).not.toContain("Notifications");
        expect(userMenu).not.toContain("AppButton");
        expect(userMenu).not.toContain("split('0', 8)");
    });

    it("uses semantic colors and accessible controls in landing scene surfaces", () => {
        const indicator = read("apps/web/components/landing/ViewIndicator.tsx");
        const headline = read("apps/web/components/landing/identity/identity-headline.tsx");
        const elasticity = read("apps/web/components/landing/system-elasticity/system-elasticity-view.tsx");

        for (const source of [indicator, headline, elasticity]) {
            expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
            expect(source).not.toMatch(/rgba?\(/);
            expect(source).not.toMatch(/(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc|green|yellow)-/);
            expect(source).not.toMatch(/text-\[(9|10|11)px\]/);
        }

        expect(indicator).toContain("aria-pressed={isActive}");
        expect(indicator).toContain("min-h-11 min-w-11");
        expect(headline).toContain('href="/auth"');
        expect(headline).toContain("Documentation coming soon");
        expect(headline).not.toContain('href="#"');
        expect(headline).not.toContain("disabled={true}");
        expect(elasticity).toContain("do not represent live infrastructure telemetry");
        expect(elasticity).toContain('role="meter"');
        expect(elasticity).toContain("Run reconciliation demo");
    });

    it("keeps landing navigation actionable and keyboard accessible", () => {
        const landingNav = read("apps/web/components/landing/NavigationOverlay.tsx");
        const shellHeader = read("apps/web/components/navigation/shell-header.tsx");

        expect(landingNav).toContain("CLARITY MAKE");
        expect(landingNav).toContain('Link');
        expect(landingNav).toContain('href="/auth"');
        expect(landingNav).toContain("aria-expanded={isMobileMenuOpen}");
        expect(landingNav).toContain('aria-controls="landing-mobile-navigation"');
        expect(landingNav).toContain("aria-pressed={isActive}");
        expect(landingNav).not.toContain('href="#"');
        expect(shellHeader).toContain("getBreadcrumbLabel");
        expect(shellHeader).toContain("lib/navigation/breadcrumbs");
        expect(shellHeader).toContain("title={label !== segment ? segment : undefined}");
        expect(shellHeader).toContain("min-h-11 min-w-11");
        expect(shellHeader).not.toContain("text-[10px]");
    });

    it("gives form inputs a visible focus ring and minimum touch target", () => {
        const input = read("apps/web/components/ui/input.tsx");
        expect(input).toContain("min-h-11");
        expect(input).toContain("focus-visible:ring-2");
        expect(input).toContain("focus-visible:ring-ring");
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

    it("keeps the recent execution feed semantic, truthful, and accessible", () => {
        const feed = read("apps/web/components/dashboard/ExecutionFeed.tsx");

        expect(feed).toContain('aria-label="Recent workflow executions"');
        expect(feed).toContain("aria-busy={loading}");
        expect(feed).toContain('role="status"');
        expect(feed).toContain("No recent executions");
        expect(feed).toContain("Workflow runs will appear here when executions are recorded.");
        expect(feed).not.toContain("No Active Telemetry");
        expect(feed).not.toMatch(/#[0-9a-fA-F]{3,8}\\b/);
        expect(feed).not.toMatch(/rgba?\\(/);
        expect(feed).not.toMatch(/(bg|text|border)-(neutral|slate|white|black|emerald|red|indigo|zinc|green|yellow)-/);
        expect(feed).not.toMatch(/text-\\[(9|10|11)px\\]/);
    });

});
