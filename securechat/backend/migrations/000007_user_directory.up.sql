-- The merged mainline uses version 5 for attachments and 6 for recovery codes.
-- BE1's pre-merge version 5 created this index; keep that installed index.
CREATE INDEX IF NOT EXISTS idx_users_username_lower_prefix ON users (lower(username) text_pattern_ops);
