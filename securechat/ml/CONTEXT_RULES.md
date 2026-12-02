# Tầng ngữ cảnh người gửi: luật ghi trước khi đo

Ngày ghi: 01/12/2026, **trước khi** có tập test v2 và trước khi đo bất kỳ kết quả nào của tầng này. Luật nằm ở `frontend/src/ai/context/rules.json` (một nơi duy nhất, cả TypeScript và Python cùng đọc). **Không đổi luật hay danh sách từ khóa sau khi đã chạy trên tập v2.** Nếu cần đổi thì ghi rõ là một vòng mới và nêu trong báo cáo.

## 1. Mục đích

Phân tích lỗi của model tin nhắn (`reports/message_error_analysis.md`) cho thấy nhiều tin chỉ phân biệt được nhờ ngữ cảnh: tin giả người quen xin tiền bị bỏ sót, tin bạn bè thật nói chuyện tiền bạc bị cảnh báo nhầm. Văn bản đơn lẻ không đủ. Tầng này đưa vào ba tín hiệu mà ứng dụng đã biết sẵn trên máy người dùng, không đọc nội dung các tin cũ:

| Tín hiệu | Lấy từ đâu | Cột tương ứng ở tập v2 |
|---|---|---|
| `relation`: `friend` hoặc `unknown` | danh sách bạn trong ứng dụng | `sender_relation` |
| `priorMessages`: số tin hai bên đã nhắn trước tin này | kho tin cục bộ | `prior_messages` (số nguyên) |
| `keyChanged`: người gửi vừa đổi khóa/thiết bị trong 7 ngày | lúc người dùng chấp nhận mã an toàn mới | `key_changed` |

Mọi thứ chạy trên máy người dùng; bản rõ không rời trình duyệt.

## 2. Luật

**Ý tưởng:** chỉ tin người **đã là bạn** và **đã nhắn đủ 20 tin** (`trustedMinMessages`). Người chưa đủ tin cậy mà nhắc đến tiền hoặc mã xác nhận thì cảnh báo. Người vừa đổi khóa luôn bị coi là đáng ngờ, kể cả bạn lâu năm (tài khoản có thể đã bị chiếm).

Gọi `money` là tin có nhắc yêu cầu tiền hoặc chuyển khoản, `code` là tin nhắc mã xác nhận, OTP hoặc mật khẩu. Danh sách mẫu nằm ở `rules.json`, áp lên chữ đã chuẩn hóa như featurizer (chữ thường, bỏ dấu, `đ` thành `d`). Nếu tin không có `money` lẫn `code` thì **không có cờ nào**, nên tin như "alo" không bị cảnh báo dù người gửi là ai.

| Cờ | Điều kiện (và tin có `money` hoặc `code`) |
|---|---|
| `unknown_sender_request` | `relation = unknown` (chưa kết bạn), **dù đã nhắn bao nhiêu tin** |
| `new_contact_request` | `relation = friend` và `priorMessages < 20` |
| `key_changed_request` | `keyChanged` (mọi quan hệ, mọi số tin) |

Có ít nhất một cờ thì tin bị cảnh báo (mức `warn`), kèm câu giải thích tương ứng. Nếu chưa biết quan hệ (danh sách bạn chưa tải xong) thì bỏ qua hai luật đầu, chỉ còn luật đổi khóa.

**Chỉ nâng, không hạ.** `cảnh báo cuối = model cảnh báo HOẶC có cờ ngữ cảnh`. Là bạn bè hay hội thoại dài không bao giờ làm mất cảnh báo của model, vì tài khoản bạn bè bị chiếm vẫn là bạn bè.

**Phạm vi.** Chỉ hội thoại 1:1 (nhóm không áp dụng).

**Lịch sử thay đổi (đều trước mọi lần đo trên tập v2).**
- 01/12/2026, bản đầu: ba luật dựa trên "tin đầu tiên" và nhóm `first/short/long`.
- 01/12/2026, bản hiện tại: thay bằng luật "chỉ tin người đã là bạn và đã nhắn đủ 20 tin", theo đề xuất của người thực hiện. Lý do: kẻ lừa đảo thường làm quen vài câu rồi mới xin tiền nên luật "tin đầu tiên" bỏ sót; luật mới cũng gọn và dễ giải thích hơn. Ngưỡng 20 là suy luận, không phải số đo; **không chỉnh sau khi đo**.

## 3. Cách đo trên tập test v2

1. Tập v2 do một thành viên khác của nhóm viết, khóa SHA-256 xong, **sau** khi tệp này và `rules.json` đã được commit.
2. Với mỗi tin trong v2: `model_warn` lấy từ model tin nhắn đang dùng tại ngưỡng đã chốt (0,6199); cờ ngữ cảnh tính bằng `securechat_ml.context.context_flags` từ cột `sender_relation`, `prior_messages`, `key_changed`.
3. Báo cáo hai dòng trên cùng tập v2: **chỉ văn bản** (`model_warn`) và **văn bản cộng ngữ cảnh** (`model_warn` hoặc có cờ). Mỗi dòng gồm precision, recall, FPR của nhóm rủi ro (so với `benign`) và recall riêng của `scam`, kèm khoảng tin cậy 95% (bootstrap).
4. So cặp hai dòng: số tin mà ngữ cảnh làm đúng thêm (tin rủi ro được cảnh báo thêm), số tin làm sai thêm (tin `benign` bị cảnh báo thêm), tính riêng trên các cặp đối chứng (`pair_id`).
5. Đo **một lần**. Không chỉnh luật, từ khóa hay ngưỡng sau khi đã xem kết quả.

## 4. Kết quả cần nói thật nếu xảy ra

- Tầng này làm tăng FPR thì phải nêu, vì nó chỉ nâng cảnh báo. Nếu recall tăng ít mà FPR tăng nhiều thì kết luận là không đáng.
- Chỉ xác nhận được mức tăng recall từ khoảng 0,05 trở lên với tập 450 tin (`data/LABELING_GUIDE.md`, mục 9). Mức nhỏ hơn thì ghi "chưa kết luận được".

## 5. Giới hạn đã biết

- **Kẻ lừa đảo kiên nhẫn có thể nuôi quan hệ**: kết bạn, nhắn đủ trên 20 tin rồi mới xin tiền. Tầng này không bắt được trường hợp đó (chỉ còn `key_changed_request` nếu tài khoản bị chiếm).
- **Cảnh báo nhầm với người quen chưa kết bạn**: người dùng chat nhiều với người chưa kết bạn trong ứng dụng vẫn bị cảnh báo mỗi khi nhắc tiền hoặc mã (ví dụ chia tiền trọ). Đây là đánh đổi có chủ ý của luật "chưa kết bạn thì luôn báo"; mức ảnh hưởng chỉ biết được qua tập v2.
- **Từ khóa là danh sách cố định**: không bắt được cách diễn đạt ngoài danh sách, và có thể bắt nhầm tin hợp lệ có từ như "chuyển giúp" từ người lạ hợp lệ (shipper, người bán hàng thật). Đây là lý do tập v2 có tin `benign` từ người mới liên hệ.
- **Tín hiệu đổi khóa chỉ có khi người dùng đã bấm tin cậy khóa mới trên máy này**; tin đến lúc khóa còn đang chờ xác nhận bị giữ lại, không được phân tích.
- **Chưa có dữ liệu huấn luyện có ngữ cảnh**, nên đây là luật đặt theo suy luận, không phải model học được. Hiệu quả chỉ được biết qua tập v2.
- Không có số đo nào của tầng này trước khi có tập v2. Các test hiện có chỉ kiểm tra luật hoạt động đúng như mô tả (không kiểm tra hiệu quả phát hiện).
