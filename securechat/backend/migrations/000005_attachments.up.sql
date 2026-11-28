-- Encrypted media attachments. The server stores only ciphertext blobs in
-- object storage and the authorization metadata below; file keys, names and
-- MIME types travel inside the end-to-end encrypted message.
BEGIN;

CREATE TABLE attachments (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    uploader_id     UUID NOT NULL REFERENCES users(id),
    object_key      TEXT NOT NULL UNIQUE,
    size_bytes      BIGINT NOT NULL CHECK (size_bytes > 0),
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'ready')),
    -- conversations.last_seq when the upload was authorized. A member may read
    -- the blob only if joined_seq <= created_seq (no pre-membership media).
    created_seq     BIGINT NOT NULL CHECK (created_seq >= 0),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at      TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_attachments_expiry ON attachments (expires_at);
CREATE INDEX idx_attachments_uploader ON attachments (uploader_id);

COMMIT;
