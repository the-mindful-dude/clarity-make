# Workspace

The workspace module owns workspace identity, workspace membership roles,
workspace invitations, membership administration, and project-access policy.

## Public exports

- `@repo/workspace`: domain contracts and module registration.
- `@repo/workspace/client`: browser-safe domain contracts and registration.
- `@repo/workspace/server`: server-side domain contracts and registration.

## Role policy

| Action | Admin | Editor | Viewer |
| --- | --- | --- | --- |
| Read workspace and projects | Yes | Yes | Yes |
| Edit projects | Yes | Yes | No |
| Create/delete projects | Yes | No | No |
| Manage workspace and members | Yes | No | No |

All project access is resolved through an active workspace membership. An
active organization membership is also required, but an organization role
(including Owner or Admin) does not bypass workspace membership. Role changes
apply to every project in the workspace; project-specific roles, ACLs, and
membership overrides are not part of the initial model.

Workspace invitations can be issued only for active organization members and
can assign Admin, Editor, or Viewer. Invitation acceptance rechecks organization
membership and the invited email. Workspace creation requires an active
organization membership and the `organization.create_workspace` decision.
The application layer obtains these trusted facts from the organization module;
clients cannot provide them. This module does not import or query another
domain module.

## Boundaries

The module depends only on `@repo/core`. It does not import the organization
or projects modules, persistence packages, authentication SDKs, or application
frameworks. The application composition layer coordinates domain contracts.
