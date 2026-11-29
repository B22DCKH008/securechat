#!/usr/bin/env bash
# SC7 / KF12 / INF3: search every server-side store for a known PLAINTEXT marker.
#
# 1. Send messages whose plaintext contains MARKER from the real E2EE client
#    (e.g. E2E_MARKER=... npm run test:e2e).
# 2. ./scripts/scan-plaintext.sh MARKER
#    Another project/files: COMPOSE="docker compose -p name -f a.yml -f b.yml"
#
# The marker is searched as raw text, hex (pg_dump prints bytea as hex) and
# base64 at all three byte alignments (JSON payloads carry bytes as base64).
# Searching only the raw text would report "clean" even for unencrypted bytes.
# Verify the scan itself with a positive control: upload base64(plaintext) as a
# ciphertext and confirm that it is found. A clean result is evidence about the
# scanned data, not a proof of cryptographic security. Client-side storage,
# object storage (encrypted blobs) and network captures are not covered.
set -uo pipefail
M="${1:?usage: scan-plaintext.sh <marker>}"
[[ "$M" =~ ^[A-Za-z0-9_-]{12,}$ ]] || { echo "marker: at least 12 characters of A-Za-z0-9_-" >&2; exit 2; }
read -r -a DC <<<"${COMPOSE:-docker compose}"

patterns=("$M" "$(printf '%s' "$M" | od -An -tx1 | tr -d ' \n')")
for k in 0 1 2; do
  pad=$(printf '%*s' "$k" '' | tr ' ' 'x')
  encoded=$(printf '%s%s' "$pad" "$M" | base64 | tr -d '\n=')
  start=$(( (k * 4 + 2) / 3 ))                    # skip characters mixed with the pad
  end=$(( (k + ${#M}) * 8 / 6 ))                  # drop characters mixed with what follows
  patterns+=("${encoded:start:end-start}")
done
pattern_file=$(mktemp); trap 'rm -f "$pattern_file" "$data"' EXIT
data=$(mktemp)
printf '%s\n' "${patterns[@]}" >"$pattern_file"

fail=0
# check NAME COMMAND...: the command must succeed and produce data, otherwise the
# result is ERROR (a store that cannot be read is never reported as clean).
check() {
  local name="$1" allow_empty="$2"; shift 2
  if ! "$@" >"$data" 2>/dev/null; then printf '%-26s ERROR (cannot read)\n' "$name"; fail=1; return; fi
  if [[ ! -s "$data" && "$allow_empty" != empty-ok ]]; then printf '%-26s ERROR (no data scanned)\n' "$name"; fail=1; return; fi
  local hits; hits=$(grep -a -c -F -f "$pattern_file" "$data")
  printf '%-26s hits=%-4s scanned_bytes=%s\n' "$name" "$hits" "$(wc -c <"$data")"
  [[ "$hits" != 0 ]] && fail=1
}

topic() { # exits non-zero only if the broker cannot be reached; a timeout ends the read
  "${DC[@]}" exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --describe --topic "$1" >/dev/null || return 1
  "${DC[@]}" exec -T kafka /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server kafka:9092 \
    --topic "$1" --from-beginning --timeout-ms 8000 || true
}

check "postgres (all tables)" required "${DC[@]}" exec -T postgres pg_dump -U securechat --data-only securechat
check "kafka chat.messages"   required topic chat.messages
for t in chat.receipts chat.retry chat.dlq; do check "kafka $t" empty-ok topic "$t"; done
check "redis keys and values" empty-ok "${DC[@]}" exec -T redis sh -c '
  redis-cli --scan | while read -r k; do
    echo "$k"
    case "$(redis-cli type "$k")" in
      string) redis-cli get "$k" ;;
      hash) redis-cli hgetall "$k" ;;
      set) redis-cli smembers "$k" ;;
      list) redis-cli lrange "$k" 0 -1 ;;
      zset) redis-cli zrange "$k" 0 -1 ;;
    esac
  done'
check "backend logs"          required "${DC[@]}" logs --no-color backend-a backend-b
exit $fail
