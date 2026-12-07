# Clarity Make

Clarity Make is a visual studio and control plane for composing and operating software systems built from Neuron Capabilities and Assemblies.

Clarity provides visual Assembly authoring, reusable Capabilities and Assemblies, organization/workspace collaboration, an AI engineering agent, GitHub source synchronization, deployment management, and execution observability. Neuron owns Assembly compilation and execution; Clarity does not maintain a second workflow runtime.

## Project direction

- [Product vision](docs/VISION.md)
- [Target architecture](docs/architecture/TARGET_ARCHITECTURE.md)
- [Engineering agent rules](AGENTS.md)

## Repository boundaries

- `apps/web is the frontend route and presentation shell.
- `apps/api is the HTTP transport shell.
- `modules contains product/domain modules and application composition.
- `packages contains technology and infrastructure packages.
- `modules/core is the only module layer allowed to adapt workspace packages.
- `modules/application is the business-facing facade used by app shells.
- New product logic must not be added directly to app route handlers or shared package folders.

The repository is establishing its target module boundaries incrementally. Existing application flows remain in place while the new architecture is introduced, and the public documentation describes stable product and architecture contracts.

## Development

The repository uses pnpm workspaces and requires the Node.js version declared in the root `package.json.

~~~bash
pnpm install
pnpm check-types
pnpm lint
pnpm test
pnpm build
~~~

Use the environment variables documented by the application and the root environment example. Build-time placeholders must never be used as production credentials.

## Neuron

Neuron is developed separately at [neuron-runtime/neuron](https://github.com/neuron-runtime/neuron). Clarity integrates through Neuron's supported public contracts. Pin the version used for each Assembly build and deployment, and do not depend on Neuron internal packages or Go implementation details.
