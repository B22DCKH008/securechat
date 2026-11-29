-- End-to-end encrypted key/history backup (one per user). The client encrypts
-- before upload with a key derived from a passphrase the server never sees, so
-- the server stores opaque bytes plus a monotonic version used to reject a
-- stale writer (an older tab/device must not overwrite a newer backup).
CREATE TABLE IF NOT EXISTS key_backups (
    user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    version    BIGINT NOT NULL CHECK (version > 0),
    data       BYTEA NOT NULL CHECK (octet_length(data) > 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
