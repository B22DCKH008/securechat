# SecureChat: phân hệ frontend (React và TypeScript)

Ứng dụng chat 1:1 và chat nhóm chạy trên trình duyệt. Ứng dụng gửi và nhận tin qua backend Go (REST và WebSocket), mã hóa đầu cuối qua giao diện `CryptoProvider`, và phân tích rủi ro của tin nhắn và URL ngay trên thiết bị (TF-IDF kết hợp LR cho tin nhắn; LR, GBDT hoặc RF cho URL) bằng TypeScript và onnxruntime-web. Nội dung tin nhắn dạng rõ không rời khỏi trình duyệt.

## Trạng thái hiện tại

Chat 1:1 và chat nhóm (mã hóa riêng một bản cho mỗi thành viên) được mã hóa đầu-cuối bằng Signal Protocol ([thiết kế và giới hạn](../docs/security/e2ee.md); thư viện **GPL-3.0**). Model tin nhắn đang dùng là `msg-29bd2d-90790e` (vòng 3: dữ liệu cũ cộng 1.116 tin tổng hợp đợt 1; đã đo đúng một lần trên tập test v2 (450 tin): precision 0,971, recall rủi ro 0,680, **chưa đạt** tiêu chí gốc recall 0,80, xem `ml/model_card.md` mục 7; bản trước là `msg-29bd2d-f60d69`); model URL chưa đạt tiêu chí (`meetsBar: false`). Hạn chế chính, nêu ở mục 7:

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
| `npm test`                               | Chạy test (402 test trong 44 file, ngày 01/12/2026; test trên model thật tự bỏ qua khi chưa có `ai-real`) |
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
- Bố cục hai cột kiểu ứng dụng chat: phòng chat và danh sách hội thoại; bong bóng có giờ và dấu tick, vạch ngăn theo ngày. Cột danh sách **mặc định nằm bên phải**, đổi sang bên trái ở menu tài khoản, mục "Vị trí danh sách chat" (`app/settings.ts`, `listSide`; màn hình hẹp thì chỉ một cột). Tên cạnh logo là "SecureChat". Tin đến từ người khác ở nhóm hiện tên người gửi.
- Đầu danh sách chat có hai khối cùng kiểu khung bo tròn: **"Bật sao lưu"** (chỉ hiện khi chưa bật; xung đột thì hiện "Sao lưu đang tạm dừng") và **"Chế độ cảnh báo"** (chữ sáng màu khi bật). Biểu tượng nhóm mở **danh sách nhóm** (`components/chat/GroupsPanel.tsx`) có nút "Tạo nhóm mới". Nhóm khác chat cá nhân: avatar hình vuông bo góc và biểu tượng nhóm trước tên.
- Menu "⋯" ở từng tin: **Sao chép** (chỉ tin chữ; hiện dòng "Đã sao chép"), **Ghim tin**, **Xóa ở phía tôi**. Ở từng đoạn chat: ghim lên đầu, xóa vào thùng rác (mục 3.6). Mọi hộp xác nhận dùng một hộp thoại chung (`components/ui/confirm.tsx`), không dùng `confirm()` của trình duyệt.
- **Nguyên tắc câu chữ:** văn bản người dùng thấy dùng lời thường ngày, tránh thuật ngữ. Ví dụ: "Người này vừa đổi thiết bị" thay cho "mã an toàn đã thay đổi"; "mật khẩu sao lưu" thay cho "cụm mật khẩu"; "Lấy lại tin nhắn cũ" thay cho "khôi phục khóa". Trang `/bench` là trang kỹ thuật nên vẫn dùng thuật ngữ.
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
    chat/                MessageList, MessageBubble (trạng thái gửi, menu "⋯"), Composer (kiểm tra AI trước khi gửi), Reactions, MediaAttachment, MediaGallery, PinnedBar (tin ghim), TrashPanel (thùng rác), GroupsPanel (danh sách nhóm)
    group/               CreateGroupDialog, GroupPanel (thành viên, duyệt thành viên mới, ảnh nhóm), UserPicker
    contacts/            FriendsPanel, UserSearch
    backup/              BackupDialog (bật/tắt/xử lý xung đột sao lưu), RestoreBackupDialog
    warnings/            RiskBanner (tin nhận), SentRiskNote (tin mình gửi), SendWarningDialog, KeyStateBanner (khóa ở nơi khác), E2eeBanner, AiStatus, riskText (nội dung cảnh báo)
    ui/                  Logo, Icon (icon nét), Avatar (ảnh người dùng, ảnh nhóm), AccountMenu (giao diện, vị trí danh sách, đổi mật khẩu, mã khôi phục, đăng xuất), ActionMenu (menu "⋯"), confirm (hộp xác nhận chung), NicknameDialog, peer (tên hiển thị, màu ảnh đại diện)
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
    context/             Luật cảnh báo theo ngữ cảnh người gửi (`rules.json` dùng chung với Python, `context.ts`)
    features/            text.ts, url.ts, pyCompat.ts: bản TypeScript của featurizer Python, phải khớp từng bit
    runtime/             messageModel, urlModel, modelLoader, engine, worker (và Engine), analyzer, manifest
    rules/sensitive.ts   Luật regex: thẻ (Luhn), CCCD, OTP, mật khẩu, số tài khoản, khóa riêng
    risk.ts              Gộp luật, model tin nhắn và model URL thành kết quả cho một tin
    bench/               runBench, runOnOff (p50, p95, p99, nạp lần đầu, bật/tắt AI) và mẫu đo
  lib/                   emitter, serialQueue, base64, uuid, dates, image (cắt ảnh đại diện và ảnh nhóm), clipboard, trash (thùng rác)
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
- **Ảnh nhóm:** chủ nhóm đổi hoặc xóa ở "Thông tin nhóm" (`GroupPanel`); thành viên thường không thấy nút. Trình duyệt cắt ảnh vuông nhỏ (≤ 256 KB) rồi gửi `PUT /v1/conversations/{id}/avatar`; ảnh lấy bằng `GET` (ETag, 204 khi chưa có) và dùng chung bộ nhớ đệm với ảnh đại diện (khóa `g:<id>` trong `features/contacts/avatars.ts`). Đổi ảnh phát tin hệ thống `avatar_changed` để máy khác tải lại. Ảnh nhóm là dữ liệu công khai trong nhóm, **không mã hóa đầu-cuối**.
- Khi "Thông tin nhóm" đang mở, các lần tải lại danh sách thành viên và yêu cầu duyệt được gộp (tối đa một lần mỗi 1,5 giây) để không vượt giới hạn 20 yêu cầu mỗi giây của server.

### 3.5. Sao lưu, khóa và khôi phục

Signal dùng ratchet nên mỗi tin chỉ mở được bằng đúng bộ khóa của trình duyệt đã nhận nó. Mất IndexedDB (đổi trình duyệt hoặc địa chỉ, ví dụ `localhost:5173` sang `5174`; xóa dữ liệu; "Đăng xuất và xóa dữ liệu") là mất khả năng đọc lịch sử.

- **Sao lưu (`features/backup/`):** khóa Signal, lịch sử chat và tên gợi nhớ được nén (gzip) và mã hóa AES-256-GCM bằng khóa sinh từ mật khẩu sao lưu (PBKDF2-SHA256, 600.000 vòng) **trên máy**, rồi tải lên `PUT /v1/backup`. Server chỉ giữ bản mã và không biết mật khẩu. Mật khẩu tối thiểu 8 ký tự, không có cách lấy lại nếu quên. Tự sao lưu khoảng 3 giây sau mỗi thay đổi; khi mở trình duyệt mới app hiện hộp "Lấy lại tin nhắn cũ" để nhập mật khẩu.
- **Header bản sao lưu** nằm trong dữ liệu xác thực của AES-GCM. Số vòng PBKDF2 đọc từ header chỉ được nhận trong khoảng 100.000 đến 10.000.000 (tránh treo trình duyệt vì header bị sửa).
- **Xung đột:** server từ chối ghi bản không mới hơn (`409 backup_stale`). Nếu bản mới hơn do chính bản cài đặt này ghi (tab khác cùng trình duyệt, nhận ra bằng `installId` trong header) thì ghi đè; nếu do trình duyệt hoặc máy khác ghi thì **dừng tự sao lưu** và hỏi người dùng "Lưu bản của máy này" (thay bản đã lưu) hoặc "Giữ bản đã lưu" (máy này ngừng sao lưu, giữ bản trên server).
- **Khóa đang ở nơi khác:** đăng nhập cùng tài khoản ở trình duyệt khác mà không khôi phục thì nơi đó đăng ký khóa mới lên server, máy còn lại hiện dải đỏ (`KeyStateBanner`). Nút **"Dùng tài khoản trên máy này"** đăng ký lại khóa của máy này (có hộp xác nhận); tin đã nhận ở nơi kia vẫn chỉ đọc được ở nơi kia, và người chat cùng thấy thông báo "vừa đổi thiết bị" (có nút "Đúng rồi, nhận tin mới" sau khi họ đối chiếu số qua kênh khác).

### 3.6. Ghim, xóa, thùng rác

Tất cả chỉ ở **phía mình**, lưu trong IndexedDB và đi theo bản sao lưu; không gửi gì lên server và không ảnh hưởng người kia.

- **Ghim đoạn chat** (tối đa `MAX_PINNED_CHATS = 5`): lên đầu danh sách. **Ghim tin** (tối đa `MAX_PINNED_MESSAGES = 3` mỗi hội thoại): hiện ở `PinnedBar`, bấm để nhảy tới tin.
- **Xóa tin ở phía tôi:** tin được đánh dấu xóa (giữ "bia mộ" để tin đó không bị nhận lại khi đồng bộ), không còn hiện.
- **Xóa đoạn chat:** chuyển vào **Thùng rác** (`TrashPanel`), tự xóa vĩnh viễn sau `TRASH_DAYS = 2` ngày, khôi phục được trước hạn. Có tin mới trong đoạn chat đã xóa thì đoạn chat hiện lại.

### 3.7. Cảnh báo theo ngữ cảnh người gửi

Lớp này chỉ **nâng** cảnh báo, chạy cho tin nhận trong chat 1:1 (`ai/context/`). Luật nằm ở `rules.json`, dùng chung với Python (có fixtures đối chiếu): tin nhắc đến tiền hoặc mã (OTP, chuyển khoản, mật khẩu…) **và** một trong: người gửi chưa là bạn; đã là bạn nhưng mới nhắn dưới 20 tin; người gửi vừa đổi khóa trong 7 ngày. Giao diện chỉ hiện một dấu nhỏ cạnh bong bóng, bấm vào mới mở câu giải thích đầy đủ.

Số tin được đếm cả hai chiều và cả trước lúc kết bạn. Luật được đặt **trước** khi đo trên tập test v2 và không đổi sau khi đã đo (`ml/CONTEXT_RULES.md`); hạn chế này nêu ở mục 7.

## 4. Các ràng buộc cần giữ

Vi phạm các ràng buộc sau được xem là lỗi.

- Gửi lại luôn dùng đúng `clientMessageId` và đúng ciphertext đã lưu; nếu payload khác, backend trả về 409.
- `seq` phải liền mạch theo từng hội thoại; khi thiếu thì đồng bộ, không bỏ qua. Cursor chỉ tiến theo các tin đã xử lý (với backend, `nextCursor` là `seq` cuối của trang).
- Refresh token xoay vòng và chỉ dùng một lần; dùng lại sẽ thu hồi cả phiên. Vì vậy `TokenManager` chạy refresh theo kiểu single-flight, thay token nguyên tử, và chỉ thử lại đúng một lần khi nhận 401.
- Trạng thái receipt đơn điệu (`sent`, `delivered`, `read`), và `receiptSeq` có cursor riêng.
- Khi AI lỗi, quá hạn hoặc bị tắt thì `status` khác `ok`, và với tin nhận giao diện hiện dòng xám "Chưa kiểm tra được tin này" (`UNCHECKED_TEXT` trong `riskText.ts`). Giao diện không bao giờ hiển thị "an toàn". Cụ thể:
  - Tin nhận được ghi sẵn trạng thái "chưa xét" (`pendingAt`) cho tới khi AI trả kết quả; chờ 3 giây (`PENDING_GRACE_MS`) mà chưa xong thì mới hiện dòng xám (tránh nháy). Phân tích lỗi thì ghi rõ `unknown`, không để trống.
  - Dòng xám luôn hiện kèm cảnh báo khác khi model lỗi (`unchecked`), và có thêm "Một số liên kết chưa được kiểm tra" khi tin có hơn 5 liên kết (`skippedUrls`).
  - Hai dòng xám này chữ nhỏ và mờ hơn cảnh báo thật.
- Với người dùng, giao diện gọi tính năng này là "chế độ cảnh báo", không dùng chữ "AI": "Chế độ cảnh báo đang bật", "Đang chuẩn bị chế độ cảnh báo…" khi đang nạp model, "Chế độ cảnh báo tạm không hoạt động" khi lỗi, "Chế độ cảnh báo đang tắt" khi người dùng tắt (`components/warnings/AiStatus.tsx`). Trang `/bench` vẫn gọi là AI vì là trang kỹ thuật.
- Chỉ lưu và ghi log loại dữ liệu nhạy cảm phát hiện được, không lưu giá trị.
- Lúc khởi động không bắn yêu cầu trùng, vì server giới hạn 20 yêu cầu mỗi giây cho mỗi người dùng: `refreshConversations` gộp các lần gọi chồng nhau và dùng lại kết quả vừa tải (3 giây), việc công bố khóa gộp lần gọi chồng nhau, và gợi ý `resync` của server ngay sau khi kết nối không kích hoạt thêm lượt `POST /v1/sync` (lượt đồng bộ lúc kết nối đã bao phủ). Hội thoại mà server trả 403 cho trạng thái trực tuyến (mình vừa bị xóa khỏi nhóm) thì không bị hỏi lại, và danh sách hội thoại được tải lại để nhóm đó thành "đã rời".

## 5. Model AI

Thư mục `ml/` huấn luyện và xuất model; frontend chỉ nạp model. Quy trình:

```bash
# trong ml/: huấn luyện và xuất model (xem ml/README.md), sau đó
cd frontend && npm run models:sync    # lấy từ ml/models/artifacts
```

Script này sao chép model và `manifest.json` vào `public/models/`, đồng thời sao chép fixtures đối chiếu vào `tests/fixtures/ai-real/`. Cả hai nhóm tệp đều được commit để sau khi clone có thể chạy ngay. Model hiện có là model thật (`manifest.json` có `demo: false`): tin nhắn `msg-29bd2d-90790e` (TF-IDF và hồi quy logistic xuất ra JSON, 2,48 MB) và URL `url-36912f-c1c13f` (LR trên 40 đặc trưng số cộng TF-IDF n-gram ký tự, JSON 0,94 MB; bản trước `url-24b1a4-c1c13f`, LR 26 đặc trưng, 1,6 KB). Số đo chất lượng ở `ml/model_card.md`. Khi huấn luyện lại, chạy lệnh trên rồi commit đè; nếu manifest có `demo: true` thì giao diện hiển thị "mô hình DEMO".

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

**Đo lại ngày 01/12/2026 với model `msg-29bd2d-90790e`**, tự động bằng `e2e/bench-run.mjs` (Chrome headless). **Lưu ý phương pháp:** giả lập CPU chậm của Chrome (CDP và DevTools) **không áp dụng cho Web Worker** (đã đo: tỉ lệ chậm 1,0 lần), nên khi model chạy trong Worker thì "CPU chậm 6 lần" thực ra là máy thường. `MODE=main-thread CPU=6` bỏ Worker để model chạy trên luồng chính, khi đó giả lập mới có tác dụng (nạp trong engine chậm khoảng 6,8 lần: 409 ms so với 60 ms); đó là cận trên bi quan cho thiết bị yếu. Kết quả (model mới so với model cũ `msg-29bd2d-f60d69` trong cùng điều kiện):

|                                                     | Máy thường (Worker), mới / cũ           | CPU chậm 6 lần (luồng chính), mới / cũ                           |
| --------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------- |
| p95 tệ nhất mỗi lần phân tích                       | 4,1 / 4,0 ms                            | 22,9 / 23,4 ms (tin 4.000 ký tự)                                 |
| Lần gọi đầu sau khi nạp (tin nhắn)                  | 1,8 / 2,2 ms                            | 11,4 / 10,5 ms                                                   |
| Chênh lệch p95 khi bật cảnh báo lúc gửi tin (ba ca) | 5,4 / 9,7 / 7,3 ms (cũ 6,4 / 3,4 / 8,5) | 2,0 / 2,3 / 5,3 ms (cũ 1,6 / 2,4 / 4,7)                          |
| Kích thước model tin nhắn                           | 2,48 / 2,19 MB                          | như cột bên                                                      |
| Lần phân tích không ra kết quả, tác vụ dài ở Worker | 0, 0                                    | 0 (3 tác vụ dài khi nạp model trên luồng chính, dài nhất 131 ms) |

Model mới và cũ có độ trễ tương đương; file lớn hơn 13%. Con số "52–58 ms" của lần đo 28/11 không tái hiện được bằng phương pháp trên, có thể do điều kiện mạng hoặc cách giả lập lúc đó; chưa tìm nguyên nhân.

## 6. Kiểm thử

`npm test` chạy toàn bộ bộ kiểm thử bằng Vitest, và `npm run typecheck` kiểm tra kiểu ở chế độ strict. Các kiểm thử của lớp transport dùng WebSocket và `fetch` giả lập nên không cần backend.

### 6.1. Kết quả (độ bao phủ và Lighthouse đo ngày 30/11/2026; test và kịch bản Chrome chạy lại ngày 01/12/2026)

| Hạng mục                               | Kết quả                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kiểm tra kiểu (`tsc --noEmit`, strict) | Sạch                                                                                                                                                                                                                                                                                                                                                  |
| Test đơn vị (Vitest)                   | 402/402 qua, 44 file                                                                                                                                                                                                                                                                                                                                  |
| Độ bao phủ (v8)                        | Dòng 60,9% (2.160/3.548), câu lệnh 58,3%, nhánh 50,2%, hàm 51,1%                                                                                                                                                                                                                                                                                      |
| Kịch bản Chrome headless               | ALL OK ngày 01/12: `group-smoke` (gồm bước đổi ảnh nhóm), `backup-smoke`, `relogin-smoke`, `social-smoke`, `inbox-smoke`, `browser-smoke` (bản build; đã cập nhật theo giao diện hiện tại), `ai-warning-smoke` (mục 2 của kịch bản demo với model thật: tin lừa đảo và link giả có cảnh báo, tin thường và link nổi tiếng có đường dẫn thì không). `startup-requests` đo số yêu cầu lúc khởi động. Lưu ý: `group-smoke` từng có 1 lần lỗi không giải thích được ở bước "B rời nhóm" (sau đó 14 lần liền qua) |

Độ bao phủ theo thư mục (tỷ lệ dòng): `crypto` 91,7%, `components/account` 93,0%, `ai` 80,4%, `components/warnings` 76,8%, `storage` 74,1%, `transport` 72,0%, `components/ui` 66,7%, `features` 60,1%, `components/chat` 58,0%, `lib` 53,6%, `components/group` 46,2%, `components/contacts` 23,0%, `app` 16,0%, `pages` 0%, `components/backup` 0%. Lớp mã hóa, AI và truyền tin được kiểm thử kỹ nhất. Các trang (`pages/`) và hộp thoại sao lưu không có test đơn vị mà được kiểm bằng kịch bản Chrome (`backup-smoke` đi qua hộp thoại sao lưu và khôi phục). Phần giao diện bạn bè và tìm người ít có test đơn vị nhất (kịch bản `social-smoke` kiểm bù).

Cách đo độ bao phủ (công cụ không nằm trong `package.json`): `npm i --no-save @vitest/coverage-v8@<đúng phiên bản vitest>` rồi `node scripts/vitest.mjs run --coverage`.

**Kịch bản Chrome** (`e2e/*.mjs`) cần backend chạy, frontend ở `APP_URL` và `puppeteer-core` (cũng không nằm trong `package.json`: `npm i --no-save puppeteer-core`):

```bash
APP_URL=http://localhost:5173 CHROME_PATH="C:/Program Files/Google/Chrome/Application/chrome.exe" node e2e/group-smoke.mjs
```

Chéo hai backend (tin đi giữa hai máy chủ, qua Kafka khi chạy đầy đủ): đặt thêm `APP_URL_B` (giao diện nối backend khác, ví dụ `APP_URL=http://localhost:5173 APP_URL_B=http://localhost:5174`) cho `group-smoke` và `browser-smoke`; `browser-smoke` còn nhận `MARKER=...` để chạy `scripts/scan-plaintext.sh` sau đó (trên Git Bash cần `MSYS_NO_PATHCONV=1`).

`browser-smoke` chạy trên bản build (`npm run build` rồi `npx vite preview`) và chỉ dùng được ở cổng 5173 hoặc 5174, vì kho file chỉ cho hai origin này (`S3_CORS_ORIGINS`).

**Đếm yêu cầu lúc khởi động** (`e2e/startup-requests.mjs`): server giới hạn 20 yêu cầu mỗi giây cho mỗi người dùng, nên kịch bản này đăng ký hai người, nhắn vài tin rồi tải lại trang và đếm các yêu cầu `/v1` trong 4 giây đầu. Nó báo lỗi nếu có phản hồi lỗi hoặc vượt `MAX_PER_SECOND` (mặc định 14) yêu cầu trong một giây; ngưỡng này dành cho **bản build** (`VITE_PORT=5175 npx vite preview`, rồi `APP_URL=http://localhost:5175`). Bản dev chạy mỗi hiệu ứng hai lần nên cao hơn (khoảng 15). Số đo ngày 01/12 với một cuộc trò chuyện: bản build **9 yêu cầu** (trước khi gộp yêu cầu trùng là 13), dev 15 (trước là 24).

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
10. **Đánh đổi đã chấp nhận:** (a) tên gợi nhớ lưu bản rõ trên server; (b) tìm người cho phép từ khóa chỉ 1 ký tự nên ai đã đăng nhập cũng có thể liệt kê gần hết danh bạ, mỗi lần tối đa 50 kết quả; tìm theo từ khóa ở giữa tên không dùng được chỉ mục; (c) mật khẩu sao lưu chỉ cần 8 ký tự, và vì bản sao lưu nằm trên server nên mật khẩu ngắn có thể bị dò ngoại tuyến, nên nên dùng mật khẩu dài; (d) ảnh nhóm không mã hóa đầu-cuối.
11. Lời mời kết bạn và trạng thái online được hỏi lại định kỳ (15 giây và 8 giây), chưa đẩy theo thời gian thực. Chưa hỗ trợ nhiều thiết bị cùng lúc cho một tài khoản. Trạng thái online hỏi từng cuộc trò chuyện một yêu cầu mỗi 8 giây (danh sách chat và phòng chat đang mở hỏi riêng nhau), nên người có nhiều cuộc trò chuyện sẽ sát giới hạn 20 yêu cầu mỗi giây lúc khởi động; cách sửa gọn là một endpoint gộp ở backend.
12. `listMessages` đọc toàn bộ hội thoại vào RAM. Cách này đủ cho đồ án; hội thoại rất lớn cần phân trang theo chỉ mục.
13. **Ảnh nhóm và ảnh đại diện** lưu ở server, không mã hóa đầu-cuối (đã chấp nhận, như tên gợi nhớ).
14. **Luật ngữ cảnh có lỗ hổng "làm quen trước":** kẻ lừa đảo nhắn đủ 20 tin vô hại (số tin đếm cả hai chiều và cả trước lúc kết bạn) rồi mới xin tiền thì dấu ngữ cảnh không hiện. Hướng cải thiện (chỉ đếm tin người đó gửi sau lúc kết bạn) chưa làm vì sẽ đổi định nghĩa trong luật đã đặt trước khi đo trên tập test v2.
15. Tin nhận trước khi có cơ chế "chưa xét" (hoặc vừa khôi phục từ bản sao lưu cũ) không có kết quả AI nên không hiện dòng "Chưa kiểm tra được".
16. Xóa và ghim chỉ ở phía mình; thùng rác dựa vào đồng hồ của máy nên đổi giờ máy sẽ làm lệch hạn 2 ngày.
