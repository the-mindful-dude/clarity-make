# @repo/application

The only composition root for product domain modules and the stable app-facing facade.

## Public entry points

- `@repo/application/web`: browser-safe facade contract for the Next.js shell.
- `@repo/application/api`: server-side composition factory and API application contract.
- `@repo/application/client`: browser-safe facade contract.
- `@repo/application/server`: server-side facade and composition factory.
- `@repo/application`: browser-safe common facade types only.

## Responsibilities

Registers public domain module descriptors through `@repo/core`, binds injected authentication, persistence, project-access and workspace-access ports, bridges the generic actor-context-established event, and exposes the web/API application facades without provider implementation details. Application composition owns wiring, not domain policy. Domain modules do not import one another.

## API membership and invitation operations

The server-only API facade authenticates Organization and Workspace commands and resolves management roles from persisted membership. Invitation acceptance derives identity and verified email exclusively from provider-verified claims. Existing issuance returns its bearer token once to the trusted caller; tokens must never be logged or written to audit events.

## Scheduled invitation expiry maintenance

The server-only API exposes a bounded PostgreSQL expiry worker. It processes Organization and Workspace batches sequentially and uses database-clock expiry and `FOR UPDATE SKIP LOCKED`. Scheduler invocation, authentication and alerting remain deployment responsibilities.

## Encrypted invitation delivery foundation

Core now exposes transaction-bound durable delivery-intent storage and a lease-based dispatcher. Issuance integration must encrypt `{ recipientEmail, invitationToken }` with purpose `invitation-delivery`, tenant ID, resource type `organization-invitation` or `workspace-invitation`, invitation ID and exact invitation expiry. It must insert the ciphertext intent using the same `PersistenceSession` that creates the invitation and audit records. Revocation must call `cancelForResource`. The worker requires an idempotent transport keyed by intent ID. This repository layer is not yet wired into domain issuance flows; production delivery remains disabled until integration, a managed KMS/HSM provider and an approved transport are configured.

## Tests

API composition and domain tests cover persisted-role authorization, membership changes, invitation lifecycle, provider-verified acceptance and tenant isolation. Core delivery tests cover delivery, retry, terminal failure, malformed payloads, lease recovery and fencing.
