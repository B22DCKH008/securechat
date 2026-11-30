-- Group pictures. Public group profile data (like the title), NOT end-to-end
-- encrypted: every member may fetch it, only the owner may change it. The client
-- shrinks the image to a small square before upload; the server checks the format and size.
CREATE TABLE IF NOT EXISTS group_avatars (
    conversation_id UUID PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
    mime            TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    data            BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 262144),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
