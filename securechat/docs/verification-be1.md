# BE1 verification — 2026-11-29

This report concerns this repository, after adapting behavior from ChatE2e.
It does not reuse the old project's passing tests as evidence. Backend source
uses Go 1.27.3; the final dependency set is pinned by go.mod/go.sum.

## PR #9 post-merge compatibility repair — 2026-11-29

Owner BE1; requirements UX-BE1-1/2/3, SC5/SC6/RS19/INF2/RS34 and regression
coverage for RS1–RS8/KF1/KF2. Existing weeks 2–4 integration/recovery/demo gates
and FE1/BE2 acceptance remain open.

During local verification, a teammate merged PR #9 as `1f27df6` from `f21563a`.
Inspection of that mainline shows duplicate `Member.Username` declarations,
missing `Attachments` dependency/server wiring, removed `UserByUsername`, lost
`memberUsernames`, missing OpenAPI attachment schemas and duplicate version-5
migrations. The follow-up restores the verified API/store contracts and uses
forward migration reconciliation; it preserves the teammate's merge history.
Frontend, WS, gateway consumers and outbox source remain unchanged from main.

[Structured verification](experiments/be1-pr9-merge-tests-2026-11-29.json)
retains commands, case names/durations, toolchain, attempt/cache provenance and
the verified backend SHA-256. [Real-runner migration evidence](experiments/be1-pr9-migrations-2026-11-29.json)
retains all three upgrade results and migration hashes. Raw logs are local and
gitignored under `bench/results/pr9-merge-2026-11-29/`.

| Fresh check | Result |
| --- | --- |
| Go 1.27.3 Linux race, real PostgreSQL/Kafka/Redis/S3 | PASS: 75 top-level cases, 35 unit + 40 integration; 0 fail/skip/race warning; integration package 771.2 s |
| `go vet -race -tags=integration ./...` | PASS |
| `go build -race ./...` | PASS (race-instrumented build) |
| `go mod verify` | PASS, all modules verified |
| gofmt on all 11 changed/new Go files | PASS, no unformatted files |
| OpenAPI (`openapi-spec-validator` 0.9.0), duplicate YAML keys and both Kafka event schemas | PASS, no duplicate keys |
| Frontend with one worker, after frozen-lockfile `npm ci` | PASS: 279/279 tests, 0 fail/skip |
| Frontend `npm run build` | PASS: typecheck + Vite build; existing large-chunk warning retained |
| Real Compose migration runner, fresh / mainline 6 / old BE1 5 | PASS: all reach 8 with `dirty=false`, fixture data preserved, attachment schema available and repeat forward `up` safe |

The directory integration cases verify caller-only account metadata, discovery
bounds/auth/rate limiting, membership rights, alignment of `participants` with
the frontend's `memberUsernames`, and absence of REST names in outbox payloads.
Main's account/recovery, media authorization, keys, group routing, idempotency,
receipt cursor, concurrency and Kafka/replay regressions also pass.

Main's migrations 000001–000006 are unchanged. The original BE1 directory
000005 is archived unchanged in [legacy-be1](migrations/legacy-be1/README.md),
outside the runner's active path. Forward 000007 preserves/adds its index;
000008 creates the attachment schema skipped by an old BE1 database already
recorded at version 5. The real-runner verifier checks migration metadata and
fingerprints existing users/password hashes, conversation sequence/membership,
messages, outbox and existing mainline attachments. Generated schemas are
removed afterward; no down migration, forced version or volume removal is used.

Run the heavyweight race check from the inner application directory:

```powershell
docker compose -p securechat-local -f docker-compose.yml -f compose.test.yml run --rm --no-deps -T -e GOMEMLIMIT=512MiB be1-test go test -race -count=1 -json -tags=integration -timeout=900s ./...
```

All Go checks use `GOMAXPROCS=2` and `GOFLAGS=-p=1`. The ordinary 256 MiB unit
attempt was interrupted only at its dedicated container while compiling Redis
(exit 143, not a pass). The complete heavyweight race run uses 512 MiB; follow-up
vet/build/module checks use 256 MiB. Existing compiler cache entries were copied
without overwriting target entries from a read-only old-project cache mount;
no source/application data was changed or old test result credited. `-count=1`
forces fresh execution. Heavy checks run sequentially; unrelated services and
all application volumes are preserved.

Verified backend SHA-256:
`6ee7d5faa2a8578650648c6fc4d8d74e680d0cba581c3bf7fc6538db33bf757f`.
The report defines its LF-normalized path/content algorithm over 87 Go/SQL and
module files. The follow-up retains this same verified source digest.

Limits: no GitHub workflows/check runs were configured when inspected, so these
are local verification results. The running application's public schema stays
at version 5 clean; zero isolated test schemas and zero unpublished public outbox
rows remain. Existing runtime images were not rebuilt/deployed, and their old
readiness is not evidence for this repaired image. The optimized release image,
live browser/FE1 acceptance, full client privacy/security, AI resource benchmarks
and whole-team system-load/weekly gates are not certified by these checks.

The account-directory section below records the earlier pre-merge evidence.

## Account directory and member names — 2026-11-29

Scope: UX-BE1-1/2/3, owned by BE1, supporting SC5/SC6/RS19/INF2 and group
RS34. The original week 2–4 team gates and FE1/BE2 acceptance remain open.

Fresh Windows checks used Go 1.27.3 with `GOMAXPROCS=2`, `GOFLAGS=-p=1` and
`GOMEMLIMIT=256MiB`: `go test -x -count=1 -json ./...` PASS (31 top-level
unit cases, zero failed/skipped tests), `go vet ./...` PASS, `go build ./...`
PASS and `go mod verify` PASS. These host unit checks exclude integration-tagged
tests. One earlier host attempt was interrupted before results; only the
completed run is counted.

OpenAPI validation with the existing external `openapi-spec-validator` 0.9.0
dependencies initially failed: four unquoted comma-containing group
descriptions were parsed as extra YAML mapping keys. Quoting those descriptions
fixes the schema without changing routes or runtime behavior; validation PASS.

Linux race verification uses `compose.test.yml` against this checkout's running
PostgreSQL/Kafka/Redis in `securechat-local`, with generated isolated schemas.
An initial 256 MiB attempt was stopped only at its dedicated test container
after approximately ten minutes compiling Redis with race instrumentation
(exit 143, not a pass). A 512 MiB retry was also stopped at its test container
(exit 143, not a pass) to reuse pre-existing compilation cache. Missing cache
entries were copied into `securechat-local_be1_go_build` from a read-only mount
of `securechat-be1_be1_go_build`; no old source, volume data or test results were
modified or credited. The final run uses the original 256 MiB limit and
`-count=1`, so test execution is fresh. Linux race PASS: 60 top-level cases
(31 unit + 29 integration), exit 0, zero failed/skipped tests and no race warning.
This includes all three new directory tests: account/session metadata and
bounded discovery, participant/member names with membership authorization, and
rate limiting on both new routes. Existing group, message/outbox, receipt,
Kafka/Redis and recovery regression cases also passed.

[Structured test evidence](experiments/be1-directory-tests-2026-11-29.json)
retains case names, durations, commands, toolchains, cache/attempt provenance
and the verified backend source SHA-256:
`2fc1d9322a5c2b0a4f4d78c84759868fd35c59b129b7251756395e1c00a03d29`.
The digest follows the DB benchmark's path/content algorithm; OpenAPI has a
separate SHA-256 in the same report. Raw logs remain local/gitignored.

Command from the inner application directory, with the local infrastructure
already running:

```powershell
docker compose -p securechat-local -f docker-compose.yml -f compose.test.yml run --rm --no-deps -T be1-test go test -race -count=1 -json -tags=integration -timeout=900s ./...
```

The canonical Go 1.27.3 runtime image built successfully using the Dockerfile's
ordinary 256 MiB/2-thread settings. To reduce RAM during this sequential build,
only `securechat-local` backend-a/backend-b and Kafka were temporarily stopped;
PostgreSQL/Redis stayed running. After building backend-a, the same image was
tagged for backend-b and all three services were restored and confirmed running.
No unrelated Compose project was stopped and no volumes were removed.

Forward migration 000005 was applied with
`docker compose -p securechat-local run --rm --no-deps -T migrate` before starting
the new gateways. The runtime schema advanced 4 → 5, `dirty=false`, and the
prefix index exists. A before/after fingerprint of UUID/username/createdAt for
all five existing users is unchanged. Older/applied migrations were not edited.

[Current-image HTTP smoke](experiments/be1-directory-runtime-2026-11-29.json)
PASS: 12 checks against gateways 38081/38082. Coverage includes readiness,
integer session device IDs and caller-only `/v1/me`, no-store/public fields,
missing/invalid/revoked authentication, bounded case-insensitive prefix search,
empty/invalid input, direct creation/retry and group create/list/member names,
owner/member authorization, adding/removing a member and cross-instance logout.
Both gateways use image
`sha256:91a2249a4b61c51d1aedae45e8204a33fd0f46fe5270a922d8d6e9a6ea5ee0e1`.
Final SQL confirms migration 5 clean, zero unpublished outbox rows and zero
`be1_` test schemas. The three new fixture accounts, a direct conversation,
a group and group system messages remain in this local database; all fixture
sessions were logged out. Reports omit credentials, tokens and keys.

UX-BE1-1/2/3 are DONE for BE1 implementation/verification. The
[handoff](be1-handoff.md#account-directory-and-readable-names--2026-11-29) includes
FE1 request/response examples and acceptance TODOs. No fresh browser UI, Signal,
AI, load or measured runtime outage experiment was run for this addition. The
full client plaintext inspection and shared FE1/BE2 acceptance remain open;
these checks do not close any complete team weekly gate.

## Browser self-test preparation on 2026-11-29

The existing Vite server still returned HTTP 200 at `http://localhost:5173`,
but Docker Desktop was stopped and both gateways were unreachable. Started
Docker Desktop and ran `docker compose -p securechat-local up -d` from this
checkout, reusing the existing images and volumes. Compose completed with exit
0; migrate exited successfully and kafka-init reported `topics ready`. Both
gateways subsequently returned `ready` on ports 38081/38082; PostgreSQL was
healthy. No volumes were deleted and no unrelated project was stopped.

This is a startup/HTTP check, not a fresh messaging, browser UI, Signal, model
quality or race-suite pass. The browser self-test should use separate browser
profiles (or normal + incognito), open `http://localhost:5173` to match the
configured WS origin, exchange account UUIDs, and verify realtime/read status,
offline sync, retry deduplication, reload and AI warning behavior using fake
data. Default crypto is still mock. A second Vite process targeting gateway B
is required to explicitly test two browser clients on different gateways.

Group-readiness inspection on the same date: current REST routes and service
code expose create/rename/list/add/remove/leave, with owner/member authorization
and automatic owner succession on departure. The running database reports
migration version 4, dirty=false. Frontend transport lacks the group management
methods, and `ChatService.refreshConversations` still filters to direct chats.
Frontend may integrate the documented basic group contract now; custom roles,
manual ownership transfer, invite links and group deletion have no current REST
route. Real client Signal and multi-device copies remain separate limitations.
The 57-case group/race results in `verification-be2.md` are dated 2026-11-22;
no fresh group messaging/race/load suite was run for this inspection.

## Local runtime smoke on 2026-11-28

Started the current checkout at `D:/Dự án/securechat/securechat` as the separate
Compose project `securechat-local`. The existing `securechat-be1` project points
to a different checkout and was not reused. No other project was stopped and
no volumes were deleted. A gitignored local `.env` contains a random JWT secret,
disabled dev login, and ports 35432/36379/39094 for PostgreSQL/Redis/Kafka and
38081/38082 for the two gateways.

Commands from the inner application directory:

```powershell
docker compose -p securechat-local up -d --build
cd frontend
npm.cmd ci --no-audit --no-fund
npm.cmd run build
$env:VITE_BACKEND='http://127.0.0.1:38081'
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Both runtime images built using the Dockerfile's Go 1.27.3 and bounded memory /
parallelism settings. All four forward migrations completed successfully.
Frontend production build and local HTTP/module/model-manifest requests passed.
The Vite server remains available at `http://localhost:5173`; both gateways
returned healthy and ready.

[Runtime smoke evidence](experiments/be1-runtime-smoke-2026-11-28.json) records
12 passing checks against real PostgreSQL/Kafka/Redis: registration and login
through the Vite REST proxy, conversation creation, authenticated WS through
the Vite proxy and gateway B, WS send A → outbox → Kafka → WS B, idempotent REST
retry, read receipt B → Kafka → A, offline message sync, independent receipt
cursor, two unique history messages and logout. Two generated fixture accounts
and two messages remain in this separate local database; their credentials and
tokens are not included in the report.

Scope: INF1/INF2/INF6 local startup and scoped RS1/RS2/RS3/RS4/RS6/RS8/RS11/RS13,
KF1/KF7 runtime evidence (BE1 with BE2 wiring). This is a runtime smoke, not a
new full integration/race, outage or load suite pass. Browser UI interaction,
Signal encryption/decryption and AI inference/quality were not verified. The
frontend currently defaults to mock crypto; its model manifest says
`demo: false`, but this run checked asset availability only. These checks do not
establish the full team's week 1–4 gates or peer acceptance.

## Repository gap review on 2026-11-28

Follow-up runtime inspection on the same date: frontend HTTP 200, both gateways
ready, PostgreSQL healthy, all five long-running project containers running
with zero restarts and no OOM kills. No WARN/ERROR JSON entries were found in
the inspected backend logs since startup. Both instances reported zero consumer
lag and zero outbox backlog; SQL also confirmed zero unpublished outbox rows.
Each instance's `securechat_kafka_consumer_lag_errors_total` was 1 and remained
1 on a later probe. This records one failed monitoring measurement per instance,
not a demonstrated message-delivery failure. Its cause was not established:
the monitor logs failure details at DEBUG, while this stack uses INFO.

Fresh frontend check from `frontend`, Node 22.19.0:
`npm.cmd test -- --maxWorkers=1` — PASS, 20 test files / 183 tests, 35.93 s.
The current real-model fixtures are present and covered by the frontend suite.
These tests use mocked transport and do not replace two-browser acceptance or
Signal encryption tests. No new backend race/load/outage suite or model
training/benchmark was run for this review.

Remaining work against the four-week baseline:

- FE1 + BE2 support, SC1/SC2/SC3/SC9 (weeks 1–2): real Signal provider, persisted
  keys/sessions, identity changes, offline decryption and failure handling.
  `SignalCryptoProvider` still rejects init/encrypt/decrypt; the default mock
  returns UTF-8 bytes, so runtime messaging success does not establish E2EE.
- FE1 + BE1/BE2, RS15/SC7/KF12 (weeks 2–4): browser-to-backend acceptance for
  reconnect, refresh, retry, receipt cursors and complete privacy inspection.
  Client backoff/jitter and resync code already exist; older traceability text
  describing these as unimplemented is stale.
- BE2, EXP1/EXP2/EXP4/EXP11/EXP12 (weeks 3–4): controlled load/scale comparison,
  stage latency report, live-recipient outage/restart/reconnect recovery with
  missing/duplicate counts. Existing 5-VU and 50-VU storm reports and historical
  BE1 outage results cover narrower scenarios.
- FE/AI2 + FE1, AI8/AI12/AI19/AI26 (weeks 2–4): the current URL LR model has
  cross-domain recall 0.099 at FPR 0.0089, below the project's quality target;
  `meetsBar=false` is intentional. Message model run 2 reports precision 0.951 /
  recall 0.870 on 300 examples, with the documented caveat that iteration was
  informed by the previous test result. Browser benchmarks exist; real low-end
  device and worker CPU/RAM measurements remain open. These are reviewed saved
  results from `ml/model_card.md`, not new measurements.
- All owners, SC6/SC8/INF1 and week-4 deliverables: finish the security checklist
  and threat model, align README/traceability with implementation and evidence,
  and document a reproducible frontend-plus-backend demo. The ML dependencies
  currently use lower bounds rather than an exact training environment lock.
- Group UI/pairwise encryption and membership handling remain FE1 work if group
  chat is included in the demo. Multi-device, Sender Keys and large-group load
  remain scope-dependent SHOULD/BONUS/EXPERIMENT work, not baseline 1:1 gates.

BE1 core persistence/auth/idempotency/receipts/sync/history already have code and
dated verification; the next BE1 work is final shared acceptance and rerunning
the relevant real-infrastructure checks after Signal/shared-contract changes.
No complete team weekly gate is established by this review.

## BE2 handoff preparation on 2026-11-12

BE1 fixes are implemented for the two P2 findings below. The P1 consumer
DLQ/offset issue remains open under BE2 ownership. See the
[handoff checklist and reproduction](be1-handoff.md).

- RS1/RS11/INF2: keep `WS_MAX_MESSAGE_BYTES=65536` for decoded ciphertext; use
  `WS_MAX_FRAME_BYTES=131072` for inbound WS JSON. Startup rejects a frame budget
  below base64 payload plus 8192 bytes. Wire the distinct budgets in server and
  gateway; no REST path, camelCase payload, integer device ID or Kafka event
  schema changes.
- INF3/SC7: access log `path` is a registered method-specific route template or
  `unmatched`, including 404/405, escaped paths and redirects. Never log the raw
  request path/query/body. CONNECT-generated raw redirect patterns also use
  the safe fallback. This scoped fix does not prove end-to-end client privacy.
- Before the fix, the six new log cases reproduced the marker exposure and the
  WS diagnostic reproduced close code 1009. Final socket regression sends a
  JSON `send` object and verifies the independent payload/frame boundaries.

Fresh Windows Go 1.27.3 checks (bounded Go settings from AGENTS):

| Check | Status |
| --- | --- |
| `go test -count=1 -json ./...` | PASS; 17 top-level unit cases, plus six log subcases |
| `go vet ./...` | PASS |
| `go mod verify` | PASS; all modules verified |
| OpenAPI structure (`openapi-spec-validator`, existing external QA dependencies) | PASS |
| Linux race + real DB/Kafka integration | PASS, exit 0; 37 top-level cases (17 unit + 20 integration), no skipped tests/failures/race warnings; integration package 138.446 s |

[Structured handoff test report](experiments/be1-handoff-tests-2026-11-12.json)
records the exact command, cases, durations and backend source SHA-256
`3dc78b4cff6f550147f21428b113eef3fc10bc74be2e5ef49a25343ee60b81ff`.
Hash algorithm matches the DB benchmark (relative Go/SQL/module paths and raw
contents). Raw unit/race/build logs are local gitignored `.log` files under
`docs/experiments`. Package-level `skip` for directories without test files is
not a skipped test; all 37 real test cases passed.

Both runtime images built successfully, sequentially, with the pinned Go 1.27.3
Dockerfile. [Fresh runtime smoke](experiments/be1-handoff-runtime-2026-11-12.json)
records image IDs/nonroot user and PASS for health/readiness on 28081/28082.
Requests containing a synthetic marker in a matched path, an unknown path and
query were checked against each container's access logs: marker absent,
registered template and `unmatched` fallback present. This validates deployed
access logging, not the complete client privacy checklist. Historical runtime
statements in the older sections below refer to 2026-11-09.

[Fresh actual outage/restart/recovery](experiments/be1-outage-2026-11-12.json)
PASS: Kafka stopped in `securechat-be1`, backend-a restarted while it was down,
five unique messages accepted and recovered through sync/history, retries kept
message IDs, and one read receipt remained durable. Backlog went from 6 to 0.
Recovery verification took 23.4467373 seconds including the broker start command
and final assertions; this is not an isolated drain-time or throughput result.
Command from the inner application directory:

```powershell
./scripts/verify-be1.ps1 -Project securechat-be1 -BaseA http://localhost:28081 -BaseB http://localhost:28082 -Report docs/experiments/be1-outage-2026-11-12.json
```

Final probes: both 28081 and 28082 return `ready`; backend-a/backend-b,
PostgreSQL, Redis and Kafka are running. Migrations remain version 3,
`dirty=false`; zero `be1_`/`bench_` schemas remain. Volumes were preserved;
only this dedicated project's backend/Kafka services were temporarily stopped
for build resource relief and the outage experiment. The legacy project was
not changed. `git diff --check` PASS (only existing line-ending notices).

BE1 is ready for integration handoff with the two scoped P2 fixes verified.
The BE2 P1 DLQ/offset/dedupe workflow still blocks complete pipeline acceptance;
peer contract acceptance, real Signal, client AI and system-load gates remain
open. The passing outage script does not exercise failed DLQ publishing.

Fresh regression cases: `TestWebSocketBudgetConfiguration`,
`TestWebSocketCiphertextAndFrameBudgets`,
`TestAccessLogOmitsClientPathQueryAndBody`, and integration
`TestWebSocketLargeCiphertextPersistsAndRetriesOverREST`. The socket test checks
65,536 accepted, 65,537 invalid while keeping the connection usable, and a
131,073-byte JSON message rejected with 1009. The integration case additionally
checks intact ciphertext in PostgreSQL and no extra message/seq/outbox on REST
retry or oversized WS/REST rejection.

The 2026-11-09 benchmark and vulnerability scan are retained as dated reports;
they were not rerun for these fixes, which change neither DB queries/indexes nor
dependencies. Complete Signal/client AI/security/load gates remain unverified.

## Follow-up review on 2026-11-09

Historical finding snapshot: the WS budget and raw-path P2 findings are addressed
by the 2026-11-12 changes above; the DLQ P1 remains open.

The implementation covers the BE1 work scheduled across weeks 1–4, but the
following review reopens integration/security issues. Earlier PASS results cover
their tested scenarios and do not establish that the code has no defects.
Frontend and ML remain scaffolds/contracts; real Signal E2EE, client AI and the
whole-team weekly gates are not established by the backend fixtures.

Fresh checks used the existing Go binary at
`D:/Dự án/ChatE2e/.tools/go1.27.3/go/bin/go.exe` (Go 1.27.3 windows/amd64), with
`GOMAXPROCS=2`, `GOFLAGS=-p=1`, `GOMEMLIMIT=256MiB`, from `backend`:

- `go test -count=1 ./...`: PASS for the ordinary unit suite. This command
  excludes integration-tagged tests and is not an integration pass.
- `go vet ./...`: PASS.
- Backend source hash at that review, using the DB benchmark's path/content algorithm,
  is `07e177509d6da99c538ef6cebfa534aaedee76cd5b7aa4b28b988a9ebecc6126`, identical
  to the retained Linux integration report.
- Docker's Linux daemon was unavailable during that review. No fresh DB/Kafka integration,
  Linux race, outage experiment or runtime readiness check was run in this review.
  The runtime/container results below describe the earlier recorded run.
- Two temporary diagnostic tests ran with `go test -count=1 -run '^TestReview'
  -v ./internal/httpapi`: both PASS in confirming the defects described below.
  The diagnostic file was removed after the run; application code was unchanged.

| Priority | Finding and impact | Evidence / ownership |
| --- | --- | --- |
| P1 | Consumer commits source offsets even when DLQ publishing fails. The failed record is still appended to `handled`; a successful subsequent source-offset commit prevents normal replay to that group. This loses the poison record from the intended DLQ workflow; it does not delete the PostgreSQL message. | Static review: `internal/delivery/kafka_consumer.go`, `Run` and `sendToDLQ`. No live Kafka reproduction in this review. BE2 owns the fix; propagate the DLQ error and preserve replay, including dedupe state and later offsets in the same partition. |
| P2 | Service ciphertext limit and WS frame limit use the same 65,536-byte setting. Base64 and JSON framing make a service-valid payload exceed the WS read limit. Large sends work through REST but close WS with code 1009 before reaching messaging. | Local diagnostic: `SendCommand.Validate` accepts a 65,536-byte payload; its actual `gateway.EncodeFrame` output is 87,539 bytes; a real local WS connection with the configured read limit closes with 1009. Shared BE1/BE2 wiring in `cmd/server/main.go` and `internal/gateway/handler.go`; define separate payload/frame budgets. |
| P2 | Access logging retains arbitrary client-controlled URL path text, including rejected routes. Sensitive text accidentally put in a path is persisted despite sensitive-field redaction. This is a confirmed logging exposure, not proof that a correctly encrypted chat message leaks. | Local diagnostic: `/v1/conversations/REVIEW_SYNTHETIC_SECRET/messages` to a 404 handler still leaves the marker in the JSON access log. `internal/httpapi/router.go`, `requestLogger`; log a matched route template or safe fallback rather than the raw path. BE1/shared security work (INF3/SC7). |

Other known open work remains: per-connection presence expiry, consumer lag,
retry/rebalance/load experiments, Signal/client privacy verification and contract
acceptance. `DELIVERY_TRANSPORT=redis` has only a subscriber, with no matching
relay publisher (`cmd/server/main.go` TODO); it is not an operational fallback.

## Completed checks

Plan import on 2026-11-09: the original four-week Word plan and its archived
text/table extraction are stored under [plans](plans/). The Word SHA-256 matches
the archived original:
`FC90F952484C496C2B00AE4576F1238E969E14ED034D81C8F53B06E9EAA890DC`.
README, AGENTS and PROJECT_PLAN now point to this local baseline. This was a
documentation-only update; the runtime checks below were not rerun for it.
Word ZIP integrity, byte-identical extraction copy and all 30 local links in
the affected Markdown documents checked PASS.
Whole-team weekly gates remain unverified as explained in PROJECT_PLAN.

| Check | Result |
| --- | --- |
| Source checkpoint | 112 source files, full history bundle and working-tree patch outside both repositories |
| Go unit suite on Windows Go 1.27.3 | PASS, including JWT, configuration, JSON boundaries and log redaction |
| go vet / go build / go mod verify | PASS; all modules verified |
| OpenAPI and Kafka JSON Schema structure | PASS using openapi-spec-validator/jsonschema in an external QA dependency folder |
| Source vulnerability scan, govulncheck v1.9.0 / Go 1.27.3 | Exit 0; 0 symbol findings, 0 imported-package findings, 1 unimported module warning |
| Database benchmark on final dependencies | PASS; 6,000 measured operations, page/order/count/seq/outbox checks; disposable schemas cleaned |
| Linux race and real DB/Kafka integration | PASS, exit 0; 19 integration cases, no SKIP/FAIL/data-race warning; integration package 86.586 s |
| Runtime image build and two containers | PASS; both ready on 127.0.0.1:28081 and :28082 |
| Real Kafka stop / backend restart / recovery | PASS, five unique messages + one receipt; backlog 6 to 0 |

The initial unit command could not compile because go.sum was absent. An early
parallel Windows build exhausted memory; subsequent builds use GOMAXPROCS=2,
GOFLAGS=-p=1 and bounded Go heap. An initial integration pass found two fixture
errors (an idle test socket not answering pings, and Kafka timeout below its
minimum); both were fixed and the two cases reran PASS. An early Linux cold
build was stopped to upgrade dependencies; it is not a passing race result.
The first cold runtime readiness poll timed out; subsequent direct probes and
the actual API restart during Kafka outage passed. Final probes return ready
for both gateways.

[Structured test results](experiments/be1-test-summary.json) retain all 33 passing
cases (14 unit and 19 integration), durations and the verified backend source
hash. No generated be1/bench schema remained after the run. Full build/race logs
are local gitignored files under docs/experiments.

## Security evidence

[Before scan](security/be1-2026-11-09/govulncheck-before.txt) reported six reachable
findings. [After scan](security/be1-2026-11-09/govulncheck-after.txt) reports none
at symbol or imported-package level. Relevant upgrades include JWT 5.2.2,
pgx 5.11.0, go-redis 9.22.0, franz-go 1.22.2, compress 1.20.3, x/text 0.42.0
and x/crypto 0.57.0. Go 1.27.3 is used for the runtime and scanner.

The remaining warning is GO-2026-5932 in x/crypto/openpgp. The application imports
bcrypt, not openpgp; scanner output confirms no imported-package/call finding.
This is documented rather than described as a completely warning-free scan.
Primary advisories are linked in the retained scanner reports, including
[JWT](https://pkg.go.dev/vuln/GO-2025-3553) and
[pgx](https://pkg.go.dev/vuln/GO-2026-5004).

See [backend security review](security/be1-review.md) for implemented controls
and the boundaries of this verification.

## Database benchmark

[Raw report](experiments/be1-db-2026-11-09.json) records Go/OS/PostgreSQL version,
source SHA-256, EXPLAIN ANALYZE plans and all rounds. Command, from backend:

```powershell
$env:POSTGRES_DSN='postgres://securechat:securechat@localhost:25432/securechat?sslmode=disable'
go run ./cmd/dbbench -out ../docs/experiments/be1-db-2026-11-09.json
```

Fixture: 1,000 and 10,000 seed messages, 256-byte opaque payloads, 50 rows/page,
three offsets, three rounds and 100 measured queries per round, plus five
warmups per scenario. Query order alternates across rounds. Real service sends
use one and four workers into one hot conversation, 200 sends/configuration/round.
There are 3,600 measured reads and 2,400 measured sends, all checked for correctness.

| Seed rows | Keyset p50 range ms | Offset p50 range ms | Hot send p95 range ms |
| --- | --- | --- | --- |
| 1,000 | 1.067–2.491 | 1.123–2.165 | 19.740–61.120 |
| 10,000 | 1.038–1.455 | 1.071–3.749 | 14.420–104.392 |

Ranges span different offsets/worker configurations and rounds, not confidence
intervals or a single aggregate percentile. The deep 10,000-row keyset plan used
uq_messages_conv_seq (execution 0.042 ms); the offset fixture took 26.349 ms in
its one EXPLAIN run. These plan times are distinct from client-observed query
percentiles. Small-table plans can choose scans/sorts; no index is forced.

Environment: Windows host with approximately 4 GB RAM, Docker Linux VM limited
to approximately 1.74 GiB, PostgreSQL 16.15, Go 1.27.3, two Go execution threads.
These local DB/service measurements exclude HTTP, Signal, Kafka consume/push,
multi-instance scaling and AI. They do not establish production capacity.

## Integration and rollout boundaries

[Actual outage report](experiments/be1-outage-2026-11-09.json): Kafka was stopped
in the dedicated securechat-be1 project and backend-a restarted while it was
down. Five messages were accepted, each retry returned the same message ID,
offline sync returned all five and a recipient read receipt remained durable.
Backlog reached six. Starting Kafka drained it to zero; history retained five
unique IDs and sender sync recovered the late read receipt. Verification elapsed
14.9707392 seconds from before the broker start command through final assertions;
this is not a precise isolated drain-time or throughput benchmark.

Final stack: PostgreSQL 25432, Redis 26379, Kafka 29094, gateways 28081/28082,
all host binds loopback. JWT secret is random in the gitignored local .env and
dev-login is disabled. Kafka log files were verified in the mounted
/var/lib/kafka/data directory. No legacy ChatE2e volumes were removed or changed.
Migrations report version 3, dirty=false.

The suite uses generated isolated PostgreSQL schemas, actual SQL migrations and
real HTTP/WS sockets. Cross-instance routing uses two in-process gateway servers
with independent Kafka consumer groups. A network-unreachable Kafka producer
tests durable acceptance and recovery without stopping another project's broker.
Relay tests inject lost ACK/cancel-before-mark and terminate the actual advisory
lock session. The cancel window is not an OS process-crash proof.

Migrations 000002 and 000003 are forward additions; initial migration 000001 is
unchanged. Receipt migration snapshots existing state without creating old
Kafka events. Stop old receipt writers during migration; mixed-version writers
cannot populate the new receipt change feed correctly.

Outstanding shared evidence: real Signal encryption/decryption, plaintext marker
inspection across the complete client path, consumer lag, reconnect storm,
system capacity and BE2/FE1 contract acceptance. See [handoff](be1-handoff.md).
