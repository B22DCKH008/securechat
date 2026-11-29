-- Group join approval. Any member may add people to a group:
--   'auto'   → they join immediately;
--   'manual' → a join request waits for the owner (the owner's own adds are immediate).
-- Groups that existed before this migration only let the owner add people, so they
-- start as 'manual' (same gatekeeping as before); new groups default to 'auto'.
ALTER TABLE conversations
    ADD COLUMN IF NOT EXISTS join_approval TEXT NOT NULL DEFAULT 'manual'
        CHECK (join_approval IN ('auto', 'manual'));
ALTER TABLE conversations ALTER COLUMN join_approval SET DEFAULT 'auto';

-- Pending requests (only in 'manual' groups). Metadata only, like membership itself.
CREATE TABLE IF NOT EXISTS group_join_requests (
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    requested_by    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (conversation_id, user_id)
);
