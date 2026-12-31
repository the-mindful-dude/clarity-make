# Operational health monitoring

Clarity exposes an authenticated aggregate health snapshot and a Prometheus scrape endpoint from the API process.

## Enable the endpoint

Configure both environment variables on the API deployment:

- `OPERATIONAL_HEALTH_TOKEN`: dedicated high-entropy bearer credential (minimum 32 characters).
- `SECRET_ENCRYPTION_ACTIVE_KEY_ID`: active secret-encryption key identifier used by the key-rotation inventory.

The API mounts the endpoints only when both values are present:

- `GET /internal/ops/health`: JSON snapshot for authenticated operators.
- `GET /internal/ops/metrics`: Prometheus text exposition format 0.0.4.

Both routes share the same authentication and rate limit. Responses are marked `no-store`. Missing/invalid credentials return 401; an unavailable health reader returns 503. Do not expose these internal routes directly to public clients.

The metrics endpoint publishes numeric aggregate gauges for event-outbox, invitation-delivery, projection-rebuild, key-rotation, legacy-secret inventory, and runtime-execution reconciliation. Runtime reconciliation includes a separate cancelled-execution cleanup backlog count, retry depth, maximum failure depth, and oldest cleanup age; these are distinct from active provider-state reconciliation metrics. Active operational signals publish observed and threshold gauges with bounded labels (`component`, `code`, `severity`). It does not publish execution, workflow, tenant, provider-instance, event-payload, credential, or lease-token identifiers.

## Prometheus scrape configuration

Keep the bearer credential in a mounted secret file readable by the Prometheus process; do not put it in a checked-in configuration file.

```yaml
scrape_configs:
  - job_name: clarity-api
    metrics_path: /internal/ops/metrics
    scheme: https
    scrape_interval: 30s
    scrape_timeout: 10s
    static_configs:
      - targets:
          - api.internal.example:5000
    authorization:
      type: Bearer
      credentials_file: /etc/prometheus/secrets/clarity-ops-token
```

For local development over HTTP, use the local API address and `scheme: http`. Restrict network access to the operations route at the ingress/firewall layer as well as application authentication.

## Alert rules

The health gauge is `1` when the consolidated snapshot is healthy and `0` when one or more signals are active. A signal series is emitted only while that signal is active; its observed value is compared against the configured threshold.

```yaml
groups:
  - name: clarity-operational-health
    rules:
      - alert: ClarityOperationalHealthDegraded
        expr: clarity_operational_health_status == 0
        for: 2m
        labels:
          severity: warning
        annotations:
          summary: Clarity operational health is degraded
          description: One or more worker or runtime reconciliation health thresholds are exceeded.

      - alert: ClarityOperationalHealthScrapeMissing
        expr: up{job="clarity-api"} == 0
        for: 2m
        labels:
          severity: critical
        annotations:
          summary: Clarity operational metrics cannot be scraped
          description: Check API availability, routing, bearer-secret mounting, and scrape configuration.

      - alert: ClarityOperationalHealthSampleStale
        expr: time() - clarity_operational_health_last_sample_timestamp_seconds > 120
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: Clarity operational health sample is stale
          description: The API is serving a health sample older than the expected scrape window.

      - alert: ClarityOperationalHealthCriticalSignal
        expr: |
          clarity_operational_health_signal_observed{severity="critical"}
          > on (component, code, severity)
          clarity_operational_health_signal_threshold{severity="critical"}
        for: 1m
        labels:
          severity: critical
        annotations:
          summary: Clarity reports a critical operational signal
          description: Inspect the component and signal code labels and the authenticated JSON health snapshot.
```

Route these alerts through the organization's existing Alertmanager receivers and escalation policy. Clarity intentionally does not send notifications itself; the monitoring platform owns delivery, deduplication, routing, and escalation.

## Threshold configuration

Optional deployment overrides are parsed strictly at API startup:

| Variable | Default | Constraint |
|---|---:|---|
| `OPERATIONAL_HEALTH_RECONCILIATION_DUE_AGE_WARNING_MS` | `300000` | Positive safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_RETRYING_WARNING_COUNT` | `10` | Non-negative safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_MAX_FAILURE_WARNING_COUNT` | `5` | Non-negative safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_AGE_WARNING_MS` | `300000` | Positive safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_COUNT_WARNING_COUNT` | `0` | Non-negative safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_RETRYING_WARNING_COUNT` | `5` | Non-negative safe integer |
| `OPERATIONAL_HEALTH_RECONCILIATION_CLEANUP_MAX_FAILURE_WARNING_COUNT` | `5` | Non-negative safe integer |

Malformed values fail startup rather than silently reverting to defaults. A zero count threshold is valid and signals any observed retry/failure count.

## Operational notes

- Alertmanager notification delivery must be configured separately; this document does not imply that alerts are delivered until a receiver and route are configured and tested.
- The API's consolidated reader fails closed. A database/read failure produces HTTP 503 rather than a partial or stale success response.
- The scrape endpoint uses the same rate limit as the JSON endpoint. Keep the scrape interval at a sensible cadence and avoid high-frequency polling.
- Metrics are aggregate snapshots, not a replacement for execution-level diagnostics. Use authenticated application APIs and existing logs for incident investigation.
- Xiron remains a replaceable runtime provider. These metrics observe Clarity's reconciliation of provider execution outcomes; they do not move workflow durability or retry ownership into Clarity.
