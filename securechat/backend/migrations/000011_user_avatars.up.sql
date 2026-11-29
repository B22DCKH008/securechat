-- Profile pictures. Public profile data (like the username), NOT end-to-end
-- encrypted: any signed-in user may fetch them. The client shrinks the image to
-- a small square before upload; the server checks the format and size.
CREATE TABLE IF NOT EXISTS user_avatars (
    user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    mime       TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
    data       BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 262144),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
