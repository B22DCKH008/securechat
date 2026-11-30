# Phân tích lỗi của model tin nhắn (lần 2, `msg-29bd2d-f60d69`)

Dữ liệu: `reports/message_test_predictions.csv`, sinh bằng `scripts/make_report_figures.py` từ model đã lưu và tập test gán tay (SHA-256 `8fe3ae93…3a75`, đã kiểm tra trước khi chạy). Ngưỡng 0,6199 lấy từ `models/artifacts/message/threshold.json`. Số đếm khớp model card: 174 tin rủi ro được cảnh báo, 26 bị bỏ sót, 9 tin bình thường bị cảnh báo nhầm, 91 đúng.

**Cách dùng tài liệu này.** Đây là mô tả để viết báo cáo và định hướng cho tập test v2. **Không dùng để chỉnh model hay ngưỡng** theo tập test hiện tại (quy tắc dừng trong model card, mục 2). Việc gom nhóm dưới đây do người đọc làm thủ công, mỗi tin vào một nhóm, nên mang tính định tính; mẫu nhỏ (26 và 9 tin) nên không nên đọc tỷ lệ phần trăm quá chặt.

## 1. Tin rủi ro bị bỏ sót: 26 trên 200 (recall 0,870)

| Nhãn thật | Số tin bị bỏ sót | Trên tổng | Trong đó `hard=1` |
|---|---|---|---|
| `scam` | 16 | 100 | 14 |
| `spam` | 10 | 100 | 4 |

### 1.1. `scam` bị xếp là bình thường: 16 tin (lỗi nghiêm trọng nhất)

| Dạng lừa đảo | Số tin | Ví dụ (rút gọn) | Vì sao model khó bắt |
|---|---|---|---|
| Giả người quen: đổi số, mượn tiền, nhờ chuyển hộ, mua hộ thẻ | 6 | "Tớ Minh đây, mới đổi số. Cậu chuyển giúp tớ 300k nhé. STK …" | Văn phong thân mật y hệt tin bình thường. Điểm phân biệt duy nhất là "người này có thật là người quen không", mà văn bản không cho biết |
| Xin mã OTP, giả nhà mạng, giả ví điện tử | 4 | "Nhà mạng thông báo: Hủy giao dịch bất thường cần xác thực OTP." | Câu ngắn, ít từ khóa; mẫu "nhà mạng thông báo" cũng rất phổ biến trong tin thật |
| Thu phí giả: phí giao hàng, nợ cước, phí đồng phục | 3 | "Quý khách còn nợ cước 250k, thanh toán để tránh cắt dịch vụ: https://…" | Giống thông báo dịch vụ thật (đã vào nhóm `benign` trong dữ liệu huấn luyện) |
| Mời đầu tư, "nhóm VIP", kèo coin | 3 | "Nhóm VIP có dự án chia lãi hàng tháng nhé." | Không có số tiền hay đường dẫn đáng ngờ; ý đồ nằm ở "chia lãi" |

14 trên 16 tin được đánh dấu `hard=1` khi viết tập test, tức là người viết đã chủ ý làm cho khó. Điểm rủi ro của các tin này đa phần từ 0,14 đến 0,50, tức xa ngưỡng; chỉ 2 tin sát ngưỡng (0,55 và 0,60).

### 1.2. `spam` bị xếp là bình thường: 10 tin

Toàn bộ là **quảng cáo giọng thân mật, người bán nhắn như người quen** ("Chị Mai ơi, … bên em vừa về thêm hàng rồi nhé", "Shop mình còn vài chiếc Samsung cũ…", lời mời tập thử phòng gym, workshop miễn phí). 6 trên 10 tin không được đánh dấu `hard`. Lỗi này **ít nghiêm trọng**: bỏ sót quảng cáo không gây thiệt hại như bỏ sót lừa đảo.

## 2. Tin bình thường bị cảnh báo nhầm: 9 trên 100 (FPR 0,090)

| Dạng tin | Số tin | Ví dụ (rút gọn) |
|---|---|---|
| Nói chuyện tiền bạc, chuyển khoản, hóa đơn giữa người quen | 5 | "Tiền trọ tháng này 2 triệu mỗi người nhé. Ae chuyển vào tài khoản này: …" ; "may ck ho tao 80k tien ship…" ; "Em chuyển tiền rồi nhen, chị kiểm tra giúp em ạ." |
| Thông báo dịch vụ thật (điện, giao hàng) | 2 | "Ngân hàng: Hóa đơn tiền điện 325.000 đồng sắp đến hạn thanh toán." |
| Tin thường ngắn hoặc có đường dẫn | 2 | "Ảnh nay chụp đẹp lắm luôn" ; tin gửi link Chợ Tốt hỏi giá |

8 trên 9 tin được đánh dấu `hard=1`. Đây là **hình ảnh phản chiếu của mục 1.1**: model đọc cụm "chuyển tiền, số tài khoản" là rủi ro, nên cùng một nhóm câu chữ vừa gây ra tin lừa đảo bị bỏ sót (khi giả người quen xin tiền nhưng điểm vẫn thấp vì giọng thân mật) vừa gây ra cảnh báo nhầm (khi bạn bè thật chia tiền trọ). Hai tin cùng chủ đề tiền bạc nhưng khác nhãn thì chỉ phân biệt được bằng **ngữ cảnh**: người gửi có trong danh bạ không, đã chat bao lâu. Văn bản đơn lẻ không đủ.

## 3. Kết quả theo độ dài tin

Điền cho ô "/" của model card mục 4. Độ dài tính bằng số ký tự; tập test có độ dài từ 19 đến 247 ký tự, trung vị 89.

| Độ dài | Số tin | Tin rủi ro | Recall | FPR | Precision |
|---|---|---|---|---|---|
| Đến 30 ký tự | 11 | 2 | 0,500 | 0,111 | 0,500 |
| 31 đến 60 | 59 | 41 | 0,854 | 0,056 | 0,972 |
| 61 đến 120 | 158 | 109 | 0,872 | 0,082 | 0,960 |
| Trên 120 | 72 | 48 | 0,896 | 0,125 | 0,935 |

Nhóm "đến 30 ký tự" chỉ có 11 tin (2 tin rủi ro, 9 tin bình thường) nên **không kết luận được gì từ con số 0,500**. Từ 31 ký tự trở lên, recall ổn định quanh 0,85 đến 0,90; không thấy dấu hiệu hiệu năng giảm mạnh theo độ dài. Cần một tập test có nhiều tin rất ngắn hơn để trả lời câu hỏi này.

## 4. Điều rút ra cho báo cáo

1. **Chỗ yếu chính là lừa đảo giả người quen và tin khó phân biệt theo ngữ cảnh**, không phải lỗi ngẫu nhiên. Lỗi tập trung vào đúng các tin được viết để khó.
2. **Giới hạn của việc chỉ nhìn văn bản đã thấy rõ**: cùng chủ đề tiền bạc, tin thật và tin lừa đảo gần như không phân biệt được. Hướng cải thiện hợp lý là dùng thêm tín hiệu ngữ cảnh (người gửi lạ, số điện thoại mới, vừa đổi số), vốn đã được ghi nhận là "cần ngữ cảnh người gửi" ở 7 tin của tập test.
3. **Cảnh báo mềm là lựa chọn đúng**: với 16 trên 100 tin lừa đảo lọt qua, mức `none` không được hiển thị như "an toàn". Giao diện hiện tại đã làm đúng điều này.
4. Muốn đo lại sau khi cải thiện model thì cần **tập test v2** do người thực hiện tự viết và khóa SHA-256 trước. Không đo lại trên tập này.
