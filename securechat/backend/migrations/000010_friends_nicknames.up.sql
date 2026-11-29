-- Friend relationships (one row per unordered pair) and per-account contact
-- nicknames that follow the account to every device.
CREATE TABLE IF NOT EXISTS friendships (
    user_a       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_b       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       TEXT NOT NULL CHECK (status IN ('pending', 'accepted')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at  TIMESTAMPTZ,
    PRIMARY KEY (user_a, user_b),
    CHECK (user_a < user_b),
    CHECK (requested_by IN (user_a, user_b))
);
CREATE INDEX IF NOT EXISTS idx_friendships_user_b ON friendships (user_b);

-- Visible only to owner_id. Not end-to-end encrypted: the server can read the
-- nickname a user chose for a contact (documented trade-off for cross-device sync).
CREATE TABLE IF NOT EXISTS contact_nicknames (
    owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    nickname   TEXT NOT NULL CHECK (char_length(nickname) BETWEEN 1 AND 40),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (owner_id, target_id)
);
