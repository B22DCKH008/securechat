# Requirement traceability (backend)

Trạng thái: ✅ đã có code chạy được · 🟡 có khung/một phần · ⬜ TODO (chưa làm) · 🧪 experiment (cần đo)

Owner: **BE1** = Backend Core + data · **BE2** = Realtime + Signal support · **FE1** = Frontend + E2EE · **AI** = ML.

BE1 cập nhật 2026-11-09: xem [kế hoạch](PROJECT_PLAN.md),
[contract bàn giao](be1-handoff.md) và [bằng chứng kiểm thử](verification-be1.md).
Trạng thái ✅ bên dưới mô tả implementation; chỉ coi kiểm chứng thành công khi
có kết quả cụ thể trong báo cáo, không dựa vào README hoặc test bị skip.

Chuẩn bị bàn giao 2026-11-12: đã tách giới hạn ciphertext/frame WS và thay raw
URL path trong access log bằng route template hoặc `unmatched`; unit/vet/module
verify PASS. Linux race trên PostgreSQL/Kafka thật PASS: 17 unit + 20 integration
case, không skip test, fail hay cảnh báo race.
Lỗi commit offset khi publish DLQ thất bại vẫn mở, thuộc BE2 (KF5/KF6/KF11).
Kết quả mới và giới hạn nằm trong [verification](verification-be1.md), checklist
nghiệm thu và cách tái hiện DLQ nằm trong [handoff](be1-handoff.md).

BE2 cập nhật 2026-11-21: đã sửa lỗi commit offset khi DLQ lỗi, thêm chat.retry,
consumer lag, presence TTL theo connection, dọn presence instance chết, Redis
publisher và k6 dùng đăng ký thật. Linux race với PostgreSQL/Kafka/Redis thật:
49 case PASS (26 unit + 23 integration). Xem [bàn giao BE2](be2-handoff.md) và
[verification BE2](verification-be2.md).

## A. Messaging, delivery, consistency

### User-directed frontend support (2026-11-29)

PR #9 post-merge repair (owner BE1): DONE locally, follow-up review pending.
The teammate's merge `1f27df6` required restoring attachment wiring, exact
lookup and the frontend map, removing duplicate member fields and reconciling
the two version-5 migrations. UX-BE1-1/2/3 retain their contracts alongside main's exact user lookup,
`memberUsernames`, account/recovery and attachment routes. The unchanged mainline
migrations and archived old BE1 000005 converge via forward 000007/000008.
[Real-runner upgrade evidence](experiments/be1-pr9-migrations-2026-11-29.json)
passes all three histories, preserves existing fixture data and ends at clean
version 8. This supports the existing week 2–4 gates without closing team gates;
SC5/SC6/RS19/INF2/RS34 and RS1–RS8/KF1/KF2 regressions PASS: Linux race 35 unit
and 40 real-infrastructure integration cases, no fail/skip/race warning;
frontend 279/279 tests and build PASS. Fresh commands, source hash and limits are
in the [structured report](experiments/be1-pr9-merge-tests-2026-11-29.json) and
[verification-be1](verification-be1.md). This does not certify browser/FE1
acceptance or full-team gates.

These extension IDs supplement the original Word plan; they are not original
RS/SC requirements. Owner BE1, frontend integration FE1. Team week 2–4 gates
remain unverified. Fresh BE1 checks PASS: 31 Windows unit cases and Linux race
with 31 unit + 29 real PostgreSQL/Kafka/Redis integration cases, zero failed or
skipped tests. State: DONE (BE1 implementation and verification); FE1
integration/browser acceptance is TODO. Migration 4 → 5 is clean with all five
existing account metadata rows preserved; current-image A/B HTTP smoke passes
12 checks, with zero unpublished outbox rows and no isolated test schemas left.
See [structured evidence](experiments/be1-directory-tests-2026-11-29.json),
[runtime evidence](experiments/be1-directory-runtime-2026-11-29.json) and
[verification](verification-be1.md).

| ID | Behavior | Baseline relationship | Evidence |
| --- | --- | --- | --- |
| UX-BE1-1 | Current account UUID/username/creation date and integer session device ID | SC5/SC6/INF2 | `/v1/me`; `TestAccountDirectoryAPI`: session subject/device, public fields, auth/logout/no-store |
| UX-BE1-2 | Conversation `participants` and member `username` | SC5/SC6/RS34 | `TestConversationNamesAndMembershipAuthorization`: aligned names, owner/member roles, removed/foreign member denied, REST metadata absent from Kafka payloads |
| UX-BE1-3 | Authenticated case-insensitive literal-prefix username search | SC5/SC6/RS19/INF2 | `TestAccountDirectoryAPI` + `TestDirectoryRoutesUseRateLimit`: bounded prefix/limit, literal underscore, self exclusion, empty results, auth and 429; merged migration 000007 (old BE1 000005 archived) |

| ID | Trạng thái | Code | Ghi chú / việc còn lại |
|---|---|---|---|
| RS1 | ✅ | `service/messaging.Send`, `gateway/handler.go` | ACK chỉ trả sau commit; client retry cùng `clientMessageId` |
| RS2 | ✅ | `uq_messages_sender_client_id`, `store.InsertMessage` ON CONFLICT | Đã xử lý race 2 request trùng đồng thời (rollback → đọc lại) |
| RS3 | ✅ | `messages` table + `POST /v1/sync` | |
| RS4 | ✅ | `store.MessagesAfter`, `Service.Sync` | ⬜ BE1: batch query (LATERAL) nếu benchmark cần |
| RS5 | ✅ | `store.NextSeq` (row lock), `uq_messages_conv_seq` | |
| RS6 | ✅ | `domain.DeliveryState`, `message_receipts`, `receipt_changes` | Receipt sync có cursor độc lập; sender không tự ACK |
| RS7 | ✅ | row lock + unique constraints | 🧪 test 2 instance × N writers (tests/integration) |
| RS8 | ✅ | `GET /v1/conversations/{id}/messages?before_seq=` | keyset pagination |
| RS9 | ⬜ | `devices` table | BE2+FE1: per-device ciphertext |
| RS10 | ⬜ | | BONUS |

## B. WebSocket, routing, presence
| ID | Trạng thái | Code | Ghi chú |
|---|---|---|---|
| RS11 | ✅ | `gateway.Handler.ServeHTTP` (JWT/session trước khi upgrade) | Ciphertext/frame có budget riêng; socket boundary regression PASS. ⬜ token qua subprotocol thay vì query |
| RS12 | ✅ | `presence.Registry` (Redis HASH) | |
| RS13 | ✅ | consumer group = INSTANCE_ID, `delivery.Router` | Đã chạy thử gw-A → gw-B |
| RS14 | ✅ | ping/pong `conn.writeLoop`, `presence.Registry` HEXPIRE theo connection | Redis ≥ 7.4; integration `TestPresencePerConnectionTTLAndInstanceCleanup` |
| RS15 | 🟡 | server gửi frame `resync` khi connect | ⬜ FE1: backoff+jitter client |
| RS16 | 🧪 | `bench/k6/reconnect_storm.js` | 50 VU không jitter: 100 % upgrade + resync; còn so sánh jitter, 100 VU |
| RS17/18 | ✅ | bounded `send` chan, đóng slow consumer | 🧪 đo queue growth |
| RS19/40 | ✅ basic | `ratelimit.Limiter`, `WS_MAX_CONNS_PER_USER` | |
| RS20 | ✅ | heartbeat timeout → close + unregister | |

## D. Group chat & fan-out

BE2 cập nhật 2026-11-22: group chat theo pairwise fan-out (user chọn). Chi tiết
trong [BE2 handoff](be2-handoff.md#group-chat--pairwise-fan-out-rs31-rs34-kf17-2026-11-22).

| ID | Trạng thái | Nơi implement | Ghi chú |
|---|---|---|---|
| RS31 | ✅ / 🧪 | `messaging.Send` + `message_recipients`; router đẩy từng bản | Fan-out on write, một bản ciphertext/người nhận; chưa đo tải |
| RS32 | ⬜ | – | Fan-out on read chưa làm (pairwise cần bản riêng cho từng người) |
| RS33 | 🟡 | tối đa 32 thành viên; metric `securechat_group_fanout_recipients` | Chưa có k6 group lớn |
| RS34 | ✅ | `joined_seq`, `conversation_departures`, system messages, owner/member | Người vào sau chỉ thấy seq > joinedSeq; người bị xoá mất quyền, sync trả `left` |
| RS35 | ⬜ | – | Sender Keys không làm; pairwise dùng session 1-1 |

## Mở rộng ngoài kế hoạch (2026-11-28)

| Tính năng | Trạng thái | Nơi implement | Ghi chú |
|---|---|---|---|
| Reaction emoji | ✅ client | `frontend/src/features/messages/content.ts`, `timeline.ts` | Tin E2EE thường; không đổi backend |
| Ảnh/video | ✅ / 🟡 | `service/attachments`, migration 000005, `features/media` | File mã hóa ở client, khóa đi trong tin Signal; chưa resumable/chunked; đã thử Chrome headless |

Xem [thiết kế](media-and-reactions.md), [kiểm thử và tối ưu](testing-and-optimization.md)
và [verification](verification-media.md).

## C/E. Scaling, reliability
| ID | Trạng thái | Code | Ghi chú |
|---|---|---|---|
| RS21/22/24/26/28 | 🧪 | `bench/`, metrics | |
| RS23 | 🟡 | `POSTGRES_MAX_CONNS` | đo |
| RS25 | ✅ | index `(conversation_id, seq)` | |
| RS27 | ✅ | `conversations.last_seq` | 🧪 hot conversation |
| RS29 | ✅ | graceful shutdown đóng WS; Kafka group riêng; `Registry.CleanupInstance` khi start/stop | TTL theo connection tự hết hạn nếu instance chết hẳn |
| RS36 | ✅ | relay backoff + full jitter; consumer `chat.retry` backoff + jitter | |
| RS37 | ✅ | error `internal` → "retry with same clientMessageId" | |
| RS38/39 | ✅ | readiness chỉ cần Postgres; Redis fail-open | 🧪 EXP |
| RS41/42 | 🟡 | bounded queues | load shedding BONUS |
| RS43 | 🧪 | | |

## F. E2EE & security
| ID | Trạng thái | Code | Ghi chú |
|---|---|---|---|
| SC1/SC2 | ✅ / 🟡 | `frontend/src/crypto/signalProvider.ts`, `service/keys` | Thư viện Signal cộng đồng (GPL-3.0, chưa kiểm toán, đã chặn lỗi identity); TOFU + mã an toàn; xem [e2ee](security/e2ee.md) |
| SC3 | ✅ | sync trả ciphertext; E2E offline → sync → giải mã | Trừ khi người nhận đã đăng xuất (khóa bị xóa) |
| SC5 | ✅ | `store.IsMember` trên mọi đường | |
| SC6/SC8 | 🟡 | `docs/security/*` | metadata cập nhật; threat model còn phần deploy |
| SC7 | ✅ / 🟡 | `scripts/scan-plaintext.sh`, `e2e/browser-smoke.mjs` | DB, Kafka, log sạch kèm đối chứng dương; Redis rỗng lúc quét; chưa chụp mạng chiều về |
| SC9 | ✅ / 🟡 | `ChatService.retryDecrypt`, `SecurityPanel` | Giữ ciphertext và thử lại; chưa có đặt lại phiên hay yêu cầu gửi lại |

## J. Kafka pipeline
| ID | Trạng thái | Code |
|---|---|---|
| KF1 | ✅ | message + outbox cùng tx (`Service.Send`, `Acknowledge`) |
| KF2 | ✅ | `outbox.Relay` (poll theo id, `pg_try_advisory_lock`, mark sau ack) |
| KF3 | ✅ | `platform/kafka.NewProducer` acks=all + idempotent |
| KF4 | ✅ | key = conversationId; client order theo seq |
| KF5 | ✅ | `delivery.Dedupe` theo eventId, chỉ ghi nhớ sau khi xử lý thành công (+ client dedupe) |
| KF6 | ✅ | Commit prefix liên tục đã xong theo partition; DLQ/retry lỗi → không commit, `SetOffsets` tua lại; `BlockRebalanceOnPoll`; integration `TestDLQOutageDoesNotCommitPastPoison` |
| KF7 | ✅ / 🧪 | group riêng mỗi instance; đo read amplification |
| KF8 | ✅ | kiểm tra lại 2026-11-12 trên image mới: Kafka down + restart API → vẫn accepted, 5 message + 1 receipt, backlog 6 → 0; xem verification |
| KF9 | 🟡 | `securechat_kafka_consumer_lag{group,topic}` (kadm); slow WS consumer vẫn đóng kết nối; 🧪 đo slow consumer |
| KF10 | 🟡 | static membership; `BlockRebalanceOnPoll`; replay sau restart đã test; rebalance nhiều member chưa test |
| KF11 | ✅ | DLQ chỉ commit sau broker ACK; chat.retry theo group instance, hết lượt → DLQ |
| KF12 | 🟡 | retention ngắn trong `create-topics.sh`; scan script |
| KF13 | ✅ | `events.Envelope` + JSON schema `api/events/` |
| KF14 | ✅ | `deploy/kafka/create-topics.sh` (RF=1, không HA) |
| KF15 | ✅ | `PurgePublishedOutbox` mỗi phút |
| KF16 | ✅ / 🧪 | `RedisPublisher` + `RedisSubscriber`; còn đo EXP13 |
| KF17 | ✅ / 🧪 | `MessageAccepted` v2 `ciphertexts[]`; router đẩy mỗi người đúng bản của mình | Test Kafka thật 2 instance; chưa đo tải group |

## I. Infra / observability
| ID | Trạng thái | Code |
|---|---|---|
| INF1 | ✅ | `docker-compose.yml` |
| INF2 | ✅ | `internal/config`, `.env.example`, `migrations/`; `WS_MAX_FRAME_BYTES` độc lập ciphertext, startup kiểm tra budget |
| INF3 | ✅ (BE1) | Redaction/không in query/body; access log chỉ lưu route template hoặc `unmatched`; regression gồm 404/405, escaped path và redirect. Privacy toàn hệ thống còn phụ thuộc SC7/KF12 |
| INF4 | ✅ | `internal/metrics` gồm consumer lag, DLQ/retry, partition blocked, presence errors |
| INF5 | 🧪 | |
| INF6 | ✅ | Kafka KRaft 1 broker + init script |
