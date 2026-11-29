//go:build integration

package integration

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/securechat/backend/internal/domain"
	"github.com/securechat/backend/internal/service/messaging"
)

func migrationVersion(t *testing.T, path string) int {
	t.Helper()
	version, err := strconv.Atoi(strings.SplitN(filepath.Base(path), "_", 2)[0])
	if err != nil {
		t.Fatal(err)
	}
	return version
}

func TestMigrationVersionsAreUnique(t *testing.T) {
	for _, direction := range []string{"up", "down"} {
		files, err := filepath.Glob("../../migrations/*." + direction + ".sql")
		if err != nil {
			t.Fatal(err)
		}
		seen := map[int]string{}
		for _, path := range files {
			version := migrationVersion(t, path)
			if previous, ok := seen[version]; ok {
				t.Fatalf("duplicate migration version %d: %s and %s", version, previous, path)
			}
			seen[version] = path
		}
		if len(seen) == 0 {
			t.Fatal("no migrations found")
		}
		for version := 1; version <= len(seen); version++ {
			if _, ok := seen[version]; !ok {
				t.Fatalf("missing migration version %d", version)
			}
		}
	}
}

func TestMergedMigrationUpgradePathsPreserveData(t *testing.T) {
	for _, legacyBE1 := range []bool{false, true} {
		name, through := "mainline_version_6", 6
		if legacyBE1 {
			name, through = "legacy_be1_version_5", 4
		}
		t.Run(name, func(t *testing.T) {
			pool, _ := database(t, through)
			if legacyBE1 {
				archived, err := os.ReadFile("../../../docs/migrations/legacy-be1/000005_user_directory.up.sql")
				if err != nil {
					t.Fatal(err)
				}
				if _, err := pool.Exec(ctx, string(archived)); err != nil {
					t.Fatal(err)
				}
				through = 5 // migration runner already recorded the old BE1 version 5
			}
			sender, peer := uuid.New(), uuid.New()
			if _, err := pool.Exec(ctx, `INSERT INTO users(id,username) VALUES ($1,'upgrade_sender'),($2,'upgrade_peer')`, sender, peer); err != nil {
				t.Fatal(err)
			}
			svc := messaging.New(pool, messaging.Topics{Messages: "chat.messages", Receipts: "chat.receipts"}, 65536)
			conv, err := svc.CreateDirect(ctx, sender, peer)
			if err != nil {
				t.Fatal(err)
			}
			message, err := svc.Send(ctx, domain.SendCommand{SenderID: sender, ConversationID: conv.ID,
				ClientMessageID: "upgrade-preserve", Ciphertext: []byte{1, 2, 3}, ProtocolMeta: json.RawMessage(`{}`)})
			if err != nil {
				t.Fatal(err)
			}
			attachment := uuid.New()
			insertAttachment := func() {
				t.Helper()
				_, err := pool.Exec(ctx, `INSERT INTO attachments(id,conversation_id,uploader_id,object_key,size_bytes,status,created_seq,expires_at)
					VALUES($1,$2,$3,'upgrade-preserve',3,'ready',1,$4)`, attachment, conv.ID, sender, time.Now().Add(time.Hour))
				if err != nil {
					t.Fatal(err)
				}
			}
			if !legacyBE1 {
				insertAttachment() // an existing mainline attachment must survive reconciliation
			}
			files, err := filepath.Glob("../../migrations/*.up.sql")
			if err != nil {
				t.Fatal(err)
			}
			sort.Strings(files)
			for _, path := range files {
				if migrationVersion(t, path) <= through {
					continue
				}
				data, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := pool.Exec(ctx, string(data)); err != nil {
					t.Fatalf("upgrade %s: %v", path, err)
				}
			}
			if legacyBE1 {
				insertAttachment() // the skipped mainline version-5 table is now available
			}
			// Reapplying only the new reconciliation SQL must keep existing data.
			for _, path := range files {
				if migrationVersion(t, path) < 7 {
					continue
				}
				data, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				if _, err := pool.Exec(ctx, string(data)); err != nil {
					t.Fatal(err)
				}
			}
			if number(t, pool, `SELECT count(*) FROM users WHERE id IN ($1,$2)`, sender, peer) != 2 ||
				number(t, pool, `SELECT count(*) FROM messages WHERE id=$1 AND seq=1 AND ciphertext=$2`, message.Message.ID, []byte{1, 2, 3}) != 1 ||
				number(t, pool, `SELECT count(*) FROM outbox`) != 1 ||
				number(t, pool, `SELECT count(*) FROM attachments WHERE id=$1 AND object_key='upgrade-preserve' AND status='ready'`, attachment) != 1 {
				t.Fatal("upgrade changed existing users/message/sequence/outbox/attachment data")
			}
			if number(t, pool, `SELECT count(*) FROM information_schema.columns WHERE table_schema=current_schema()
				AND table_name='users' AND column_name IN ('recovery_hash','recovery_failures','recovery_locked_until')`) != 3 ||
				number(t, pool, `SELECT count(*) FROM pg_indexes WHERE schemaname=current_schema()
				AND indexname IN ('idx_users_username_lower_prefix','idx_attachments_expiry','idx_attachments_uploader')`) != 3 {
				t.Fatal("merged recovery/directory/attachment schema is incomplete")
			}
		})
	}
}
