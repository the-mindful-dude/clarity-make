import { describe, expect, it } from 'vitest';
import { getBreadcrumbLabel } from '@/lib/navigation/breadcrumbs';

describe('breadcrumb labels', () => {
    it('uses readable names for known route segments', () => {
        expect(getBreadcrumbLabel('dashboard')).toBe('Dashboard');
        expect(getBreadcrumbLabel('workflows')).toBe('Workflows');
        expect(getBreadcrumbLabel('settings')).toBe('Settings');
        expect(getBreadcrumbLabel('system-settings')).toBe('System Settings');
    });

    it('replaces workflow and execution identifiers with resource labels', () => {
        const uuid = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
        expect(getBreadcrumbLabel(uuid, 'workflows')).toBe('Workspace');
        expect(getBreadcrumbLabel(uuid, 'executions')).toBe('Execution');
    });

    it('labels other opaque identifiers generically while preserving short slugs', () => {
        expect(getBreadcrumbLabel('0123456789abcdefghijklmn', 'settings')).toBe('Details');
        expect(getBreadcrumbLabel('team-alpha')).toBe('Team Alpha');
    });
});
