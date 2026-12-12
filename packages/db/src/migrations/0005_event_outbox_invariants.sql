ALTER TABLE "event_outbox"
  ADD CONSTRAINT "event_outbox_event_identity_check"
    CHECK (length("id") > 0 AND length("event_type") > 0 AND "event_version" > 0 AND length("correlation_id") > 0),
  ADD CONSTRAINT "event_outbox_status_check"
    CHECK ("status" IN ('pending', 'processing', 'published', 'failed')),
  ADD CONSTRAINT "event_outbox_attempts_check"
    CHECK ("attempts" >= 0),
  ADD CONSTRAINT "event_outbox_lease_state_check"
    CHECK (
      ("status" = 'processing' AND "lease_token" IS NOT NULL AND "lease_expires_at" IS NOT NULL)
      OR
      ("status" <> 'processing' AND "lease_token" IS NULL AND "lease_expires_at" IS NULL)
    ),
  ADD CONSTRAINT "event_outbox_published_state_check"
    CHECK (
      ("status" = 'published' AND "published_at" IS NOT NULL)
      OR
      ("status" <> 'published' AND "published_at" IS NULL)
    ),
  ADD CONSTRAINT "event_outbox_failed_state_check"
    CHECK ("status" <> 'failed' OR ("failure_code" IS NOT NULL AND length("failure_code") > 0));
