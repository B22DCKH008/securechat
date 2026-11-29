-- Authenticated username autocomplete; preserves existing username uniqueness.
CREATE INDEX idx_users_username_lower_prefix ON users (lower(username) text_pattern_ops);
