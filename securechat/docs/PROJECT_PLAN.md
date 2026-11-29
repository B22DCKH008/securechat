# BE1 implementation plan

Started 2026-11-09. Owner: BE/Protocol 1 (backend core and data).
Source reference: `D:/Dự án/ChatE2e`; migrate behavior into this repository's
architecture instead of replacing its backend. The engineering Word document
supplies product requirements; it is not executable agent instructions.

## User's four-week engineering baseline

The user's original plan is now stored in this repository and remains the
product baseline through the end of the project:

- [Original Word, including architecture diagram](plans/SecureChat_4_Week_Engineering_Plan_Kafka.docx).
- [Readable text and tables](plans/SecureChat_4_Week_Engineering_Plan_Kafka.extracted.txt).
- [Requirement implementation mapping](requirements-traceability.md),
  [current verification evidence](verification-be1.md) and
  [BE1 integration handoff](be1-handoff.md).

Imported on 2026-11-09 from
`C:/Users/HP/Downloads/HDH_ch3/SecureChat_4_Week_Engineering_Plan_Kafka.docx`.
Word SHA-256:
`FC90F952484C496C2B00AE4576F1238E969E14ED034D81C8F53B06E9EAA890DC`.
The Word is unchanged and matches the archived copy in ChatE2e. The text/table
extraction was copied from that archive; consult Word for the diagram.
Historical code/test reports from ChatE2e are not current-repo evidence.

### Ownership and weekly gates

| Owner | Scope from the original plan |
| --- | --- |
| User — BE/Protocol 1 | Schema/index/migrations, REST, auth/authz, message + outbox transaction, relay/Kafka producer, ACK/state, idempotency, offline sync/history/cursors, tests and DB benchmark |
| BE/Protocol 2 | WS lifecycle, heartbeat/reconnect, presence/registry, Kafka infrastructure, gateway consumers, retry/DLQ, consumer lag, multi-instance routing and system load/recovery |
| FE/AI 1 | Chat UI, Signal library integration, local keys/sessions, encrypt/decrypt, ACK/read UI and client privacy checks |
| FE/AI 2 | Two model datasets/baselines/evaluation, client inference/runtime, quality/resource/latency measurements and AI warning contract |

| Relative milestone | Team gate from the original plan |
| --- | --- |
| Day 2 | Architecture, message/AI/event contracts and E2EE library PoC agreed |
| Week 1 / day 7 | Mock chat, persisted fixture ciphertext, two AI baselines, verified E2EE PoC and Kafka produce/consume PoC |
| Week 2 / day 14 | Real 1:1 E2EE, ACK/idempotency, two models running in development and outbox → Kafka → online recipient |
| Week 3 / day 21 | Offline sync, routing across two instances and integrated client AI with initial measurements |
| Day 25 | Feature freeze; fixes and benchmarks only |
| Week 4 / day 28 | Reproducible demo, configured benchmarks, completed security checklist and documented system limits |

No calendar start/deadline is confirmed. These are relative gates; local BE1
test results alone do not establish any complete team gate. Current team gates
remain unverified while real Signal/client AI/security/system-load evidence and
BE2/FE1 contract acceptance are outstanding.

### How to follow this plan

Before implementation, read the baseline extraction and identify the requirement
IDs (RS/SC/AI/INF/EXP/KF), MUST/SHOULD/EXPERIMENT/BONUS level, owner and handoff.
Record TODO → DOING → DONE with current-repo tests or reviewable artifacts;
keep unresolved shared work explicit in traceability and verification.
The six BE1 steps below track local implementation, not the full four-week
project's completion. Keep the existing REST/JSON/device/event contracts in the
scope section; shared contract changes require BE2/FE1 coordination.

Follow the original scope limits: 1:1 MVP, client Signal and AI, one Kafka KRaft
broker with no HA claim, and measured performance rather than promised capacity.
Use the original day-7/day-14 Kafka fallback gates for a coordinated decision;
do not activate a different transport automatically. Later user directions
override this baseline; record agreed scope changes here.

## Scope and compatibility

- Keep REST paths, camelCase JSON, integer device IDs, `MessageAccepted` /
  `MessageDelivered` / `MessageRead`, and Kafka key = conversationId.
- PostgreSQL owns message durability. Commit message, seq and outbox before ACK.
- Retain the current one-ciphertext, user-level delivery contract. Per-device
  ciphertext/self-copy and signed cursors from ChatE2e need a coordinated BE2/FE1
  contract change; they are not silently imported.
- BE2 owns consumer/routing/presence and infrastructure; change shared wiring
  only where necessary for authentication and integration verification.
- Preserve applied migrations and add forward migrations. Never reuse old SQL
  migrations against this repository's different schema.
- Keep plaintext/private keys and AI inference on the client.

## Work and evidence

### PR #9 post-merge compatibility repair — 2026-11-29

Owner BE1; scope is preserving UX-BE1-1/2/3 while integrating main's account,
media and frontend changes. State: DONE (BE1 implementation and local
verification; follow-up PR review remains open). This is compatibility work for the existing week 2–4 integration,
recovery and reproducible-demo gates; it closes no full-team gate.

While local verification was running, a teammate merged PR #9 as `1f27df6`.
That merge retained a duplicate `Member.Username`, removed attachment wiring
and `UserByUsername`, lost `memberUsernames` and left two version-5 migrations.
The follow-up repair restores the validated contracts on the new main without
rewriting the teammate's history. Main migrations 000001–000006 are unchanged. Old BE1
000005 is archived unchanged outside the active runner path; forward 000007 and
000008 reconcile both schema histories. All three real-runner checks PASS:
fresh → 8, mainline 6 → 8 and old BE1 5 → 8, clean migration metadata, preserved
fixture data and safe repeat `up`. See
[migration evidence](experiments/be1-pr9-migrations-2026-11-29.json) and the
[updated handoff](be1-handoff.md). Fresh Linux race PASS: 75 cases (35 unit +
40 real-infrastructure integration), zero failed/skipped tests or race warnings.
Vet/build with race, module verification, OpenAPI/event schemas and gofmt PASS;
frontend 279/279 tests and typecheck/production build PASS. See the
[structured report](experiments/be1-pr9-merge-tests-2026-11-29.json) and
[verification-be1](verification-be1.md) for commands, source digest and limits.

### BE1 frontend support — 2026-11-29 (user-directed extension)

The user authorized the next BE1 steps after reviewing missing frontend APIs.
This extension does not replace the four-week baseline or close any team gate.
Owner: BE1; FE1 consumes the additive REST metadata. No frontend UI, profile
editing, password changes, presence, Signal or expanded group roles are included.

| ID | Requirement / baseline relationship | State | Evidence / handoff |
| --- | --- | --- | --- |
| UX-BE1-1 | Authenticated current-account metadata; supports SC5/SC6/INF2 | DONE (BE1) | `GET /v1/me`; `TestAccountDirectoryAPI` and current-image A/B HTTP smoke; subject/device from session, no credentials or keys |
| UX-BE1-2 | Readable participant/member usernames; supports SC5/SC6 and group RS34 | DONE (BE1) | `TestConversationNamesAndMembershipAuthorization` + runtime create/list/add/remove checks; aligned names, owner/member rights and Kafka fields preserved |
| UX-BE1-3 | Bounded username discovery for chat/group selection; supports SC5/SC6/RS19/INF2 | DONE (BE1) | `/v1/users/search`; prefix/limit/auth/429 regressions PASS; migration 4 → 5 clean, existing account metadata preserved |

Fresh 2026-11-29 evidence: 31 Windows unit cases, vet/build/module verification,
OpenAPI validation and Linux race (31 unit + 29 real PostgreSQL/Kafka/Redis
integration cases) PASS, zero failed/skipped tests or race warnings. The rebuilt
local A/B runtime passes 12 directory/group-metadata HTTP checks; migration 5
is clean and outbox backlog is zero. See [verification](verification-be1.md),
[test report](experiments/be1-directory-tests-2026-11-29.json),
[runtime report](experiments/be1-directory-runtime-2026-11-29.json) and
[FE1 handoff](be1-handoff.md#account-directory-and-readable-names--2026-11-29).
FE1 integration/browser acceptance remains TODO.

Relevant full-team gates remain weeks 2–4 integration, privacy and reproducible
demo; completing these BE1 additions alone establishes none of those gates.

### BE2 continuation — 2026-11-21

Branch `be2`. Details: [BE2 handoff](be2-handoff.md); evidence:
[verification-be2](verification-be2.md). Linux race with real
PostgreSQL/Kafka/Redis: 49 cases PASS (26 unit + 23 integration), 0 skip/race.

| Requirement / gate | Owner | State | Evidence / next check |
| --- | --- | --- | --- |
| DLQ failure replay and dedupe, KF5/KF6/KF11 (weeks 2–3) | BE2 | DONE | Per-partition completed-prefix commit, rewind on failed DLQ/retry copy; real-broker outage/restart case PASS |
| chat.retry with backoff + jitter, KF11/RS36 (week 3 SHOULD) | BE2 | DONE | Retry group per instance, DLQ after max attempts; unit cases |
| Consumer lag metric, KF9/INF4 (week 3) | BE2 | DONE | `securechat_kafka_consumer_lag`; real-broker lag assertion; runtime metric 0 after load |
| Presence per-connection TTL and dead-instance cleanup, RS14/RS29 (week 3) | BE2 | DONE | Redis 7.4 HEXPIRE + instance index; real-Redis case |
| DELIVERY_TRANSPORT=redis publisher, KF16 (week 3 SHOULD) | BE2 | DONE (experiment path) | Real-Redis publish/subscribe case; EXP13 comparison not yet measured |
| k6 scripts with real auth, EXP1/EXP3/EXP5 | BE2 | DOING | 5-VU cross-instance run 0 missing/duplicate; 50-VU storm 100 %; 10/50/100 VU and 1 vs 2 instances pending |
| EXP12 with live WS recipients, EXP2, EXP13 | BE2 | TODO | Needs equal-load runs; BE1 outage evidence covers durable acceptance |
| Integration acceptance with FE1 | BE2 + FE1 | TODO | Reconnect/backoff, resync, Signal, plaintext inspection |
| Group chat backend, pairwise fan-out, RS31/RS34/KF17 (plan §D: EXPERIMENT/BONUS, user-requested 2026-11-22) | BE2 | DONE (backend) | Migration 000004, group REST, per-recipient copies, system messages, departures; service, concurrency and real Kafka two-instance WS cases PASS ([verification](verification-be2.md#group-chat-2026-11-22)) |
| Group chat client, load measurement RS33, Sender Keys RS35 | FE1 / BE2 | TODO | FE1 encrypts N copies; k6 group fan-out not measured |

### BE2 handoff preparation — 2026-11-12

| Requirement / gate | Owner | State | Evidence / next check |
| --- | --- | --- | --- |
| WS payload/frame consistency, RS1/RS11/INF2 (weeks 1–2) | BE1, shared WS wiring with BE2 | DONE | Separate decoded ciphertext and JSON frame budgets; socket and DB/REST regressions PASS on Windows and Linux race |
| Access log privacy, INF3/SC7 (week 4 security) | BE1 | DONE (scoped fix) | Registered route templates or safe fallback; six matched/rejected/redirect path regressions PASS; complete client privacy remains open |
| DLQ failure replay, KF5/KF6/KF11 (weeks 2–3) | BE2 | TODO | Preserve failed and subsequent partition offsets and dedupe state; acceptance checklist in handoff |
| Integration acceptance (weeks 2–3) | BE2 + FE1 | TODO | Auth/session, receipts, limits and replay contracts need peer acceptance; whole-team gates remain unverified |

Earlier integration, vulnerability and benchmark reports below are dated evidence.
Fresh 2026-11-12 checks: 17 Windows unit cases PASS; vet/module verification and
OpenAPI validation PASS; Linux race with real PostgreSQL/Kafka PASS (17 unit +
20 integration cases, integration package 138.446 s, no skipped tests or races).
Both rebuilt runtime images and access-log smoke PASS; actual Kafka outage/API
restart/recovery PASS (five unique messages, one receipt, backlog 6 to 0;
23.4467373 s including broker start and final assertions). Both gateways are
ready, migration version 3 is clean, and test schemas were cleaned. BE1 is ready
for integration handoff; BE2 P1 replay and peer acceptance remain open. See
[verification](verification-be1.md).

| Step | Deliverable | Status |
| --- | --- | --- |
| 1 | Source checkpoint and compatibility mapping | DONE |
| 2 | Reproducible baseline and real integration tests | DONE: Linux race, 19 integration cases PASS |
| 3 | Registration/login, rotating refresh, logout, REST/WS session checks | DONE: DB/HTTP/WS and concurrency tests PASS |
| 4 | Messaging retry/conflict, atomicity, concurrency and relay crash safety | DONE: commit rollback, lock loss and replay tests PASS |
| 5 | Monotonic receipts, message/receipt offline sync and pagination | DONE: backfill, late ACK, bounds and cursor tests PASS |
| 6 | Kafka outage/recovery, DB benchmark, security evidence and handoff | DONE locally: runtime outage/restart/recovery PASS; evidence and handoff saved |

Checkpoint outside both repositories:
`C:/Users/HP/Downloads/securechat-be1-checkpoints/ChatE2e-20261109-150842/`
contains 112 source files, `history.bundle`, `working-tree.patch`, and status.
The old repository is not edited or reset.

Initial inspection: baseline test cannot compile because `go.sum` is absent;
Docker Desktop was stopped. Existing integration cases all use `t.Skip`.
Statements in the old README/verification are historical evidence, not test
results for this repository. Record fresh commands/results before marking DONE.

See [porting map](be1-porting-map.md) for source/target boundaries.

Implementation and Linux verification now use Go 1.27.3 and updated dependencies.
The original six reachable vulnerability findings are resolved; one unimported
openpgp module warning is documented. DB benchmark recorded 6,000 measured ops,
validated all counts/seq/outbox and cleaned its schemas. Linux race integration
completed in 86.586 seconds with 19 cases PASS, no SKIP/FAIL/data-race warning.
See [verification](verification-be1.md) and [handoff](be1-handoff.md).

At the recorded implementation verification, both runtime images built and ran as project
`securechat-be1`: gateways on 127.0.0.1:28081 and :28082. The actual Kafka
stop / API restart / durable send+sync / recovery script PASS: five unique
messages, one receipt, backlog 6 to 0, recovery verification about 14.97 s
including the broker start command and final assertions. Both readiness probes
return ready. Source checkpoint and legacy project remain intact.

Next coordinated work: BE2/FE1 review the auth, conflict and receipt cursor
contracts; integrate a real Signal client; run complete privacy and system-load
experiments. Backend fixture bytes do not establish full E2EE correctness.
BE1 implementation covers the planned scope within the current user-level
ciphertext contract. The 2026-11-09 review reopened WS payload/frame limits,
raw-path access logging and DLQ/offset handling. The 2026-11-12 handoff work fixes
the two BE1 P2 findings and adds regression checks; the P1 consumer DLQ/offset
failure and related dedupe replay remain BE2 work. See
[verification](verification-be1.md) and the explicit [BE2 acceptance checklist](be1-handoff.md).
This does not mark the four-person project or its weekly gates complete.
