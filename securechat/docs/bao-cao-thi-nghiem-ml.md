# Tổng hợp các thí nghiệm ML (kể cả phương án đã thử nhưng không dùng)

Ghi 01/12/2026. File này gom các số đo rải rác để làm báo cáo; số gốc nằm ở `ml/model_card.md` và `ml/reports/*.json` (cột "Nguồn"). Quy ước: **validation** = tập chọn ngưỡng, **test** = tập đo cuối. Phương án nào "không dùng" đều ghi rõ vì sao.

## 1. Model tin nhắn

### 1.1. Các vòng đã huấn luyện và đo trên tập test cũ (300 tin gán tay)

| Phương án | Kết quả | Quyết định | Nguồn |
|---|---|---|---|
| Nấc 0: luật từ khóa | precision 1,000, recall 0,120 | Không dùng làm model (recall quá thấp) | `model_card.md` mục 2 |
| Lần 1: TF-IDF + LR, ngưỡng precision 0,90 | recall 0,985, cảnh báo nhầm 55% tin thường (0,550); precision validation đạt đúng 0,902, test chỉ 0,782 | Không dùng: ngưỡng không có biên an toàn | `reports/message_metrics_run1.json` |
| Lần 2: thêm chat, ngưỡng precision 0,95 (`f60d69`) | precision 0,951, recall 0,870, FPR 0,090, PR-AUC 0,979 | Đưa vào ứng dụng ở vòng 2; **đạt** tiêu chí | `reports/message_metrics_run2.json` |

### 1.2. Nấc 1+ (30/11/2026): SVM và các biến thể, chỉ validation 571 tin

Điều kiện giữ lại: hơn model đang dùng (`base`) trên validation. Điểm "recall P95" = recall tại precision ≥ 0,95.

| Biến thể | PR-AUC | recall tại P ≥ 0,95 | recall scam | FPR | macro-F1 |
|---|---|---|---|---|---|
| `base`: model đang dùng (TF-IDF + LR) | 0,9872 | 0,937 | 0,962 | 0,087 | 0,888 |
| `keep`: thêm kênh đặc trưng giữ dấu | 0,9873 | 0,923 | 0,962 | 0,083 | 0,879 |
| `svm`: SVM có hiệu chỉnh xác suất | 0,9852 | 0,942 | 0,962 | 0,087 | 0,889 |
| `svm_keep`: SVM + kênh giữ dấu | 0,9858 | 0,932 | 0,962 | 0,083 | 0,881 |
| `w_scam`: nặng lớp scam ×1,5 | 0,9868 | 0,937 | 0,962 | 0,087 | 0,877 |
| `keep_w`: giữ dấu + nặng scam | 0,9868 | 0,923 | 0,962 | 0,083 | 0,876 |
| `ens`: ghép các model | 0,9865 | 0,932 | 0,962 | 0,083 | 0,879 |

**Kết luận: không biến thể nào hơn rõ ràng, giữ model đang dùng.** Chênh lệch giữa các biến thể (PR-AUC 0,985 đến 0,987) nhỏ hơn dao động giữa các lần chia kiểm chứng chéo 5 phần (độ lệch chuẩn PR-AUC khoảng 0,005), nên không phân biệt được. SVM không cho lợi ích đo được so với LR. Nguồn: `reports/nac1plus_validation.json` (có thêm số kiểm chứng chéo `cv5`).

### 1.3. Vòng 3 (nâng cấp), chỉ validation, tiêu chí đặt trước

| Phương án | Kết quả | Quyết định | Nguồn |
|---|---|---|---|
| Bước D: thêm 1.116 tin chat tổng hợp (đợt 1) vào train (`90790e`) | Recall scam nhóm mới tăng +0,056 đến +0,181 qua 10 cách chia; đạt đủ bốn tiêu chí ở 9/10 | **Dùng** (model chính) | `model_card.md` 7.3; `reports/nhay_vong3.json` |
| e5-small (6 tầng, 64 token, int8, nén còn 25 MB) | Recall scam nhóm mới kém −0,09 đến −0,34 ở 8/8 lần chạy | **Không dùng** | `model_card.md` 7.4; `reports/nhay_vong3.json` |
| Nhánh ghép TF-IDF + e5 | Δ −0,03 đến +0,10, đạt 2/5 (6 tầng) và 0/3 (12 tầng) | **Không dùng**: không ổn định, thêm 25 MB | như trên |
| Bước D mở rộng dữ liệu đợt 2 | Không sinh | Lợi ích giảm dần | `docs/bao-cao-ml-vong3.md` |

Chi tiết từng phép so, kiểm tra độ nhạy và các đánh đổi: `docs/bao-cao-ml-vong3.md` và `docs/bao-cao-nguong-va-chi-tieu.md`.

### 1.4. Đo độc lập cuối cùng: tập test v2 (450 tin, đo đúng một lần)

| Nhánh | precision | recall rủi ro | recall scam | cảnh báo nhầm |
|---|---|---|---|---|
| `90790e` (chính) | 0,971 | 0,680 | 0,700 | 4,0% |
| `f60d69` (cũ, mô tả) | 0,953 | 0,680 | 0,660 | 6,7% |
| e5 (tham khảo) | 0,992 | 0,437 | 0,493 | 0,7% |

Không đạt tiêu chí recall ≥ 0,80; chính và cũ chưa tách được.

**So với tập test cũ:** cùng model `f60d69` có precision 0,951 và recall 0,870 trên test cũ (300 tin, đã xem hai lần, lần 2 chỉnh sau khi xem lần 1), nhưng precision 0,953 và recall 0,680 trên test v2. Precision giữ nguyên, recall tụt 0,19: số trên tập cũ lạc quan. Model chính `90790e` chưa từng đo trên test cũ nên không có phép so cùng chuẩn. Nguồn: `reports/test_v2_mot_lan.json`, `model_card.md` 7.11.

## 2. Model URL

### 2.1. Ba model so sánh ở vòng 1 (test chéo nguồn `test_cross`, 4.311 URL, 486 phishing; FPR ≤ 1%)

| Model | Recall (khoảng tin cậy 95%) | Precision | FPR | PR-AUC | Recall trong miền (`test_in`) |
|---|---|---|---|---|---|
| LR | 0,099 (0,074 đến 0,125) | 0,585 | 0,0089 | 0,362 | 0,604 |
| GBDT | 0,144 (0,114 đến 0,174) | 0,667 | 0,0092 | 0,552 | 0,680 |
| RF (rừng ngẫu nhiên) | 0,185 (0,152 đến 0,223) | 0,714 | 0,0094 | 0,570 | 0,692 |

Không model nào đạt recall ≥ 0,90. LR được dùng vì nhỏ (1,6 KB JSON, chạy bằng TypeScript thuần), còn GBDT và RF cần onnxruntime-web (WebAssembly 14,8 MB). Nguồn: `reports/url_metrics.json`.

### 2.2. n-gram ký tự (vòng 1)

LR + n-gram ký tự 3–5, 50.000 từ vựng: recall tại FPR 1% là 0,225 trên validation và 0,128 trên `test_cross`. Không dùng lúc đó vì quy tắc đặt trước yêu cầu validation ≥ 0,40. Nguồn: `reports/url_char_ngram_experiment.txt`.

### 2.3. Nấc 2 (vòng 3), chỉ validation chéo nguồn (`val_cross`) tại FPR 1%

| Cấu hình | Recall `val_cross` | Recall `val_in` | Ghi chú |
|---|---|---|---|
| B0: LR 26 đặc trưng cũ (mốc) | 0,128 | 0,690 | |
| U1: + 14 đặc trưng Việt Nam, trọng số PhishVN ×1 | 0,164 | 0,700 | |
| U2: như U1, ×5 | 0,180 | 0,697 | |
| U3: như U1, ×20 | 0,197 | 0,676 | |
| U4: GBDT 200 cây, ×20 | 0,253 | 0,721 | ≈ 300 KB JSON |
| **U5: LR + đặc trưng mới + n-gram ký tự 20.000, ×20** | **0,288** | 0,707 | **Được đưa vào ứng dụng**, 0,96 MB |

Không cấu hình nào đạt mục tiêu 0,40; U5 vẫn được dùng theo quyết định của người thực hiện (`model_card.md` 7.9), `meetsBar = false`. U6 không chạy.

### 2.4. Đo một lần trên tập test cho model U5

| | Model cũ (LR) | U5 |
|---|---|---|
| `test_cross`: recall | 0,099 | 0,298 |
| `test_cross`: cảnh báo nhầm | 0,89% | 0,24% |
| `test_in`: recall | 0,604 | 0,714 |

Nguồn: `reports/url_v3_test_mot_lan.json`; `test_cross` đã bị xem nhiều lần nên không phải ước lượng độc lập.

## 3. Những gì chưa có số đo riêng

- **Biến thể SVM của Nấc 1+ chỉ đo trên validation**, không có số trên test, vì đã bị loại theo điều kiện đặt trước.
- **e5 cấu hình lớn hơn (12 tầng, 128 token)** chỉ có một lần thăm dò trên dữ liệu cũ (`reports/nac_cao_message_thamdo_e5_du_lieu_cu.json`) và biến thể 12 tầng 64 token ở kiểm tra độ nhạy; không nằm trong phép so chính.
- Các thí nghiệm bỏ khỏi bảng trên vì chưa chạy: U6 (URL), dữ liệu đợt 2, tầng `bronze` vào huấn luyện URL.
