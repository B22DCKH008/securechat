# Hướng dẫn cho người viết báo cáo phần ML

Dành cho người viết báo cáo, không cần đọc mã. Ngày 01/12/2026. Mọi số bên dưới đã kiểm tra với file nguồn; nếu đổi, cập nhật cả file nguồn.

## 1. Đọc theo thứ tự này

| Thứ tự | File | Dùng để |
|---|---|---|
| 1 | `ml/model_card.md` mục 1, 2, 3 | Mô tả model, dữ liệu, cách đo của vòng 1 và 2 |
| 2 | `docs/bao-cao-ml-vong3.md` | Vòng 3: thí nghiệm, quyết định đánh đổi, kết quả test v2 |
| 3 | `docs/bao-cao-thi-nghiem-ml.md` | Bảng tổng hợp mọi thí nghiệm, kể cả phương án không dùng (SVM, GBDT, RF, e5…) |
| 4 | `docs/bao-cao-nguong-va-chi-tieu.md` | Vì sao chọn từng ngưỡng và chỉ tiêu, kiểm tra độ nhạy |
| 5 | `docs/bao-cao-han-che.md` | Hạn chế, phải đưa vào báo cáo |
| 6 | `ml/model_card.md` mục 7 | Chi tiết từng bước vòng 3, theo thứ tự thời gian (tra cứu khi cần) |

Hình vẽ có sẵn ở `ml/reports/figures/` (6 hình: thành phần dữ liệu, ma trận nhầm lẫn, đường precision-recall, phân bố điểm, đánh đổi theo ngưỡng).

**Lưu ý về hình:** ba hình ma trận nhầm lẫn, đường precision-recall và phân bố điểm (cùng bảng `message_test_predictions.csv`, `message_error_analysis.md`) sinh ngày 30/11 từ model **vòng 2** (`f60d69`, ngưỡng 0,6199) trên tập test cũ 300 tin. Chúng **không** phải của model hiện tại trên test v2, nên không đặt cạnh số ở mục 3 như cùng một phép đo. Nếu dùng, phải ghi rõ "model vòng 2, tập test cũ". Hai hình còn lại (thành phần dữ liệu, đánh đổi theo ngưỡng trên validation) cần kiểm lại trước khi dùng. Hình cho test v2 là `test_v2_confusion_risky.png` (cảnh báo hay không, ba model) và `test_v2_so_sanh_ci.png` (số đo kèm khoảng tin cậy 95%), vẽ bằng `scripts/make_test_v2_figures.py` chỉ từ `reports/test_v2_mot_lan.json`, không đọc tập test. Không có ma trận 3 nhãn, đường PR hay phân bố điểm cho test v2 vì file đó không lưu điểm từng tin.

## 2. Hệ thống làm gì (viết được)

- Hai model chạy **ngay trong trình duyệt của người nhận**, nội dung chat không gửi ra dịch vụ ngoài. Khóa riêng, nội dung gốc không rời máy.
- **Model tin nhắn:** phân loại ba nhãn (bình thường, spam, lừa đảo). TF-IDF + hồi quy logistic, phiên bản `msg-29bd2d-90790e`.
- **Model URL:** nhận diện link phishing. Hồi quy logistic trên 40 đặc trưng số cộng TF-IDF n-gram ký tự, phiên bản `url-36912f-c1c13f`, 0,96 MB.
- **Lớp luật và ngữ cảnh:** phát hiện dữ liệu nhạy cảm như mã OTP; nâng cảnh báo khi người gửi chưa phải bạn.
- Cảnh báo chỉ là **gợi ý, không chặn tin**. Giao diện **không bao giờ** hiện chữ "an toàn"; tin chưa kiểm tra được hiện "Chưa kiểm tra được tin này".

## 3. Số liệu chính (dùng đúng như bảng)

### Tin nhắn, test v2 (450 tin do một thành viên khác của nhóm viết, đo đúng một lần)

| Model | precision | recall rủi ro | recall scam | cảnh báo nhầm tin thường |
|---|---|---|---|---|
| `90790e` (đang dùng) | 0,971 | 0,680 | 0,700 | 4,0% |
| `f60d69` (bản vòng 2) | 0,953 | 0,680 | 0,660 | 6,7% |
| e5-small (đã thử, không dùng) | 0,992 | 0,437 | 0,493 | 0,7% |

### URL (đo một lần sau khi chốt, `test_cross`: 4.311 URL, 486 phishing)

| | Model cũ | Model hiện tại |
|---|---|---|
| Recall | 0,099 | 0,298 |
| Cảnh báo nhầm URL hợp lệ | 0,89% | 0,24% |

### Model vòng 2 trên tập test cũ (300 tin), để so sánh độ khó của hai tập

precision 0,951, recall 0,870. Cùng model đó trên test v2 chỉ recall 0,680.

## 4. Những điều PHẢI nói thẳng

1. **Model tin nhắn không đạt tiêu chí gốc** (precision ≥ 0,90 tại recall ≥ 0,80): precision 0,971 nhưng recall chỉ 0,680.
2. **Chưa chứng minh được model mới tốt hơn bản vòng 2.** Hai model có cùng recall 0,680; mọi chênh lệch có khoảng tin cậy chứa 0. Không viết "cải thiện" hay "nâng cấp".
3. **Model mới và bản vòng 2 đều là Nấc 1 (TF-IDF + LR); khác nhau chỉ ở dữ liệu huấn luyện** (cộng 1.116 tin chat tổng hợp). Phép so là "thêm dữ liệu có giúp không", không phải so hai thuật toán.
4. **Model URL chưa đạt mục tiêu** (recall ≥ 0,90 tại FPR ≤ 1%): chỉ bắt khoảng 30% phishing từ nguồn khác. `meetsBar = false`.
5. **Model URL cảnh báo nhầm gần như mọi link hợp lệ có đường dẫn.** Ứng dụng bỏ qua model với khoảng 110 tên miền nổi tiếng để giảm lỗi; link ngoài danh sách vẫn có thể bị cảnh báo nhầm.
6. **Validation lạc quan** (nhiều chat tổng hợp): recall 0,931 trên validation, 0,680 trên test v2.
7. **Các tiêu chí gốc (precision ≥ 0,90, recall ≥ 0,80, FPR ≤ 1%, recall URL ≥ 0,90) là quy ước do nhóm đặt, không có cơ sở lý thuyết.** Độ tin cậy đến từ việc đặt trước và không chỉnh theo test. Xem `bao-cao-nguong-va-chi-tieu.md`.
8. **`test_cross` URL đã bị xem nhiều lần** nên không phải ước lượng độc lập.

## 5. Những điều KHÔNG được viết

- "Model đạt/ổn/đủ tốt" cho tin nhắn hay URL khi chưa nêu recall 0,680 và 0,298.
- "Model an toàn" hay "link an toàn". Danh sách tên miền nổi tiếng chỉ nghĩa là tên miền đó nổi tiếng.
- Số của model vòng 2 trên test cũ (0,951 / 0,870) như số của model hiện tại.
- Rằng e5 "kém" nói chung: kết luận chỉ áp dụng cho **cấu hình nhỏ chạy được trên trình duyệt** (6 tầng, 64 token, nén int8).
- Rằng nội dung chat được gửi cho AI ngoài. Không có chuyện đó.
- Con số FPR của tầng ngữ cảnh hay hiệu quả của luật 20 tin / 7 ngày: **chưa đo**.

## 6. Thông tin nhóm đã chốt (có thể cần cho phần phương pháp)

- Tập test cũ (300 tin gán tay) bị xem hai lần ở vòng 1 và 2, khóa SHA-256 và không dùng lại để chọn model.
- Test v2 do một thành viên khác của nhóm viết (người này không được xem dữ liệu và kết quả thí nghiệm của vòng đó), khóa SHA-256 `1c15618b…ce611` **trước khi đo**, đo đúng một lần; script từ chối chạy lần hai.
- Mọi thí nghiệm vòng 3 chạy trên **validation**, tiêu chí đặt trước trong `model_card.md` mục 7.
- Dữ liệu tổng hợp do AI sinh ở một phiên riêng; không có nội dung test nào được đưa vào phiên đó.

## 7. Nếu cần chạy lại hoặc kiểm tra số

Từ thư mục `ml/` (đã bật môi trường Python):

```
python -X utf8 scripts/sensitivity_vong3.py E A C D    # kiểm tra độ nhạy, khoảng 16 phút, chỉ validation
```

Không chạy lại `scripts/test_v2_once.py` (từ chối lần hai, và không nên đo lại). Không chạy `train-message`: lệnh này ghi đè model đang dùng.
