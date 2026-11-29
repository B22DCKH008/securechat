# E2EE bằng Signal Protocol

Trạng thái 2026-11-28: **chat 1:1 được mã hóa đầu-cuối thật** (mặc định
`VITE_E2EE=signal`; `mock` phải chọn rõ ràng và hiện cảnh báo đỏ). Bao gồm tin chữ,
reaction và khóa file ảnh/video. Bằng chứng: [verification-e2ee](../verification-e2ee.md).

## Thư viện (cần cả nhóm đồng ý)

`@privacyresearch/libsignal-protocol-typescript` **0.0.16** (ghim đúng phiên bản).

- **Giấy phép GPL-3.0-only** (cả `curve25519-typescript`). Phân phối ứng dụng kèm
  thư viện này kéo theo nghĩa vụ GPL cho phần frontend. Nhóm cần chốt và ghi vào báo
  cáo trước khi công bố mã hay bản chạy. Repo hiện chưa có file LICENSE.
- Bản cộng đồng, không phải libsignal chính thức. Bản chính thức
  `@signalapp/libsignal-client` là addon Node (AGPL), không chạy trong trình duyệt.
- Chưa thấy tài liệu kiểm toán; ít được cập nhật. Không có hàng đợi hậu lượng tử
  (PQXDH) như Signal hiện hành.

**Lỗi bảo mật trong 0.0.16:** `SessionBuilder.processV3` gọi `isTrustedIdentity`
không chờ kết quả, nên với tin mở phiên **đến**, kiểm tra identity luôn "đạt" và khóa
ghim bị ghi đè. Đã kiểm bằng cách gỡ lớp chặn của ta: tin từ identity lạ được giải
mã im lặng. `signalProvider.ts` chặn ở `saveIdentity`; test hồi quy
`tin mở phiên mang identity mới bị chặn…`. Không nâng cấp hay bỏ lớp chặn mà không
chạy test này.

Thư viện cũng có thể `console.warn` cả đối tượng session (gồm khóa phiên) khi gặp
tin bất thường.

## Thiết kế

| Việc | Cách làm |
| --- | --- |
| Khóa riêng | Sinh trong trình duyệt, lưu IndexedDB `securechat-signal-<userId>`; chỉ khóa công khai lên server |
| Phiên | X3DH khi gửi lần đầu, sau đó Double Ratchet |
| Nguyên tử | Mỗi thao tác commit một lần: phiên + prekey đã tiêu + plaintext dự phòng; lỗi thì không ghi gì |
| At-least-once | Plaintext giữ theo hash ciphertext đến khi `ChatService` đã lưu tin (`confirmDecrypted`) |
| Tuần tự | Một hàng đợi trong tab, Web Locks giữa các tab |
| Retry gửi | Dùng lại đúng ciphertext đã lưu (không mã hóa lại) |
| Không hạ cấp | Chỉ nhận `protocolMeta.scheme = signal-v1`, loại 1 hoặc 3 |
| Prekey | 100 lúc đầu; bổ sung khi server còn dưới 20; mỗi prekey công bố một lần |
| Signed prekey | Xoay 7 ngày, giữ khóa cũ 30 ngày |
| Identity | Ghim lần đầu gặp (TOFU); đổi thì chặn gửi và nhận tới khi người dùng xác nhận |
| Phát hiện cài lại | Trước khi mã hóa (tối đa mỗi 60 s và sau reconnect) hỏi identity, không tiêu prekey |
| Mã an toàn | NumericFingerprint v0, 60 chữ số, SHA-512 WebCrypto; khớp từng chữ số với thư viện |
| Giải mã lỗi (SC9) | Giữ ciphertext; hiện lý do; thử lại sau khi chấp nhận khóa mới |

`protocolMeta` server thấy: `{scheme, type, deviceId}`.

## API khóa (backend)

`PUT /v1/keys/bundle` (đổi identity thì **xóa mọi prekey cũ**),
`GET /v1/keys/status` (khóa của chính mình, không tiêu gì),
`GET /v1/users/{id}/devices/{deviceId}/identity` (không tiêu prekey),
`GET .../bundle` (tiêu một prekey, khóa dòng bundle để không trộn identity).

## Mô hình tin cậy và giới hạn

E2EE ở đây bảo vệ nội dung trước người đọc được PostgreSQL, Kafka, Redis, log hoặc
kho file. Nó **không** bảo vệ trong các trường hợp sau:

1. **Server cấp mã JavaScript.** Server bị chiếm có thể phát bản web đánh cắp khóa.
   Đây là giới hạn cơ bản của E2EE trên web.
2. **Server tráo khóa ngay lần đầu (MITM).** Chỉ phát hiện được nếu hai người đối
   chiếu mã an toàn qua kênh khác.
3. **Thiết bị bị xâm nhập, XSS, tiện ích trình duyệt.** Khóa và plaintext trong
   IndexedDB không mã hóa.
4. **Metadata:** ai nhắn ai, lúc nào, **kích thước**. Không có padding, nên server
   có thể đoán loại tin qua độ dài (reaction ngắn và đều; tham chiếu media có độ
   dài đặc trưng; API attachment còn cho biết ai upload file nào).

Giới hạn chức năng còn lại:

- **Một thiết bị mỗi tài khoản** (RS9, SC4). Đăng nhập nơi khác thay khóa; thiết bị
  cũ hiện cảnh báo và không giành lại.
- **Đăng xuất xóa khóa.** Tin gửi đến trong lúc đã đăng xuất **không bao giờ đọc
  được**, và người kia thấy cảnh báo đổi mã an toàn sau mỗi lần đăng nhập lại. Cần
  quyết định: giữ nguyên hay cho giữ khóa khi đăng xuất.
- Tin đã mã hóa vào phiên cũ (trước khi phát hiện người nhận cài lại) không được tự
  gửi lại; chưa có yêu cầu gửi lại hay nút đặt lại phiên bị hỏng.
- Người dùng đã đăng nhập có thể lấy cạn prekey của người khác (chỉ có rate limit
  chung). X3DH vẫn chạy bằng signed prekey nhưng yếu hơn cho tin đầu.
- Chat nhóm: backend sẵn sàng, giao diện chưa có.
- Chuyển từ bản mock: tin `mock-v0` cũ không được client Signal chấp nhận, hai bên
  phải cùng dùng Signal.
