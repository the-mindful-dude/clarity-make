CREATE INDEX "event_outbox_published_cursor_idx"
  ON "event_outbox" ("published_at", "id");
