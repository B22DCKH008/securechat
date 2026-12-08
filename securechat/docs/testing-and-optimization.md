# Kiểm thử và tối ưu hệ thống

Tài liệu này là **kế hoạch**. Phần nào đã chạy được ghi rõ ở mục 1; các mục tải,
scale và gây lỗi dưới đây **chưa chạy** trừ khi có bằng chứng trong
`docs/experiments/` hoặc báo cáo verification.

## 1. Đã có

| Kiểm tra | Lệnh |
| --- | --- |
| Unit Go | `cd backend && go test ./...` |
| Linux race + PostgreSQL, Kafka, Redis, kho S3 thật | `docker compose -p <tên> -f docker-compose.yml -f compose.test.yml run --rm be1-test` |
| Frontend | `cd frontend && npm run typecheck && npm test && npm run build` |
| Frontend với backend thật (Signal) | `npm run test:e2e` (xem `frontend/e2e/live.e2e.ts`) |
| Trình duyệt thật | `node e2e/browser-smoke.mjs` (hướng dẫn ở đầu file) |
| Quét plaintext phía server | `E2E_MARKER=<12+ ký tự> npm run test:e2e` rồi `./scripts/scan-plaintext.sh <marker>`, kèm đối chứng dương |
| Tải thăm dò | `bench/k6/send_messages.js`, `bench/k6/reconnect_storm.js` |
| Tính đúng đắn của dữ liệu | `bench/sql/invariants.sql` |

Đã đo: một lượt k6 5 VU, 30 giây giữa hai instance (1.320/1.320 tin) và 50 kết nối
reconnect. Đó **không phải** giới hạn của hệ thống: kịch bản tự giãn nhịp gửi.
Ngày 2026-12-08 đã đo thêm 10/50/100 VU với 1 và 2 instance, 60 giây, một lượt mỗi cấu hình:
xem `experiments/load-1v2-2026-12-08.md` (không mất, không trùng; độ trễ đầu-cuối tăng vọt ở 100 VU, chưa rõ nguyên nhân).

## 2. Bài toán và trạng thái

| Bài toán | ID | Cơ chế hiện có | Bằng chứng còn thiếu |
| --- | --- | --- | --- |
| Mất ACK, retry, trùng | RS1, RS2, RS37 | idempotency, transaction | lỗi khi đang tải |
| Offline và thứ tự | RS3–RS7, RS43 | sync cursor, khóa seq | thời gian đuổi kịp với 1.000 và 10.000 tin |
| Reconnect storm, slow consumer | RS15–RS18 | resync, hàng đợi giới hạn | so sánh jitter; client không đọc socket |
| 1 so với 2 instance | RS21, EXP2 | hai instance | chưa đo |
| DB, pool, hot conversation | RS22–RS27 | index, keyset | chưa có tải toàn hệ thống |
| Fan-out nhóm | RS31–RS33 | pairwise, tối đa 32 | đo theo cỡ nhóm |
| Phân rã độ trễ | EXP11 | metric `securechat_stage_accepted_to_*` | chưa báo cáo phân rã |
| Kafka/Redis/DB lỗi | RS38, RS39, KF8, EXP12 | outbox, fail-open | khi có người nhận WS |
| Quét plaintext | SC7, KF12 | Signal, redaction, script quét | Redis lúc có dữ liệu; chụp mạng chiều về; sau khi gây lỗi (retry/DLQ có bản ghi) |

## 3. Nguyên tắc đo

1. Mỗi lần đổi một biến. Tăng tải theo bậc, mỗi bậc 3–5 phút, lặp ít nhất 3 lần.
2. Đúng trước, nhanh sau: thiếu, trùng, sai thứ tự phải bằng 0.
3. Ghi commit, cấu hình, CPU/RAM, tải **đặt ra** và **đạt được**, p50/p95/p99, lỗi.
4. Tìm giới hạn bằng tải theo tốc độ cố định (`constant-arrival-rate` của k6); tải
   theo số VU tự chậm lại khi server chậm.
5. Mặc định 20 request/giây mỗi user (`RATE_LIMIT_PER_SECOND`). Kiểm tra
   `securechat_rate_limited_total` để không đo nhầm giới hạn này.
6. k6 chạy cùng máy tranh CPU. Số đo trên máy 7,7 GiB dùng chung chỉ để so sánh.
7. Dùng project Compose riêng (`-p securechat-load`). Không xóa volume, không dừng
   project khác.

Sau mọi bài test chạy `bench/sql/invariants.sql`. SQL không biết client đã được báo
gì, nên công cụ tải phải đối chiếu thêm: **mọi ID đã `accepted` đều có trong DB và
tới người nhận qua WS hoặc sync.**

### Thu số liệu

```bash
docker compose -p securechat-load --profile observability up -d --build
docker stats
curl -s localhost:8081/metrics | grep securechat_
```

```promql
sum(rate(securechat_outbox_published_total[1m]))
max(securechat_outbox_backlog)
histogram_quantile(0.95, sum by (le) (rate(securechat_stage_accepted_to_published_seconds_bucket[1m])))
```

Ba metric `stage_accepted_to_*` cùng tính từ mốc accepted. Không trừ p95 của chúng
cho nhau để ra p95 từng chặng. Metric `published` chỉ có ở instance giữ relay.

## 4. Giả thuyết cần kiểm đầu tiên: outbox relay

`internal/outbox/relay.go` publish **từng record một**: gửi, chờ ACK, `UPDATE` đánh
dấu, rồi mới tới record sau; chỉ một instance làm. Producer đặt
`ProducerLinger(5ms)`. **Nếu** mỗi record phải chờ hết linger thì cả cụm không quá
khoảng 200 event/giây. Tin 1:1 có đủ delivered và read tạo 3 event. Đây là suy luận
từ code, **chưa đo**, và chưa xác minh cách `ProduceSync` xử lý linger.

Dấu hiệu xác nhận: tải tăng, accept vẫn nhanh, backlog tăng đều, tốc độ publish đi
ngang. Loại trừ CPU của Kafka và PostgreSQL trước khi kết luận.

Hướng tối ưu nếu đúng (relay thuộc BE1, cần thống nhất trước):

- mỗi đợt gửi song song **tối đa một record cho mỗi hội thoại**;
- chỉ đánh dấu record đã được ACK; hội thoại có record lỗi chưa được gửi tiếp;
- giữ được thứ tự trong hội thoại và "publish xong mới đánh dấu";
- đổi lại khi crash replay nhiều hơn: kiểm sức chứa dedupe và dedupe ở client;
- không giúp một hội thoại nóng;
- test thêm: record lỗi, mất leadership giữa đợt, crash sau ACK trước khi đánh dấu.

## 5. Lộ trình

### Giai đoạn 1: tính đúng đắn khi có lỗi
Mất ACK rồi gửi lại cùng `clientMessageId`; restart một backend giữa tải; người nhận
offline 1.000 và 10.000 tin; nhiều người ghi một hội thoại qua hai instance. Đạt khi
invariants sạch và mọi tin accepted đến đủ.

### Giai đoạn 2: mốc và giới hạn (EXP1, EXP11)
20, 50, 100, 150, 200, 300 tin/giây; hai chế độ không ACK và có đủ receipt. Ngưỡng
đề xuất (nhóm cần chốt): p95 accept < 500 ms, p95 đầu-cuối < 1 s, lỗi < 0,1%,
backlog không tăng liên tục.

### Giai đoạn 3: tối ưu có kiểm soát (EXP10)
Đo → giả thuyết → sửa một thứ → đo lại cùng kịch bản → chạy lại test đúng đắn.

| Ứng viên | Khi nào | Cách làm và điều phải giữ |
| --- | --- | --- |
| Relay | mục 4 được xác nhận | song song theo hội thoại |
| Receipt | chế độ có ACK kém hẳn | kiểm chờ khóa dòng conversation; ACK theo lô hoặc watermark. Đổi hợp đồng: migration mới, tương thích ngược |
| Pool DB | chờ pool cao | thử 5, 10, 20, 40; nhiều hơn chưa chắc nhanh hơn |
| Sync (RS22) | tăng theo số hội thoại | gộp bằng `LATERAL`; giữ `joinedSeq`, giới hạn byte, `left` |
| Rate limit (RS30) | một user làm xấu p95 người khác | token bucket, tách send/ack/sync, tính theo số người nhận; kiểm cả đường ACK qua WS |

### Giai đoạn 4: scale và fan-out
- 1 so với 2 instance, theo cả hai cách: cùng giới hạn mỗi instance và cùng tổng tài
  nguyên.
- Hot conversation: cùng tổng tốc độ, 1 nhóm so với 100 hội thoại.
- Nhóm 2, 8, 16, 32 ở cùng tin/giây, thêm một lượt cùng bản sao/giây.
- Redis Pub/Sub so với Kafka (`DELIVERY_TRANSPORT=redis`, EXP13).

### Giai đoạn 5: kết nối
Reconnect storm với jitter 0, 5, 10 giây, mỗi client gọi sync sau `resync`; 1–10%
client không đọc socket (cần client riêng, k6 khó làm); kill instance và đo thời
gian presence mất; đo CPU và lag ở 1, 2, 3 instance.

### Giai đoạn 6: lỗi và quá tải
Chạy ổn định 50–70% mức tối đa, gây lỗi 30–60 giây, khôi phục, chạy invariants.

| Lỗi | Đạt khi |
| --- | --- |
| Kafka dừng, có người nhận WS | vẫn accepted, backlog về 0 (tốc độ rút lớn hơn tốc độ tin mới), không thiếu |
| Redis dừng | gửi, nhận, sync vẫn chạy; timeout Redis không làm chậm đường gửi |
| PostgreSQL dừng | không có accepted giả, tự phục hồi, retry không tạo trùng |
| Kho object dừng | chat chữ bình thường, media báo lỗi rõ, cleanup làm lại sau |
| Quá tải 120–150% | RAM có giới hạn, lỗi rõ ràng, phục hồi khi giảm tải |

## 6. Lưu lượng lớn

### Ước lượng (số giả định: 40 tin/người/ngày, cao điểm ×5, ~1 KB/tin)

| Người dùng/ngày | Trung bình | Cao điểm | Dung lượng/năm |
| --- | --- | --- | --- |
| 10.000 | ~5 tin/s | ~23 tin/s | ~150 GB |
| 100.000 | ~46 tin/s | ~230 tin/s | ~1,5 TB |
| 1.000.000 | ~460 tin/s | ~2.300 tin/s | ~15 TB |

Thay 1 KB bằng số đo thật (phần cuối `invariants.sql`, sau khi nạp 100 nghìn, 1 và
10 triệu tin nếu đĩa đủ), tính cả `message_recipients`, receipt và media. Dùng
`EXPLAIN (ANALYZE, BUFFERS)` cho history, sync và chống trùng.

Tải thật lớn hơn số tin: mỗi ACK là một transaction và khóa cùng dòng conversation
với đường gửi. Nhóm 32 người: một tin có 31 bản mã và tới 62 ACK. Reaction cũng là
một lượt gửi. Dự đoán receipt nghẽn trước tin nhắn, cần đo.

### Thang mở rộng, chỉ bước tiếp khi số đo đòi hỏi

1. Tận dụng một PostgreSQL: index, pool, gộp truy vấn, theo dõi autovacuum.
2. Retention và lưu trữ lạnh; media nằm ngoài DB (đã làm).
3. Partition `messages` theo hash `conversation_id`. **Cảnh báo:** unique trên bảng
   partition phải chứa khóa partition; `(sender_id, client_message_id)` không thỏa,
   phải đổi phạm vi idempotency hoặc tách bảng chống trùng. Khóa ngoại tới
   `messages(id)` cũng phải thiết kế lại.
4. Read replica cho lịch sử cũ; sync sau reconnect vẫn đọc primary.
5. Shard theo `conversation_id` (message, seq, outbox cùng shard; mỗi shard một
   relay). Sync của một user phải gom nhiều shard.
6. Wide-column store ở quy mô rất lớn, đánh đổi mất transaction hiện có. Ngoài phạm
   vi đồ án.

Về kết nối và routing: tách gateway khỏi core khi số kết nối và tải ghi cần scale
riêng; broadcast Kafka khiến mỗi instance đọc toàn bộ lưu lượng, chỉ chuyển sang
định tuyến theo presence khi chi phí đó đáng kể, và phải giữ đường sync khi presence
sai. Nếu dùng PgBouncer, kết nối của relay không được qua transaction pooling vì
dùng advisory lock theo phiên.

## 7. Mẫu ghi kết quả (`docs/experiments/EXPxx-<tên>.md`)

Commit, máy, số instance, cấu hình, lệnh, tải đặt ra và đạt được (kể cả
`dropped_iterations`), p50/p95/p99, lỗi, thiếu/trùng, backlog, lag, CPU/RAM, kết quả
invariants, kết luận và giới hạn. Tối ưu phải có bảng trước và sau.

## 8. Nếu thiếu thời gian

Công cụ tải theo tốc độ → giai đoạn 1 → giai đoạn 2 → một tối ưu → 1 so với 2
instance → Kafka dừng khi đang tải. Chuỗi này chưa gồm bảo mật (SC7, KF12).

## 9. Giới hạn của đồ án

Một broker Kafka (RF=1), không HA; một PostgreSQL; chưa sharding, replica hay đa
vùng. Trình bày chúng như phân tích đánh đổi, không phải tính năng đã có.
