# Verification: reaction và ảnh/video — 2026-11-28

Nhánh `phuc/be2/v2`, trên nền `main` tại `dfa2596`. Thiết kế:
[media-and-reactions.md](media-and-reactions.md).

Môi trường: Linux, 4 vCPU, 7,7 GiB RAM (có project Compose khác đang chạy, không bị
đụng tới). Go 1.27.3 với `GOMAXPROCS=2 GOFLAGS=-p=1 GOMEMLIMIT=256MiB`; Node
22.14.0 trong container; PostgreSQL 16, Redis 7.4, Kafka 3.8.0 (một broker),
SeaweedFS 3.97. Không xóa volume nào.

## Kết quả

| Kiểm tra | Kết quả |
| --- | --- |
| `gofmt -l`, `go vet`, `go vet -tags=integration`, `go mod verify` | sạch / PASS |
| Linux race + PostgreSQL, Kafka, Redis, kho S3 thật (`compose.test.yml`, toàn bộ) | exit 0: **61 case cấp cao nhất PASS**, 0 fail, 0 skip, 0 data race; gói integration 258 s |
| Frontend: prettier, `tsc --noEmit`, vitest, build | PASS; **219/219 test** |
| `npm run test:e2e`: code client thật, alice ở backend A, bob ở backend B | **4/4 PASS** |
| `bench/sql/invariants.sql` trên DB sau E2E | không vi phạm, backlog 0 |

Bốn case Go mới: `TestAttachmentConfiguration`,
`TestAttachmentHTTPUploadDownloadAndAuthorization`,
`TestAttachmentQuotaVisibilityAndCleanup`, `TestAttachmentMigrationDownAndUp`.
Chúng kiểm: policy chặn sai kích thước và đổi key; header CORS ở cả upload và
download; không tải được khi không ký, URL bị sửa, người ngoài hội thoại, upload
chưa hoàn tất; hạn mức khi 10 yêu cầu đồng thời; thành viên vào sau và bị xóa;
cleanup giữ dòng khi kho không truy cập được; API trả 503 khi tắt tính năng.

E2E gồm: tin có emoji với trạng thái đã nhận rồi đã xem; thả và gỡ reaction; gửi
ảnh, người nhận giải mã đúng từng byte, đối tượng trên kho khác bản rõ, người
ngoài bị từ chối; người nhận offline rồi sync lại tin chữ và video. Dữ liệu ảnh và
video trong bài test là byte giả với MIME tương ứng.

Log thô không được commit (`.gitignore` chặn `*.log`).

## Lỗi phát hiện khi làm

1. Image `minio/minio` không tải được từ Docker Hub và quay.io; chuyển sang
   SeaweedFS sau khi probe presigned POST/GET trên container thật.
2. SeaweedFS không trả header CORS cho phản hồi upload khi bucket chưa có luật
   CORS, nên trình duyệt sẽ coi upload là lỗi dù file đã lưu. Backend tự đặt luật
   CORS; integration test kiểm header này.

## Chưa kiểm chứng

- Trình duyệt thật (CORS, `<img>`/`<video>`, điện thoại). Header CORS mới được kiểm
  bằng client HTTP.
- E2EE thật: tin vẫn dùng `MockCryptoProvider`, nên khóa file không được bảo vệ.
- Hiệu năng upload/tải, file gần 25 MiB trên thiết bị yếu, tải đồng thời.
- Chat nhóm trong giao diện (chưa có), kể cả media nhóm phía client.
- Các mục tải, scale và gây lỗi trong
  [testing-and-optimization.md](testing-and-optimization.md).
