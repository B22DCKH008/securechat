-- Run after every correctness, load or failure test. Each "violation" query
-- must return no rows; the backlog must reach 0 once the system is idle.
-- docker compose -p <project> exec -T postgres psql -U securechat -d securechat < bench/sql/invariants.sql
\echo '== violation: gaps in per-conversation seq (valid while no message is deleted)'
SELECT conversation_id, count(*) AS rows, min(seq), max(seq)
FROM messages GROUP BY conversation_id HAVING min(seq) <> 1 OR count(*) <> max(seq);

\echo '== violation: duplicate (sender, clientMessageId)'
SELECT sender_id, client_message_id, count(*) FROM messages GROUP BY 1, 2 HAVING count(*) > 1;

\echo '== violation: conversation counter differs from stored messages'
SELECT c.id, c.last_seq, COALESCE(max(m.seq), 0) AS max_seq
FROM conversations c LEFT JOIN messages m ON m.conversation_id = c.id
GROUP BY c.id, c.last_seq HAVING c.last_seq <> COALESCE(max(m.seq), 0);

\echo '== violation: group text message without any recipient copy'
SELECT m.id FROM messages m JOIN conversations c ON c.id = m.conversation_id
WHERE c.kind = 'group' AND m.kind = 'message'
  AND NOT EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id = m.id);

\echo '== info: unpublished outbox rows (must reach 0 when idle)'
SELECT count(*) AS outbox_backlog FROM outbox WHERE published_at IS NULL;

\echo '== info: storage size per table'
SELECT relname, n_live_tup AS approx_rows, pg_size_pretty(pg_total_relation_size(relid)) AS total
FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
