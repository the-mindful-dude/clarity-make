# Neuron Runtime â€” Remediation Backlog (TODO)

**Status:** audit-complete; remediation not started for the findings below.
**Branch / HEAD:** `refactor/module-boundaries-cleanup` / `a4e747035b04805e02c7edd0b7db06383ce80617`.
**Source of truth:** `.agents/ledger.yaml` holds task state, commits, and approvals. This file is the human-readable audit and remediation backlog required by D-16. It does not replace the ledger.
**Audit origins:** T-200 (architecture map), T-201 (frontend defects), T-202 (backend/baseline), T-203 (UI/UX), T-204 (foundation/deployment), T-205 (security), T-206 (performance), T-207 (architecture review). Every finding below cites `[T-2xx:report-line] source-path:line`.

---

## 1. How to read and execute this backlog

- **Priorities:** `P0` blocks security, data-integrity, or architecture acceptance and must gate release; `P1` blocks correctness of a core user-facing or operational flow; `P2` is measurable quality/copy/layout/resource work; `P3` is deferred or approval-gated opportunity.
- **Status tags:** `[DEFECT]` observed breakage; `[CORRECTION]` required correction to prior work or stale contract; `[FEATURE]` planned capability, not an observed defect; `[COPY/LAYOUT]` user-visible wording/layout work; `[RESOURCE]` rerender/state/timer/resource criterion; `[DECISION]` needs a ruling or ADR; `[VERIFY]` needs measurement or confirmation before edit.
- **Evidence rule:** a citation is the audit's observation at HEAD. Do not treat an audit's inference a¶»§q«^