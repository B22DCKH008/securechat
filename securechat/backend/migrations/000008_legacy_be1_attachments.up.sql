-- Before merging main, the BE1 branch used migration version 5 for the user
-- directory index. Its databases already record version 5, so the mainline
-- version-5 attachment migration is skipped on upgrade. Reconcile forward;
-- never force the version backwards or recreate an existing attachment table.
BEGIN;

CREATE TABLE IF NOT EXISTS attachments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    uploader_id     UUID NOT NULL REFERENCES users(id),
    object_key      TEXT NOT NULL UNIQUE,
    size_bytes      BIGINT NOT NULL CHECK (size_bytes > 0),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready')),
    created_seq     BIGINT NOT NULL CHECK (created_seq >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_attachments_expiry ON attachments (expires_at);
CREATE INDEX IF NOT EXISTS idx_attachments_uploader ON attachments (uploader_id);

COMMIT;
