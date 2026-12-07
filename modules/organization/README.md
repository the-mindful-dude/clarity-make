# Organization

The organization module owns organization identity, membership roles, invitation
lifecycle, owner transfer, and organization-level authorization policy.

## Public exports

- `@repo/organization`: domain contracts and module registration.
- `@repo/organization/client`: browser-safe domain contracts and registration.
- `@repo/organization/server`: server-side domain contracts and registration.

## Role policy

| Action | Owner | Admin | Member |
| --- | --- | --- | --- |
| Read organization | Yes | Yes | Yes |
| Update organization | Yes | Yes | No |
| Create workspace | Yes | Yes | No |
| Invite/manage non-owner members | Yes | Yes | No |
| Delete organization | Yes | No | No |
| Transfer ownership | Yes | No | No |
| Manage the current owner | No | No | No |

Organization invitations may assign Admin or Member, never Owner. Ownership
transfer is a distinct owner-only operation. Organization membership does not
grant workspace or project access; a separate active workspace membership is
required.

## Boundaries

The module depends only on `@repo/core`. It does not import the workspace or
projects modules, persistence packages, authentication SDKs, or application
frameworks. Persistence and trusted actor resolution are application and
infrastructure responsibilities.
