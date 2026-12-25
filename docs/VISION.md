# Clarity Make — Product Vision

## Purpose

Clarity Make is a visual studio and control plane for composing, operating, and managing software systems built from reusable Neuron Capabilities and Assemblies.

Clarity is where people and teams describe what they want to build, compose reusable building blocks, collaborate, ask an AI agent to make changes, manage source control, and operate deployments. Neuron is the software-composition framework and project execution foundation. Clarity does not maintain a competing composition or execution runtime.

## Product model

- **Organization** is the collaboration and ownership boundary for people, workspaces, projects, connections, and policies.
- **Workspace** is an organizational space for grouping projects and controlling access.
- **Project** is the durable Clarity container for an Assembly, its source revisions, editor layout, build history, and deployment references.
- **Assembly** is the executable composition authored by a project and built for Neuron.
- **Capability** is a typed logical operation that an Assembly can invoke.
- **Capability Runtime** is the implementation and execution mechanism required by a Capability. It is a dependency of the Capability, not a visual workflow primitive.
- **Reusable Assembly** is a future versioned composition concept. Nested use is deferred until Neuron provides native nested-Assembly support; Clarity does not implement subassembly logic in the initial scope.
- **Agent** is an authorized collaborator that can plan and carry out project work through explicit tools. It is not merely a question-answering interface.

## What Clarity provides

### Visual authoring

The editor makes Neuron Assemblies understandable and editable through a visual composition experience. Users can discover Capabilities, configure typed inputs and outputs, connect bindings, inspect validation, and build a portable Assembly.

Editor layout and presentation metadata are separate from the executable Assembly definition. An exported Assembly must remain usable without the Clarity editor.

### Capability catalogue and future Assembly reuse

Clarity provides curated Capabilities with versioned contracts, documentation, examples, and publisher information. Organizations can maintain private Capability catalogues. Users can also build and publish custom Capabilities through a controlled development and review process.

Reusable Assemblies remain a future catalogue concept. Clarity will not allow one Assembly to contain another, expose subassembly editor nodes, or emulate nested composition through expansion or flattening until Neuron provides native nested-Assembly support. The editor and application contracts must not imply that this capability is available before that dependency is met.

### AI-assisted engineering

The Eve-backed agent can interpret a request, inspect project context, search the Capability catalogue, propose an implementation plan, edit an Assembly draft, validate it, build it, and report the outcome. Eve is isolated behind the framework-neutral `AgentService` contract. It can later help create custom Capability implementations in an isolated development flow.

Agent actions are bounded by the same organization, workspace, project, connection, and deployment permissions as human actions. Changes are observable, versioned, attributable, and reversible. Sensitive or consequential operations require approval.

### Collaboration

Organizations contain Owner, Admin, and Member roles. Workspaces contain Admin, Editor, and Viewer roles and group projects. Project access inherits from the containing workspace; the initial model does not add project-specific role overrides. Permissions are enforced by the application and data layer, not by hiding UI controls.

### Source control and portability

A user can connect GitHub and provision one dedicated repository for each Clarity project. Project source and Clarity editor metadata are synchronized to that repository. Repositories are not shared across projects in the initial model. A synchronized project remains ordinary source that can be reviewed and built independently.

### Deployment and operations

Clarity manages deployment targets and versions while Neuron executes the built Assembly. The first target is a Clarity-operated managed Neuron service shared by Clarity projects through an authenticated gateway; Clarity does not provision a VM/VPS for every project. A single runtime process may serve multiple projects only after the pinned Neuron contract proves tenant isolation, concurrent execution safety, and persistence across service restarts. If that proof fails, keep the shared control plane and gateway but isolate runtime instances rather than sharing unsafe state. Select a storage provider documented by the pinned Neuron revision. Although the upstream architecture documents PostgreSQL storage, PostgreSQL parity is explicitly unverified without a test DSN; do not make it the production default until integration, backup/restore and restart behavior are verified. Use managed PostgreSQL for durable Clarity data; ephemeral service filesystems are for disposable cache/temp data only. A low-cost reference deployment can use Render for managed compute and Neon for PostgreSQL. Render's free web-service tier is suitable only for prototypes that can tolerate idle spin-down, cold starts, ephemeral filesystems, and resource limits; use an always-on paid compute tier when predictable alpha availability is required, and benchmark before sizing. Keep hosting providers replaceable. Execution history, events, logs, and results are presented through a consistent operations experience.

## Product principles

1. **Neuron owns composition and execution.** Clarity must not grow a second Assembly compiler, project runtime, scheduler, or Capability execution protocol.
2. **Contracts before implementation.** Assemblies, Capabilities, module ports, API DTOs, agent events, and deployment artifacts are explicit and versioned.
3. **Portable by default.** Project source and built Assemblies must not depend on a running Clarity web application.
4. **Modular ownership.** Domain modules own their logic, state, query behavior, and contracts. Cross-domain interaction is mediated by core ports and application composition.
5. **Secure multi-tenancy.** Organization and workspace access is enforced on every operation. Secrets never enter Assembly source, Git commits, browser configuration, or model context.
6. **Human-directed automation.** The agent acts within explicit permissions, produces inspectable changes, and requests approval for sensitive operations.
7. **Observable changes.** Manual and agent changes have revisions, attribution, validation, and recovery paths.
8. **Accessible, theme-aware UI.** Every interface supports dark and light themes, keyboard interaction, readable contrast, and responsive layouts.

## Non-goals

- Maintaining or extending the legacy Clarity Runtime and node execution model as a second execution platform.
- Making the Clarity frontend a required dependency for running an Assembly.
- Giving the AI agent unrestricted access to databases, credentials, repositories, or deployment infrastructure.
- Coupling projects to one model provider, hosting provider, or Git hosting provider.
- Treating editor-only layout data as executable Assembly semantics.

## Architectural direction

The target architecture and migration sequence are defined in [TARGET_ARCHITECTURE.md](architecture/TARGET_ARCHITECTURE.md) and [the foundation backlog](../todos/TODO.md). Those documents define implementation boundaries; this vision defines the product direction.

The initial migration is foundation work. Product feature expansion should begin only after module boundaries, application facades, package adapters, API boundaries, and the Neuron integration seam are established and enforced.
