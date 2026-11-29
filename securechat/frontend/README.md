# SecureChat: phân hệ frontend (React và TypeScript)

Ứng dụng chat 1:1 chạy trên trình duyệt. Ứng dụng gửi và nhận tin qua backend Go (REST và WebSocket), mã hóa đầu cuối qua giao diện `CryptoProvider`, và phân tích rủi ro của tin nhắn và URL ngay trên thiết bị (TF-IDF kết hợp LR cho tin nhắn; LR, GBDT hoặc RF cho URL) bằng TypeScript và onnxruntime-web. Nội dung tin nhắn dạng rõ không rời khỏi trình duyệt.

## Trạng thái hiện tại

Chat 1:1 được mã hóa đầu-cuối bằng Signal Protocol ([thiết kế và giới hạn](../docs/security/e2ee.md); thư viện **GPL-3.0**). Hạn chế chính, nêu ở mục 7:

1. Một thiết bị mỗi tài khoản; đăng xuất xóa khóa.
2. Model AI trong kho là model demo, số đo không có ý nghĩa, cho đến khi có dữ liệu thật.
3. Trình duyệt mới thử Chrome headless trên máy tính.

## 1. Chạy ứng dụng

```bash
cd frontend
npm install
npm run dev                     # http://localhost:5173, proxy /v1 và /ws tới backend :8081
```

Yêu cầu Node từ 22.12 trở lên. Model demo đã được commit trong `public/models/` nên sau khi clone có thể chạy ngay. Các tệp `.mjs` và `.wasm` của onnxruntime-web được Vite nạp trực tiếp từ `node_modules` (`src/ai/runtime/ortAssets.ts`, dùng `import ... ?url`), không cần sao chép thủ công.

Backend chạy bằng docker-compose ở thư mục gốc của kho (xem `backend/`). Địa chỉ backend đổi bằng biến `VITE_BACKEND`, ví dụ `VITE_BACKEND=http://host:port npm run dev`. Để thử, đăng ký hai tài khoản (mật khẩu tối thiểu 12 ký tự) ở hai trình duyệt hoặc hai profile khác nhau. Để mở chat, gõ **tên đăng nhập** của người kia (khớp chính xác, phân biệt chữ hoa/thường) hoặc UUID của họ vào ô ở màn hình danh sách hội thoại.

| Lệnh                                     | Chức năng                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm test`                               | Chạy test (293 test ngày 30/11/2026, gồm 8 test trên model thật, tự bỏ qua khi chưa có `ai-real`) |
| `npm run test:e2e`                       | Kiểm thử với backend thật (cần `E2E_BASE_A`, `E2E_BASE_B`; xem `e2e/live.e2e.ts`)                 |
| `npm run typecheck`                      | `tsc --noEmit` ở chế độ strict                                                                    |
| `npm run build`                          | Kiểm tra kiểu và build bản production vào `dist/`                                                 |
| `npm run models:sync [-- --demo]`        | Sao chép model đã huấn luyện từ `ml/` sang `public/models` cùng fixtures đối chiếu                |
| `npm run format`, `npm run format:check` | Prettier (cấu hình trong `.prettierrc`, dùng nháy đơn)                                            |

Biến môi trường (tệp `.env`, không bắt buộc): `VITE_API_URL`, `VITE_WS_URL` (mặc định cùng origin), `VITE_E2EE=signal|mock` (mặc định `signal`; `mock` không mã hóa), `VITE_AI_TIMEOUT_MS`.

### Giao diện

- Phong cách "Xanh trời": màu chính `#3450F0`, font Plus Jakarta Sans tự host qua gói `@fontsource/plus-jakarta-sans` (không gọi Google Fonts, để trình duyệt không gửi yêu cầu ra ngoài). Mọi màu đặt ở biến CSS đầu `src/app/styles.css`.
- Sáng/tối: mặc định theo cài đặt của hệ điều hành hoặc trình duyệt (`prefers-color-scheme`). Người dùng chọn "Theo máy", "Sáng" hoặc "Tối" ở nút tài khoản trên màn danh sách chat; lựa chọn lưu trong `localStorage` và ghi lên `<html data-theme>`.
- Logo "chìa khóa trò chuyện" (`components/ui/Logo.tsx`, `public/logo.svg` làm biểu tượng tab). Màu cam của logo chỉ dùng trong logo; cảnh báo thật dùng đỏ (lừa đảo, link xấu) và vàng (spam).
- Tên hiển thị theo thứ tự: **tên gợi nhớ** (người dùng tự đặt, nút bút chì ở phòng chat, `features/contacts/nicknames.ts`) > **tên đăng nhập** (backend trả trong `memberUsernames`) > 8 ký tự đầu của ID. Tên gợi nhớ chỉ lưu trong `localStorage`, theo từng tài khoản, không gửi lên server và bị xóa khi đăng xuất. Ảnh đại diện lấy chữ đầu của tên, màu cố định theo ID.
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
    chat/                MessageList, MessageBubble (trạng thái gửi), Composer (kiểm tra AI trước khi gửi)
    warnings/            RiskBanner, SendWarningDialog, E2eeBanner, AiStatus (chữ "chế độ cảnh báo"), riskText (nội dung cảnh báo)
    ui/                  Logo, Icon (icon nét), AccountMenu (giao diện, đổi mật khẩu, mã khôi phục, đăng xuất), peer (tên hiển thị, màu ảnh đại diện)
    account/             ChangePasswordDialog, RecoveryCodeDialog, RecoveryCodeNotice, RecoverForm (quên mật khẩu), PasswordField, Modal
  features/
    auth/                authStore (zustand), validation (khớp ràng buộc của backend), account (mã khôi phục, thông báo lỗi)
    messages/            chatService.ts (điều phối), model.ts (hàm thuần), hooks.ts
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
  lib/                   emitter, serialQueue, base64, uuid
public/models/           Model và manifest (được commit)
tests/fixtures/ai-demo/  Fixtures từ model demo, để test chạy được khi chưa huấn luyện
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

## 4. Các ràng buộc cần giữ

Vi phạm các ràng buộc sau được xem là lỗi.

- Gửi lại luôn dùng đúng `clientMessageId` và đúng ciphertext đã lưu; nếu payload khác, backend trả về 409.
- `seq` phải liền mạch theo từng hội thoại; khi thiếu thì đồng bộ, không bỏ qua. Cursor chỉ tiến theo các tin đã xử lý (với backend, `nextCursor` là `seq` cuối của trang).
- Refresh token xoay vòng và chỉ dùng một lần; dùng lại sẽ thu hồi cả phiên. Vì vậy `TokenManager` chạy refresh theo kiểu single-flight, thay token nguyên tử, và chỉ thử lại đúng một lần khi nhận 401.
- Trạng thái receipt đơn điệu (`sent`, `delivered`, `read`), và `receiptSeq` có cursor riêng.
- Khi AI lỗi, quá hạn hoặc bị tắt thì `status` khác `ok`, và giao diện hiển thị "AI chưa kiểm tra được". Giao diện không bao giờ hiển thị "an toàn".
- Với người dùng, giao diện gọi tính năng này là "chế độ cảnh báo", không dùng chữ "AI": "Chế độ cảnh báo đang bật", "Đang chuẩn bị chế độ cảnh báo…" khi đang nạp model, "Chế độ cảnh báo tạm không hoạt động" khi lỗi, "Chế độ cảnh báo đang tắt" khi người dùng tắt (`components/warnings/AiStatus.tsx`). Trang `/bench` vẫn gọi là AI vì là trang kỹ thuật.
- Chỉ lưu và ghi log loại dữ liệu nhạy cảm phát hiện được, không lưu giá trị.

## 5. Model AI

Thư mục `ml/` huấn luyện và xuất model; frontend chỉ nạp model. Quy trình:

```bash
# trong ml/: huấn luyện và xuất model (xem ml/README.md), sau đó
cd frontend && npm run models:sync    # lấy từ ml/models/artifacts
```

Script này sao chép model và `manifest.json` vào `public/models/`, đồng thời sao chép fixtures đối chiếu vào `tests/fixtures/ai-real/`. Cả hai nhóm tệp đều được commit để sau khi clone có thể chạy ngay. Model hiện có là model demo (`manifest.json` có `demo: true` và giao diện hiển thị "mô hình DEMO"); sau khi huấn luyện bằng dữ liệu thật, chạy lệnh trên rồi commit đè.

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

Giá trị p95 kém nhất trên thiết bị yếu được dùng để chốt thời gian chờ tối đa. Đo ngày 28/11/2026 với model tin nhắn `msg-29bd2d-f60d69`: trên máy thường (12 luồng), bật AI làm mỗi lần gửi chậm thêm p95 khoảng 1,5 ms; khi giả lập CPU chậm 6 lần và mạng Fast 4G trong DevTools, con số này là 52–58 ms (tối đa 62 ms), nạp model lần đầu mất 4,2 giây, không có tác vụ nào chặn luồng chính quá 50 ms. Thời gian chờ được chốt `DEFAULT_AI_TIMEOUT_MS = 500` (ghi ở `labels.yaml`, mục `runtime.timeout_ms`). Model được nạp ở nền ngay khi đăng nhập; tin gửi hoặc nhận trong lúc model chưa nạp xong không phải chờ, kết quả AI của tin đó là "không khả dụng" (không bao giờ là "an toàn"). Báo cáo đo gốc nằm ở `ml/reports/ai_bench_2026-11-28_*.json`.

## 6. Kiểm thử

`npm test` chạy toàn bộ bộ kiểm thử bằng Vitest, và `npm run typecheck` kiểm tra kiểu ở chế độ strict. Các kiểm thử của lớp transport dùng WebSocket và `fetch` giả lập nên không cần backend.

**Windows:** hãy chạy bằng `npm test` (qua `scripts/vitest.mjs`), đừng gọi `npx vitest` trực tiếp. Terminal của VS Code/Git Bash hay mở thư mục dạng `d:\...` (ổ đĩa viết thường), khiến Vitest nạp mô-đun `vitest` hai lần và mọi file test báo "Vitest failed to find the runner" hoặc "Cannot read properties of undefined (reading 'config')". Script này khởi chạy lại Vitest ở thư mục có ổ đĩa viết hoa nên chạy được từ terminal nào cũng vậy; trên Linux/macOS nó không làm gì.

## 7. Giới hạn đã biết

1. E2EE dùng thư viện cộng đồng chưa kiểm toán, giấy phép GPL-3.0, có lỗi kiểm tra identity đã được chặn trong `signalProvider.ts`. Server vẫn là bên phải tin tưởng về mã JavaScript và lần ghim khóa đầu tiên. Xem [`docs/security/e2ee.md`](../docs/security/e2ee.md).
2. Model AI là model demo, số đo không có ý nghĩa và không được dùng trong báo cáo. Dữ liệu tin nhắn tiếng Việt thật chưa được thu thập.
3. `npm run test:e2e` chạy code client với backend thật trong Node; `e2e/browser-smoke.mjs` chạy trong Chrome headless với bản build (Signal, ảnh, reaction, tải lại trang). Chưa thử Firefox, Safari, điện thoại.
4. Nội dung tin nhắn dạng rõ được lưu trong IndexedDB mà không mã hóa, nên người có quyền truy cập máy hoặc khai thác được XSS đều đọc được. Mã hóa dữ liệu lưu cục bộ cần khóa sinh từ mật khẩu và chưa được thực hiện. Đăng xuất sẽ xóa dữ liệu cục bộ.
5. Refresh token nằm ở `sessionStorage` nên mất khi đóng tab. Nếu cần ghi nhớ đăng nhập, đổi `WebStorageTokenStore` sang `localStorage`, với đánh đổi là XSS có thể đọc được token.
6. Ứng dụng giả định `deviceId` của người nhận là 1 (mỗi người một thiết bị); `deviceId` của người gửi được đọc từ `protocolMeta.deviceId` nếu có.
7. Tin do chính người dùng gửi từ thiết bị khác không đọc lại được, vì mỗi tin chỉ có một ciphertext cho người nhận; ứng dụng hiển thị nội dung thay thế.
8. Lịch sử cũ (`GET .../messages?before_seq`) chưa được dùng, vì Signal không giải mã lại được tin đã qua ratchet; ứng dụng chỉ đồng bộ tin mới.
9. Chưa có chức năng tìm người dùng (backend chưa có API). Ứng dụng chỉ hỗ trợ chat 1:1, tiếng Việt và ba nhãn (nhãn phishing được gộp vào scam). Backend đã có chat nhóm (mã hóa riêng một bản cho mỗi thành viên) nhưng giao diện chưa dùng: danh sách hội thoại lấy từ server chỉ giữ chat 1:1, trường `left` của `POST /v1/sync` và mã lỗi `membership_changed` chưa được xử lý.
10. `listMessages` đọc toàn bộ hội thoại vào RAM. Cách này đủ cho đồ án; hội thoại rất lớn cần phân trang theo chỉ mục.
