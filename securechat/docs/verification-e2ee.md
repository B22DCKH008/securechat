# Verification: E2EE Signal cho chat 1:1 — 2026-11-28/29

Nhánh `phuc/be2/v2`, trên nền `e6662a3`. Thiết kế, mô hình tin cậy và giới hạn:
[security/e2ee.md](security/e2ee.md).

Môi trường: Linux, 4 vCPU, 7,7 GiB RAM (có project Compose khác đang chạy, không bị
đụng tới). Go 1.27.3 với `GOMAXPROCS=2 GOFLAGS=-p=1 GOMEMLIMIT=256MiB`; Node
22.14.0 trong container; PostgreSQL 16, Redis 7.4, Kafka 3.8.0 (một broker),
SeaweedFS 3.97; Google Chrome 144 headless trên máy chủ. Không xóa volume nào.

## Kết quả

| Kiểm tra | Kết quả |
| --- | --- |
| `gofmt -l`, `go vet`, `go vet -tags=integration` | sạch / PASS |
| Linux race + PostgreSQL, Kafka, Redis, kho S3 thật (`compose.test.yml`, toàn bộ) | exit 0: **63 case cấp cao nhất PASS**, 0 fail, 0 skip, 0 data race; gói integration 297 s |
| Frontend: prettier, `tsc --noEmit`, vitest, build | PASS; **252/252 test** |
| `npm run test:e2e` với Signal thật, hai backend | **6/6 PASS** |
| `e2e/browser-smoke.mjs`, bản build production, Chrome headless | **PASS**, console không lỗi |
| `scripts/scan-plaintext.sh` sau E2E Signal | 0 hit trong PostgreSQL, Kafka `chat.messages` và `chat.receipts`, log backend |
| Đối chứng dương (gửi byte không mã hóa kiểu `mock-v0`) | script **tìm thấy** trong PostgreSQL và Kafka, exit 1 |
| `bench/sql/invariants.sql` sau E2E | không vi phạm, backlog 0 |

Lượt race backend chạy trên mã backend cuối. E2E, smoke trình duyệt, quét và toàn
bộ frontend chạy lại sau thay đổi giao diện cuối cùng. Đối chứng dương chạy trước
đó với cùng script. Log thô không được commit (`.gitignore` chặn `*.log`).

## Phạm vi test

- **Go (2 case mới):** `TestPreKeyDirectoryIdentityChangeStatusAndClaims` (đổi
  identity xóa prekey cũ, bổ sung, đọc không tiêu prekey, 40 claim đồng thời trong
  khi đổi identity: không phát trùng, không trộn identity; giới hạn đầu vào),
  `TestKeyStatusAndIdentityHTTP` (xác thực, phạm vi của chính mình, 404/400).
- **Signal (thư viện thật, hai phía):** X3DH và ratchet hai chiều, lệch thứ tự, mã
  hóa đồng thời, tiêu thụ prekey, khởi động lại, IndexedDB, wipe, tin lặp trước khi
  lưu, commit lỗi, tin bị sửa, chống hạ cấp, chữ ký signed prekey bị tráo, identity
  đổi ở chiều nhận và chiều gửi, công bố/bổ sung/xoay khóa, thiết bị khác thay khóa.
- **Mã an toàn:** khớp từng chữ số với `FingerprintGenerator` của thư viện.
- **E2E:** tin chữ, delivered/read, reaction, ảnh, video, offline rồi sync, server
  chỉ thấy bản mã `signal-v1`, người nhận cài lại → bị chặn → tin cậy → chat tiếp.
- **Chrome:** sinh khóa trong trình duyệt, hai phiên cô lập, mã an toàn, ảnh qua
  CORS thật, reaction, tải lại trang, quét URL, body và frame WebSocket gửi đi.

## Lỗi tìm được và đã sửa

| Lỗi | Phát hiện bằng | Sửa |
| --- | --- | --- |
| Thư viện 0.0.16 không chờ kiểm tra identity ở tin mở phiên đến | đọc mã nguồn; gỡ lớp chặn thì test nhận `resolved "tôi là alice mới" instead of rejecting` | chặn ở `saveIdentity`, test hồi quy |
| Backend giữ prekey cũ sau khi đổi identity; ID trùng bị bỏ qua nên phát prekey không còn khóa riêng | review `service/keys` | xóa prekey cũ trong cùng transaction, có khóa tuần tự; `Claim` khóa dòng bundle |
| `scan-plaintext.sh` chỉ tìm chuỗi thô nên bỏ sót byte dạng base64/hex | review script | tìm thêm hex và base64 ba kiểu lệch; lỗi đọc kho là ERROR |
| Hội thoại mới do người khác mở không hiện trong danh sách | smoke Chrome | tải lại danh sách khi nhận tin của hội thoại chưa biết |
| Mã an toàn mất 47 s mới hiện (`msrcrypto` của thư viện, tính lại sau mỗi tin) | smoke Chrome; đo lại còn 35–88 ms | cùng thuật toán bằng SHA-512 WebCrypto, cache theo cặp khóa |
| Tin giải mã lỗi giữ ciphertext nhưng không có cách thử lại từ giao diện | rà code | nút "Thử giải mã lại" |

## Chưa kiểm chứng

- Firefox, Safari, điện thoại; nhiều tab cùng tài khoản trong trình duyệt thật.
- Quét Redis khi đang có dữ liệu (lúc quét không có key); topic retry/DLQ khi có
  bản ghi; chụp mạng chiều server về client; log của reverse proxy.
- Kiểm toán thư viện hay mật mã. Quét sạch chỉ là bằng chứng trên dữ liệu đã quét,
  không phải chứng minh an toàn.
- Chat nhóm trong giao diện; nhiều thiết bị (RS9, SC4).
- Hiệu năng sinh khóa và mã hóa trên thiết bị yếu.
