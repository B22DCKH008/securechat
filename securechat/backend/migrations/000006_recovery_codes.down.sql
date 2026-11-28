ALTER TABLE users
    DROP COLUMN IF EXISTS recovery_locked_until,
    DROP COLUMN IF EXISTS recovery_failures,
    DROP COLUMN IF EXISTS recovery_hash;
