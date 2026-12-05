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

    it("exposes theme selection in the account menu, landing and editor shells", () => {
        const appShell = read("apps/web/components/navigation/app-navigation-shell.tsx");
        const landing = read("apps/web/components/landing/NavigationOverlay.tsx");
        const editor = read("apps/web/components/workflow/editor/menu/EditorTopMenu.tsx");

        expect(appShell).toContain("DropdownMenuRadioGroup");
        expect(appShell).toContain("Appearance");
        expect(appShell).toContain("setTheme");
        expect(landing).toContain("ModeToggle");
        expect(editor).toContain("ModeToggle");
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
        expect(card).toContain('aria-label={`Open project');
        expect(auth).toContain("Clarity Make");
        expect(auth).toContain("signInWithGithub");
        expect(auth).not.toContain('href="#"');
        expect(auth).not.toContain("Continue with Google");
        expect(auth).not.toContain("AES-256 Encrypted Connection");
        expect(auth).not.toContain("Privacy Policy");
        expect(auth).toContain("GitHub is the currently supported sign-in provider.");
    });

    it("uses responsive top navigation with searchable project and workspace routes", () => {
        const shell = read("apps/web/components/navigation/app-navigation-shell.tsx");
        const rootLayout = read("apps/web/app/(root)/layout.tsx");
        const workspaceContainer = read("apps/web/components/workflow/workspace/WorkspaceContainer.tsx");

        expect(shell).toContain("AppBrand");
        expect(shell).toContain('name="Clarity Make"');
        expect(shell).toContain('aria-label="Main navigation"');
        expect(shell).toContain("CommandDialog");
        expect(shell).toContain('CommandGroup heading="Projects"');
        expect(shell).toContain('CommandGroup heading="Workspaces"');
        expect(shell).toContain("useWorkflows");
        expect(shell).toContain("useWorkspaces");
        expect(shell).toContain("DropdownMenuRadioGroup");
        expect(shell).toContain("signOut");
        expect(shell).toContain("SheetContent");
        expect(shell).toContain("md:hidden");
        expect(shell).toContain("hidden border-b border-border/60 bg-background/80 backdrop-blur-xl md:block");
        expect(shell).toContain("min-h-[calc(100dvh-4.25rem)] md:min-h-[calc(100dvh-9.5rem)]");
        expect(shell).toContain("md:px-5");

        expect(rootLayout).toContain("AppNavigationShell");
        expect(rootLayout).not.toContain("AppSidebar");
        expect(rootLayout).not.toContain("SidebarProvider");
        expect(workspaceContainer).not.toContain("useSidebar");
        expect(workspaceContainer).toContain("grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3");

        for (const obsoleteNavigation of [
            "apps/web/components/navigation/app-sidebar.tsx",
            "apps/web/components/navigation/nav-routes.tsx",
            "apps/web/components/navigation/nav-user.tsx",
            "apps/web/components/navigation/nav-workspace.tsx",
            "apps/web/components/navigation/shell-header.tsx",
        ]) {
            expect(existsSync(resolve(root, obsoleteNavigation))).toBe(false);
        }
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

        expect(indicator).toContain("aria-pressed={active}");
        expect(indicator).toContain("min-h-11 min-w-11");
        expect(headline).toContain('href="/auth"');
        expect(headline).toContain("Documentation coming soon");
        expect(headline).not.toContain('href="#"');
        expect(headline).not.toContain("disabled={true}");
        expect(elasticity).toContain("do not represent live infrastructure telemetry");
        expect(elasticity).toContain('role="meter"');
        expect(elasticity).toContain("Run reconciliation demo");
    });

    it("uses native scroll sections with scroll-aware navigation and animated section entry", () => {
        const page = read("apps/web/app/page.tsx");
        const navigation = read("apps/web/components/landing/NavigationOverlay.tsx");
        const indicator = read("apps/web/components/landing/ViewIndicator.tsx");
        const background = read("apps/web/components/landing/background.tsx");

        expect(page).toContain('id="identity"');
        expect(page).toContain('id="coordination"');
        expect(page).toContain('id="infrastructure"');
        expect(page).toContain('id="system-elasticity"');
        expect(page).toContain("<motion.section");
        expect(page).toContain("whileInView");
        expect(page).toContain("scrollIntoView");
        expect(page).not.toContain("ScrollRuntimeProvider");
        expect(page).not.toContain("SceneRuntime");
        expect(page).not.toContain("SceneView");

        expect(navigation).toContain("useScroll");
        expect(navigation).toContain("NavigationFlyout");
        expect(navigation).toContain("onMouseEnter");
        expect(navigation).toContain("aria-expanded={open}");
        expect(navigation).toContain("lg:hidden");
        expect(indicator).toContain("activeSection");
        expect(indicator).toContain("system-elasticity");
        expect(background).toContain("useScroll");
        expect(background).not.toContain("useSceneRuntimeContext");
    });

    it("keeps landing navigation actionable and keyboard accessible", () => {
        const landingNav = read("apps/web/components/landing/NavigationOverlay.tsx");
        const appShell = read("apps/web/components/navigation/app-navigation-shell.tsx");

        expect(landingNav).toContain("CLARITY MAKE");
        expect(landingNav).toContain('Link');
        expect(landingNav).toContain('href="/auth"');
        expect(landingNav).toContain("aria-expanded={isMobileMenuOpen}");
        expect(landingNav).toContain('aria-controls="landing-mobile-navigation"');
        expect(landingNav).toContain("aria-current");
        expect(landingNav).not.toContain('href="#"');
        expect(appShell).toContain("getBreadcrumbLabel");
        expect(appShell).toContain("lib/navigation/breadcrumbs");
        expect(appShell).toContain('aria-label="Breadcrumb"');
        expect(appShell).toContain("CommandDialog");
        expect(appShell).toContain("min-h-10");
        expect(appShell).not.toContain("SidebarProvider");
    });

    it("gives compact form inputs a visible single-border focus treatment", () => {
        const input = read("apps/web/components/ui/input.tsx");
        expect(input).toContain("min-h-9");
        expect(input).toContain("focus-visible:border-ring");
        expect(input).toContain("focus-visible:ring-0");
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
        for (const legacyClass of [
            "bg-black",
            "border-white",
            "text-neutral-",
            "text-[9px]",
            "text-[10px]",
            "text-[11px]",
        ]) {
            expect(feed).not.toContain(legacyClass);
        }
    });


    it("keeps workspace and project creation dialogs consistent and stateful", () => {
        const dialog = read("apps/web/components/DialogWrapper.tsx");
        const workspaceDialog = read("apps/web/components/workflow/workspace/CreateWorkspaceDialog.tsx");
        const projectDialog = read("apps/web/components/workflow/CreateWorkflowDialog.tsx");
        const workflowProvider = read("apps/web/providers/WorkflowProvider.tsx");
        const workspaceProvider = read("apps/web/providers/WorkspaceProvider.tsx");

        expect(dialog).toContain("border-border bg-background");
        expect(dialog).toContain("text-foreground");
        expect(workspaceDialog).toContain('id="workspace-name"');
        expect(workspaceDialog).toContain("description");
        expect(workspaceDialog).toContain("isCreating");
        expect(projectDialog).toContain("Create a project");
        expect(projectDialog).toContain("createWorkflow(workspaceId ?? null)");
        expect(workflowProvider).toContain("Promise<WorkflowType | null>");
        expect(workspaceProvider).toContain("Promise<boolean>");
        expect(workspaceProvider).toContain("removeWorkflowFromWorkspaces");
        expect(workspaceProvider).toContain("type: WorkflowActionType.UPDATE_WORKFLOW");
        expect(workflowProvider).toContain("WorkflowActionType.ADD_WORKFLOW");
        expect(workflowProvider).toContain("Promise<boolean>");
    });

    it("keeps the workflow editor independent from the main application sidebar", () => {
        const editorLayout = read("apps/web/app/(editor)/layout.tsx");
        const sidebar = read("apps/web/components/ui/sidebar.tsx");
        const editor = read("apps/web/components/workflow/editor/Editor.tsx");
        const loader = read("apps/web/components/workflow/editor/EditorLoader.tsx");

        expect(editorLayout).not.toContain("AppSidebar");
        expect(editorLayout).not.toContain("SidebarInset");
        expect(sidebar).toContain("SIDEBAR_COOKIE_NAME");
        expect(sidebar).toContain("savedState !== 'true' && savedState !== 'false'");
        expect(sidebar).toContain("window.setTimeout(() =>");
        expect(editor).not.toContain("setTimeout(() => {");
        expect(editor).toContain("const handleSelectionChange = useCallback(");
        expect(editor).toContain("useOnSelectionChange({ onChange: handleSelectionChange })");
        expect(editor).toContain('color="var(--border)"');
        expect(loader).toContain('aria-label="Loading workflow editor"');
        expect(loader).toContain("bg-background");
    });

    it("provides reusable project settings, editor actions, and template entry points", () => {
        const settings = read("apps/web/components/workflow/WorkflowSettingsDialog.tsx");
        const creation = read("apps/web/components/workflow/CreateWorkflowDialog.tsx");
        const topMenu = read("apps/web/components/workflow/editor/menu/EditorTopMenu.tsx");
        const rightMenu = read("apps/web/components/workflow/editor/menu/EditorRightMenu.tsx");
        const tooltip = read("apps/web/components/workflow/ToolTipButton.tsx");
        const layout = read("apps/web/components/workflow/editor/layout/EditorLayout.tsx");
        const editor = read("apps/web/components/workflow/editor/Editor.tsx");
        const actionRegistry = read("apps/web/constants/editor-action-registry.ts");

        expect(settings).toContain("workflowTemplates.create");
        expect(settings).toContain("useState(workflow.name)");
        expect(settings).toContain("onTemplateSaved");
        expect(creation).toContain("workflowTemplates.list");
        expect(creation).toContain("newWorkflow.general.template");
        expect(topMenu).toContain("CommandDialog");
        expect(topMenu).toContain("Ctrl/⌘ + K");
        expect(topMenu).toContain("Fit graph to view");
        expect(topMenu).toContain("Project settings");
        expect(topMenu).toContain('aria-label="Project menu"');
        expect(topMenu).toContain('projectMenuOpen');
        expect(topMenu).toContain('canvasMenuOpen');
        expect(topMenu).toContain('toolsMenuOpen');
        expect(topMenu.match(/<SurfaceMenu/g)).toHaveLength(3);
        expect(actionRegistry).toContain("openMenu?: (menuId: string) => void");
        expect(actionRegistry).toContain("case 'menu':");
        expect(rightMenu).toContain("editorActionRegistry.workflowIntegrity");
        expect(editor).toContain("workflowsDispatcher({");
        expect(rightMenu).toContain("disabled={!action.enabled}");
        expect(tooltip).toContain("export function EditorTooltip");
        expect(tooltip).toContain("description?: string");
        expect(layout).toContain("TooltipProvider");
    });

    it("keeps editor panel rendering isolated behind memoized panel boundaries", () => {
        const sidebar = read("apps/web/components/workflow/editor/layout/Sidebar.tsx");
        const panel = read("apps/web/components/workflow/editor/layout/panels/PanelContainer.tsx");

        expect(sidebar).toContain("const EditorSidebar = memo(EditorSidebarComponent)");
        expect(sidebar).toContain("position === 'left' ? state.activeLeftPanel : state.activeRightPanel");
        expect(panel).toContain("export const PanelContainer = memo(PanelContainerComponent)");
        expect(panel).toContain("useStore(uiStore, (state) => state.closePanel)");
        expect(panel).toContain("getPanelById(panelId)");
    });

    it("limits editor panel subscriptions to panel-specific graph slices", () => {
        const componentLibrary = read("apps/web/components/workflow/editor/Panel/templates/NodeTemplatePanel.tsx");
        const nodeConfig = read("apps/web/components/workflow/editor/Panel/NodeConfigPanel.tsx");
        const navigator = read("apps/web/components/workflow/editor/Panel/NodesInspector.tsx");

        expect(componentLibrary).toContain("useShallow");
        expect(componentLibrary).not.toContain("const graph = useStore(graphStore");
        expect(nodeConfig).toContain("selectedNodeParts");
        expect(nodeConfig).toContain("useShallow");
        expect(nodeConfig).not.toContain("const graph = useStore(graphStore");
        expect(navigator).toContain("useShallow");
        expect(navigator).toContain("GraphNavigatorItem = memo");
        expect(navigator).toContain("nodeStatus[node.id] ?? 'idle'");
    });

    it("does not recompute workflow validation for node-position-only edits", () => {
        const validation = read("apps/web/providers/ValidationContext.tsx");

        expect(validation).toContain("useStoreWithEqualityFn");
        expect(validation).toContain("before.config === after.config");
        expect(validation).toContain("before.type === after.type");
        expect(validation).toContain("position-only graph edits");
        expect(validation).not.toContain("from 'lodash'");
    });

    it("uses one droppable target per workspace card and semantic card styling", () => {
        const card = read("apps/web/components/workflow/workspace/WorkspaceCard.tsx");
        const group = read("apps/web/components/workflow/workspace/WorkspaceGroup.tsx");
        const container = read("apps/web/components/workflow/workspace/WorkspaceContainer.tsx");
        const skeleton = read("apps/web/components/workflow/WorkflowLoadingSkeleton.tsx");

        expect(card).not.toContain("useDroppable");
        expect(group).toContain("useDroppable({ id })");
        expect(container).not.toContain("setWorkflowInWorkspace(workflowId");
        expect(container).toContain("await assignWorkflow(workflowId, targetWorkspaceId, sourceWorkflow)");
        expect(container).toContain("workflows.filter(wf => !assignedWorkflowIds.has(wf.id))");
        expect(group).toContain("border-border bg-card/60");
        expect(skeleton).toContain("bg-card/60");
        expect(skeleton).not.toContain("bg-neutral-800");
    });


    it("uses one reusable dialog and sheet surface with extensible header and footer slots", () => {
        const dialog = read("apps/web/components/DialogWrapper.tsx");
        const sheet = read("apps/web/components/SurfaceSheet.tsx");
        const menuItem = read("apps/web/components/workflow/editor/menu/EditorMenuItem.tsx");
        const menuSurface = read("apps/web/components/SurfaceMenu.tsx");
        const settings = read("apps/web/components/workflow/WorkflowSettingsDialog.tsx");

        expect(dialog).toContain("headerContent?: React.ReactNode");
        expect(dialog).toContain("footerContent?: React.ReactNode");
        expect(sheet).toContain("headerContent?: React.ReactNode");
        expect(sheet).toContain("footerContent?: React.ReactNode");
        expect(read("apps/web/components/ui/sheet.tsx")).not.toContain("z-50 hidden bg-black/50");
        expect(menuItem).toContain("DropdownMenuItem");
        expect(menuItem).toContain("title={description}");
        expect(menuItem).toContain("onSelect={onSelect}");
        expect(menuSurface).toContain("DropdownMenuTrigger");
        expect(menuSurface).toContain("title={description}");
        expect(menuSurface).not.toContain("EditorTooltip");
        expect(settings).toContain("<DialogWrapper");
        expect(settings).not.toContain("<DialogContent");
    });

    it("persists application-wide tooltip verbosity preferences", () => {
        const provider = read("apps/web/providers/TooltipPreferencesProvider.tsx");
        const tooltip = read("apps/web/components/workflow/ToolTipButton.tsx");
        const tooltipPrimitive = read("apps/web/components/ui/tooltip.tsx");
        const settings = read("apps/web/components/settings/TooltipPreferencesSettings.tsx");
        const page = read("apps/web/app/(root)/dashboard/(settings)/settings/page.tsx");

        expect(provider).toContain("'off' | 'standard' | 'verbose'");
        expect(provider).toContain("localStorage");
        expect(tooltip).toContain("preference === 'off'");
        expect(tooltip).toContain("preference === 'verbose'");
        expect(tooltipPrimitive).toContain("preference === 'off'");
        expect(settings).toContain("setPreference(option.value)");
        expect(page).toContain("TooltipPreferencesSettings");
    });

    it("supports project templates scoped to selected owned workspaces", () => {
        const schema = read("packages/db/src/schemas/workflowTemplateSchema.ts");
        const repository = read("packages/db/src/repository/workflow.repository.ts");
        const controller = read("apps/api/src/controllers/workflow-template.controller.ts");
        const settings = read("apps/web/components/workflow/WorkflowSettingsDialog.tsx");
        const createDialog = read("apps/web/components/workflow/CreateWorkflowDialog.tsx");
        const workspaceDetail = read("apps/web/components/workflow/workspace/WorkspaceDetailView.tsx");
        const workflowProvider = read("apps/web/providers/WorkflowProvider.tsx");

        expect(schema).toContain("isWorkspaceScoped");
        expect(schema).toContain("workspaceIds");
        expect(repository).toContain("validateTemplateWorkspaces");
        expect(repository).toContain("Workflow template is not available in the selected workspace");
        expect(controller).toContain("updateWorkflowTemplateController");
        expect(settings).toContain("Use this project as a template");
        expect(settings).toContain("Limit this template to selected workspaces");
        expect(createDialog).toContain("template.workspaceIds?.includes(workspaceId)");
        expect(createDialog).toContain("createWorkflow(workspaceId ?? null)");
        expect(createDialog).toContain("setWorkflowInWorkspace(created.id, workspaceId, created)");
        expect(workspaceDetail).toContain("<CreateWorkflowDialog workspaceId={workspaceId} />");
        expect(workflowProvider).toContain("workspaceId !== undefined ? workspaceId : newWorkflow.general.workspaceId");
    });

    it("routes editor actions through bounded undo history and implemented project operations", () => {
        const graphStore = read("apps/web/stores/workflow/graphStore.ts");
        const topMenu = read("apps/web/components/workflow/editor/menu/EditorTopMenu.tsx");
        const leftMenu = read("apps/web/components/workflow/editor/menu/EditorLeftMenu.tsx");
        const repository = read("packages/db/src/repository/workflow.repository.ts");
        const routes = read("apps/api/src/routes/workflow.routes.ts");

        expect(graphStore).toContain("HISTORY_LIMIT = 100");
        expect(graphStore).toContain("undo: () => set");
        expect(graphStore).toContain("redo: () => set");
        expect(topMenu).toContain("handleExport");
        expect(topMenu).toContain("handleImport");
        expect(topMenu).toContain("handleDuplicate");
        expect(leftMenu).toContain("EditorHelpSheet");
        expect(topMenu).not.toContain("EditorHelpSheet");
        expect(repository).toContain("export async function duplicateWorkflow");
        expect(routes).toContain('router.post("/:workflowId/duplicate"');
    });

});


describe("editor interaction and settings contracts", () => {
    it("keeps interactive hover and focus states neutral while preserving decorative signal color", () => {
        const css = read("apps/web/app/globals.css");
        const button = read("apps/web/components/ui/button.tsx");
        const input = read("apps/web/components/ui/input.tsx");
        const dropdown = read("apps/web/components/ui/dropdown-menu.tsx");
        const select = read("apps/web/components/ui/select.tsx");

        expect(css).toContain("--accent: oklch(0.925 0 0)");
        expect(css).toContain("--ring: oklch(0.34 0 0)");
        expect(css).toContain("--signal: oklch(");
        expect(button).toContain("hover:bg-accent");
        expect(input).toContain("focus-visible:border-ring");
        expect(dropdown).toContain("focus:bg-accent");
        expect(select).toContain("focus:bg-accent");
        expect(css).not.toMatch(/--(?:accent|ring):[^;]*\b(?:245|250)\b/);
    });

    it("portals nested dropdown content above its parent menu", () => {
        const dropdown = read("apps/web/components/ui/dropdown-menu.tsx");
        expect(dropdown).toContain("function DropdownMenuSubContent");
        expect(dropdown).toContain("z-[120]");
        expect(dropdown).toContain("<DropdownMenuPrimitive.Portal>");
    });

    it("uses an explicit canvas drop target and a visible portal drag overlay", () => {
        const editor = read("apps/web/components/workflow/editor/Editor.tsx");
        const dnd = read("packages/ui/src/components/drag-and-drop/DndProvider.tsx");
        const droppable = read("packages/ui/src/components/drag-and-drop/DroppableWrapper.tsx");

        expect(editor).toContain('id="editor-canvas"');
        expect(editor).toContain("data-editor-canvas-surface");
        expect(editor).toContain("project({");
        expect(editor).toContain("renderOverlay");
        expect(dnd).toContain("<DragOverlay");
        expect(dnd).toContain("createPortal");
        expect(dnd).toContain("getDropPoint");
        expect(droppable).toContain("border-foreground/40");
    });

    it("does not fake reveal or copy capabilities for write-only vault secrets", () => {
        const vaultPage = read("apps/web/app/(root)/dashboard/(settings)/settings/vault/page.tsx");
        const vaultController = read("apps/api/src/controllers/vault.controllers.ts");
        const provider = read("apps/web/providers/VaultProvider.tsx");

        expect(vaultPage).toContain("Write-only");
        expect(vaultPage).toContain("AES-256-GCM");
        expect(vaultPage).toContain("AlertDialogAction");
        expect(vaultPage).not.toContain("sk_live_v1_");
        expect(vaultPage).not.toContain("navigator.clipboard");
        expect(vaultPage).not.toContain("<Eye");
        expect(vaultController).toContain("res.json({ name: secret.name })");
        expect(provider).toContain("Promise<boolean>");
    });

    it("shows only real connector catalog entries and labels incomplete connection flows", () => {
        const integrations = read("apps/web/app/(root)/dashboard/(settings)/settings/integrations/page.tsx");

        expect(integrations).toContain("SUPPORTED_PLATFORMS");
        expect(integrations).toContain("Connection flow not enabled yet");
        expect(integrations).toContain("Connection setup planned");
        expect(integrations).toContain("No managed connections");
        expect(integrations).toContain("Planned");
        expect(integrations).not.toContain("MOCK_ACTIVE_CONNECTIONS");
        expect(integrations).not.toContain("Personal GitHub Repo");
        expect(integrations).not.toContain("Lazarus Production API");
    });

    it("uses readable category-specific node surfaces in both themes", () => {
        const utilities = read("apps/web/lib/utils.ts");
        const dynamicNode = read("apps/web/components/workflow/editor/nodes/DynamicNode.tsx");
        const triggerNode = read("apps/web/components/workflow/editor/nodes/TriggerNode.tsx");

        expect(utilities).toContain("border-emerald-700/30 dark:border-emerald-300/25");
        expect(utilities).toContain("bg-sky-500/12 dark:bg-sky-400/10");
        expect(utilities).toContain("text-amber-800 dark:text-amber-300");
        expect(dynamicNode).toContain("color.border");
        expect(dynamicNode).toContain("color.bg");
        expect(triggerNode).toContain("getNodeColor('Trigger.Webhook')");
        expect(triggerNode).not.toContain("bg-neutral-900/70");
        expect(triggerNode).not.toContain("border-neutral-800");
    });

    it("isolates editor panel failures and provides a retry path", () => {
        const panel = read("apps/web/components/workflow/editor/layout/panels/PanelContainer.tsx");
        expect(panel).toContain("class PanelErrorBoundary");
        expect(panel).toContain("getDerivedStateFromError");
        expect(panel).toContain("Retry panel");
        expect(panel).toContain("componentDidCatch");
    });
});
