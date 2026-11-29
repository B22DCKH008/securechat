-- Account recovery with a 6-digit one-time code shown to the user once.
-- A 6-digit code is guessable offline, so it is stored as bcrypt (never raw),
-- and online guessing is capped: every 5 wrong tries lock it for longer, and
-- 20 wrong tries disable it (recovery_hash = NULL) until a new code is issued.
ALTER TABLE users
    ADD COLUMN recovery_hash TEXT,
    ADD COLUMN recovery_failures INT NOT NULL DEFAULT 0,
    ADD COLUMN recovery_locked_until TIMESTAMPTZ;
