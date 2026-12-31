# Web application shell

This Next.js application owns routes, layouts, visual components, accessibility, responsive behavior, and presentation-only interaction state.

It must not become the home of product domain logic.

## Dependency rules

- Feature and domain operations are exposed through `modules/application/web.
- Do not import domain modules or workspace packages directly.
- Do not call database repositories, auth SDKs, Neuron clients, or provider SDKs from pages/components.
- Keep route loading and transport concerns thin; application services own use cases and data access.
- React, Next.js, presentation utilities, icons, and approved design-system components are presentation dependencies.

The module migration is in progress. Do not introduce new direct dependencies while existing consumers are being moved.

## Theme and UI

Use the semantic tokens and theme rules in `docs/architecture/TARGET_ARCHITECTURE.md. Every changed component must work in light and dark themes. Keep styles consistent with the existing Clarity components and avoid raw colors or one-off design systems.

Run the root workspace commands documented in the repository README. Use focused web tests during development and include the full required checks before integration.


## Workspace presentation and metadata editing

The Workspace overview and detail routes are existing parts of the dashboard, not a separate UI system. Workspace actions reuse the established dropdown, dialog, form-field, semantic-token and toast patterns. Metadata editing is exposed from each Workspace's existing action menu and persists through the authenticated Workspace update endpoint; the local Workspace projection is updated only after the server confirms the change. Keep Workspace membership and invitation management in the same dashboard shell and reuse these patterns when those application endpoints are exposed to the web transport.
