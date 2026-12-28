const ROUTE_LABELS: Record<string, string> = {
    dashboard: 'Dashboard',
    workflows: 'Workflows',
    executions: 'Executions',
    schedules: 'Schedules',
    settings: 'Settings',
    integrations: 'Integrations',
    vault: 'Vault',
};

export function getBreadcrumbLabel(segment: string, previousSegment?: string): string {
    const isIdentifier =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment) ||
        (segment.length >= 24 && /^[A-Za-z0-9_-]+$/.test(segment));

    if (isIdentifier) {
        if (previousSegment === 'workflows') return 'Workspace';
        if (previousSegment === 'executions') return 'Execution';
        return 'Details';
    }

    return ROUTE_LABELS[segment.toLowerCase()] ??
        segment.replace(/[-_]/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}
