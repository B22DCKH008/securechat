# SecureChat: phân hệ frontend (React và TypeScript)

Ứng dụng chat 1:1 và chat nhóm chạy trên trình duyệt. Ứng dụng gửi và nhận tin qua backend Go (REST và WebSocket), mã hóa đầu cuối qua giao diện `CryptoProvider`, và phân tích rủi ro của tin nhắn và URL ngay trên thiết bị (TF-IDF kết hợp LR cho tin nhắn; LR, GBDT hoặc RF cho URL) bằng TypeScript và onnxruntime-web. Nội dung tin nhắn dạng rõ không rời khỏi trình duyệt.

## Trạng thái hiện tại

Chat 1:1 và chat nhóm (mã hóa riêng một bản cho mỗi thành viên) được mã hóa đầu-cuối bằng Signal Protocol ([thiết kế và giới hạn](../docs/security/e2ee.md); thư viện **GPL-3.0**). Model tin nhắn đang dùng là `msg-29bd2d-f60d69` (số đo ở `ml/model_card.md`); model URL chưa đạt tiêu chí (`meetsBar: false`). Hạn chế chính, nêu ở mục 7:

1. Một bộ khóa có hiệu lực mỗi tài khoản. Đăng xuất thường **giữ** khóa và lịch sử trên máy; đăng nhập cùng tài khoản ở trình duyệt khác sẽ thay khóa, trừ khi khôi phục từ bản sao lưu.
2. Mất dữ liệu trình duyệt mà chưa bật sao lưu thì mất khóa và lịch sử tin đã giải mã.
3. Trình duyệt mới thử Chrome headless trên máy tính, chưa thử Firefox, Safari, điện thoại thật.

## 1. Chạy ứng dụng

```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173, proxy /v1 và /ws tới backend :8081
```

Yêu cầu Node từ 22.12 trở lên. Model demo đã được commit trong `public/models/` nên sau khi clone có thể chạy ngay. Các tệp `.mjs` và `.wasm` của onnxruntime-web được Vite nạp trực tiếp từ `node_modules` (`src/ai/runtime/ortAssets.ts`, dùng `import ... ?url`), không cần sao chép thủ công.

Backend chạy bằng docker-compose ở thư mục gốc của kho (xem `backend/`). Địa chỉ backend đổi bằng biến `VITE_BACKEND`, ví dụ `VITE_BACKEND=http://host:port npm run dev`. Để thử, đăng ký hai tài khoản (mật khẩu tối thiểu 12 ký tự) ở hai trình duyệt hoặc hai profile khác nhau. Để mở chat, gõ một phần **tên đăng nhập** của người kia (từ 1 ký tự, không phân biệt chữ hoa/thường) hoặc UUID của họ vào ô ở màn hình danh sách hội thoại; có thể kết bạn ở bảng "Bạn bè" và tạo nhóm từ danh sách chat.

| Lệnh                                     | Chức năng                                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `npm test`                               | Chạy test (315 test trong 34 file, ngày 30/11/2026; test trên model thật tự bỏ qua khi chưa có `ai-real`) |
| `npm run test:e2e`                       | Kiểm thử với backend thật (cần `E2E_BASE_A`, `E2E_BASE_B`; xem `e2e/live.e2e.ts`)                         |
| `npm run typecheck`                      | `tsc --noEmit` ở chế độ strict                                                                            |
| `npm run build`                          | Kiểm tra kiểu và build bản production vào `dist/`                                                         |
| `npm run models:sync [-- --demo]`        | Sao chép model đã huấn luyện từ `ml/` sang `public/models` cùng fixtures đối chiếu                        |
| `npm run format`, `npm run format:check` | Prettier (cấu hình trong `.prettierrc`, dùng nháy đơn)                                                    |

Biến môi trường (tệp `.env`, không bắt buộc): `VITE_API_URL`, `VITE_WS_URL` (mặc định cùng origin), `VITE_E2EE=signal|mock` (mặc định `signal`; `mock` không mã hóa), `VITE_AI_TIMEOUT_MS`.

### Giao diện

- Phong cách "Xanh trời": màu chính `#3450F0`, font Plus Jakarta Sans tự host qua gói `@fontsource/plus-jakarta-sans` (không gọi Google Fonts, để trình duyệt không gửi yêu cầu ra ngoài). Mọi màu đặt ở biến CSS đầu `src/app/styles.css`.
- Sáng/tối: mặc định theo cài đặt của hệ điều hành hoặc trình duyệt (`prefers-color-scheme`). Người dùng chọn "Theo máy", "Sáng" hoặc "Tối" ở nút tài khoản trên màn danh sách chat; lựa chọn lưu trong `localStorage` và ghi lên `<html data-theme>`.
- Logo "chìa khóa trò chuyện" (`components/ui/Logo.tsx`, `public/logo.svg` làm biểu tượng tab). Màu cam của logo chỉ dùng trong logo; cảnh báo thật dùng đỏ (lừa đảo, link xấu) và vàng (spam).
- Tên hiển thị theo thứ tự: **tên gợi nhớ** (người dùng tự đặt, nút bút chì ở phòng chat, `features/contacts/nicknames.ts`) > **tên đăng nhập** (backend trả trong `memberUsernames`) > 8 ký tự đầu của ID. Tên gợi nhớ lưu theo từng tài khoản trên server (`GET/PUT /v1/nicknames`) và đệm trong `localStorage`; **server đọc được** (không mã hóa đầu-cuối), đây là đánh đổi đã chấp nhận. Đăng xuất thường không xóa; "Đăng xuất và xóa dữ liệu trên máy này" thì xóa bản đệm. Bản sao lưu mã hóa cũng chứa tên gợi nhớ.
- Ảnh đại diện: người dùng tải ảnh lên ở menu tài khoản, trình duyệt cắt thành hình vuông nhỏ (JPEG/PNG/WebP, tối đa 256 KB) rồi gửi lên server (`features/contacts/avatars.ts`). Ảnh là dữ liệu hồ sơ công khai, không mã hóa đầu-cuối. Chưa có ảnh thì dùng chữ đầu của tên, màu cố định theo ID.
- Bố cục hai cột kiểu ứng dụng chat: danh sách hội thoại bên trái, phòng chat bên phải; bong bóng có giờ và dấu tick, vạch ngăn theo ngày. Tin đến từ người khác ở nhóm hiện tên người gửi.
- Hình nền khung chat (menu tài khoản, mục "Hình nền khung chat"): Mặc định, Bầu trời sao, Đáy biển, Hoàng hôn, Bình minh, Đồng cỏ. Chỉ dùng CSS (gradient và SVG nhúng sẵn), không tải ảnh ngoài; lựa chọn lưu trong `localStorage` (`app/settings.ts`).
- Cảnh báo trên tin: tin của mình có một dòng nhỏ mờ ngoài bong bóng ("Có thông tin nhạy cảm", "Người nhận có thể thấy cảnh báo"); tin nhận có dải đỏ hoặc vàng trong bong bóng khi người dùng bật "Chế độ cảnh báo".
- Cảm xúc: nút mặt cười hiện cạnh bong bóng khi rê chuột; emoji đã thả nằm ở góc trên phải, tối đa 3 loại kèm số tổng, rê chuột để xem đủ (`components/chat/Reactions.tsx`).
- Nhóm (`components/group/`, mục 3.4), bạn bè (`components/contacts/FriendsPanel.tsx`, hỏi lại server mỗi 15 giây), trạng thái online (`GET /v1/conversations/{id}/presence`, hỏi lại mỗi 8 giây) và sao lưu (mục 3.5).
- Tài khoản (`components/account/`, `features/auth/account.ts`):
  - Đăng ký xong hiện **mã khôi phục 6 số** đúng một lần (chỉ giữ trong bộ nhớ, không ghi vào kho token).
  - Menu tài khoản: **Đổi mật khẩu** (máy này vẫn đăng nhập, thiết bị khác bị đăng xuất) và **Tạo mã khôi phục mới**.
  - Màn đăng nhập có **Quên mật khẩu?**: tên đăng nhập + mã 6 số + mật khẩu mới. Hiện số lần thử còn lại / thời gian bị khóa do backend trả về; thành công thì hiện mã mới.

## 2. Cấu trúc mã nguồn

```
src/
  main.tsx, app/         App và định tuyến, services.ts (singleton api/analyzer), session.ts (gom dịch vụ theo người dùng), settings.ts
  pages/                 LoginPage, ChatListPage, ChatRoomPage, BenchPage (/bench)
  components/
    chat/                MessageList, MessageBubble (trạng thái gửi), Composer (kiểm tra AI trước khi gửi), Reactions, MediaAttachment, MediaGallery
    group/               CreateGroupDialog, GroupPanel (thành viên, duyệt thành viên mới), UserPicker
    contacts/            FriendsPanel, UserSearch
    backup/              BackupDialog (bật/tắt/xử lý xung đột sao lưu), RestoreBackupDialog
    warnings/            RiskBanner (tin nhận), SentRiskNote (tin mình gửi), SendWarningDialog, KeyStateBanner (khóa ở nơi khác), E2eeBanner, AiStatus, riskText (nội dung cảnh báo)
    ui/                  Logo, Icon (icon nét), AccountMenu (giao diện, đổi mật khẩu, mã khôi phục, đăng xuất), peer (tên hiển thị, màu ảnh đại diện)
    account/             ChangePasswordDialog, RecoveryCodeDialog, RecoveryCodeNotice, RecoverForm (quên mật khẩu), PasswordField, Modal
  features/
    auth/                authStore (zustand), validation (khớp ràng buộc của backend), account (mã khôi phục, thông báo lỗi)
    messages/            chatService.ts (điều phối, nhóm, duyệt thành viên), model.ts (hàm thuần), timeline.ts, systemText.ts (tin hệ thống của nhóm), hooks.ts
    contacts/            friends.ts, nicknames.ts, avatars.ts
    backup/              backupCrypto.ts (PBKDF2, AES-GCM), backupService.ts (tự sao lưu, khôi phục, xử lý xung đột)
    media/               mediaCrypto.ts, mediaService.ts
  crypto/                types (CryptoProvider), signalProvider, signalStore, safetyNumber, mockProvider, index
  transport/             protocol.ts (khung WebSocket, không sửa), ws.ts, rest.ts, tokenManager.ts, backoff.ts, limits.ts, types.ts
  storage/               types, memory, indexedDb (idb), index (openStorage)
  ai/
    contract.ts          Giao diện chung với ml/ (ba nhãn: benign, scam, spam)
    features/            text.ts, url.ts, pyCompat.ts: bản TypeScript của featurizer Python, phải khớp từng bit
    runtime/             messageModel, urlModel, modelLoader, engine, worker (và Engine), analyzer, manifest
    rules/sensitive.ts   Luật regex: thẻ (Luhn), CCCD, OTP, mật khẩu, số tài khoản, khóa riêng
    risk.ts              Gộp luật, model tin nhắn và model URL thành kết quả cho một tin
    bench/               runBench, runOnOff (p50, p95, p99, nạp lần đầu, bật/tắt AI) và mẫu đo
  lib/                   emitter, serialQueue, base64, uuid, dates, image (cắt ảnh đại diện), clipboard
public/models/           Model và manifest (được commit)
tests/fixtures/ai-demo/  Fixtures từ model demo, để test chạy được khi chưa huấn luyện
tests/fixtures/ai-real/  Fixtures từ model thật (do models:sync tạo)
e2e/                     Kịch bản Chrome headless (puppeteer-core) và live.e2e.ts
scripts/sync-models.mjs
```

## 3. Luồng xử lý tin nhắn

### 3.1. Gửi tin

Luồng bắt đầu từ `Composer` và gọi `ChatService.sendText`:

1. `assessRisk(outgoing)` kết hợp luật nhạy cảm, model tin nhắn và model cho từng URL. Nếu có cảnh báo, ứng dụng hỏi lại người dùng ("Sửa lại" hoặc "Vẫn gửi"). Khi AI lỗi hoặc quá hạn, việc gửi tin không bị chặn.
2. `crypto.encrypt` mã hóa tin, sau đó tin được lưu cục bộ (`status: sending`, kèm ciphertext) trước khi gửi qua WebSocket (`send`). Nếu WebSocket rớt hoặc quá hạn, tin được gửi qua REST với cùng `clientMessageId`.
3. Khi nhận `accepted`, ứng dụng ghi `messageId` và `seq`, đồng thời xóa ciphertext đang chờ. Khi lỗi mạng, tin chuyển sang `failed`; người dùng có nút "Thử lại" và tin tự gửi lại khi kết nối được khôi phục.

### 3.2. Nhận tin

Tin từ WebSocket (`message`) vào hàng đợi tuần tự theo hội thoại và được khử trùng theo `messageId`. Tin chỉ được nhận khi `seq` bằng `cursor + 1`; nếu `seq` lớn hơn thì ứng dụng gọi `POST /v1/sync`. Sau đó tin được giải mã, lưu, gửi ack `delivered`, rồi AI phân tích ở chế độ nền và cập nhật cảnh báo. Mỗi lần kết nối (hoặc kết nối lại) đều chạy đồng bộ, sau đó gửi lại các tin còn chờ. Tin hệ thống của nhóm (`kind=system`, ciphertext rỗng) không được giải mã, lưu hay ack, nhưng vẫn tính vào `seq` để cursor liền mạch.

### 3.3. Reaction, ảnh và video

Chi tiết ở [`docs/media-and-reactions.md`](../docs/media-and-reactions.md). Reaction và media là **nội dung bên trong phần mã hóa** (`features/messages/content.ts`); server chỉ thấy ciphertext. Reaction được gộp vào tin gốc (`timeline.ts`), không gửi receipt, không qua AI. Ảnh/video được mã hóa AES-256-GCM trên trình duyệt (`features/media/`), upload thẳng lên kho object, khóa file đi trong tin. Cần backend chạy kèm `compose.media.yml` và HTTPS hoặc localhost. **Với `VITE_E2EE=mock`, khóa file không được bảo vệ.** AI không phân tích ảnh/video.

### 3.4. Nhóm

Backend mã hóa theo từng cặp: gửi một tin vào nhóm là gửi một bản mã riêng cho mỗi thành viên khác (tối đa 32 thành viên). `ChatService` lấy danh sách thành viên mới nhất rồi mã hóa cho từng người; nếu danh sách đổi giữa chừng, server trả `membership_changed` và client thử lại. Mọi thay đổi thành viên là **tin hệ thống** có `seq` riêng (`systemText.ts`), nên thứ tự tin không bị hở.

- Người được thêm sau chỉ thấy tin từ lúc vào nhóm. Người bị xóa hoặc rời nhóm giữ lịch sử cũ nhưng không gửi và không đồng bộ được nữa (cờ `left`).
- **Thêm thành viên:** thành viên nào cũng thêm được. Chủ nhóm chọn chế độ **"Tự động"** (người được thêm vào nhóm ngay) hoặc **"Chủ nhóm duyệt"** (người thành viên thêm thì thành yêu cầu chờ; chủ nhóm Duyệt hoặc Từ chối). Chủ nhóm thêm luôn vào ngay. Nhóm tạo mới mặc định "Tự động".
- Người đang chờ duyệt **chưa là thành viên**: không đọc được lịch sử và không nhận bản mã nào.
- Tên nhóm không bắt buộc: chưa đặt thì hiện tên các thành viên. Nhóm tạo được cả từ một chat 1:1.

### 3.5. Sao lưu, khóa và khôi phục

Signal dùng ratchet nên mỗi tin chỉ mở được bằng đúng bộ khóa của trình duyệt đã nhận nó. Mất IndexedDB (đổi trình duyệt hoặc địa chỉ, ví dụ `localhost:5173` sang `5174`; xóa dữ liệu; "Đăng xuất và xóa dữ liệu") là mất khả năng đọc lịch sử.

- **Sao lưu (`features/backup/`):** khóa Signal, lịch sử chat và tên gợi nhớ được nén (gzip) và mã hóa AES-256-GCM bằng khóa sinh từ cụm mật khẩu (PBKDF2-SHA256, 600.000 vòng) **trên máy**, rồi tải lên `PUT /v1/backup`. Server chỉ giữ bản mã và không biết cụm mật khẩu. Cụm mật khẩu tối thiểu 8 ký tự, không có cách lấy lại nếu quên. Tự sao lưu khoảng 3 giây sau mỗi thay đổi; khi mở trình duyệt mới app hỏi cụm mật khẩu để khôi phục.
- **Header bản sao lưu** nằm trong dữ liệu xác thực của AES-GCM. Số vòng PBKDF2 đọc từ header chỉ được nhận trong khoảng 100.000 đến 10.000.000 (tránh treo trình duyệt vì header bị sửa).
- **Xung đột:** server từ chối ghi bản không mới hơn (`409 backup_stale`). Nếu bản mới hơn do chính bản cài đặt này ghi (tab khác cùng trình duyệt, nhận ra bằng `installId` trong header) thì ghi đè; nếu do trình duyệt hoặc máy khác ghi thì **dừng tự sao lưu** và hỏi người dùng "Ghi đè bằng dữ liệu máy này" hoặc "Tắt sao lưu trên máy này" (giữ bản trên server).
- **Khóa đang ở nơi khác:** đăng nhập cùng tài khoản ở trình duyệt khác mà không khôi phục thì nơi đó đăng ký khóa mới lên server, máy còn lại hiện dải đỏ (`KeyStateBanner`). Nút **"Dùng tài khoản trên máy này"** đăng ký lại khóa của máy này (có hộp xác nhận); tin đã mã hóa cho khóa ở nơi kia vẫn chỉ đọc được ở nơi kia, và người chat cùng thấy mã an toàn đổi.

## 4. Các ràng buộc cần giữ

Vi phạm các ràng buộc sau được xem là lỗi.

- Gửi lại luôn dùng đúng `clientMessageId` và đúng ciphertext đã lưu; nếu payload khác, backend trả về 409.
- `seq` phải liền mạch theo từng hội thoại; khi thiếu thì đồng bộ, không bỏ qua. Cursor chỉ tiến theo các tin đã xử lý (với backend, `nextCursor` là `seq` cuối của trang).
- Refresh token xoay vòng và chỉ dùng một lần; dùng lại sẽ thu hồi cả phiên. Vì vậy `TokenManager` chạy refresh theo kiểu single-flight, thay token nguyên tử, và chỉ thử lại đúng một lần khi nhận 401.
- Trạng thái receipt đơn điệu (`sent`, `delivered`, `read`), và `receiptSeq` có cursor riêng.
- Khi AI lỗi, quá hạn hoặc bị tắt thì `status` khác `ok`, và với tin nhận giao diện hiện dòng xám "Chưa kiểm tra được tin này" (`UNCHECKED_TEXT` trong `riskText.ts`). Giao diện không bao giờ hiển thị "an toàn".
- Với người dùng, giao diện gọi tính năng này là "chế độ cảnh báo", không dùng chữ "AI": "Chế độ cảnh báo đang bật", "Đang chuẩn bị chế độ cảnh báo…" khi đang nạp model, "Chế độ cảnh báo tạm không hoạt động" khi lỗi, "Chế độ cảnh báo đang tắt" khi người dùng tắt (`components/warnings/AiStatus.tsx`). Trang `/bench` vẫn gọi là AI vì là trang kỹ thuật.
- Chỉ lưu và ghi log loại dữ liệu nhạy cảm phát hiện được, không lưu giá trị.

## 5. Model AI

Thư mục `ml/` huấn luyện và xuất model; frontend chỉ nạp model. Quy trình:

```bash
# trong ml/: huấn luyện và xuất model (xem ml/README.md), sau đó
cd frontend && npm run models:sync    # lấy từ ml/models/artifacts
```

Script này sao chép model và `manifest.json` vào `public/models/`, đồng thời sao chép fixtures đối chiếu vào `tests/fixtures/ai-real/`. Cả hai nhóm tệp đều được commit để sau khi clone có thể chạy ngay. Model hiện có là model thật (`manifest.json` có `demo: false`): tin nhắn `msg-29bd2d-f60d69` (TF-IDF và hồi quy logistic xuất ra JSON, 2,14 MB) và URL `url-24b1a4-c1c13f` (LR, 1,6 KB). Số đo chất lượng ở `ml/model_card.md`. Khi huấn luyện lại, chạy lệnh trên rồi commit đè; nếu manifest có `demo: true` thì giao diện hiển thị "mô hình DEMO".

Tệp WASM của onnxruntime-web (khoảng 15 MB) nằm trong `dist/assets/` khi build, và trình duyệt chỉ tải khi model URL được chọn là ONNX. Không đặt tệp WASM vào `public/`: ở chế độ `npm run dev`, Vite không cho import tệp nằm trong `public/`, khiến AI không chạy mà không có thông báo lỗi. Nếu chưa có model URL nào đạt ngưỡng chất lượng, manifest ghi `meetsBar: false` và ứng dụng dùng LR.

### 5.1. Đối chiếu Python và TypeScript

Nếu `normalizeText`, bộ tách từ hoặc feature URL lệch dù chỉ một ký tự, model sẽ cho kết quả sai mà không báo lỗi, nên việc đối chiếu là điều kiện bắt buộc. Việc đối chiếu yêu cầu `normalize` và `analyze` khớp tuyệt đối, xác suất sai lệch không quá 1e-5 đến 1e-9, ONNX sai lệch không quá 1e-4, và chạy cả onnxruntime-web thật trong Node. Có hai nhóm kiểm thử:

- `tests/ai/{text,url,onnx}.parity.test.ts` chạy trên fixtures demo (`tests/fixtures/ai-demo/`), luôn được chạy và bảo vệ mã featurizer TypeScript.
- `tests/ai/real.parity.test.ts` chạy trên model thật (`tests/fixtures/ai-real/`, do `models:sync` tạo). Test này tự bỏ qua khi chưa có `ai-real`, nên việc `npm test` đạt khi chưa có model thật chưa chứng minh được model thật khớp. Sau khi đồng bộ model thật, test này phải chạy (không còn ở trạng thái "skipped") và đạt. Test cũng kiểm tra `public/models` đúng là bộ model đã kiểm tra, không lẫn model demo hoặc bản cũ.

Khi sửa featurizer ở một phía thì phải sửa phía còn lại và sinh lại fixtures.

### 5.2. Đo hiệu năng

Mở trang `/bench` (không cần đăng nhập) trên thiết bị cấu hình yếu hoặc điện thoại thật, chọn "Chạy đo" và tải về tệp JSON. Trang đo ba nhóm:

- **Tin nhắn và URL:** độ trễ p50, p95, p99 của từng loại mẫu, thời gian nạp model lần đầu, kích thước model, phiên bản model, bộ nhớ heap trước và sau khi đo, số lần treo luồng chính (long task).
- **Gửi tin:** thời gian một lần `assessRisk` cho tin không có URL, có 1 URL và có 5 URL (tối đa mỗi tin), tức là chạy model tin nhắn và các model URL cùng lúc.
- **Bật và tắt AI:** cùng các mẫu gửi tin, đo lần lượt khi AI bật và tắt rồi lấy chênh lệch p50 và p95. Dòng nào có lần phân tích không ở trạng thái `ok` được đánh dấu riêng và không tính vào kết quả.

Chrome không cho trang web tự đọc CPU và RAM của Worker, nên phần này xem bằng Task Manager của trình duyệt (Shift+Esc) trong lúc đo. Khi manifest chưa có model tin nhắn thì các dòng tin nhắn và gửi tin luôn không ở trạng thái `ok`; lúc đó chỉ các dòng URL là số đo có giá trị.

Giá trị p95 kém nhất trên thiết bị yếu được dùng để chốt thời gian chờ tối đa. Số đo ngày 28/11/2026 với model tin nhắn `msg-29bd2d-f60d69`: trên máy thường (12 luồng), bật AI làm mỗi lần gửi chậm thêm p95 khoảng 1,5 ms; khi giả lập CPU chậm 6 lần và mạng Fast 4G trong DevTools, con số này là 52–58 ms (tối đa 62 ms), nạp model lần đầu mất 4,2 giây, không có tác vụ nào chặn luồng chính quá 50 ms. Thời gian chờ được chốt `DEFAULT_AI_TIMEOUT_MS = 500` (ghi ở `labels.yaml`, mục `runtime.timeout_ms`). Model được nạp ở nền ngay khi đăng nhập; tin gửi hoặc nhận trong lúc model chưa nạp xong không phải chờ, kết quả AI của tin đó là "không khả dụng" (không bao giờ là "an toàn"). Báo cáo đo gốc nằm ở `ml/reports/ai_bench_2026-11-28_*.json`.

## 6. Kiểm thử

`npm test` chạy toàn bộ bộ kiểm thử bằng Vitest, và `npm run typecheck` kiểm tra kiểu ở chế độ strict. Các kiểm thử của lớp transport dùng WebSocket và `fetch` giả lập nên không cần backend.

### 6.1. Kết quả ngày 30/11/2026

| Hạng mục                               | Kết quả                                                                                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Kiểm tra kiểu (`tsc --noEmit`, strict) | Sạch                                                                                                                                                                     |
| Test đơn vị (Vitest)                   | 315/315 qua, 34 file                                                                                                                                                     |
| Độ bao phủ (v8)                        | Dòng 60,9% (2.160/3.548), câu lệnh 58,3%, nhánh 50,2%, hàm 51,1%                                                                                                         |
| Kịch bản Chrome headless               | `group-smoke`, `backup-smoke`, `relogin-smoke` ALL OK. `browser-smoke`, `social-smoke`, `inbox-smoke` chưa chạy lại ngày 30/11 (`social-smoke` qua ở lần kiểm tra trước) |

Độ bao phủ theo thư mục (tỷ lệ dòng): `crypto` 91,7%, `components/account` 93,0%, `ai` 80,4%, `components/warnings` 76,8%, `storage` 74,1%, `transport` 72,0%, `components/ui` 66,7%, `features` 60,1%, `components/chat` 58,0%, `lib` 53,6%, `components/group` 46,2%, `components/contacts` 23,0%, `app` 16,0%, `pages` 0%, `components/backup` 0%. Lớp mã hóa, AI và truyền tin được kiểm thử kỹ nhất. Các trang (`pages/`) và hộp thoại sao lưu không có test đơn vị mà được kiểm bằng kịch bản Chrome (`backup-smoke` đi qua hộp thoại sao lưu và khôi phục). Phần giao diện bạn bè và tìm người ít có test đơn vị nhất (kịch bản `social-smoke` kiểm bù).

Cách đo độ bao phủ (công cụ không nằm trong `package.json`): `npm i --no-save @vitest/coverage-v8@<đúng phiên bản vitest>` rồi `node scripts/vitest.mjs run --coverage`.

**Kịch bản Chrome** (`e2e/*.mjs`) cần backend chạy, frontend ở `APP_URL` và `puppeteer-core` (cũng không nằm trong `package.json`: `npm i --no-save puppeteer-core`):

```bash
APP_URL=http://localhost:5173 CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node e2e/group-smoke.mjs
```

### 6.2. Bản build và Lighthouse

Bản build (`npm run build`, ngày 30/11/2026): JS chính **828 KB (268 KB gzip)**, CSS 65 KB (21 KB gzip), worker AI 10,6 KB. Tệp WASM của onnxruntime-web (14,8 MB, 3,9 MB gzip) chỉ được tải khi manifest chọn model ONNX; hai model đang dùng đều là JSON nên không tải.

Lighthouse 12.8.2 đo **trang đăng nhập** của bản build (`vite preview`) bằng Chrome headless, vì các trang khác cần tài khoản. Tổng dung lượng tải 392 KiB.

| Chế độ                         | Hiệu năng | Khả năng truy cập | Thực hành tốt | SEO | FCP   | LCP   | TBT  | CLS    |
| ------------------------------ | --------- | ----------------- | ------------- | --- | ----- | ----- | ---- | ------ |
| Điện thoại (mô phỏng, Slow 4G) | 84        | 100               | 100           | 82  | 3,3 s | 3,5 s | 4 ms | 0,0002 |
| Máy tính                       | 100       | 100               | 100           | 82  | 0,7 s | 0,7 s | 0 ms | 0      |

Điểm SEO thấp hơn vì thiếu thẻ `meta description` và `robots.txt`; với ứng dụng chat sau đăng nhập điều này không ảnh hưởng. Lighthouse cũng báo thiếu source map cho JavaScript lớn. Chưa đo các màn hình sau đăng nhập (danh sách chat, phòng chat) và chưa đo trên điện thoại thật.

**Windows:** hãy chạy bằng `npm test` (qua `scripts/vitest.mjs`), đừng gọi `npx vitest` trực tiếp. Terminal của VS Code/Git Bash hay mở thư mục dạng `d:\...` (ổ đĩa viết thường), khiến Vitest nạp mô-đun `vitest` hai lần và mọi file test báo "Vitest failed to find the runner" hoặc "Cannot read properties of undefined (reading 'config')". Script này khởi chạy lại Vitest ở thư mục có ổ đĩa viết hoa nên chạy được từ terminal nào cũng vậy; trên Linux/macOS nó không làm gì.

## 7. Giới hạn đã biết

1. E2EE dùng thư viện cộng đồng chưa kiểm toán, giấy phép GPL-3.0, có lỗi kiểm tra identity đã được chặn trong `signalProvider.ts`. Server vẫn là bên phải tin tưởng về mã JavaScript và lần ghim khóa đầu tiên. Xem [`docs/security/e2ee.md`](../docs/security/e2ee.md).
2. Model tin nhắn được huấn luyện chủ yếu trên SMS tiếng Việt, đo trên tập chat tự gán nhãn; cảnh báo chỉ là gợi ý và "không thấy dấu hiệu" không có nghĩa là an toàn. Model URL chưa đạt tiêu chí (recall tại FPR 1% trên dữ liệu khác nguồn chỉ 0,099), giao diện không được trình bày nó như một bộ lọc đáng tin. Số đo và giới hạn ở `ml/model_card.md`.
3. `npm run test:e2e` chạy code client với backend thật trong Node; các kịch bản `e2e/*-smoke.mjs` chạy trong Chrome headless (Signal, ảnh, reaction, nhóm, sao lưu, đăng nhập lại, kết bạn). Chưa thử Firefox, Safari, điện thoại.
4. Nội dung tin nhắn dạng rõ được lưu trong IndexedDB mà không mã hóa, nên người có quyền truy cập máy hoặc khai thác được XSS đều đọc được. Mã hóa dữ liệu lưu cục bộ cần khóa sinh từ mật khẩu và chưa được thực hiện. Đăng xuất thường **giữ** dữ liệu cục bộ (khóa và lịch sử); chỉ "Đăng xuất và xóa dữ liệu trên máy này" mới xóa.
5. Refresh token nằm ở `sessionStorage` nên mất khi đóng tab. Nếu cần ghi nhớ đăng nhập, đổi `WebStorageTokenStore` sang `localStorage`, với đánh đổi là XSS có thể đọc được token.
6. Ứng dụng giả định `deviceId` của người nhận là 1 (mỗi người một thiết bị); `deviceId` của người gửi được đọc từ `protocolMeta.deviceId` nếu có.
7. Tin do chính người dùng gửi từ thiết bị khác không đọc lại được, vì mỗi tin chỉ có một ciphertext cho người nhận; ứng dụng hiển thị nội dung thay thế.
8. Lịch sử cũ trên server (`GET .../messages?before_seq`) không dùng để dựng lại hội thoại, vì Signal không giải mã lại được tin đã qua ratchet. Lịch sử chỉ có từ dữ liệu cục bộ hoặc từ bản sao lưu mã hóa; mất cả hai là mất lịch sử đã giải mã.
9. Ứng dụng chỉ hỗ trợ tiếng Việt và ba nhãn (nhãn phishing được gộp vào scam). Nhóm tối đa 32 thành viên vì mã hóa từng cặp (không có Sender Keys). Mã an toàn trong nhóm mới hiện cho người đầu tiên có khóa mới.
10. **Đánh đổi đã chấp nhận:** (a) tên gợi nhớ lưu bản rõ trên server; (b) tìm người cho phép từ khóa chỉ 1 ký tự nên ai đã đăng nhập cũng có thể liệt kê gần hết danh bạ, mỗi lần tối đa 50 kết quả; tìm theo từ khóa ở giữa tên không dùng được chỉ mục; (c) cụm mật khẩu sao lưu chỉ cần 8 ký tự, và vì bản sao lưu nằm trên server nên cụm ngắn có thể bị dò ngoại tuyến, nên nên dùng cụm dài.
11. Lời mời kết bạn và trạng thái online được hỏi lại định kỳ (15 giây và 8 giây), chưa đẩy theo thời gian thực. Chưa hỗ trợ nhiều thiết bị cùng lúc cho một tài khoản.
12. `listMessages` đọc toàn bộ hội thoại vào RAM. Cách này đủ cho đồ án; hội thoại rất lớn cần phân trang theo chỉ mục.
