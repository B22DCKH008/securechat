# Reaction và gửi ảnh/video

## Trạng thái và giới hạn quan trọng

**Mã hóa tin nhắn của frontend vẫn là `MockCryptoProvider`.** File được mã hóa thật
bằng AES-256-GCM trước khi upload, nhưng **khóa file nằm trong nội dung tin**, mà
tin chưa được mã hóa thật. Vì vậy hiện tại server vẫn đọc được khóa file, nội dung
tin và reaction. Chỉ được gọi là E2EE sau khi `SignalCryptoProvider` hoạt động.
Khi đó phần media và reaction không cần đổi.

## Định dạng nội dung (nằm trong phần mã hóa)

Cài đặt: `frontend/src/features/messages/content.ts`.

- Tin chữ (kể cả emoji) gửi nguyên văn, tương thích tin đã lưu.
- Nội dung có cấu trúc: `U+0001` + `sc:` + JSON `{v: 1, type, ...}`.
- Chữ người dùng gõ bắt đầu bằng `U+0001` được bọc thành `type: "text"`, nên không
  giả được reaction hay media.
- `v` hoặc `type` lạ hiển thị "chưa hỗ trợ". Client cũ chưa có mã này sẽ hiện chuỗi
  thô, nên cần cập nhật client trước khi bật tính năng.

| type | Trường |
| --- | --- |
| `reaction` | `target` (messageId), `emoji`, `op`: `add` \| `remove` |
| `media` | `media`: `kind`, `mime`, `attachmentId`, `key`, `iv`, `sha256` (của bản mã), `size` (file gốc) |

Allowlist MIME: JPEG, PNG, GIF, WebP, MP4, WebM. Không có SVG hay HTML.

## Reaction: không cần code backend

Reaction là tin E2EE thường, nên đi qua đúng đường message + seq + outbox, Kafka,
WebSocket, sync và retry. Server không phân biệt được.

Quy tắc phía client (`timeline.ts`): mỗi người một reaction trên một tin, thao tác
có `seq` lớn nhất thắng; người thả là `senderId` do server gán; chỉ gắn vào tin gốc
trong cùng hội thoại; reaction đến trước tin gốc vẫn gắn đúng; không tạo bong bóng,
không gửi receipt, không chạy AI.

Chi phí: mỗi lần thả hoặc gỡ tốn một seq và một lượt gửi (nhóm: một bản mã cho mỗi
thành viên). Server không đếm tổng reaction được. Rate limit gửi dùng chung với tin
thường. Danh sách chat đang hiển thị `lastSeq` thành "N tin", nên con số này đếm cả
reaction.

## Ảnh và video

```
Client A: sinh khóa → AES-256-GCM → POST /v1/conversations/{id}/attachments {sizeBytes}
          → POST thẳng lên kho (policy ràng buộc key và ĐÚNG kích thước)
          → POST /v1/attachments/{id}/complete
          → gửi tin {type: "media", ...khóa} theo đường gửi bình thường
Client B: giải mã tin → GET /v1/attachments/{id} → tải bản mã
          → kiểm kích thước và SHA-256 → giải mã
```

Outbox, topic Kafka, router và giao thức WebSocket **không thay đổi**.

### Dữ liệu và quyền

Migration `000005_attachments` lưu: hội thoại, người upload, object key do server
sinh, kích thước bản mã, trạng thái `pending`/`ready`, `created_seq`, hạn xóa. Không
lưu tên file, MIME hay khóa.

Vì server không biết tin nào trỏ tới file nào, quyền đọc dựa trên dòng attachment:
đang là thành viên và `joinedSeq <= created_seq` (người upload luôn đọc được khi còn
là thành viên). Người không được phép nhận `404` để không dò được ID.

Hệ quả cho chat nhóm: nếu gửi tin media bị `membership_changed`, client **phải
upload lại**, để thành viên mới đọc được. Frontend hiện chỉ hỗ trợ chat 1:1.

### Giới hạn và vòng đời

| Mục | Mặc định |
| --- | --- |
| File gốc | tối đa 25 MiB (mã hóa nguyên khối trong RAM) |
| Hạn mức mỗi người | 500 MiB, giữ chỗ dưới advisory lock nên không vượt khi gọi đồng thời |
| URL ký | 10 phút |
| Upload dở | xóa sau 1 giờ |
| File hoàn tất | xóa sau 30 ngày |

Job cleanup chạy ở mọi instance (`FOR UPDATE SKIP LOCKED`), xóa object trước rồi mới
xóa dòng, nên kho lỗi thì lần sau làm lại.

Giới hạn đã biết:

- URL tải đã cấp vẫn dùng được đến khi hết hạn, kể cả khi người đó vừa bị xóa khỏi
  nhóm. File đã tải về thì không thu hồi được.
- URL upload còn hạn cho phép người upload ghi đè bằng nội dung khác **cùng kích
  thước**. Người nhận phát hiện nhờ SHA-256 và tag GCM.
- Xóa cả hội thoại (chưa có API) sẽ cascade mất dòng và để lại object mồ côi.
- Sau khi file hết hạn, tin nhắn còn nhưng không tải được file.
- Chưa có: upload tiếp khi đứt mạng, mã hóa theo khúc cho video lớn, phát trực
  tuyến, thumbnail, quét nội dung (server không đọc được).
- Server vẫn biết ai upload, lúc nào và kích thước.

## Kho object

Dùng **SeaweedFS 3.97** qua API S3 (`compose.media.yml`). Lý do: ngày 2026-11-28,
image `minio/minio` không tải được từ Docker Hub và quay.io trong môi trường này.
Backend chỉ dùng API S3 (thư viện `minio-go`), nhưng đổi kho phải chạy lại
integration test vì mức hỗ trợ presigned POST và CORS khác nhau.

Đã kiểm trên SeaweedFS thật: policy chặn sai kích thước và đổi key; upload bằng URL
hết hạn trả `307` và không lưu gì (client coi redirect là lỗi); truy cập không ký
hoặc sửa URL bị `403`. **Phản hồi upload chỉ có header CORS sau khi đặt CORS cho
bucket**; backend tự đặt từ `S3_CORS_ORIGINS` khi khởi động.

Khi deploy:

- `S3_PUBLIC_ENDPOINT` phải là địa chỉ HTTPS trình duyệt truy cập được (chữ ký gắn
  với host). Reverse proxy phải giữ nguyên Host.
- Chỉ publish cổng S3. Cổng master, volume và filer của SeaweedFS **không có xác
  thực**, nên chỉ để trong mạng riêng.
- Đổi `OBJECTSTORE_SECRET_KEY`; sao lưu cả PostgreSQL lẫn volume `mediadata`.
- Kho object không nằm trong `/readyz`: kho lỗi chỉ làm hỏng media, chat vẫn chạy.
- Metric: `securechat_attachments_total{event="created|completed|removed"}`.

## Chạy thử

```bash
docker compose -f docker-compose.yml -f compose.media.yml up -d --build
cd frontend && npm install && npm run dev          # Node >= 22.12, http://localhost:5173
# kiểm tra tự động với backend thật:
E2E_BASE_A=http://localhost:8081 E2E_BASE_B=http://localhost:8082 npm run test:e2e
```

Mở file trên LAN qua `http://<ip>` sẽ không chạy được vì WebCrypto cần HTTPS hoặc
`localhost`.
