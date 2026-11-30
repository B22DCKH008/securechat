# Tầng ngữ cảnh người gửi: luật ghi trước khi đo

Ngày ghi: 01/12/2026, **trước khi** có tập test v2 và trước khi đo bất kỳ kết quả nào của tầng này. Luật nằm ở `frontend/src/ai/context/rules.json` (một nơi duy nhất, cả TypeScript và Python cùng đọc). **Không đổi luật hay danh sách từ khóa sau khi đã chạy trên tập v2.** Nếu cần đổi thì ghi rõ là một vòng mới và nêu trong báo cáo.

## 1. Mục đích

Phân tích lỗi của model tin nhắn (`reports/message_error_analysis.md`) cho thấy nhiều tin chỉ phân biệt được nhờ ngữ cảnh: tin giả người quen xin tiền bị bỏ sót, tin bạn bè thật nói chuyện tiền bạc bị cảnh báo nhầm. Văn bản đơn lẻ không đủ. Tầng này đưa vào ba tín hiệu mà ứng dụng đã biết sẵn trên máy người dùng, không đọc nội dung các tin cũ:

| Tín hiệu | Lấy từ đâu | Cột tương ứng ở tập v2 |
|---|---|---|
| `relation`: `friend` hoặc `unknown` | danh sách bạn trong ứng dụng | `sender_relation` |
| số tin hai bên đã nhắn trước đó, chia `first` (0), `short` (1 đến 10), `long` (hơn 10) | kho tin cục bộ | `history` |
| `keyChanged`: người gửi vừa đổi khóa/thiết bị trong 7 ngày | lúc người dùng chấp nhận mã an toàn mới | `key_changed` |

Mọi thứ chạy trên máy người dùng; bản rõ không rời trình duyệt.

## 2. Luật

Gọi `money` là tin có nhắc yêu cầu tiền hoặc chuyển khoản, `code` là tin nhắc mã xác nhận, OTP hoặc mật khẩu. Danh sách mẫu nằm ở `rules.json`, áp lên chữ đã chuẩn hóa như featurizer (chữ thường, bỏ dấu, `đ` thành `d`). Nếu tin không có `money` lẫn `code` thì **không có cờ nào**.

| Cờ | Điều kiện |
|---|---|
| `stranger_first_request` | `relation = unknown` và lịch sử `first` và (`money` hoặc `code`) |
| `key_changed_request` | `keyChanged` và (`money` hoặc `code`) |
| `stranger_code_request` | `relation = unknown` và lịch sử khác `long` và `code` |

Có ít nhất một cờ thì tin bị cảnh báo (mức `warn`), kèm câu giải thích tương ứng.

**Chỉ nâng, không hạ.** `cảnh báo cuối = model cảnh báo HOẶC có cờ ngữ cảnh`. Là bạn bè hay hội thoại dài không bao giờ làm mất cảnh báo của model, vì tài khoản bạn bè bị chiếm vẫn là bạn bè.

**Phạm vi.** Chỉ hội thoại 1:1 (nhóm không áp dụng). Nếu danh sách bạn chưa tải xong thì không đoán quan hệ, các luật dựa trên `relation` tạm không chạy.

## 3. Cách đo trên tập test v2

1. Tập v2 do người khác viết, khóa SHA-256 xong, **sau** khi tệp này và `rules.json` đã được commit.
2. Với mỗi tin trong v2: `model_warn` lấy từ model tin nhắn đang dùng tại ngưỡng đã chốt (0,6199); cờ ngữ cảnh tính bằng `securechat_ml.context.context_flags` từ cột `sender_relation`, `history` (qua `bucket_to_prior`), `key_changed`.
3. Báo cáo hai dòng trên cùng tập v2: **chỉ văn bản** (`model_warn`) và **văn bản cộng ngữ cảnh** (`model_warn` hoặc có cờ). Mỗi dòng gồm precision, recall, FPR của nhóm rủi ro (so với `benign`) và recall riêng của `scam`, kèm khoảng tin cậy 95% (bootstrap).
4. So cặp hai dòng: số tin mà ngữ cảnh làm đúng thêm (tin rủi ro được cảnh báo thêm), số tin làm sai thêm (tin `benign` bị cảnh báo thêm), tính riêng trên các cặp đối chứng (`pair_id`).
5. Đo **một lần**. Không chỉnh luật, từ khóa hay ngưỡng sau khi đã xem kết quả.

## 4. Kết quả cần nói thật nếu xảy ra

- Tầng này làm tăng FPR thì phải nêu, vì nó chỉ nâng cảnh báo. Nếu recall tăng ít mà FPR tăng nhiều thì kết luận là không đáng.
- Chỉ xác nhận được mức tăng recall từ khoảng 0,05 trở lên với tập 450 tin (`data/LABELING_GUIDE.md`, mục 9). Mức nhỏ hơn thì ghi "chưa kết luận được".

## 5. Giới hạn đã biết

- **Kẻ lừa đảo có thể nuôi quan hệ**: kết bạn, chat lâu rồi mới xin tiền. Tầng này không bắt được trường hợp đó (chỉ còn `key_changed_request` nếu tài khoản bị chiếm).
- **Từ khóa là danh sách cố định**: không bắt được cách diễn đạt ngoài danh sách, và có thể bắt nhầm tin hợp lệ có từ như "chuyển giúp" từ người lạ hợp lệ (shipper, người bán hàng thật). Đây là lý do tập v2 có tin `benign` từ người mới liên hệ.
- **Tín hiệu đổi khóa chỉ có khi người dùng đã bấm tin cậy khóa mới trên máy này**; tin đến lúc khóa còn đang chờ xác nhận bị giữ lại, không được phân tích.
- **Chưa có dữ liệu huấn luyện có ngữ cảnh**, nên đây là luật đặt theo suy luận, không phải model học được. Hiệu quả chỉ được biết qua tập v2.
- Không có số đo nào của tầng này trước khi có tập v2. Các test hiện có chỉ kiểm tra luật hoạt động đúng như mô tả (không kiểm tra hiệu quả phát hiện).
