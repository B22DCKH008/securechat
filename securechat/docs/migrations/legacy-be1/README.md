# Retired BE1 migration 000005

These two SQL files are an unchanged archive of the user-directory migration
from the pre-merge `be1-user-directory` branch. They are outside the active
`backend/migrations` directory because main already assigned version 000005 to
attachments and version 000006 to recovery codes. The migration runner rejects
two different files with the same version.

The active forward migrations are now 000007 (idempotent directory index) and
000008 (attachment-schema reconciliation for databases that already applied
BE1's old version 5). Main's original 000005 and 000006 files are unchanged.

Run normal forward `up` from the database's current version. Fresh databases,
mainline databases at version 6, and old BE1 databases at version 5 converge on
version 8 without editing applied SQL, forcing migration versions, dropping
tables or removing volumes. The archived files must not be applied separately.

To verify all three histories with the real Compose migration runner, run from
the inner `securechat/` application directory with the selected project's
PostgreSQL already running:

```powershell
python scripts/verify-be1-migrations.py --project securechat-local --report bench/results/be1-migration-upgrades.json
```

The verifier creates and removes only its own temporary schemas. It checks
version/dirty metadata, preserves existing user/message/sequence/outbox and
attachment fixtures, verifies the resulting schema and repeats forward `up`.
It does not migrate the running application's public schema.
