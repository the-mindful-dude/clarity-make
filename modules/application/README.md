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

The server-only API facade authenticates each Organization command and resolves the actor's current Organization role from persisted membership. It exposes role changes, member removal, ownership transfer, invitation issuance, invitation revocation, and invitation acceptance. Actor identity and authorization role are never accepted from request payloads. Invitation acceptance derives the user ID, email, and verified-email state exclusively from the authenticated provider result; an unverified or missing provider email is rejected. Invitation issuance returns the bearer token once to the trusted application caller; delivery remains an application-owned integration and tokens must not be logged or persisted.

The same server-only facade exposes Workspace membership role changes/removal and invitation issuance/revocation/acceptance. Each management operation authenticates the request and resolves its actor context from persisted Workspace/Organization membership; invitation acceptance uses only provider-verified identity claims. The caller-supplied Organization ID is additionally fenced by composite Workspace/Organization persistence predicates and database constraints. Expected-role predicates remain concurrency guards, not authorization evidence. Workspace invitation and membership mutations append typed audit events to the transactional outbox and immutable event log in the same transaction as their domain writes; audit payloads omit bearer tokens and invitation email addresses, and an audit append failure aborts the mutation. PostgreSQL integration tests cover Workspace tenant constraints, invitation lifecycle, and membership audit history. Broader cross-tenant scenarios through the complete API composition boundary remain outstanding.

## Scheduled invitation expiry maintenance

The server-only `@repo/application/server` and `@repo/application/api` entry points expose `createPostgresInvitationExpiryMaintenance(persistence)`. A deployment scheduler can construct this worker with the application's PostgreSQL persistence adapter and invoke `run({ limit })` on a fixed schedule. The default batch size is 100 per domain and the hard maximum is 500. The worker processes Organization and Workspace batches sequentially, reports per-domain and total counts, validates limits, and returns structured failures without leaking exception details. It intentionally does not create in-process timers or run maintenance during user requests: scheduling, authentication of the scheduler invocation, and operational alerting belong to the deployment's worker/cron configuration. Concurrent invocations are safe because each repository uses database-clock eligibility and `FOR UPDATE SKIP LOCKED`; each domain batch and its audit events commit atomically. If the second domain fails after the first commits, the next run safely continues with remaining pending rows.

## Tests

Integration tests prove that independent domain modules register through core and exchange context through a versioned core event without a sibling-module import. API composition tests cover persisted Organization and Workspace role resolution, fail-closed authorization, membership changes, invitation lifecycle, and provider-verified acceptance; provider adapter tests cover verified and unverified email mapping.
