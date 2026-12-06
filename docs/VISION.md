# Clarity Make — Product Vision

## Purpose

Clarity Make is a visual studio and control plane for composing, operating, and managing software systems built from reusable Neuron Capabilities and Assemblies.

Clarity is where people and teams describe what they want to build, compose reusable building blocks, collaborate, ask an AI agent to make changes, manage source control, and operate deployments. Neuron is the execution and composition foundation. Clarity does not maintain a competing workflow runtime.

## Product model

- **Organization** is the collaboration and ownership boundary for people, workspaces, projects, connections, and policies.
- **Workspace** is an organizational space for grouping projects and controlling access.
- **Project** is the durable Clarity container for an Assembly, its source revisions, editor layout, build history, and deployment references.
- **Assembly** is the executable composition authored by a project and built for Neuron.
- **Capability** is a typed logical operation that an Assembly can invoke.
- **Capability Runtime** is the implementation and execution mechanism required by a Capability. It is a dependency of the Capability, not a visual workflow primitive.
- **Reusable Assembly** is a versioned composition that can be included in another design through a supported composition strategy.
- **Agent** is an authorized collaborator that can plan and carry out project work through explicit tools. It is not merely a question-answering interface.

## What Clarity provides

### Visual authoring

The editor makes Neuron Assemblies understandable and editable through a visual composition experience. Users can discover Capabilities, configure typed inputs and outputs, connect bindings, inspect validation, and build a portable Assembly.

Editor layout and presentation metadata are separate from the executable Assembly definition. An exported Assembly must remain usable without the Clarity editor.

### Reusable building blocks

Clarity provides curated Capabilities and reusable Assemblies with versioned contracts, documentation, examples, and publisher information. Organizations can maintain private catalogues. Users can also build and publish custom components through a controlled development and review process.

### AI-assisted engineering

The Clarity agent can interpret a request, inspect project context, search catalogues, propose an implementation plan, edit an Assembly draft, validate it, build it, and report the outcome. It can later help create custom Capability implementations in an isolated development flow.

Agent actions are bounded by the same organization, workspace, project, connection, and deployment permissions as human actions. Changes are observable, versioned, attributable, and reversible. Sensitive or consequential operations require approval.

### Collaboration

Organizations contain members and workspaces. Workspaces contain projects and can define membership, access, and settings. Permissions are enforced by the application and data layer, not by hiding UI controls.

### Source control and portability

A user can connect GitHub, create or attach a repository to a project, and synchronize project source and Clarity editor metadata. A synchronized project remains ordinary source that can be reviewed and built independently.

### Deployment and operations

Clarity manages deployment targets and versions while Neuron executes the built Assembly. Managed and self-hosted Neuron targets should use the same Clarity deployment contract. Execution history, events, logs, and results are presented through a consistent operations experience.

## Product principles

1. **Neuron owns execution.** Clarity must not grow a second workflow runtime, scheduler, or Capability execution protocol.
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
