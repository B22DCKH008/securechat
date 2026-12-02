# Hướng dẫn demo SecureChat

Cập nhật 01/12/2026. Dành cho buổi bảo vệ: chuẩn bị trước, kịch bản khoảng 10 phút, những chỗ dễ vấp và câu hỏi hay gặp.

> Nguyên tắc cả buổi: **dùng `localhost`, không dùng `127.0.0.1`**, và mỗi người dùng một cửa sổ riêng (hồ sơ Chrome khác hoặc cửa sổ ẩn danh). Khóa mã hóa nằm trong trình duyệt theo từng địa chỉ (origin), đổi địa chỉ là coi như máy khác.

---

## 1. Chuẩn bị (làm trước buổi demo, khoảng 15 phút)

### 1.1 Chạy hệ thống đầy đủ (có Kafka)

```bash
cd D:/DATN/securechat/securechat
docker compose -f docker-compose.yml -f compose.media.yml up -d --build
```

- Có 2 backend: `backend-a` (cổng 8081) và `backend-b` (cổng 8082), cùng Postgres, Redis, Kafka, kho file.
- Kiểm tra: mở `http://localhost:8081/healthz` và `http://localhost:8082/healthz`, cả hai trả 200.
- `.env` cần `JWT_SECRET` từ 32 ký tự trở lên và `S3_CORS_ORIGINS=http://localhost:5173,http://localhost:5174`.
- Máy yếu RAM: Kafka chạy lâu hơn; chờ khoảng 1 phút sau khi `up` rồi mới kiểm tra.

### 1.2 Chạy giao diện (2 cửa sổ terminal)

```bash
# Giao diện A: cổng 5173, nối backend-a
(cd frontend && npm run dev)

# Giao diện B: cổng 5174, nối backend-b
(cd frontend && VITE_BACKEND=http://localhost:8082 npm run dev -- --port 5174)
```

Hai người dùng nối vào **hai backend khác nhau**, nên tin nhắn đi qua Kafka giữa hai máy chủ. Đây là điểm đáng nói khi trình bày.

### 1.3 Chuẩn bị trình duyệt

| Cửa sổ | Địa chỉ | Dùng cho |
|---|---|---|
| 1 (hồ sơ Chrome thường) | `http://localhost:5173` | Người dùng A |
| 2 (cửa sổ ẩn danh hoặc hồ sơ Chrome khác) | `http://localhost:5174` | Người dùng B |
| 3 (cửa sổ ẩn danh thứ hai, mở sau) | `http://localhost:5174` | B ở máy mới (phần sao lưu) |

Đăng ký sẵn 3 tài khoản để khỏi mất thời gian: `an`, `binh`, `chi` (mật khẩu bất kỳ, ví dụ `demo12345`). Nhớ ghi mật khẩu.

### 1.4 Kiểm tra nhanh trước khi vào phòng

- A nhắn B và B nhắn lại được.
- Góc danh sách chat hiện "Đã kết nối" (chấm xanh).
- "Chế độ cảnh báo" đang bật (công tắc xanh).
- Tắt các container test cũ (`docker ps` chỉ nên thấy stack chính).

---

## 2. Kịch bản demo (khoảng 10 phút)

Mỗi mục có: **làm gì**, **thấy gì**, **nói gì**.

### Mục 1. Nhắn tin 1:1 và mã hóa đầu-cuối (2 phút)

- **Làm:** A tìm `binh` trong ô tìm kiếm, bắt đầu chat, gửi vài tin. B trả lời. Gửi thêm một ảnh.
- **Thấy:** tin tới gần như tức thì, có giờ, dấu tick, trạng thái đã nhận / đã xem; chấm "online" của đối phương.
- **Nói:** tin được mã hóa bằng Signal Protocol ngay trong trình duyệt. Server chỉ giữ bản mã. Khóa riêng và bản rõ không bao giờ rời máy.
- **Chứng minh (nếu thầy cô muốn):** gửi một tin có chuỗi đặc biệt, ví dụ `DEMO_MARKER_12345`, rồi chạy trong terminal:

  ```bash
  MSYS_NO_PATHCONV=1 ./scripts/scan-plaintext.sh DEMO_MARKER_12345
  ```

  Kết quả mong đợi: `hits=0` ở Postgres, ba chủ đề Kafka, Redis và log backend. (Marker cần từ 12 ký tự trở lên, chỉ gồm chữ, số, `_`, `-`.) **Trên Git Bash phải có `MSYS_NO_PATHCONV=1`**, nếu không phần Kafka báo "ERROR (cannot read)" vì Git Bash đổi đường dẫn `/opt/kafka/...` thành đường dẫn Windows. Nếu muốn chứng minh bản quét hoạt động: `docker compose exec -T redis redis-cli set scan_control CONTROLMARK12345678`, quét marker đó (phải ra `hits=1` ở Redis), rồi `del scan_control`. Lưu ý: tin trong Kafka vẫn thấy được siêu dữ liệu như tên nhóm và id người dùng, chỉ nội dung tin là bản mã.

### Mục 2. Cảnh báo lừa đảo ngay trên máy (2 phút)

- **Làm:** A gửi cho B lần lượt (B đang bật "Chế độ cảnh báo"):
  1. `Bạn đã trúng thưởng, bấm vào link này nhận quà ngay` (hoặc một tin lừa đảo/spam kiểu quen thuộc)
  2. `Đọc giúp mình mã OTP vừa gửi nhé`
  3. Một link đáng ngờ.
- **Thấy:** phía B hiện dòng cảnh báo dưới bong bóng (lừa đảo, có chứa mã OTP, link đáng ngờ). Phía A (người gửi) chỉ thấy một dòng xám nhỏ "Người nhận có thể thấy cảnh báo".
- **Nói:** hai model AI chạy trong trình duyệt của người nhận, nội dung chat không gửi ra dịch vụ ngoài. Cảnh báo là gợi ý, không chặn tin.
- **Chỗ nên nói thật:** model tin nhắn đo trên tập test v2 (450 tin do một thành viên khác của nhóm viết): precision 0,971, recall 0,680, chưa đạt mục tiêu recall 0,80 (bản vòng 2 đạt 0,87 trên tập test cũ dễ hơn). Model link còn yếu: bắt khoảng 30% link phishing từ nguồn khác và **cảnh báo nhầm nhiều link hợp lệ có đường dẫn** (xem `docs/bao-cao-han-che.md` mục 2.4b), nên ứng dụng bỏ qua model với khoảng 110 tên miền nổi tiếng (google, vnexpress, ngân hàng lớn…; chỉ link `https://` tới đúng tên miền). Link hợp lệ thuộc tên miền ngoài danh sách có đường dẫn vẫn có thể bị cảnh báo nhầm, nên khi demo dùng link thuộc danh sách (vd `https://vnexpress.net/...`). Tin chưa kiểm tra được thì hiện "Chưa kiểm tra được tin này", **không bao giờ** hiện chữ "an toàn".
- **Lớp ngữ cảnh:** nếu người lạ (chưa kết bạn) nhắc đến tiền hoặc mã thì có dấu cảnh báo nhỏ cạnh bong bóng, bấm vào để xem lời khuyên (gọi điện xác nhận trước khi làm theo).

### Mục 3. Kết bạn (1 phút)

- **Làm:** C tìm `an`, gửi lời mời kết bạn (nút kết bạn trong phòng chat). A mở biểu tượng "Bạn bè", chấp nhận.
- **Thấy:** lời mời hiện sau tối đa 15 giây (hệ thống hỏi lại định kỳ, chưa realtime). Sau khi chấp nhận, hai bên là bạn.
- **Nói:** quan hệ bạn bè được dùng cho lớp cảnh báo ngữ cảnh. Tên gợi nhớ lưu ở server (đánh đổi: server đọc được).

### Mục 4. Nhóm chat (2 phút)

- **Làm:** A bấm biểu tượng nhóm (góc trên), chọn "Tạo nhóm mới", thêm B và C, đặt tên.
- **Thấy:** nhóm có avatar vuông bo góc, khác chat cá nhân. Tin hệ thống "A đã tạo nhóm". Mọi người nhắn được, tên người gửi hiện trên tin.
- **Làm tiếp:** A mở "Thông tin nhóm": **Đổi ảnh nhóm** (chỉ chủ nhóm thấy nút này), đổi tên, bật duyệt thành viên thủ công. B thử thêm một người: phải chờ A duyệt.
- **Nói:** nhóm dùng mã hóa từng cặp (mỗi thành viên nhận một bản mã riêng). Ảnh nhóm **không** mã hóa đầu-cuối (dữ liệu hồ sơ công khai trong nhóm, giống ảnh đại diện), em ghi rõ trong báo cáo.

### Mục 5. Ghim, xóa, thùng rác, sao chép (1 phút)

- **Làm:** bấm "⋯" trên một tin: **Sao chép** (hiện "Đã sao chép"), **Ghim tin** (thanh ghim ở đầu cuộc trò chuyện), **Xóa ở phía tôi**. Với đoạn chat: ghim lên đầu, xóa vào **Thùng rác** (tự xóa vĩnh viễn sau 2 ngày, khôi phục được).
- **Nói:** xóa và ghim chỉ ở phía mình, không ảnh hưởng người kia.

### Mục 6. Sao lưu và khôi phục sang máy mới (2 phút) — điểm nhấn

- **Làm:**
  1. B bấm "**Bật sao lưu**" (dưới ô tìm kiếm), đặt mật khẩu sao lưu (ít nhất 8 ký tự). Xong, hộp thoại báo "Lần gần nhất…".
  2. Mở **cửa sổ ẩn danh mới** ở `http://localhost:5174`, đăng nhập `binh`.
  3. Hiện hộp "**Lấy lại tin nhắn cũ**": nhập sai mật khẩu để cho thấy báo lỗi, rồi nhập đúng.
- **Thấy:** toàn bộ tin cũ hiện lại, nhắn tiếp bình thường, người kia **không** thấy cảnh báo "người này vừa đổi thiết bị".
- **Nói:** khóa và lịch sử được mã hóa bằng mật khẩu sao lưu (PBKDF2 600.000 vòng rồi AES-256-GCM) ngay trên máy rồi mới tải lên. Server không đọc được và không có cách lấy lại nếu quên mật khẩu.

> **Bẫy cần tránh:** đăng nhập cùng một tài khoản ở trình duyệt thứ hai **mà chưa bật sao lưu** sẽ thay khóa của tài khoản, và người kia thấy cảnh báo "vừa đổi thiết bị". Chỉ làm bước này khi đã bật sao lưu.

### Mục 7. Tài khoản (nếu còn thời gian)

Bấm nút tròn góc trên phải để mở menu tài khoản:
- **Đổi mật khẩu:** máy này vẫn đăng nhập, các thiết bị khác bị đăng xuất.
- **Đăng xuất:** **giữ** khóa và lịch sử trên máy (đăng nhập lại đọc được tin cũ).
- **Đăng xuất và xóa dữ liệu trên máy này:** dùng cho máy chung; có hộp xác nhận, lấy lại được nếu đã bật sao lưu.
- Giao diện sáng/tối, hình nền khung chat, **vị trí danh sách chat** (trái/phải), đổi ảnh đại diện.

---

## 3. Chạy giao diện thay thế khi không có Kafka

Nếu Kafka không lên kịp, có thể chạy bằng Redis làm đường chuyển tin (không ảnh hưởng chức năng nhìn thấy được, nhưng **nên nói thật** là đang dùng Redis):

```bash
docker compose -f docker-compose.yml -f compose.media.yml -f <file-override-redis> up -d --build --no-deps backend-a backend-b
```

File override đặt `DELIVERY_TRANSPORT=redis` và bỏ `depends_on` Kafka của hai backend.

---

## 4. Sự cố thường gặp

| Hiện tượng | Nguyên nhân | Cách xử lý |
|---|---|---|
| "Lịch sử chat biến mất" sau khi build lại | Đổi địa chỉ (5173 sang 5174, hoặc `127.0.0.1` sang `localhost`) nên khác kho dữ liệu | Luôn dùng `localhost` và đúng cổng. Bật sao lưu trước khi đổi cổng |
| Tin cũ báo "không đọc được ở máy này" | Đăng nhập cùng tài khoản ở trình duyệt khác khi chưa sao lưu | Dùng "Lấy lại tin nhắn cũ" nếu đã sao lưu; nếu chưa, tin cũ không lấy lại được |
| Khung đỏ "Tài khoản của bạn đang được dùng ở một thiết bị khác" | Máy khác vừa đăng ký lại khóa | Bấm "Dùng tài khoản trên máy này" nếu muốn chuyển về máy này |
| Vài yêu cầu bị lỗi 429 | Giới hạn 20 yêu cầu mỗi giây cho mỗi người | Chờ vài giây; không nhấn liên tục |
| Test backend không mở được cổng Redis | Windows chặn dải cổng 56353–57052 | Dùng `REDIS_PORT=46379` khi chạy test |
| Lệnh ML báo lỗi scikit-learn | Chưa bật môi trường ảo | `source .venv/Scripts/activate` trong `ml/` |
| Giải nén zip lỗi đường dẫn | Đứng sai thư mục | Đứng ở thư mục `securechat` rồi giải nén |

Tắt hệ thống: `docker compose -f docker-compose.yml -f compose.media.yml --profile observability down` (thêm `-v` nếu muốn xóa sạch dữ liệu).

---

## 5. Câu hỏi hay gặp và cách trả lời

**Server có đọc được tin nhắn không?** Không. Server chỉ giữ bản mã và thông tin tối thiểu (ai nhắn ai, thời điểm). Khóa riêng và bản rõ chỉ nằm ở trình duyệt. Có script quét Postgres, Kafka và log để kiểm tra.

**Vậy server biết gì?** Danh sách thành viên nhóm, tên đăng nhập, thời điểm gửi, kích thước bản mã. Ngoài ra **ảnh đại diện, ảnh nhóm và tên gợi nhớ lưu ở server, không mã hóa đầu-cuối** (đánh đổi đã chọn, ghi rõ trong báo cáo).

**AI có gửi nội dung chat ra ngoài không?** Không. Hai model chạy ngay trong trình duyệt (Web Worker). Không có lời gọi ra dịch vụ AI bên ngoài.

**AI sai thì sao?** Cảnh báo chỉ là gợi ý, không chặn tin. Với tin nhắn: bản đang chạy (vòng 3, huấn luyện thêm dữ liệu chat tổng hợp) đo trên tập test v2 (450 tin do một thành viên khác của nhóm viết, đo đúng một lần) cho precision 0,971 nhưng **recall chỉ 0,680**, tức bỏ sót khoảng 30% tin rủi ro; bản vòng 2 cũng cùng recall 0,680 trên tập này (và 0,870 trên tập test cũ dễ hơn), nên chưa chứng minh được bản mới tốt hơn (xem `docs/bao-cao-ml-vong3.md`). Model link còn yếu khi gặp dữ liệu khác nguồn: bản mới của vòng 3 bắt khoảng 30% URL phishing từ nguồn khác (bản trước khoảng 10%), nên vẫn chưa đạt tiêu chí (cần 90%) và đã ghi rõ trong model card.

**Cảnh báo ngữ cảnh có hạn chế gì?** Kẻ lừa đảo có thể nhắn đủ 20 tin vô hại trước khi xin tiền, khi đó dấu ngữ cảnh không hiện. Đã biết trước; hướng cải thiện là chỉ đếm tin sau lúc kết bạn, sẽ làm sau khi đo xong trên tập test v2.

**Mất mật khẩu sao lưu thì sao?** Không lấy lại được, vì server không biết mật khẩu. Vì vậy app luôn nhắc ghi nhớ hoặc giữ cẩn thận.

**Có chạy nhiều máy chủ được không?** Có: demo dùng 2 backend, tin đi qua Kafka. Các hướng mở rộng đã nghĩ tới nhưng chưa làm: định tuyến có đích thay cho phát rộng, Kafka 3 broker, Postgres replica, bộ cân tải và chuyển dự phòng, Sender Keys cho nhóm, đa thiết bị.

---

## 6. Danh sách kiểm tra 5 phút trước khi vào

- [ ] Docker đã chạy, cả hai `healthz` trả 200
- [ ] Hai giao diện (5173, 5174) mở được
- [ ] 3 tài khoản đã đăng ký, đã ghi mật khẩu
- [ ] A và B nhắn qua lại được; "Chế độ cảnh báo" đang bật
- [ ] Chưa bật sao lưu cho `binh` (để bật ngay trước mặt thầy cô ở Mục 6)
- [ ] Đã đóng Excel và các cửa sổ không cần thiết; pin máy đủ hoặc cắm sạc
- [ ] Đã mở sẵn model card và báo cáo phòng khi được hỏi số liệu
