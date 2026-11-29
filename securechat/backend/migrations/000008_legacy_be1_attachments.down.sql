-- Reconciliation does not own an existing mainline attachment table.
-- Keep its data intact; the original version-5 down migration owns its removal.
SELECT 1;
