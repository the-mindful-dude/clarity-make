# Tenant-integrity audit

Run from the repository root:

```sh
pnpm --filter @neuron/db db:audit-tenant-integrity
```

The script requires `DATABASE_URL` (loaded from the root environment through
`dotenv/config`). It starts a PostgreSQL transaction, sets that transaction to
`READ ONLY`, applies a 15-second statement timeout, and runs bounded integrity
checks. It emits JSON containing a finding count and up to 20 sample rows per
check. Exit codes are:

- `0`: no findings
- `1`: one or more integrity findings
- `2`: missing configuration or audit execution failure

Checks cover workspace owner references, workflow/workspace tenant alignment,
execution/workflow tenant alignment, execution/workflow-version alignment,
execution-log tuple consistency, deployment/workflow tenant alignment, and
duplicate global-variable keys.

This is an audit only. It does not update, delete, reassign, or otherwise repair
rows. Do not add tenant-composite constraints or run data repair until the
findings have been reviewed against the target database and an explicit
remediation plan has been approved. A clean result is a prerequisite, not a
substitute, for a migration dry run and integration tests.
