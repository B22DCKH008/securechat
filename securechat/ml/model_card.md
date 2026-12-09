# Model card: hai model phát hiện rủi ro chạy trên thiết bị

Tài liệu này mô tả hai model của SecureChat: model phân loại tin nhắn tiếng Việt (`benign`, `spam`, `scam`) và model phân loại URL (`benign`, `malicious`). Tài liệu ghi nguồn dữ liệu, cách đo, kết quả đã có và giới hạn (AI12). Ô ghi "/" là thông tin chưa có; các ô này được điền khi có kết quả, không được suy đoán. Quy trình tái lập nằm ở `README.md`, nguồn và giấy phép dữ liệu ở `data/SOURCES.md`.

## 1. Mục đích và phạm vi sử dụng

Hai model chạy hoàn toàn trên thiết bị người dùng. Nội dung tin nhắn và URL không được gửi tới máy chủ hay dịch vụ AI bên ngoài. Kết quả chỉ dùng để hiện cảnh báo trước khi gửi hoặc khi nhận tin; model không chặn tin và không thay đổi nội dung tin.

Giao diện có ba mức: `warn` (có dấu hiệu rủi ro), `unknown` (AI tắt, lỗi, quá hạn hoặc chưa nạp được model) và `none` (đã quét, không thấy dấu hiệu). Mức `none` không có nghĩa là an toàn, và mức `unknown` không bao giờ được hiển thị như an toàn.

Ngoài phạm vi: tin nhắn không phải tiếng Việt, ảnh và mã QR, tệp đính kèm, nội dung trang web phía sau URL, và việc đánh giá người gửi.

## 2. Model tin nhắn

**Nhãn.** `benign` là hội thoại bình thường, kể cả tin ngân hàng hoặc nhà mạng thật không yêu cầu hành động nguy hiểm. `spam` là quảng cáo, khuyến mại, tin hàng loạt không mời, không nhằm chiếm đoạt tiền hoặc thông tin. `scam` là lừa đảo, kể cả phishing (giả mạo để lấy OTP, mật khẩu, yêu cầu chuyển tiền, đầu tư hoặc việc nhẹ lương cao giả, trúng thưởng giả, giả công an hoặc ngân hàng). Phishing được gộp vào `scam`. Định nghĩa đầy đủ ở `configs/labels.yaml`.

**Kiến trúc.** Chuẩn hóa văn bản (chữ thường, bỏ dấu và đổi `đ` thành `d`, thay URL bằng token `urltoken` và số dài bằng token `bignum`), TF-IDF trên n-gram ký tự 2 đến 5 (có đệm khoảng trắng) kết hợp n-gram từ 1 đến 2, `sublinear_tf`, `min_df=2`, tối đa 50.000 đặc trưng, rồi hồi quy logistic đa lớp (`C=4`, `class_weight=balanced`). Điểm rủi ro là 1 trừ xác suất `benign`; cảnh báo khi điểm này không thấp hơn ngưỡng. Model được xuất thành JSON và TypeScript tự tính lại TF-IDF và hồi quy, nên không cần runtime ONNX cho model này. Bỏ dấu giúp model chịu được tin không dấu và tin viết tắt, đổi lại mất một phần thông tin do dấu mang.

**Dữ liệu huấn luyện.** Nguồn thật là bộ SMS tiếng Việt công khai (`data/SOURCES.md`, mục 4): 2.991 tin, còn 2.577 tin sau khi loại 24 tin tiếng Anh, 388 tin trùng và 2 tin có nhãn mâu thuẫn, gồm 1.099 `spam`, 767 `benign`, 711 `scam`. Bộ gốc chỉ có hai nhãn (0 và 1); ba nhãn của dự án được suy ra bằng luật (`src/securechat_ml/data/vi_sms.py`), có tệp sửa tay (`data/vi_sms_overrides.csv`, 8 dòng); 14 tin có thông tin cá nhân đã được che trước khi lưu. Lần xem lại đầu tiên với 150 tin cho thấy luật sai ở 8 tin (ước tính khoảng 6%, mẫu nhỏ nên khoảng tin cậy rộng); sau đó đã xem lại thêm 50 tin và sửa luật theo các lỗi tìm được (chi tiết ở `README.md`, phần về bộ SMS). Phần dữ liệu chat tổng hợp (`data/SYNTHETIC_SPEC.md`): lần 1 có 300 tin do AI sinh ngày 26/11/2026 (`messages_ai_synthetic_v0.csv`, 100 tin mỗi nhãn, nhãn theo kịch bản sinh), chiếm 300 trên 2.480 tin của tập train (12%). Lần 2 thêm 640 tin chat do AI sinh ngày 27/11/2026 (7 tệp `messages_ai_synthetic_v1_*.csv`: 360 `benign`, 177 `scam`, 103 `spam`; cách rà và lọc ghi ở `data/SOURCES.md`, mục 2). Train pool lần 2 có 3.520 tin (2.577 SMS thật, 943 tin tổng hợp), còn 3.509 tin sau khi loại 11 tin trùng; tập train có 2.938 tin, trong đó 758 tin tổng hợp (26%); validation có 571 tin (386 SMS thật và 185 tin tổng hợp).

**Dữ liệu đánh giá.** Tập test do người thực hiện tự viết và tự gán nhãn (`messages_handlabeled.csv`), không sinh bằng AI, không sao chép từ bộ SMS; quy cách ở `data/LABELING_GUIDE.md`. Trạng thái: khóa ngày 27/11/2026, gồm 300 tin (100 mỗi nhãn), trong đó 167 tin đánh dấu `hard` (59 `benign`, 49 `spam`, 59 `scam`); checksum ở mục 6. Một người thứ hai gán độc lập 60 tin: đồng thuận 93,3%, kappa 0,900 cho ba nhãn và 1,000 cho nhóm rủi ro so với `benign` (`reports/handlabel_kappa.md`). Bảy tin có nhãn chỉ phân biệt được khi biết người gửi (`note` là "cần ngữ cảnh người gửi") nên kết quả được báo cáo trên cả 300 tin và trên 293 tin còn lại. Tập validation lấy từ tin thật của bộ SMS, tách theo nhóm tin gần giống nhau (lần 1: 386 tin). Tin tổng hợp không bao giờ vào test.

**Tiêu chí đạt** (đặt trước khi xem kết quả): với nhóm rủi ro (`spam` và `scam` gộp, so với `benign`), precision không thấp hơn 0,90 và recall không thấp hơn 0,80 trên tập test gán tay. Ngưỡng cảnh báo chọn trên validation: recall lớn nhất với precision không thấp hơn một mục tiêu cho trước; lần 1 mục tiêu này là 0,90, bằng tiêu chí đạt.

**Kết quả lần 1** (27/11/2026, `reports/message_metrics_run1.json`). Đây là kết quả báo cáo chính. Khoảng tin cậy 95% theo bootstrap 500 lần ghi trong ngoặc.

| Chỉ số trên tập test gán tay | Giá trị |
|---|---|
| Phiên bản model và ngưỡng | `msg-29bd2d-50f635`, ngưỡng 0,3432, chọn trên validation (386 tin SMS: precision 0,902, recall 0,985, FPR 0,252) |
| Nhóm rủi ro (300 tin, 200 rủi ro) | Precision 0,782 (0,725 đến 0,833), recall 0,985 (0,966 đến 1,000), F1 0,872 (0,838 đến 0,904), FPR 0,550, PR-AUC 0,968 |
| Đếm theo nhóm rủi ro | 197 tin rủi ro được cảnh báo, 3 bị bỏ sót, 55 tin bình thường bị cảnh báo nhầm, 45 tin bình thường không bị cảnh báo |
| Theo từng nhãn (precision, recall, F1) | `benign` 0,938, 0,450, 0,608; `spam` 0,784, 0,690, 0,734; `scam` 0,567, 0,930, 0,705 |
| Ma trận nhầm lẫn (hàng là nhãn thật; cột là dự đoán `benign`, `spam`, `scam`) | `benign` 45, 12, 43; `spam` 3, 69, 28; `scam` 0, 7, 93 |
| Tập khó `test_hard` (167 tin) | Precision 0,748 (0,677 đến 0,811), recall 0,991 (0,970 đến 1,000), FPR 0,610; `benign` đúng 23 trên 59 tin |
| Bỏ 7 tin cần ngữ cảnh người gửi (293 tin, 196 rủi ro) | Precision 0,788 (0,732 đến 0,839), recall 0,985 (0,964 đến 1,000), F1 0,875 (0,839 đến 0,908), FPR 0,536. Đo lại model lần 1 bằng `eval-message` (`reports/message_eval_msg-29bd2d-50f635.json`). Cả 7 tin bị bỏ đều được model cảnh báo: 4 tin `scam` đúng, 3 tin `benign` nhầm |
| Baseline luật (Nấc 0) trên cùng tập | Precision 1,000, recall 0,120, F1 0,214, FPR 0, PR-AUC 0,707 |
| Đạt hay không đạt tiêu chí | Không đạt. Precision 0,782 dưới 0,90, và cận trên khoảng tin cậy (0,833) cũng dưới 0,90. Recall đạt |

**Nhận xét lần 1.**

- Model bắt gần hết tin rủi ro (bỏ sót 3 trên 200) nhưng cảnh báo nhầm 55 trên 100 tin bình thường: 43 tin bị xếp vào `scam`, 12 tin vào `spam`. So với luật, model bắt được nhiều hơn hẳn (recall 0,985 so với 0,120), còn luật gần như không cảnh báo nhầm.
- FPR là 0,252 trên validation (SMS) nhưng 0,550 trên test (chat), trong khi tỷ lệ tin rủi ro ở hai tập gần nhau (70% và 67%). Kể cả tin `benign` không đánh dấu `hard`, model chỉ xếp đúng 22 trên 41 tin (suy ra từ test trừ `test_hard`). Kết quả này phù hợp với giả thuyết lệch miền giữa SMS (toàn bộ validation và 88% tập train) và tin chat (tập test), hơn là do tin khó.
- Ngưỡng được chọn tại điểm validation vừa đạt precision 0,902, nên không còn biên an toàn khi phân bố dữ liệu thay đổi. Trong khi đó recall còn dư nhiều so với tiêu chí 0,80.
- Precision phụ thuộc tỷ lệ tin rủi ro trong tập đo (67% ở tập test). Trong chat thật tin rủi ro hiếm hơn nhiều. Ví dụ minh họa (không phải số đo): nếu chỉ 5% tin là rủi ro thì với recall 0,985 và FPR 0,550, precision chỉ khoảng 0,09, tức phần lớn cảnh báo là nhầm. Vì vậy cần đọc FPR song song với precision, và giao diện chỉ nên cảnh báo mềm.

**Quyết định sau lần 1** (27/11/2026, sau khi đã xem kết quả test lần 1):

1. Sinh thêm tin chat tổng hợp, ưu tiên `benign` kiểu chat đời thường (`data/SYNTHETIC_SPEC.md`, mục 4).
2. Thêm 20% số nhóm tin tổng hợp vào validation (`split.val_synthetic_fraction`), vì validation toàn SMS không cho thấy lỗi trên chat. Phần này cùng nguồn sinh với dữ liệu train nên vẫn lạc quan hơn chat thật.
3. Chọn ngưỡng với precision mục tiêu 0,95 trên validation (`threshold.target_precision`). Tiêu chí đạt trên test giữ nguyên 0,90 (`threshold.quality_precision`) và recall 0,80.

Vì các thay đổi trên được quyết định sau khi đã xem kết quả test, số đo của lần 2 trên cùng tập test không còn là ước lượng hoàn toàn độc lập. Báo cáo cần nêu cả hai lần. Không có nhãn hay dòng nào của tập test bị sửa hoặc loại sau khi xem kết quả. Quy tắc dừng: chỉ thêm một vòng cải thiện; nếu lần 2 vẫn không đạt thì giữ model, ghi nguyên nhân và giao diện dùng cảnh báo mềm.

**Kết quả lần 2** (28/11/2026, `reports/message_metrics_run2.json`). Đây là model đang dùng. Khoảng tin cậy 95% theo bootstrap 500 lần ghi trong ngoặc.

| Chỉ số | Giá trị |
|---|---|
| Phiên bản model và ngưỡng | `msg-29bd2d-f60d69`, ngưỡng 0,6199, chọn trên validation với precision mục tiêu 0,95 (571 tin: precision 0,950, recall 0,937, FPR 0,087) |
| Validation theo nguồn | SMS thật (386 tin): precision 0,973, recall 0,934, FPR 0,061. Chat tổng hợp (185 tin): precision 0,890, recall 0,947, FPR 0,121 |
| Test, nhóm rủi ro (300 tin, 200 rủi ro) | Precision 0,951 (0,918 đến 0,979), recall 0,870 (0,827 đến 0,917), F1 0,909 (0,879 đến 0,939), FPR 0,090, PR-AUC 0,979 |
| Đếm theo nhóm rủi ro | 174 tin rủi ro được cảnh báo, 26 bị bỏ sót, 9 tin bình thường bị cảnh báo nhầm, 91 tin bình thường không bị cảnh báo |
| Theo từng nhãn (precision, recall, F1) | `benign` 0,778, 0,910, 0,839; `spam` 0,865, 0,640, 0,736; `scam` 0,697, 0,760, 0,727 |
| Ma trận nhầm lẫn (hàng là nhãn thật; cột là dự đoán `benign`, `spam`, `scam`) | `benign` 91, 2, 7; `spam` 10, 64, 26; `scam` 16, 8, 76 |
| Tập khó `test_hard` (167 tin) | Precision 0,918 (0,857 đến 0,965), recall 0,833 (0,754 đến 0,897), FPR 0,136 |
| Bỏ 7 tin cần ngữ cảnh người gửi (293 tin) | Precision 0,950 (0,919 đến 0,981), recall 0,878 (0,832 đến 0,918), FPR 0,093 |
| Baseline luật (Nấc 0) trên cùng tập test | Không đổi so với lần 1: precision 1,000, recall 0,120 |
| Đạt hay không đạt tiêu chí | Đạt trên tập test (300 tin) và trên 293 tin; cận dưới khoảng tin cậy của precision (0,918) và recall (0,827) đều trên tiêu chí. Trên `test_hard`, giá trị đo đạt nhưng cận dưới khoảng tin cậy thấp hơn tiêu chí |

**Nhận xét lần 2.**

- So với lần 1, số tin bình thường bị cảnh báo nhầm giảm từ 55 xuống 9 trên 100 (FPR từ 0,550 xuống 0,090), đổi lại số tin rủi ro bị bỏ sót tăng từ 3 lên 26 trên 200 (recall từ 0,985 xuống 0,870). Thay đổi đến từ hai phía: dữ liệu chat thêm vào và ngưỡng cao hơn (0,6199 so với 0,3432).
- Phần chat tổng hợp của validation không lạc quan hơn test như dự kiến khi thiết kế: FPR trên phần này (0,121) còn cao hơn trên test (0,090). Do đó cảnh báo "phần tổng hợp lạc quan hơn chat thật" trong `split_manifest.json` là giả định thận trọng, không phải kết quả đo được.
- Lỗi nguy hiểm nhất bây giờ là bỏ sót lừa đảo: 16 trên 100 tin `scam` bị xếp vào `benign`, nên người dùng không được cảnh báo. Nhầm lẫn giữa `spam` và `scam` (26 và 8 tin) không ảnh hưởng tới việc có cảnh báo hay không, vì cả hai đều thuộc nhóm rủi ro.
- Như lần 1, precision phụ thuộc tỷ lệ tin rủi ro trong tập đo (67% ở test). Ví dụ minh họa (không phải số đo): nếu chỉ 5% tin là rủi ro thì với recall 0,870 và FPR 0,090, precision khoảng 0,34.
- Theo quy tắc dừng đã ghi ở trên, không có vòng cải thiện thứ ba; model lần 2 là model được đưa vào giao diện. Số đo lần 2 không hoàn toàn độc lập với tập test vì các thay đổi được quyết định sau khi xem kết quả lần 1.

**Hình và phân tích lỗi** (30/11/2026, sinh từ model đã lưu bằng `scripts/make_report_figures.py`, không train lại và không đổi ngưỡng): 6 hình ở `reports/figures/` (thành phần dữ liệu, ma trận nhầm lẫn, đường precision-recall, phân bố điểm, đánh đổi theo ngưỡng trên validation), dự đoán từng tin ở `reports/message_test_predictions.csv`, và phân tích 26 tin rủi ro bị bỏ sót cùng 9 tin bình thường bị cảnh báo nhầm ở `reports/message_error_analysis.md`. Phân tích lỗi chỉ để mô tả, không dùng để chỉnh model theo tập test này.

**Nấc 1+ (30/11/2026, `scripts/nac1plus_experiment.py`, `reports/nac1plus_validation.json`).** Thử 6 biến thể so với model đang dùng: thêm kênh đặc trưng giữ dấu, SVM có hiệu chỉnh xác suất (có và không kênh giữ dấu), nặng thêm lớp `scam` (x1,5), và ghép các model. Chỉ dùng train và validation, không đọc tập test; điều kiện giữ lại là hơn model đang dùng trên validation. **Kết quả: không biến thể nào hơn rõ ràng, nên không giữ biến thể nào và model đang dùng không đổi.** Trên validation cố định (571 tin): PR-AUC 0,9852 đến 0,9873 (model đang dùng 0,9872), recall tại precision ≥ 0,95 từ 0,923 đến 0,942 (model đang dùng 0,937). Kiểm chứng chéo 5 phần theo nhóm trên train và validation: recall tại precision ≥ 0,95 từ 0,913 đến 0,928, với độ lệch chuẩn giữa các phần 0,027 đến 0,036, lớn hơn mọi chênh lệch giữa các biến thể. Kênh giữ dấu tăng recall của lớp `scam` từ 0,926 lên 0,948 trong kiểm chứng chéo nhưng không tăng trên validation cố định, nên chưa đủ để kết luận. Giới hạn: validation là SMS thật cộng chat tổng hợp, không thấy được lệch miền sang chat thật. Theo quy tắc dừng, Nấc 1+ dừng ở đây.

## 3. Model URL

**Đặc trưng.** 26 đặc trưng thuần cú pháp tính từ chuỗi URL: độ dài các phần, số dấu chấm, gạch ngang, chữ số, ký tự đặc biệt, độ sâu đường dẫn, host là IP, cổng lạ, punycode, đuôi tên miền đáng ngờ, entropy, từ khóa đáng ngờ, dịch vụ rút gọn link, tên thương hiệu trong tên miền phụ hoặc đường dẫn. Phần giao thức (http, https) được cắt bỏ trước khi đo nên không có đặc trưng `is_https`; đặc trưng `has_www` vẫn được tính nhưng bị loại khỏi model vì phản ánh cách thu thập dữ liệu hơn là bản chất URL. Model không dùng WHOIS, danh sách đen, nội dung trang hay lịch sử truy cập.

**Dữ liệu.** PhiUSIIL (UCI, 235.795 URL) cho phần trong miền và PhishVN v3.1.0 (36.261 URL sau khi loại trùng, có nhãn tầng tin cậy `gold`, `silver`, `bronze` và thời điểm) cho phần chéo miền. Chia theo tên miền đăng ký; mọi tên miền có ở validation hoặc test đều bị loại khỏi train. Kích thước từng tập: `data/splits/urls/split_manifest.json`.

**Tiêu chí đạt** (đặt trước khi xem kết quả): recall không thấp hơn 0,90 tại FPR không quá 1% trên `test_cross` (PhishVN, tầng `gold` và `silver`). Ngưỡng của từng model chọn trên `val_cross` (gồm cả tầng `bronze`) sao cho FPR không quá 1%.

**Kết quả chéo miền** (`test_cross`: 4.311 URL, 486 phishing; khoảng tin cậy 95% theo bootstrap cho recall):

| Model | Ngưỡng | Precision | Recall (khoảng tin cậy) | F1 | FPR | PR-AUC |
|---|---|---|---|---|---|---|
| LR (đang dùng trên client) | 0,9282 | 0,585 | 0,099 (0,074 đến 0,125) | 0,169 | 0,0089 | 0,362 |
| GBDT | 0,8055 | 0,667 | 0,144 (0,114 đến 0,174) | 0,237 | 0,0092 | 0,552 |
| RF | 0,7482 | 0,714 | 0,185 (0,152 đến 0,223) | 0,294 | 0,0094 | 0,570 |

**Kết quả trong miền** (`test_in`: 23.175 URL, 9.694 phishing, cùng phân bố với tập huấn luyện), cùng ngưỡng như trên:

| Model | Ngưỡng | Precision | Recall (khoảng tin cậy) | F1 | FPR | PR-AUC |
|---|---|---|---|---|---|---|
| LR (đang dùng trên client) | 0,9282 | 0,994 | 0,604 (0,594 đến 0,614) | 0,752 | 0,0025 | 0,898 |
| GBDT | 0,8055 | 0,994 | 0,680 (0,671 đến 0,690) | 0,808 | 0,0028 | 0,910 |
| RF | 0,7482 | 0,989 | 0,692 (0,683 đến 0,701) | 0,814 | 0,0055 | 0,912 |

**Kết luận.** Không model nào đạt tiêu chí chéo miền: recall tại FPR 1% chỉ từ 0,10 (LR) đến 0,19 (RF), trong khi trong miền đạt khoảng 0,60 đến 0,70. Chênh lệch này cho thấy đặc trưng cú pháp học từ PhiUSIIL không chuyển tốt sang URL của PhishVN. Trường `selected_model` trong `reports/url_metrics.json` vì vậy là `null`; ứng dụng dùng LR vì nhỏ nhất (1,6 KB) và cùng ngưỡng với bản đã đo, đặt `meetsBar=false` trong `manifest.json`, và giao diện không được trình bày kết quả của model này như một bộ lọc đáng tin. Với LR tại ngưỡng đã chọn, trên `test_cross` có 48 URL phishing được bắt, 438 bị bỏ sót và 34 URL hợp lệ bị cảnh báo nhầm.

**Thử cải thiện.** Thêm đặc trưng n-gram ký tự (50.000 từ vựng, n-gram 3 đến 5, LR) cho recall tại FPR 1% trên validation là 0,225 và trên `test_cross` là 0,128. Quy tắc đặt trước là chỉ tiếp tục nếu validation đạt từ 0,40, nên hướng này không được chọn (`reports/url_char_ngram_experiment.txt`). Chưa thử: đưa tầng `bronze` vào huấn luyện (ablation B), và dùng URL trong bộ SMS làm tập kiểm tra phụ.

## 4. Giới hạn

- **Chỉ tiếng Việt.** Không dùng và không đánh giá cho ngôn ngữ khác. Tin có xen tiếng Anh hoặc tiếng lóng có thể cho kết quả kém hơn.
- **Lệch phân bố giữa dữ liệu huấn luyện và tin chat.** Dữ liệu thật hiện có toàn là tin SMS của nhà mạng, ngân hàng và đầu số quảng cáo, không có hội thoại giữa người với người. Tin `benign` của chat đời thường chủ yếu đến từ dữ liệu tổng hợp, do đó mức tin cậy của model trên chat thật chỉ được biết qua tập test gán tay. Validation cũng lấy từ SMS nên ngưỡng chọn trên đó có thể không phù hợp với chat. Lần 1 xác nhận rủi ro này: FPR 0,252 trên validation SMS nhưng 0,550 trên test chat (mục 2).
- **Precision phụ thuộc tỷ lệ tin rủi ro.** Tập test có 67% tin rủi ro để đo được cả ba nhãn; trong chat thật tỷ lệ này thấp hơn nhiều, nên precision thực tế sẽ thấp hơn số đo trên test. FPR (tỷ lệ tin bình thường bị cảnh báo nhầm) không phụ thuộc tỷ lệ này và cần được báo cáo kèm.
- **Nhãn nhiễu.** Nhãn `spam` và `benign` của bộ SMS do luật gán, không phải do người gán từng tin; ranh giới giữa quảng cáo và thông báo dịch vụ không rõ ràng. Khoảng một phần ba tin `scam` trong mẫu xem lại là chuỗi ký tự bị xáo trộn để qua mặt bộ lọc, ít gặp trong trò chuyện thông thường, nên tỷ lệ `scam` của bộ này không phản ánh tỷ lệ ngoài thực tế.
- **Model URL kém trên miền mới.** Xem mục 3. Bỏ sót phần lớn URL phishing của PhishVN ở FPR 1%. Chỉ dùng đặc trưng cú pháp nên không phát hiện được URL trông bình thường nhưng độc hại, và dễ nhầm với URL hợp lệ có cấu trúc lạ. Tên miền đăng ký được xác định theo cách đơn giản nên các nền tảng cho thuê tên miền con (như vercel.app) bị tính chung một tên miền khi chia tập.
- **Không phải kết luận an toàn.** `none` chỉ có nghĩa là model không thấy dấu hiệu. Kẻ tấn công có thể cố ý viết để né model, và model chưa được thử với tin nhắn đối kháng.
- **Không hiệu chỉnh xác suất.** `confidence` là xác suất thô của hồi quy logistic, không phải mức chắc chắn đã hiệu chỉnh.
- **Tin ngắn.** Tin rất ngắn (vài từ) có ít thông tin. Kết quả theo độ dài trên tập test (300 tin, dài 19 đến 247 ký tự, trung vị 89): từ 31 ký tự trở lên recall quanh 0,85 đến 0,90 (31 đến 60 ký tự: 0,854 trên 59 tin; 61 đến 120: 0,872 trên 158 tin; trên 120: 0,896 trên 72 tin). Nhóm đến 30 ký tự chỉ có 11 tin (2 tin rủi ro) nên chưa kết luận được. Chi tiết ở `reports/message_error_analysis.md`.

## 5. Chạy trên thiết bị

Các số đo bằng trang `/bench` của frontend (`frontend/README.md`, mục 5.2). Mỗi dòng đo 5 lần khởi động và 50 lần tính. Từ 28/11/2026 trang đo cả hai model cùng lúc (model tin nhắn `msg-29bd2d-f60d69` và model URL `url-24b1a4-c1c13f`); báo cáo gốc nằm ở `reports/ai_bench_2026-11-28_may-thuong.json` và `reports/ai_bench_2026-11-28_gia-lap-cpu6x-fast4g.json`.

| Chỉ số | Model URL (25/11, máy thường) | Cả hai model, máy thường (28/11) | Cả hai model, giả lập máy yếu (28/11) |
|---|---|---|---|
| Kích thước | 1,6 KB | 2,14 MB (model tin nhắn) | như cột bên |
| Nạp lần đầu | 16,8 ms (7,7 ms ở engine) | 63,8 ms (30,5 ms ở engine) | 4.237 ms (3.028 ms ở engine) |
| Lần gọi đầu sau khi nạp (model tin nhắn) | 0,1 ms (model URL) | 1,2 ms | 8,0 ms |
| Model tin nhắn, p50 / p95 / p99 (tin 20 đến 4.000 ký tự) | không đo (a) | 0,3–1,9 / 0,6–2,8 / 0,8–3,0 ms | 6,0–14,7 / 13,0–18,0 / 14,1–20,6 ms |
| Model URL, p50 / p95 / p99 | 0,1 / 0,2–0,3 / 0,5 ms | 0,2 / 0,3–0,5 / 1,0–1,2 ms | 11,3–11,6 / 15,3–20,4 / 17,5–25,6 ms |
| Một lần gửi tin (0, 1 hoặc 5 URL), p50 / p95 | không đo (a) | 0,2 / 0,5–0,8 ms | 11,8–14,0 / 15,0–18,0 ms |
| Chênh lệch khi bật và tắt AI, p50 / p95 / tối đa | không đo (a) | 0,5–0,6 / 1,4–1,7 / 1,9 ms | 41,7–43,5 / 51,6–58,2 / 62,4 ms |
| Bộ nhớ heap luồng chính | 3,7 MB lên 4,4 MB | 14,7 MB lên 16,0 MB | 16,1 MB lên 15,7 MB |
| Tác vụ dài trên luồng chính (trên 50 ms) | 0 lần | 0 lần | 0 lần |
| Lần lỗi, quá hạn hoặc chưa nạp | 0 | 0 | 0 |

**Ghi chú (a).** Lần đo ngày 25/11/2026 chạy khi trang `/bench` mới đo model URL; phần đo model tin nhắn, ca gửi tin và công tắc bật/tắt AI được thêm vào từ 28/11/2026. Vì vậy ba dòng này không có số cho cột 25/11. Không đo lại, vì số của model đang dùng là số ở hai cột 28/11.

**Thiết bị đã đo:** Acer Nitro 5 AN515-57, 12 luồng CPU, RAM 16 GB, Chrome 158 trên Windows, Web Worker có sẵn, trang không ở chế độ cô lập nguồn gốc. Ngày 25/11/2026 chạy bản build (`npm run preview`); ngày 28/11/2026 chạy dev server (`npm run dev`). Cột "giả lập máy yếu" dùng DevTools của Chrome: CPU chậm 6 lần, mạng Fast 4G, tắt bộ nhớ đệm. Đây là giả lập trên máy mạnh, không phải điện thoại thật; chưa đo trên thiết bị yếu thật.

**Độ chính xác.** Khi trang không cô lập nguồn gốc, trình duyệt làm tròn đồng hồ đo đến 0,1 ms, nên các số dưới 1 ms chỉ nên đọc là "dưới 1 ms". Khi giả lập máy yếu, độ trễ gần như không phụ thuộc độ dài tin (tin 4.000 ký tự còn nhanh hơn tin ngắn), cho thấy phần lớn thời gian là chi phí trao đổi với Web Worker chứ không phải tính toán của model.

**Thời gian chờ.** Chốt 500 ms cho mỗi lần phân tích (`configs/labels.yaml`, mục `runtime.timeout_ms`; `DEFAULT_AI_TIMEOUT_MS` ở frontend), khoảng 8 lần mức tệ nhất khi giả lập máy yếu (62,4 ms). Không đặt sát số đo vì khi quá hạn frontend hủy engine và nạp lại model, việc này mất khoảng 4 giây trên máy yếu. Model được nạp ở nền ngay khi đăng nhập. Tin gửi hoặc nhận trong lúc model chưa nạp xong không phải chờ (chờ tối đa bằng thời gian chờ ở trên); kết quả AI của tin đó là "không khả dụng".

**Tải model qua mạng.** Thời gian nạp lần đầu khi giả lập Fast 4G (4,2 giây) chủ yếu là tải file JSON 2,14 MB. Khi triển khai cần bật nén (gzip hoặc brotli) cho thư mục `models/`; repo hiện chưa có cấu hình máy chủ web cho frontend nên chưa đo được kích thước sau nén.

**Công tắc tắt AI.** Khi tắt AI, cả ba ca gửi tin đều không có lần phân tích nào của model chạy ra kết quả (0 trên 50 lần mỗi ca). Luật dữ liệu nhạy cảm vẫn chạy khi AI tắt.

**Thư viện ONNX.** Bản build có file WebAssembly của onnxruntime-web nặng 14,8 MB (3,9 MB khi nén gzip). File này chỉ được nạp khi manifest có model ONNX; model LR dạng JSON đang dùng không cần đến nó, đó là một lý do giữ LR cho phía client.

Khi quá hạn, lỗi hoặc chưa nạp được model, ứng dụng hiện "AI không khả dụng" và vẫn cho gửi tin.

## 6. Tái lập

- Mã nguồn: `ml/`, Python từ 3.10 trở lên. File model `joblib` cần nạp bằng đúng phiên bản scikit-learn lúc huấn luyện (`requirements.txt` chỉ ghi cận dưới). Model ONNX xuất bằng skl2onnx 1.20; lý do không dùng `HistGradientBoosting` ghi trong `configs/url.yaml`.
- Hạt giống: 42 (`configs/*.yaml`).
- Phiên bản model URL đang dùng: `url-36912f-c1c13f` (vòng 3, 01/12/2026: LR + đặc trưng Việt Nam + TF-IDF n-gram ký tự, mục 7.9; bản trước `url-24b1a4-c1c13f`).
- Model tin nhắn đang dùng (lần 2): `msg-29bd2d-f60d69` (`reports/message_metrics_run2.json`), cấu hình như `configs/message.yaml` hiện tại, train pool gồm `messages_vi_sms.csv`, `messages_ai_synthetic_v0.csv` và 7 tệp `messages_ai_synthetic_v1_*.csv`.
- Model tin nhắn lần 1: `msg-29bd2d-50f635` (`reports/message_metrics_run1.json`). Để tái lập: `split.val_synthetic_fraction: 0`, `threshold.target_precision: 0.90`, train pool gồm `messages_vi_sms.csv` và `messages_ai_synthetic_v0.csv`.
- Đối chiếu Python và TypeScript: LR URL lệch tối đa 9,3e-8 về xác suất và trùng quyết định 100% trên 512 ca (`reports/parity_python.json`); phía TypeScript có test đối chiếu bằng fixtures trong `frontend/tests/ai`.
- Dữ liệu đầu vào và checksum: `data/SOURCES.md`, mục 2. SHA-256 của tập test gán tay (khóa ngày 27/11/2026): `8fe3ae9327b53ec340e3a9d17737ed73ec3d6b9ade180dee7418f4eb3bb63a75`.

## 7. Vòng 3 (nâng cấp): tiêu chí đặt trước

Mục này được ghi ngày 01/12/2026, **trước khi chạy bất kỳ thí nghiệm nào của vòng 3**. Commit chứa mục này là mốc thời gian. Mọi thay đổi về sau phải là commit mới kèm lý do, không sửa đè.

### 7.1 Phạm vi và quy tắc

- Nâng từng nấc; các nấc chỉ so với nhau trên **validation**. Không dùng tập test nào để chọn model hay ngưỡng: `messages_handlabeled.csv` (khóa SHA-256, đã xem hai lần), `test_in` và `test_cross` của URL (đã bị xem nhiều lần).
- **Tập test v2 chưa tồn tại** lúc ghi mục này. Người gán nhãn test v2 không được xem kết quả, phân tích lỗi hay dữ liệu huấn luyện mới của vòng này. Khi test v2 được khóa bằng SHA-256, đo **mỗi model đúng một lần**: model được chọn và model đang dùng (`msg-29bd2d-f60d69`, làm mốc). Không chọn lại sau khi xem kết quả.
- Dữ liệu tổng hợp mới sinh ở phiên làm việc riêng, không chứa nội dung của bất kỳ tập test nào. Kịch bản lấy từ `data/SYNTHETIC_SPEC.md` mục 3, không lấy từ phân tích lỗi trên tập test.
- Hạt giống 42; mọi cấu hình giữ như `configs/*.yaml` trừ phần đang thử.
- Ghi lại **mọi** cấu hình đã thử, kể cả cấu hình thất bại, vào `reports/nac_cao_*.json`, để không chọn có chọn lọc.

### 7.2 Hạn chế của validation (nêu trước)

Validation gồm `val_real` (SMS thật) và `val_synthetic` (các nhóm tổng hợp được giữ lại). **Không có tin chat thật nào trong validation**, nên miền chat không được đo trực tiếp. `val_synthetic` chỉ đo gián tiếp khả năng khái quát sang kịch bản chưa thấy của cùng một bộ sinh, và lạc quan hơn chat thật. Vì vậy mọi tiêu chí dưới đây đòi hỏi thêm `val_real` không thoái lui. Nếu người thực hiện viết thêm một tập tin chat thật dùng làm validation (`messages_chatdev.csv`, khác test v2), tập đó phải được khóa SHA-256 trước khi chạy và thay `val_synthetic` làm chỉ số chính với cùng ngưỡng.

### 7.3 Bước D: thêm dữ liệu tổng hợp

- So Nấc 1 (cấu hình hiện tại) huấn luyện trên pool cũ ("cũ") với pool cũ cộng dữ liệu mới ("mới"). Nhóm mới được chia vào train hoặc validation theo băm cố định (20% số nhóm vào validation, như hiện tại). **Các nhóm mới vào validation bị loại khỏi huấn luyện của cả hai model**, nên hai model được đánh giá trên cùng một validation.
- Chỉ số chính: recall nhóm `scam` trên `val_synthetic` tại ngưỡng chọn trên validation (precision của nhóm rủi ro không dưới 0,95, như hiện tại).
- **Giữ dữ liệu mới** nếu đồng thời: (a) recall `scam` trên `val_synthetic` tăng từ +0,03 tuyệt đối trở lên so với "cũ"; (b) trong bootstrap ghép cặp theo nhóm (500 lần), chênh lệch dương ở ít nhất 90% số lần; (c) `val_real` không thoái lui: PR-AUC real giảm không quá 0,005 và recall `scam` real giảm không quá 0,02; (d) tỉ lệ tin `benign` bị cảnh báo nhầm trên `val_synthetic` không tăng quá 0,02.
- Không đạt: giữ pool cũ.
- **Đợt 2 (có điều kiện):** chỉ sinh thêm dữ liệu đợt 2 nếu đợt 1 được giữ. Khi đó so "cũ", "cũ cộng đợt 1" và "cũ cộng đợt 1 và 2" (đường cong học). Giữ đợt 2 nếu so với "cũ cộng đợt 1" thỏa (a) với ngưỡng +0,02 (thay vì +0,03) và thỏa (b), (c), (d). Không đạt thì dừng ở đợt 1 và không sinh thêm.
- **Cam kết báo cáo kết quả âm tính:** nếu dữ liệu mới không giúp (không đạt (a)-(d)), báo cáo nêu rõ kết quả đó, không giấu, kèm các giải thích có thể và cách kiểm tra từng giải thích: (1) validation tổng hợp đã bão hòa (kiểm tra bằng hạng mục `val_synthetic` của model cũ đã cao sẵn); (2) mô hình túi n-gram không còn dung lượng để học thêm (kiểm tra bằng đường cong học phẳng); (3) dữ liệu mới thiếu đa dạng (kiểm tra bằng số nhóm và độ trùng cụm mở đầu); (4) lệch miền giữa chat tổng hợp và chat thật, không đo được trên validation (hạn chế ở 7.2). Khi đó giữ pool cũ, ghi rõ lý do vào đoạn hạn chế của báo cáo và không sinh đợt 2.

**Sửa đổi ngày 01/12/2026, trước khi có dữ liệu mới (thay cho (a), (b), (d) ở trên; (c) giữ nguyên).** Lý do: chạy thử khung đo (`scripts/message_vong3_eval.py`, chế độ kiểm tra bằng dữ liệu cũ) cho thấy phần tổng hợp của validation hiện có đã bão hòa: recall `scam` 0,981 trên 53 tin, nên (a) không thể đạt trên phần này (trần +0,019) và mọi cải thiện bị pha loãng. Đồng thời, chỉ bỏ 8 nhóm khỏi train đã làm tỉ lệ cảnh báo nhầm dao động 0,022, tức ngưỡng của (d) nằm trong mức dao động ngẫu nhiên. Chưa có kết quả nào trên dữ liệu mới khi sửa.

- (a') Recall `scam` đo **chỉ trên các nhóm mới rơi vào validation** (nhóm tổng hợp mới, không nhánh nào được huấn luyện trên chúng) tăng từ +0,03 trở lên. Đây là phép đo khả năng khái quát sang kịch bản chưa thấy, đúng thứ dữ liệu mới cần cải thiện.
- (b') Bootstrap ghép cặp theo nhóm (500 lần) trên cùng các nhóm mới đó: chênh lệch dương ở ít nhất 90% số lần.
- (d') Tỉ lệ `benign` bị cảnh báo nhầm trên toàn bộ phần tổng hợp: **chỉ loại** khi bootstrap ghép cặp theo nhóm cho thấy mức tăng vượt 0,02 ở ít nhất 90% số lần (có bằng chứng rõ), thay vì so một con số.
- Đợt 2 dùng cùng cách đo, ngưỡng +0,02 cho (a').
- Hạn chế không đổi: nhóm mới cùng một bộ sinh dữ liệu với dữ liệu huấn luyện mới nên vẫn lạc quan hơn chat thật (mục 7.2).

**Kiểm tra và làm sạch dữ liệu đợt 1 (01/12/2026, trước khi chạy bất kỳ thí nghiệm nào trên dữ liệu này).** Dữ liệu đợt 1 gồm 1.368 tin (scam 540, benign 540, spam 288), 76 nhóm, mỗi nhóm 18 tin. Đã kiểm: đủ mã nhóm theo kế hoạch, đúng nhãn, không trùng nội bộ, không trùng pool cũ, không nhãn mâu thuẫn, tỉ lệ không dấu 26-31%, tin dài nhất 34 từ (ngắn hơn mục tiêu 60). Đọc mẫu 2 tin mỗi nhóm cho 15 nhóm benign khó, 8 nhóm scam dễ nhầm và 6 nhóm spam: không thấy sai nhãn. Kiểm tra lối tắt (từ lệch nhãn) phát hiện ba artifact do bộ sinh:
1. Mọi link chứa "demo" (97/97) thuộc tin không lừa đảo (spam 45, benign 52, scam 0).
2. Hai số tài khoản giả dùng lặp lại nhiều lần (87% tin chứa chúng là scam).
3. `bit.ly`: scam 44, spam 0, benign 1.

Xử lý bằng `scripts/clean_synthetic_v2.py` (xác định, không dùng nhãn, không đọc tập test; bản gốc ở `data/raw/v2_goc/`, báo cáo `reports/clean_synthetic_v2.json`): bỏ `-demo` khỏi tên miền (đổi đuôi luân phiên .vn, .com.vn, .com, .net, .org; giữ nguyên edu.vn), thay số tài khoản lặp bằng số giả ngẫu nhiên cùng khuôn. Đã sửa 170 tin; nhãn và nhóm không đổi. **Không xử lý `bit.ly`** (tín hiệu có thật ngoài đời) nhưng ghi là hạn chế: nhóm scam mới có nhiều `bit.ly` hơn hẳn spam và benign, nên cải thiện trên chat tổng hợp có thể một phần do cue này. Tin quảng cáo cũng còn một cue tự nhiên khác là thẻ `[QC]`.

**Kết quả Bước D (01/12/2026, `reports/nac_cao_message_buoc_d.json`; tiêu chí bản sửa).** Validation chung 823 tin: SMS thật 386, chat tổng hợp 437, trong đó **14 nhóm mới** (252 tin, 108 scam) mà cả hai nhánh chưa từng thấy. Nhánh "cũ": train 2.938 tin; nhánh "mới": cũ cộng 1.116 tin mới ở phía train (4.054 tin).

| | Nhóm mới: recall `scam` (108 tin) | Nhóm mới: cảnh báo nhầm `benign` | SMS thật: PR-AUC | SMS thật: recall `scam` |
|---|---|---|---|---|
| Cũ | 0,722 | 0,083 | 0,9932 | 0,953 |
| Mới (cộng đợt 1) | **0,889** | 0,093 | 0,9928 | 0,953 |

Đối chiếu tiêu chí: (a') tăng +0,167 (cần ≥ +0,03): đạt; (b') bootstrap theo nhóm dương 100% số lần, khoảng tin cậy 95% của chênh lệch là [+0,11, +0,23]: đạt; (c) PR-AUC real giảm 0,0004 (cho phép 0,005), recall `scam` real không đổi: đạt; (d') cảnh báo nhầm trên toàn bộ chat tổng hợp không đổi (0,090), xác suất vượt +0,02 theo bootstrap là 0,16 (< 0,90): đạt. **Kết luận: giữ dữ liệu đợt 1.**

Phân tích sau khi xem kết quả (không phải tiêu chí, ghi rõ để báo cáo trung thực), `scripts/buoc_d_diagnostic.py` và `reports/nac_cao_message_buoc_d_chan_doan*.json`:
- **Không phải do `bit.ly`:** bỏ mọi link rút gọn khỏi toàn bộ dữ liệu (train và validation, cả hai nhánh) rồi huấn luyện lại, recall `scam` trên nhóm mới vẫn tăng 0,722 lên 0,870 (+0,148). Cả 6 nhóm scam mới trong validation đều tăng hoặc giữ nguyên.
- **Đường cong học:** cũ 0,722; cộng một nửa dữ liệu đợt 1 (576 tin): 0,843 (+0,121); cộng toàn bộ (1.116 tin): 0,889 (+0,046 so với nửa). Lợi ích còn nhưng giảm dần: nửa sau chỉ mang lại khoảng 38% mức tăng của nửa đầu. Với tiêu chí đợt 2 (+0,02 so với cộng đợt 1), một đợt thêm cùng cỡ ở mức biên.
- **Hạn chế không đổi (mục 7.2):** nhóm mới do cùng một bộ sinh với dữ liệu huấn luyện mới (cả hai là tin chat tổng hợp cùng phong cách), nên mô hình "mới" chắc chắn quen phong cách này hơn mô hình "cũ"; mức tăng này **không chứng minh** cải thiện trên chat thật. SMS thật không đổi (không thoái lui). Số đo trên chat thật chỉ có ở test v2.
- Chỉ có 6 nhóm scam mới trong validation (108 tin): khoảng tin cậy rộng.

### 7.4 Tin nhắn Nấc 2 (multilingual-e5-small)

- Bộ mã hóa multilingual-e5-small (ONNX) cộng lớp phân loại hồi quy logistic huấn luyện trên embedding. Dùng đúng dữ liệu huấn luyện của phương án tốt nhất ở 7.3 để so sánh công bằng.
- **Giữ** nếu thỏa **tất cả**:
  1. Chất lượng: recall `scam` trên `val_synthetic` tăng từ +0,03 trở lên so với Nấc 1 tốt nhất sau 7.3, đồng thời thỏa (b), (c), (d) của 7.3.
  2. Kích thước: tổng các tệp tải về không quá 50 MB, mục tiêu khoảng 25 MB (int8, cắt từ vựng chỉ giữ token tiếng Việt). Ước tính trước khi đo: 12 tầng khoảng 21 MB cộng bảng từ vựng khoảng 8 MB. Chọn theo thứ tự: chất lượng trước, rồi mới nhỏ hơn; chỉ bỏ bớt tầng (cấu hình phụ, khoảng 18 MB với 6 tầng) nếu vẫn thỏa điều 1.
  3. Tốc độ: p95 không quá 500 ms mỗi lần phân tích khi giả lập CPU chậm 6 lần và mạng Fast 4G trên `/bench`; model chạy trong Web Worker và không có tác vụ dài (trên 50 ms) trên luồng chính.
  4. Khớp Python và TypeScript: bộ tách token bằng TypeScript trùng 100% với Python trên ít nhất 2.000 chuỗi mẫu (có chuỗi không dấu, teencode, emoji); xác suất lệch không quá 1e-3; quyết định trùng 100%.
  5. Nạp lần đầu (Fast 4G) không quá 45 giây, nạp ở nền và không chặn việc gửi tin (tin đến trước khi nạp xong hiện "chưa kiểm tra được"). Các lần sau dùng bộ nhớ đệm.
- Không đạt một điều nào, hoặc chênh lệch chất lượng dưới +0,03: giữ Nấc 1 (đơn giản hơn).

**Chuẩn bị và thăm dò (01/12/2026, ghi trước khi chạy).** Bộ mã hóa được chuẩn bị bằng `scripts/e5_prepare.py`: cắt từ vựng theo tiếng Việt (giữ token có chữ tiếng Việt có dấu, ký hiệu và emoji; phần ASCII chỉ giữ token dùng cho âm tiết tiếng Việt không dấu, token xuất hiện trong một nửa văn bản train, 20.000 token ASCII phổ biến nhất và token một ký tự), rồi nén int8. Từ vựng còn 33.759 token; dung lượng 35,05 MB (model) cộng 1,45 MB (bộ tách token), dưới trần 50 MB; cosine embedding với bản gốc trung bình 0,984. Hệ số C của lớp phân loại chọn bằng kiểm chứng chéo 5 phần theo nhóm **chỉ trên tập train**. Trước Bước D, chạy **một lần thăm dò** e5 so với TF-IDF trên dữ liệu cũ (`--tag thamdo_e5_du_lieu_cu`) chỉ để biết có đáng làm tiếp phần chạy trong trình duyệt hay không; lần này **không** phải phép so quyết định của mục này (phép so quyết định dùng dữ liệu của phương án tốt nhất ở 7.3 và các nhóm mới của validation).

**Kết quả thăm dò (01/12/2026, dữ liệu cũ, chỉ validation; `reports/nac_cao_message_thamdo_e5_du_lieu_cu.json`).** Mỗi nhánh tự chọn ngưỡng trên validation (precision nhóm rủi ro ≥ 0,95). C của e5 chọn bằng kiểm chứng chéo trên train: 10.

| | Chat tổng hợp: recall `scam` (53 tin) | Chat tổng hợp: `benign` bị cảnh báo nhầm (91 tin) | Chat tổng hợp: PR-AUC | SMS thật: recall `scam` (106) | SMS thật: cảnh báo nhầm (115) | SMS thật: PR-AUC |
|---|---|---|---|---|---|---|
| TF-IDF + LR (đang dùng) | 0,981 | 0,121 | 0,967 | 0,953 | 0,061 | 0,993 |
| e5 + LR | 0,943 | **0,044** | **0,982** | 0,915 | 0,113 | 0,974 |

Đọc kết quả: e5 tốt hơn rõ trên tin chat (cảnh báo nhầm giảm từ 12% xuống 4%, PR-AUC tăng) nhưng kém hơn trên SMS thật (PR-AUC giảm 0,020, vượt mức cho phép 0,005 của (c)). Nếu đây là phép so quyết định thì e5 **không đạt** vì (c). Đây chỉ là thăm dò và không có nhóm mới trong validation nên (a') và (b') không đo được.

**Bổ sung nhánh ghép (01/12/2026, ghi SAU lần thăm dò ở trên và TRƯỚC phép so quyết định).** Ý tưởng này có sau khi xem kết quả thăm dò (e5 mạnh trên chat, TF-IDF mạnh trên SMS thật); báo cáo phải nêu rõ điều đó.
- Nhánh ghép: trung bình xác suất ba lớp của TF-IDF + LR và e5 + LR (hai model huấn luyện độc lập trên cùng dữ liệu, trọng số 1:1, không chỉnh trọng số theo validation). Ngưỡng chọn trên validation như các nhánh khác.
- Phép so quyết định (sau Bước D, cùng dữ liệu huấn luyện của phương án tốt nhất ở 7.3): so **e5** và **ghép** với Nấc 1 tốt nhất theo cùng (a'), (b'), (c), (d') và điều kiện 2 đến 5 ở trên (với nhánh ghép, dung lượng và độ trễ tính cho cả hai model).
- Chọn: nếu cả hai đạt thì chọn nhánh có chênh lệch (a') lớn hơn; chênh lệch giữa hai nhánh dưới 0,01 thì chọn e5 đơn (đơn giản hơn). Không nhánh nào đạt thì giữ Nấc 1.
- Không chạy nhánh ghép trên dữ liệu cũ trước phép so quyết định.

**Kiểm tra trong trình duyệt (01/12/2026, model 12 tầng, tối đa 128 token, int8; chưa xét chất lượng).** Script: `ml/scripts/e5_export_fixtures.py`, `frontend/e2e/e5-parity.mjs`, `frontend/e2e/e5-bench.mjs`.
- Tách token (`@huggingface/tokenizers` 0.2.0 so với Python `tokenizers`, 3.342 chuỗi): ban đầu lệch 1%, do văn bản ở dạng dấu tách rời (NFD) được hai bộ chuẩn hóa xử lý khác nhau. Chuẩn hóa NFKC trước khi tách token ở cả hai phía: **trùng 100%**.
- Xác suất: **chưa đạt điều kiện 4.** Nén int8 có dấu (`QInt8`) cho embedding lệch tới 0,046 giữa onnxruntime Python và onnxruntime-web (phép nhân int8 trên CPU x86 có thể tràn số). Nén `QUInt8` giảm lệch embedding còn 0,014 (cosine thấp nhất 0,996) và sát bản gốc fp32 hơn (cosine trung bình 0,989 so với 0,984), nhưng xác suất vẫn lệch tới 0,13 và 1/200 quyết định khác. Nguyên nhân còn lại: nén int8 động tính thang lượng tử của từng phép tính lúc chạy, nên chênh lệch số thực rất nhỏ giữa hai bản cài đặt làm nhiều giá trị lệch một bậc. Hướng xử lý: tính embedding cho huấn luyện và đánh giá bằng chính onnxruntime-web (chạy trong Node), để kết quả đánh giá trùng với lúc chạy trong trình duyệt.
- Dung lượng tải 36,5 MB; nạp lần đầu ở mạng 9 Mbps, RTT 60 ms: **34 giây** (điều kiện 5: đạt).
- Tốc độ: máy thường (Worker) p50 61 ms, p95 150 ms. Giả lập CPU chậm 6 lần **không áp được lên Web Worker** qua CDP (đo được tỉ lệ 1,0 lần, Chrome không nhận lệnh cho Worker), nên số đo cho máy chậm lấy từ lần chạy đối chứng trên luồng chính: p50 548 ms, **p95 1.165 ms** (điều kiện 3: **không đạt**).

**Tăng tốc và chốt cấu hình e5 THEO TỐC ĐỘ, trước khi xem chất lượng (01/12/2026).** Biến thể tạo bằng `scripts/e5_variants.py` (gộp đồ thị: EmbedLayerNormalization, Attention, BiasGelu, SkipLayerNormalization; giữ N tầng đầu là cấu hình phụ đã cho phép ở điều 2). Đo bằng `frontend/e2e/e5-bench.mjs`, 100 câu; máy chậm = chạy trên luồng chính với CPU chậm 6 lần (vì giả lập không áp lên Worker).

| Biến thể (int8 QUInt8) | Tải về | p95 máy thường | p95 máy chậm |
|---|---|---|---|
| 12 tầng, chưa gộp, tối đa 128 token | 36,5 MB | 150 ms | 1.165 ms |
| 12 tầng, đã gộp, 128 token | 36,2 MB | 121 ms | 919 ms |
| 12 tầng, đã gộp, 64 token | 36,2 MB | 66 ms | 479 ms |
| 6 tầng, đã gộp, 128 token | 25,4 MB | 59 ms | 455 ms |
| 6 tầng, đã gộp, 64 token | 25,4 MB | 33 ms | 259 ms |

Quy tắc chốt (đặt trước khi xem chất lượng của bất kỳ biến thể nào): chọn biến thể có p95 máy chậm dưới 400 ms (biên 20% so với 500 ms, vì máy thật khác nhau); nếu có nhiều biến thể thỏa thì chọn biến thể nhiều tầng hơn, rồi nhiều token hơn. Kết quả: **e5 cho phép so quyết định = 6 tầng, đã gộp, tối đa 64 token** (nhánh ghép dùng đúng e5 này). Các biến thể khác không được đánh giá chất lượng. Đánh đổi đã biết trước: bỏ 6 tầng cuối và cắt tin dài ở 64 token có thể làm giảm chất lượng; phép so quyết định sẽ cho biết.

**Khớp Python và trình duyệt (điều kiện 4), 01/12/2026.** Embedding dùng để huấn luyện và đánh giá e5 được tính bằng **onnxruntime-web và @huggingface/tokenizers chạy trong Node** (`frontend/e2e/e5-core.mjs`, `e5-embed.mjs`), cùng mã và cùng tệp WebAssembly với trình duyệt; khung đo Python gọi qua tiến trình con, có bộ nhớ đệm. Đối chiếu Chrome và Node trên 200 câu với cấu hình đã chốt (6 tầng, gộp, 64 token): **200/200 câu trùng từng bit** (`BENCH_PARITY=1 node e2e/e5-bench.mjs`). Bộ tách token trùng Python 100% (sau NFKC). Phần còn lại của điều kiện 4 (lớp phân loại tính bằng TypeScript so với Python, lệch không quá 1e-3) kiểm khi xuất model nếu e5 được chọn. Lưu ý: lần thăm dò ở trên dùng onnxruntime Python, 12 tầng, 128 token; phép so quyết định dùng bộ mã hóa này.

**Điều kiện 2, 3, 5 với cấu hình đã chốt (6 tầng, gộp, 64 token), 01/12/2026.** Dung lượng tải 25,4 MB (điều kiện 2: đạt). Nạp lần đầu ở mạng 9 Mbps, RTT 60 ms: 23,6 giây (điều kiện 5: đạt). Độ trễ: máy thường p95 50 ms; máy chậm (luồng chính, CPU chậm 6 lần) p50 265 ms, p95 305 ms; khi Worker tự tải model như trong ứng dụng, CPU chậm 6 lần, luồng chính không có tác vụ dài nào (điều kiện 3: đạt). Ở lần đo mạng chậm, trang đo tải model ở luồng chính để giả lập mạng chắc chắn áp dụng, nên có 1 tác vụ dài 149 ms do cách đo. Còn lại: điều kiện 1 (chất lượng, phép so quyết định sau Bước D) và phần lớp phân loại của điều kiện 4 (khi xuất model).

**Kết quả phép so quyết định Nấc 2 (01/12/2026, `reports/nac_cao_message_nac2_quyet_dinh.json`; cấu hình e5 đã chốt theo tốc độ: 6 tầng, gộp đồ thị, 64 token; cùng dữ liệu "cũ cộng đợt 1" và cùng validation với Bước D).** Mỗi nhánh tự chọn ngưỡng trên validation (precision nhóm rủi ro ≥ 0,95). C của e5 chọn bằng kiểm chứng chéo trên train: 30.

| | Nhóm mới: recall `scam` | Nhóm mới: PR-AUC | Chat tổng hợp: `benign` bị cảnh báo nhầm | SMS thật: PR-AUC | SMS thật: recall `scam` |
|---|---|---|---|---|---|
| Nấc 1 (TF-IDF + LR, cộng đợt 1) | 0,889 | 0,967 | 0,090 | 0,9928 | 0,953 |
| e5 | 0,796 | 0,956 | 0,050 | 0,9712 | 0,858 |
| Ghép e5 + TF-IDF | 0,907 | 0,982 | 0,065 | 0,9892 | 0,962 |

Đối chiếu tiêu chí (so với Nấc 1):
- **e5 đơn: không đạt.** (a') giảm 0,093 (cần tăng ≥ 0,03); (b') bootstrap dương chỉ 8% số lần; (c) PR-AUC real giảm 0,0216 (cho phép 0,005) và recall `scam` real giảm 0,094 (cho phép 0,02). Chỉ (d') đạt (cảnh báo nhầm giảm).
- **Nhánh ghép: không đạt.** (a') tăng 0,019, dưới ngưỡng +0,03; (b') bootstrap dương 67% số lần (cần 90%), khoảng tin cậy 95% của chênh lệch là [-0,042, +0,079]. Đạt (c) (PR-AUC real giảm 0,0036, recall `scam` real tăng 0,009) và (d') (cảnh báo nhầm giảm 0,025, xác suất vượt +0,02 là 0,06).

**Kết luận theo tiêu chí đặt trước: giữ Nấc 1, với dữ liệu huấn luyện "cũ cộng đợt 1".** Không chuyển sang e5 hay nhánh ghép; điều kiện 2 đến 5 của 7.4 không cần xét tiếp cho kết luận này (đã kiểm tra sẵn, đều đạt).

Nhận xét kèm theo (không đổi kết luận, không được dùng để chọn lại): nhánh ghép cải thiện ở chỉ số tổng hợp (PR-AUC chat tổng hợp 0,987 so với 0,974; cảnh báo nhầm 0,065 so với 0,090), tức là chủ yếu giảm cảnh báo nhầm thay vì bắt thêm `scam` ở ngưỡng đã chọn, nhưng chênh lệch ở chỉ số chính nằm trong mức dao động (khoảng tin cậy chứa 0). Đây là hướng đáng thử lại bằng dữ liệu chat thật (test v2) trong công việc sau, và phải ghi tiêu chí mới trước khi thử. Hai model sẽ chạy trong trình duyệt, nên nhánh ghép tốn thêm khoảng 25 MB và độ trễ cộng dồn.

### 7.5 URL Nấc 2

- Thay đổi được thử: tăng trọng số PhishVN, đặc trưng riêng cho Việt Nam (tên ngân hàng và ví điện tử trong tên miền, tên miền nhái, đuôi tên miền hay bị lạm dụng), n-gram ký tự ghép với đặc trưng cú pháp, RF hoặc GBDT xuất ONNX. Tối đa 6 cấu hình.
- **Mục tiêu:** recall không dưới 0,40 tại FPR 1% trên `val_cross`. Ràng buộc: recall `val_in` giảm không quá 0,03; kích thước tệp mục tiêu dưới 1 MB và không quá 5 MB; ưu tiên cây quyết định xuất ra JSON chạy bằng TypeScript để khỏi cần thư viện WebAssembly (14,8 MB, 3,9 MB khi nén); nếu dùng ONNX mà Nấc 2 tin nhắn không được chọn thì báo thêm chi phí này. Khớp Python và TypeScript: xác suất lệch không quá 1e-4.
- Không đạt: giữ model hiện tại (`meetsBar=false`) và ghi lại kết quả các cấu hình đã thử. `test_cross` chỉ báo cáo một lần ở cuối, kèm ghi chú đã bị xem nhiều lần trước đó.

### 7.7 Kết quả URL Nấc 2 (01/12/2026, chỉ trên validation)

Chạy `scripts/url_nac2_experiment.py` (cấu hình đã commit trước khi chạy, `4c1c830`); kết quả đầy đủ ở `reports/nac_cao_url.json`. Không đọc tập test nào, không xuất model, không đổi model đang dùng. Đã dùng 5 trong tối đa 6 cấu hình; U6 không chạy vì U4 chưa đạt 0,30 (điều kiện đặt trước).

| Cấu hình | Recall `val_cross` tại FPR 1% | Recall `val_in` | Ghi chú |
|---|---|---|---|
| B0 (mốc): LR, 26 đặc trưng cũ | 0,128 | 0,690 | khớp với model đang dùng |
| U1: LR + đặc trưng Việt Nam, trọng số PhishVN ×1 | 0,164 | 0,700 | tác dụng riêng của đặc trưng mới |
| U2: như U1, ×5 | 0,180 | 0,697 | |
| U3: như U1, ×20 | 0,197 | 0,676 | trọng số tốt nhất trong U1 đến U3 |
| U4: GBDT 200 cây, độ sâu 4, ×20 | 0,253 | 0,721 | khoảng 300 KB JSON (ước tính) |
| U5: LR + đặc trưng mới + n-gram ký tự 20.000, ×20 | **0,288** | 0,707 | khoảng 1,2 MB JSON (ước tính) |

**Kết luận: không cấu hình nào đạt mục tiêu 0,40** (tốt nhất U5 đạt 0,288). Theo tiêu chí đặt trước, giữ model đang dùng và `meetsBar=false`. Không cấu hình nào vi phạm ràng buộc `val_in` (giảm không quá 0,03).

Nhận xét kèm theo, không đổi kết luận:
- Cải thiện là có thật so với mốc (recall `val_cross` gấp khoảng 2,2 lần), nhưng còn xa 0,40. Các nguồn cải thiện lần lượt: đặc trưng Việt Nam (+0,036), trọng số PhishVN (+0,033), cây quyết định (+0,056), n-gram ký tự (+0,035).
- **Validation chéo nguồn có hạn chế đáng nói:** `val_cross` có 2.891 URL phishing nhưng 2.867 URL trong đó thuộc tầng `bronze` (nhãn độ tin cậy thấp); chỉ **24 URL phishing** thuộc tầng gold hoặc silver. Số đo trên 24 mẫu đó (0,42 cho U4 và U5) không đủ để kết luận gì. Recall này vì vậy phản ánh chủ yếu tầng nhãn kém tin cậy, trong khi `test_cross` chỉ dùng gold và silver.
- Chọn ngưỡng trên chính tập đo hơi lạc quan: số chia đôi (chọn ngưỡng ở một nửa, đo ở nửa kia) lệch dưới 0,02 so với số chính.

### 7.8 Model tin nhắn chính thức của vòng 3 (01/12/2026)

Theo kết luận ở 7.3 và 7.4, model tin nhắn mới là **Nấc 1 (TF-IDF bỏ dấu + hồi quy logistic, cấu hình `configs/message.yaml` không đổi) huấn luyện trên dữ liệu cũ cộng 1.116 tin tổng hợp đợt 1** (đã làm sạch lối tắt, xem trên). Huấn luyện bằng `scripts/train_message_vong3.py` (không đọc tập test nào; không dùng `train-message`; ghi vào `models/artifacts_v3`, không đè model đang dùng); báo cáo `reports/message_v3_train.json`.

| Mục | Giá trị |
|---|---|
| Phiên bản | `msg-29bd2d-90790e` (cùng cấu hình `29bd2d`, dữ liệu khác; bản trước `msg-29bd2d-f60d69`) |
| Dữ liệu huấn luyện | 4.054 tin, 2.271 nhóm (bản trước 2.938 tin) |
| Ngưỡng | 0,6437, chọn trên validation chung 823 tin với precision mục tiêu 0,95 (precision 0,952, recall 0,931) |
| Từ vựng, kích thước | 39.872 token, file JSON 2,48 MB (bản trước 2,19 MB) |
| Khớp Python | model JSON so với sklearn, 837 văn bản: lệch xác suất tối đa 9,0e-9, nhãn trùng 100% |
| Khớp TypeScript | `tests/ai/real.parity.test.ts` 8/8 qua với model và fixtures mới (`npm run models:sync -- --from ../ml/models/artifacts_v3`) |
| Độ trễ trong Chrome | tương đương bản trước: p95 tệ nhất 4,1 ms (máy thường, Worker) và 22,9 ms (CPU chậm 6 lần, luồng chính); chi tiết ở `frontend/README.md` mục 5.2 |

Số đo trên validation chung (đã nằm trong phép so quyết định, chỉ để tham khảo): SMS thật precision 0,977, recall 0,930, recall `scam` 0,953, cảnh báo nhầm `benign` 0,052; chat tổng hợp recall `scam` 0,925, cảnh báo nhầm 0,090; nhóm chat mới recall `scam` 0,889.

**Chưa có số đo trên tập test nào cho model này.** Tập test gán tay cũ không được dùng lại (đã xem hai lần, quy tắc dừng); tập test v2 chưa có. Khi test v2 được khóa bằng SHA-256, đo **một lần** model này và model trước (`msg-29bd2d-f60d69`) làm mốc, theo `data/LABELING_GUIDE.md`. Cho đến lúc đó, mọi con số chất lượng của model mới là trên validation và dữ liệu chat tổng hợp (lạc quan hơn chat thật, mục 7.2); số trên test cũ của bản trước (precision 0,951, recall 0,870) **không áp dụng** cho model này.

### 7.9 Quyết định đưa model URL cải thiện vào ứng dụng dù chưa đạt 0,40 (01/12/2026, SAU khi biết kết quả ở 7.7)

**Đây là thay đổi quyết định sau khi đã xem kết quả.** Tiêu chí ở 7.5 nói: không đạt 0,40 thì giữ model hiện tại. Người thực hiện quyết định ngược lại: đưa cấu hình tốt nhất vào ứng dụng, vì nó cải thiện rõ trên validation (recall chéo nguồn 0,128 lên 0,288) dù chưa đạt mục tiêu. Con số 0,40 là quy ước, không có cơ sở lý thuyết đặc biệt (ghi từ thí nghiệm n-gram ký tự trước đó).

- **Cấu hình được chọn: U5** (LR trên 40 đặc trưng số đã chia theo độ lệch chuẩn (không trừ trung bình), gồm 26 đặc trưng cũ bỏ `has_www` và 14 đặc trưng Việt Nam mới, cộng TF-IDF n-gram ký tự 3 đến 5 với 20.000 đặc trưng; trọng số PhishVN ×20). Lý do chọn: tốt nhất trên validation (0,288; PR-AUC chéo nguồn 0,937). Đánh đổi chấp nhận: file lớn hơn (khoảng 1,2 MB so với 1,6 KB), phải port đặc trưng mới và bộ n-gram sang TypeScript và kiểm tra khớp; bản GBDT 200 cây (0,253) nhẹ hơn nhưng kém hơn.
- **Điều kiện để đưa vào (đặt trước khi port):** (1) TypeScript khớp bộ tham chiếu Python (cùng cấu trúc JSON, tính bằng số thực 64 bit, như cách làm với model tin nhắn): đặc trưng số trùng tuyệt đối, điểm lệch không quá 1e-6, quyết định trùng 100% trên toàn bộ URL của `val_in` và `val_cross` cùng các URL biên tự tạo; và bộ tham chiếu JSON so với sklearn lệch xác suất không quá 1e-5 (sklearn tính TF-IDF bằng số thực 32 bit nên không so thẳng với 1e-6); (2) độ trễ mỗi lần phân tích tăng không quá 5 ms ở p95 (máy thường) so với model URL cũ; (3) file nạp thêm không quá 2 MB.
- **Ngưỡng:** chọn trên `val_cross` sao cho FPR không quá 1% (như model cũ), không dùng tập test.
- **`meetsBar` vẫn là `false`** và giao diện vẫn không trình bày model URL như bộ lọc đáng tin: recall chéo nguồn 0,288 nghĩa là vẫn bỏ sót khoảng 71% URL phishing từ nguồn khác.
- **Hạn chế của số đo (nhắc lại):** validation chéo nguồn có 2.891 URL phishing nhưng chỉ 24 URL thuộc tầng nhãn tin cậy; số đo chủ yếu phản ánh nhãn độ tin cậy thấp. `test_cross` đã bị xem nhiều lần nên không dùng để chọn; có thể báo cáo một lần ở cuối kèm ghi chú đó.

**Kết quả đưa model URL vào ứng dụng (01/12/2026; `reports/url_v3_train.json`, `reports/url_v3_test_mot_lan.json`).** Model `url-36912f-c1c13f` (script `scripts/train_url_vong3.py`, chỉ đọc train, val_in, val_cross; ghi vào `models/artifacts_v3`):

| Điều kiện đặt trước | Kết quả |
|---|---|
| (1) Khớp Python JSON với sklearn | trên toàn bộ 27.627 URL của val_in và val_cross: lệch xác suất tối đa 4,1e-8, quyết định trùng 100% (đạt) |
| (1) Khớp TypeScript với bộ tham chiếu JSON | toàn bộ 27.627 URL: đặc trưng lệch tối đa 6e-15, điểm lệch tối đa 2e-13, quyết định trùng 27.627/27.627; cộng 341 URL mẫu và URL biên đã commit làm fixtures (đạt) |
| (2) Độ trễ tăng không quá 5 ms ở p95 so với model URL cũ (máy thường) | tương đương: URL ngắn p95 2,8 so với 2,7 ms, URL dài 2,8 so với 5,4 ms, gửi tin có 5 URL 3,1 so với 3,3 ms (đạt). Giả lập CPU chậm 6 lần (luồng chính): chậm hơn 2 đến 9 ms (cao nhất: tin có 5 URL, p95 16,4 so với 7,6 ms), vẫn xa mức 500 ms |
| (3) File nạp thêm không quá 2 MB | 0,96 MB (đạt); nạp trong engine thêm khoảng 100 ms khi giả lập CPU chậm |

Số đo trên validation: recall chéo nguồn 0,288 tại FPR 0,96% (ngưỡng chọn trên val_cross), recall cùng nguồn 0,707.

**Đo trên tập test đúng một lần, sau khi chốt** (ngưỡng 0,8836 chọn trên val_cross, không chỉnh; `test_cross` đã bị xem nhiều lần ở các vòng trước nên không phải ước lượng độc lập; kết quả không dùng để chọn hay chỉnh gì):

| | Model cũ (LR 26 đặc trưng) | Model mới |
|---|---|---|
| `test_cross` (4.311 URL, 486 phishing): recall | 0,099 (48 bắt, 438 sót) | **0,298** (145 bắt, 341 sót) |
| `test_cross`: cảnh báo nhầm URL hợp lệ | 34 trên 3.825 (0,89%) | 9 trên 3.825 (0,24%) |
| `test_cross`: precision | 0,585 | 0,942 |
| `test_in` (23.175 URL, 9.694 phishing): recall | 0,604 | 0,714 |
| `test_in`: precision | 0,994 | 0,980 |
| `test_in`: tỉ lệ cảnh báo nhầm | 0,25% | **1,06%** (tăng khoảng 4 lần) |

Số của model cũ lấy từ mục 3 của tài liệu này. **Đánh đổi cần nêu:** ngưỡng được chọn ở FPR 1% trên `val_cross` (khác nguồn), nên trong miền (`test_in`) model mới bắt nhiều hơn (0,604 lên 0,714) nhưng cảnh báo nhầm tăng từ 0,25% lên 1,06%; trên URL khác nguồn thì ngược lại, cảnh báo nhầm giảm (0,89% xuống 0,24%) và recall tăng gấp ba. Tiêu chí đạt của dự án cho model URL là recall không thấp hơn 0,90 tại FPR không quá 1% trên `test_cross` (mục 3): vẫn **xa** (0,298), còn mục tiêu trung gian 0,40 của vòng 3 cũng chưa đạt. Kết luận: cải thiện trên tập test **khớp với validation** (0,298 so với 0,288 chéo nguồn) và là khoảng ba lần so với bản cũ; vẫn **dưới mục tiêu 0,40**, nên `meetsBar` giữ `false`: model vẫn bỏ sót khoảng 70% URL phishing từ nguồn khác và giao diện không trình bày nó như bộ lọc đáng tin.

### 7.10 Đo trên test v2: model Nấc 1 và nhánh tham khảo e5 (01/12/2026, ĐẶT TRƯỚC khi có test v2)

Người thực hiện muốn biết trên test v2 giữa model đang dùng (`msg-29bd2d-90790e`, TF-IDF + LR Nấc 1) và e5 cái nào tốt hơn. Để đo mà không thành chọn theo test, đặt trước các điều kiện sau:

- **Ba nhánh, mỗi nhánh đo đúng một lần, vai trò đặt trước:** (1) `msg-29bd2d-90790e` là model chính; (2) `msg-29bd2d-f60d69` là mốc cũ, **chỉ để mô tả**, kết quả của nó không dùng để đổi model (nếu mốc cũ nhỉnh hơn thì ghi lại, không đổi lại); (3) e5 là nhánh tham khảo. (Người thực hiện đã cân nhắc bỏ mốc cũ rồi quyết định đo cả ba ngày 01/12/2026: mốc cũ là bằng chứng độc lập duy nhất cho câu "dữ liệu mới có giúp không".)
- **Cấu hình e5 cố định:** 6 tầng, gộp đồ thị, 64 token, int8, lớp phân loại LR huấn luyện trên **đúng dữ liệu train của model 90790e**, ngưỡng chọn trên validation với cùng mục tiêu precision 0,95. Không thử cấu hình khác sau khi thấy test v2.
- **Quy tắc quyết định:** ứng dụng chỉ đổi sang e5 nếu e5 vượt model chính trên test v2 một cách rõ (khoảng tin cậy bootstrap theo nhóm của hiệu recall scam không chứa 0 **và** precision không thấp hơn) **và** đạt điều kiện kích thước, nạp lần đầu và độ trễ ở mục 7.3. Nếu không thì giữ model chính. Số của e5 chỉ báo cáo thêm, không dùng để chọn lại cấu hình.
- **Đọc kết quả:** chỉ phép so e5 với model chính dùng để quyết định; phép so model chính với mốc cũ chỉ báo cáo mô tả. Chênh nhỏ hơn khoảng tin cậy thì ghi "chưa kết luận được", không ghi "tốt hơn".
- Người viết test v2 không được xem kết quả thí nghiệm, phân tích lỗi hay dữ liệu mới; tập test khóa bằng SHA-256 trước khi đo.
- Kết quả validation của e5 trước đó (kém hơn Nấc 1 ở 8/8 lần chạy, `reports/nhay_vong3.json`) vẫn đúng và không đổi; test v2 là phép kiểm tra độc lập trên dữ liệu do một thành viên khác của nhóm viết.

**Chuẩn bị đo (01/12/2026, chỉ validation, chưa có test v2).** Nhánh e5 bản cuối huấn luyện bằng `scripts/train_e5_final.py` (cùng dữ liệu train 4.054 tin với `90790e`): C = 30 (chọn bằng kiểm chứng chéo theo nhóm trên train; **nằm đúng biên trên của lưới 0,3 đến 30**, nên có thể còn tốt hơn ở C lớn hơn, nhưng cấu hình đã cố định, không mở rộng lưới sau khi thấy test), ngưỡng 0,7536 chọn trên validation với precision mục tiêu 0,95 (validation: precision 0,950, recall scam 0,846, cảnh báo nhầm tin thường 7,0%). Script đo `scripts/test_v2_once.py`: kiểm SHA-256 của tệp test trước khi đọc, từ chối chạy lần hai, bootstrap theo nhóm 2.000 lần, so cặp e5 với model chính và model chính với mốc cũ. Đã chạy thử mã trên validation (`--smoke`), không đụng test. Điều kiện kích thước, nạp lần đầu và độ trễ của e5 (mục 7.3, 7.4) đã đo ở các mục trước; ứng dụng hiện **chưa có đường nạp e5**, nếu e5 thắng thì cần thêm bước tích hợp.

**Khóa test v2 (01/12/2026, TRƯỚC khi đo).** Tệp `data/raw/messages_handlabeled_v2.csv` (không commit, nằm trong `.gitignore`): 450 tin (150 mỗi nhãn), **SHA-256 `1c15618b053a35877bfaab114afaf0289a23a7e938c7750fe5e0b19d980ce611`**. `test_v2_progress.py` báo đủ chỉ tiêu mục 3 của hướng dẫn gán nhãn. Kiểm tra rò rỉ: 0/450 tin trùng chính xác (sau chuẩn hóa chữ thường và khoảng trắng) với bất kỳ tệp train, validation, test cũ hay dữ liệu tổng hợp nào; 0 tin trùng nội bộ. Đơn vị bootstrap: cặp đối chứng (`pair_id`) tính chung một đơn vị, các tin còn lại mỗi tin một đơn vị. Chỉnh này làm trước khi đo, không phải sau.

### 7.11 Kết quả đo test v2, đúng một lần (01/12/2026; `reports/test_v2_mot_lan.json`)

Tệp khóa SHA-256 `1c15618b…ce611` (450 tin), đo bằng `scripts/test_v2_once.py` theo đúng điều kiện 7.10, không chỉnh gì sau khi xem. Bootstrap 2.000 lần, 420 đơn vị (cặp đối chứng gộp chung).

| Nhánh | precision | recall rủi ro | recall scam | recall spam | cảnh báo nhầm tin thường |
|---|---|---|---|---|---|
| **`90790e` (model chính, đang dùng)** | 0,971 (0,947 đến 0,991) | 0,680 (0,626 đến 0,732) | 0,700 (0,625 đến 0,772) | 0,660 | 4,0% (6/150) |
| `f60d69` (mốc cũ, chỉ mô tả) | 0,953 (0,924 đến 0,979) | 0,680 (0,625 đến 0,734) | 0,660 (0,585 đến 0,743) | 0,700 | 6,7% (10/150) |
| e5 (tham khảo) | 0,992 (0,976 đến 1,000) | 0,437 (0,378 đến 0,497) | 0,493 (0,409 đến 0,578) | 0,380 | 0,7% (1/150) |

Phép so cặp (khoảng tin cậy 95%):
- **e5 trừ model chính:** recall scam −0,207 (−0,301 đến −0,114), recall rủi ro −0,243 (−0,310 đến −0,179); precision +0,02 (−0,004 đến +0,049). e5 kém rõ về recall, chỉ nhỉnh về precision và cảnh báo nhầm. Theo quy tắc 7.10 **không đổi sang e5**. Kết luận này khớp với validation (e5 kém ở 8/8 lần chạy).
- **Model chính trừ mốc cũ (chỉ mô tả):** recall scam +0,040 (−0,008 đến +0,092), recall rủi ro 0,000 (−0,042 đến +0,039), precision +0,018 (−0,010 đến +0,048), cảnh báo nhầm −2,7 điểm phần trăm (−7,2 đến +1,4). **Không có phép nào tách khỏi 0.** Test v2 **không xác nhận** rằng dữ liệu mới giúp; hướng chung nghiêng về tốt hơn nhưng khoảng tin cậy chứa 0. Kết luận đúng: "chưa kết luận được", không phải "tốt hơn".

**So với tiêu chí gốc (precision ≥ 0,90 tại recall ≥ 0,80): model chính không đạt.** Ở ngưỡng đã chốt (0,6437), precision 0,971 nhưng recall rủi ro chỉ 0,680, bỏ sót 96/300 tin rủi ro (scam: bắt 105/150, bỏ sót 45). Mốc cũ cũng không đạt (cùng recall 0,680). Mức recall này thấp hơn số trên validation (0,931) và thấp hơn số của bản vòng 2 trên tập test cũ (0,870), nên **validation lạc quan như đã nghi** (validation có nhiều chat tổng hợp) và test v2 khó hơn (47% tin được gán "hard"). Không chọn lại ngưỡng trên test v2 để "kéo recall lên"; làm vậy là chọn theo test. Muốn đạt 0,80 cần ngưỡng thấp hơn chọn trên dữ liệu khác, hoặc dữ liệu huấn luyện sát với chat thật hơn.

Giới hạn: một người viết test, 450 tin; khoảng tin cậy còn rộng (recall scam ± khoảng 0,07 đến 0,08); mốc cũ và model chính không tách được ở cỡ này (cần chênh từ khoảng 0,05, xem `data/LABELING_GUIDE.md` mục 9).

### 7.12 Quyết định 09/12/2026: test v2 thành tập phát triển, test v3 để đo cuối (ĐẶT TRƯỚC khi cải tiến)

**Bối cảnh.** Model chính `90790e` đạt precision 0,971 nhưng recall rủi ro 0,680 trên test v2 (7.11), không đạt tiêu chí (precision ≥ 0,90 tại recall ≥ 0,80). Precision dư khoảng 0,07 so với tiêu chí, recall thiếu 0,12. Validation chung lệch miền so với tin trò chuyện (0,931 trên validation, 0,680 trên v2), nên chọn ngưỡng trên validation không phản ánh tin chat.

**Quyết định.**
- Từ 09/12/2026 test v2 (`messages_handlabeled_v2.csv`, SHA-256 `1c15618b…ce611`) **là tập phát triển**: được đọc để phân tích lỗi và chọn ngưỡng. Số 0,680 của `90790e` ở 7.11 vẫn là kết quả kiểm thử của model đó (đo một lần trước quyết định này, không đổi). Mọi số của model mới trên v2 chỉ là **số phát triển**, không viết trong báo cáo như kết quả kiểm thử.
- Test v3 (`messages_handlabeled_v3.csv`, SHA-256 `bdcdcbca…3b72`, 450 tin, người ngoài nhóm viết theo hướng dẫn của nhóm, nhận 09/12/2026, intake `reports/test_v3_intake.json`) **không được đọc để phát triển**: không phân tích lỗi, không chọn ngưỡng, không đưa vào dữ liệu huấn luyện, không đưa nội dung vào phiên sinh dữ liệu. Đo **đúng một lần, ở cuối, cho cả hai model đã chốt** (`90790e` và ứng viên) trên cùng tập, để so cặp công bằng.
- Tiêu chí đạt không đổi: precision ≥ 0,90 và recall rủi ro ≥ 0,80.

**Phạm vi cải tiến (đặt trước, chỉ những việc rẻ):** (a) tăng cường dữ liệu huấn luyện bằng luật, không dùng AI: viết tắt, lỗi gõ, teencode, bỏ dấu một phần, trên tin đã có; (b) phân tích lỗi của `90790e` trên v2 để biết loại tin nào bị bỏ sót; (c) chọn lại ngưỡng; (d) huấn luyện lại một ứng viên. Không sinh dữ liệu tổng hợp mới, không thêm model lớn.

**Cách chọn ngưỡng và ứng viên (đặt trước khi xem kết quả).** Với mỗi cấu hình huấn luyện, ngưỡng là điểm có recall rủi ro lớn nhất trên v2 mà precision trên v2 ≥ 0,93 (lấy biên 0,03 trên tiêu chí 0,90 vì v2 chỉ có 150 tin thường). Ứng viên là cấu hình có recall rủi ro cao nhất theo quy tắc đó; hòa thì chọn cấu hình đơn giản hơn. Không chọn theo benign FPR hay theo điều gì khác phát sinh sau.

**Mốc thời gian.** Chốt ứng viên hết 10/12/2026, dù tốt hơn hay không. Đo v3 ngày 11/12/2026. Nếu ứng viên không tốt hơn `90790e` trên v2 một cách đáng kể thì giữ `90790e`, nhưng vẫn đo cả hai trên v3.

**Giới hạn đã biết.** v2 do một thành viên của nhóm viết nên ngưỡng và cấu hình chọn theo v2 có thể thiên về kiểu viết của người đó; v3 là phép kiểm tra điều này. Hai tập test cũ `messages_handlabeled.csv` và v3 không được dùng để phát triển.

**Lưới cấu hình ứng viên (đặt trước khi chạy, 09/12/2026).** Sáu cấu hình: tăng cường bằng luật {không, có} × hệ số C {2, 4, 8}; mọi thứ khác giữ như `90790e` (cùng train 4.054 tin, cùng đặc trưng, class_weight balanced). Bản tăng cường thêm một bản biến đổi cho mỗi tin train (thay từ bằng dạng viết tắt phổ biến của tin nhắn Việt như ko, dc, mk, ib, ck, vs, bỏ dấu câu, thêm lỗi gõ nhỏ), chỉ trên tập train, không đụng validation. Mỗi cấu hình dùng quy tắc ngưỡng ở trên. Kết quả ghi đủ cả sáu dòng vào `reports/message_dev_v2_luoi.json`, kể cả cấu hình không được chọn. Quy tắc này chỉ dựa trên precision và recall, nên mình ghi sẵn: ở mức precision ≥ 0,93 thì tỉ lệ cảnh báo nhầm tin thường có thể cao (xem kết quả), vì v2 có 300 tin rủi ro trên 150 tin thường, và ngoài đời tin rủi ro hiếm hơn nhiều.

### 7.13 Ứng viên đã chốt và cách đo v3 (09/12/2026, TRƯỚC khi đo v3; kết quả lưới: `reports/message_dev_v2_luoi.json`)

Kết quả lưới trên v2 (số phát triển): mọi cấu hình đều đạt recall rủi ro 0,81 đến 0,83 ở precision ≥ 0,93, nhưng **cái làm recall tăng là hạ ngưỡng, không phải tăng cường dữ liệu**. Cùng model `90790e` (không tăng cường, C=4) chỉ cần đặt ngưỡng 0,4315 thay vì 0,6437 đã cho recall 0,830 (precision 0,933), còn bản tăng cường C=8 cho 0,833 (hơn 1 tin trên 300). Đổi lại **tỉ lệ cảnh báo nhầm tin thường trên v2 tăng từ 4% lên 12%** (18/150). Ở ngoài đời tin rủi ro hiếm hơn tỉ lệ 2:1 của v2 nhiều, nên precision thực tế thấp hơn số trên v2 trong mọi trường hợp (ví dụ ở tỉ lệ 5% tin rủi ro, precision ước tính khoảng 0,27 ở ngưỡng mới so với khoảng 0,47 ở ngưỡng cũ).

**Ứng viên (theo quy tắc 7.12): `msg-641c91-f66f3f`** (tăng cường bằng luật, C=8, ngưỡng 0,3988; `models/artifacts_v4/message/`, SHA-256 `message_model.json` = `28ab3689…307e`; model JSON 3,10 MB; khớp Python–JSON sai khác tối đa 2,2e-8). `90790e` giữ nguyên (SHA-256 `message_model.json` = `a1c38025…4b25`). Chưa đưa ứng viên vào ứng dụng.

**Ba nhánh đo trên v3, một lần (đặt trước):**
- A: `90790e` ở ngưỡng đang dùng 0,6437 (bản đang chạy trong ứng dụng).
- B: `90790e` ở ngưỡng 0,4315 (chỉ đổi ngưỡng theo quy tắc 7.12).
- C: ứng viên `641c91-f66f3f` ở ngưỡng 0,3988.
Mục đích của B là tách tác động của ngưỡng khỏi tác động của việc huấn luyện lại. Báo cáo cho cả ba: precision, recall rủi ro, recall scam, recall spam, tỉ lệ cảnh báo nhầm, kèm bootstrap theo đơn vị (cặp đối chứng là một đơn vị) và phép so cặp C−B, B−A, C−A. Không có ngưỡng nào được chọn lại sau khi xem v3. Nếu B hoặc C đạt tiêu chí gốc trên v3 thì báo đúng như vậy, kèm tỉ lệ cảnh báo nhầm đi cùng; chọn đưa nhánh nào vào ứng dụng là quyết định sản phẩm sau đó, không phải kết quả kiểm thử.

### 7.14 Kết quả đo v3 và quyết định (09/12/2026; `reports/test_v3_mot_lan.json`, đo một lần)

| Nhánh | Precision | Recall rủi ro | Recall scam | Recall spam | Tin thường bị cảnh báo |
|---|---|---|---|---|---|
| A: `90790e` @0,6437 | 0,940 | 0,787 | 0,793 | 0,780 | 10,0% (15/150) |
| B: `90790e` @0,4315 | 0,904 | 0,907 | 0,887 | 0,927 | 19,3% (29/150) |
| C: ứng viên @0,3988 | 0,909 | 0,900 | 0,893 | 0,907 | 18,0% (27/150) |

Bootstrap 95% (420 đơn vị): C−B recall rủi ro [−0,024; +0,010], precision [−0,006; +0,017], tức **ứng viên huấn luyện lại không hơn nhánh B có ý nghĩa thống kê**. B−A recall +0,085 đến +0,155, precision −0,061 đến −0,015, tin thường bị cảnh báo +4,7 đến +14,4 điểm. Cải thiện đến từ việc hạ ngưỡng, không phải từ huấn luyện lại.

**Quyết định:** giữ `90790e`, không đưa ứng viên vào ứng dụng. Giao diện dùng hai mức: cảnh báo mạnh ở 0,6437 (nhánh A, như cũ) và **nhắc nhẹ ở 0,4315** (ngưỡng nhánh B, chọn trên v2 theo quy tắc 7.12 trước khi đo v3). Vùng nhắc nhẹ (B trừ A): 36 tin xấu, 14 tin thường, độ đúng 0,72. Ngưỡng nhẹ lấy theo đăng ký trước nên có số đo độc lập trên v3; ngưỡng khác (ví dụ 0,50) sẽ không có.

**Giới hạn, phải nêu khi báo cáo:**
- v2 và v3 do hai người khác nhau viết. Cùng model và ngưỡng, recall trên v2 là 0,680 còn trên v3 là 0,787, tin thường bị cảnh báo 4% và 10%: kết quả phụ thuộc người viết, chỉ nên nêu như một khoảng.
- Hai tập có tỉ lệ 2:1 tin rủi ro; ngoài đời tin rủi ro hiếm hơn nhiều nên precision thật thấp hơn. Tin thường trong v3 khó hơn tin chat thường (46% mẫu khó), nên tỉ lệ cảnh báo nhầm thật có thể thấp hơn số đo; chưa đo trên tin chat thật.
- Hai model (tin nhắn, URL) và lớp ngữ cảnh chỉ được đo riêng từng cái, chưa đo hệ thống gộp.
- v2 đã là tập phát triển, v3 đã dùng một lần; cải tiến tiếp theo cần tập kiểm thử mới.
