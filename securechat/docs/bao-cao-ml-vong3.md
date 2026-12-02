# Vòng 3 của phần học máy: các thí nghiệm, số đo và quyết định

Tài liệu tóm tắt vòng nâng cấp thứ ba của hai mô hình phát hiện rủi ro (01/12/2026): đã thử gì, đo được gì, quyết định gì và đánh đổi nào đi kèm. Bản chi tiết theo thứ tự thời gian, kèm mọi con số, nằm ở `ml/model_card.md` mục 7; báo cáo máy ở `ml/reports/nac_cao_*.json`. Tài liệu này không thay thế chúng.

## 1. Cách làm để kết quả đáng tin

- **Tiêu chí ghi trước khi chạy.** Điều kiện giữ hay bỏ từng phương án được ghi vào model card và commit trước khi chạy thí nghiệm; mọi sửa đổi sau đó là commit mới kèm lý do. Có một sửa đổi, ghi ngày 01/12/2026 và trước khi có dữ liệu mới (xem mục 3.2).
- **Chỉ so trên tập validation.** Không dùng tập test cũ (đã xem hai lần ở các vòng trước) để chọn model hay ngưỡng. Tập test v2 do một thành viên khác của nhóm viết được đo đúng một lần ở cuối (xem mục 7.11 của model card và phần "Kết quả test v2" bên dưới); người gán nhãn không được xem kết quả hay dữ liệu của vòng này.
- **Ghi mọi cấu hình đã thử, kể cả thất bại**, để không chọn có chọn lọc.
- **Hạn chế của validation (nêu trước):** không có tin chat thật; phần chat là dữ liệu tổng hợp cùng bộ sinh với dữ liệu huấn luyện mới, nên lạc quan hơn chat thật.

## 2. Các thí nghiệm và kết quả

| Thí nghiệm | Số đo chính | Kết quả theo tiêu chí đặt trước |
|---|---|---|
| **URL Nấc 2** (đặc trưng Việt Nam, trọng số PhishVN, GBDT, n-gram ký tự; 5 trong tối đa 6 cấu hình) | recall chéo nguồn tại FPR 1%: mốc 0,128; tốt nhất 0,288 | **Không đạt** mục tiêu 0,40. **Người thực hiện quyết định đưa bản tốt nhất vào ứng dụng dù chưa đạt** (xem mục 3, quyết định 6); `meetsBar` vẫn `false` |
| **Bước D: thêm 1.368 tin chat tổng hợp** (cộng 1.116 vào phía huấn luyện) | recall `scam` trên 14 nhóm chat mới của validation: 0,722 lên 0,889 | **Đạt** cả bốn tiêu chí. Giữ dữ liệu mới |
| **e5-small đơn** (6 tầng, nén int8, 25,4 MB) | so với Nấc 1: recall `scam` nhóm mới 0,796 so với 0,889; recall `scam` SMS thật 0,858 so với 0,953 | **Không đạt** (kém hơn cả hai miền) |
| **Ghép e5 + TF-IDF** (trung bình xác suất) | recall `scam` nhóm mới 0,907 (+0,019); cảnh báo nhầm benign 0,065 so với 0,090 | **Không đạt** (+0,019 dưới ngưỡng +0,03; khoảng tin cậy chứa 0) |

**Kết luận:** model tin nhắn là **TF-IDF + hồi quy logistic (Nấc 1) huấn luyện trên dữ liệu cũ cộng đợt 1** (`msg-29bd2d-90790e`); e5 và nhánh ghép không vượt tiêu chí nên không dùng. Model URL: cấu hình tốt nhất của Nấc 2 **không đạt tiêu chí 0,40 nhưng được đưa vào ứng dụng theo quyết định của người thực hiện** (`url-36912f-c1c13f`, LR + đặc trưng Việt Nam + TF-IDF n-gram ký tự). Đó là kết quả được báo cáo đúng như vậy, không phải "đạt".

### Phân tích kèm theo (sau khi xem kết quả, không dùng để chọn lại)
- **Mức tăng của Bước D không phải do lối tắt `bit.ly`:** bỏ mọi link rút gọn khỏi toàn bộ dữ liệu rồi huấn luyện lại, mức tăng vẫn là +0,148 (so với +0,167).
- **Đường cong học:** nửa đầu dữ liệu đợt 1 cho +0,121, nửa sau chỉ +0,046; lợi ích còn nhưng giảm dần, nên không sinh đợt 2.
- **Giải thích vì sao URL Nấc 2 chưa đạt 0,40:** validation chéo nguồn có 2.891 URL phishing nhưng chỉ 24 URL thuộc tầng nhãn tin cậy (gold, silver); phần còn lại là tầng `bronze`. Số đo vì vậy chủ yếu phản ánh nhãn kém tin cậy.

## 3. Quyết định đánh đổi

1. **Làm sạch hai lối tắt của dữ liệu tổng hợp, giữ một.** Bộ sinh viết link tin hợp lệ và quảng cáo thành `xxx-demo.vn` (97/97 link chứa "demo" là không lừa đảo) và dùng lặp hai số tài khoản giả (87% tin chứa chúng là scam). Đã xử lý bằng script xác định trước khi thí nghiệm (170 tin được sửa, nhãn và nhóm không đổi). **Không xử lý `bit.ly`** (scam 44, spam 0, benign 1) vì là tín hiệu có thật ngoài đời; đã kiểm tra riêng rằng kết quả không phụ thuộc vào nó.
2. **Sửa tiêu chí (a), (b), (d) của Bước D trước khi có dữ liệu mới.** Chạy thử khung đo bằng dữ liệu cũ cho thấy phần chat tổng hợp của validation đã bão hòa (recall `scam` 0,981), nên tiêu chí gốc không thể đạt và mọi cải thiện bị pha loãng. Đổi sang đo chỉ trên các nhóm mới của validation, và dùng bootstrap theo nhóm cho cảnh báo nhầm. Mọi thay đổi có ngày và lý do trong model card.
3. **Chọn cấu hình e5 theo tốc độ, trước khi xem chất lượng.** Bản 12 tầng quá chậm trên máy chậm (p95 919 đến 1.165 ms); chọn 6 tầng, gộp đồ thị, tối đa 64 token (p95 máy chậm 305 ms, 25,4 MB, nạp 23,6 giây ở mạng 9 Mbps). **Đánh đổi biết trước:** cấu hình nhỏ này mất chất lượng so với bản đầy đủ (lần thăm dò 12 tầng 128 token tốt hơn trên chat tổng hợp nhưng cũng kém hơn trên SMS thật), nên kết luận "e5 không đạt" áp dụng cho **cấu hình nhỏ chạy được trên trình duyệt**, không cho e5 nói chung.
4. **Tính embedding e5 bằng chính onnxruntime-web trong Node**, thay vì onnxruntime của Python, vì nén int8 động cho kết quả khác nhau giữa hai bản cài đặt (xác suất lệch tới 0,13). Embedding trong Chrome và Node trùng từng bit; chuẩn hóa NFKC trước khi tách token ở cả hai phía để bộ tách token khớp 100%.
5. **Không nới tiêu chí để chọn nhánh ghép dù nó cải thiện một số chỉ số.** Nhánh ghép giảm cảnh báo nhầm (0,090 xuống 0,065) nhưng chênh lệch ở chỉ số chính nằm trong mức dao động. Ghi lại như hướng đáng thử lại với dữ liệu chat thật và tiêu chí mới; chi phí là thêm khoảng 25 MB và độ trễ cộng dồn.
6. **Đưa model URL cải thiện vào ứng dụng dù chưa đạt 0,40 (quyết định đổi sau khi biết kết quả).** Tiêu chí ban đầu nói không đạt thì giữ model cũ; người thực hiện chọn ngược lại vì cải thiện rõ trên validation (0,128 lên 0,288). Ghi trong model card mục 7.9 trước khi port, kèm điều kiện kiểm tra: khớp TypeScript với Python trên toàn bộ 27.627 URL (đạt), độ trễ tăng không quá 5 ms ở p95 trên máy thường (đạt), file thêm không quá 2 MB (0,96 MB, đạt). Đánh đổi: thêm khoảng 1 MB tải về và mã port phức tạp hơn; `meetsBar` vẫn `false`. Đo trên tập test đúng một lần sau khi chốt: recall chéo nguồn 0,298 (cũ 0,099), cảnh báo nhầm 0,24% (cũ 0,89%); **trong miền thì cảnh báo nhầm tăng từ 0,25% lên 1,06%** (recall 0,604 lên 0,714) vì ngưỡng chọn ở FPR 1% trên tập khác nguồn. Tiêu chí đạt gốc của dự án (recall ≥ 0,90 tại FPR ≤ 1% khác nguồn) vẫn xa.
7. **Không sinh dữ liệu đợt 2.** Lợi ích giảm dần ở dữ liệu tin nhắn.
8. **Đưa model tin nhắn mới vào ứng dụng trước khi đo trên test v2.** Model mới có độ trễ tương đương bản cũ và qua mọi kiểm tra kỹ thuật. Sau đó test v2 đã đo (xem "Kết quả test v2"): chưa tách được khỏi bản cũ, nên quyết định này không được xác nhận cũng không bị bác. Quay lại bản cũ chỉ là đổi lại các tệp model.

## 4. Số đo thực tế của model đang dùng

| Hạng mục | Giá trị |
|---|---|
| Phiên bản, ngưỡng | `msg-29bd2d-90790e`, 0,6437 (chọn trên validation, precision mục tiêu 0,95) |
| Dữ liệu huấn luyện | 4.054 tin, 2.271 nhóm |
| Validation chung 823 tin: nhóm rủi ro | precision 0,952, recall 0,931 |
| SMS thật (386 tin) | precision 0,977, recall 0,930, recall `scam` 0,953, cảnh báo nhầm benign 0,052 |
| Chat tổng hợp (437 tin) | recall `scam` 0,925, cảnh báo nhầm benign 0,090 |
| Nhóm chat mới (252 tin) | recall `scam` 0,889 |
| File JSON | 2,48 MB (bản trước 2,19 MB) |
| **Model URL** | `url-36912f-c1c13f`, 0,96 MB; validation chéo nguồn 0,288; đo một lần trên `test_cross` (đã bị xem nhiều lần): recall 0,298 (cũ 0,099), cảnh báo nhầm 0,24% (cũ 0,89%); trên `test_in`: recall 0,714 (cũ 0,604), cảnh báo nhầm 1,06% (cũ 0,25%); `meetsBar = false` |
| Khớp Python và TypeScript | lệch xác suất tối đa 9,0e-9 (Python JSON so với sklearn); 8/8 test đối chiếu TypeScript qua |
| Độ trễ trong Chrome | p95 tệ nhất 4,1 ms (máy thường, Worker), 22,9 ms (CPU chậm 6 lần, luồng chính); tương đương bản cũ (4,0 và 23,4 ms) |

## 5. Điều chưa biết hoặc chưa làm

- **Số đo trên validation lạc quan.** Các số ở mục 4 là trên validation (SMS thật và chat tổng hợp). Trên test v2 recall thấp hơn nhiều (xem "Kết quả test v2"). Số của bản trước trên tập test cũ (precision 0,951, recall 0,870) **không áp dụng** cho model này.
- **Số đo độ trễ "máy chậm" cũ có thể sai về phương pháp.** Giả lập CPU chậm của Chrome không áp dụng cho Web Worker (đã đo: tỉ lệ chậm 1,0 lần), nên con số "CPU chậm 6 lần" của lần đo 28/11 nhiều khả năng thực ra là máy thường. Con số 52 đến 58 ms cũ không tái hiện được bằng phương pháp mới (thấp hơn nhiều); chưa tìm ra nguyên nhân. Số đo máy chậm mới dùng chế độ bỏ Worker.
- **`bit.ly` còn lệch trong dữ liệu mới** (nhóm scam nhiều hơn hẳn). Đã kiểm tra mức ảnh hưởng nhưng chưa loại bỏ.
- **Validation chat chỉ có 6 nhóm scam mới** (108 tin), nên khoảng tin cậy rộng.
- **Chưa thử** e5 bản đầy đủ trong trình duyệt (quá chậm), PhoBERT (bộ tách từ chạy bằng Java không chạy được trong trình duyệt), model URL với dữ liệu chéo nguồn có nhãn tin cậy.

## 6. Tái lập

```bash
# trong ml/, đã bật .venv; KHÔNG chạy `train-message` (ghi đè model đang dùng, in số đo trên tập test cũ)
python -X utf8 scripts/url_nac2_experiment.py                  # URL Nấc 2, chỉ validation
python -X utf8 scripts/train_url_vong3.py                      # model URL chính thức (U5), ghi vào models/artifacts_v3
python -X utf8 scripts/clean_synthetic_v2.py                   # làm sạch dữ liệu đợt 1
python -X utf8 scripts/message_vong3_eval.py --tag buoc_d --new-set w1="data/raw/messages_ai_synthetic_v2_*.csv" --arm cu=tfidf_lr: --arm moi=tfidf_lr:w1
python -X utf8 scripts/e5_prepare.py --vocab-mode vi --weight-type quint8 && python -X utf8 scripts/e5_variants.py
python -X utf8 scripts/message_vong3_eval.py --tag nac2_quyet_dinh --new-set w1="data/raw/messages_ai_synthetic_v2_*.csv" --arm nac1=tfidf_lr:w1 --arm e5=e5_lr:w1 --arm ghep=ens_e5_tfidf:w1
python -X utf8 scripts/train_message_vong3.py                  # model chính thức, ghi vào models/artifacts_v3
# trong frontend/: npm run models:sync -- --from ../ml/models/artifacts_v3
```

Dữ liệu thô và model e5 không nằm trong git (`ml/data/raw`, `ml/models/e5_work`). Gói yêu cầu sinh dữ liệu: `ml/data/SYNTHETIC_REQUEST_V2.md`.

## Kết quả test v2 (đo đúng một lần, 01/12/2026)

Tập 450 tin do một thành viên khác của nhóm viết, khóa SHA-256 trước khi đo; chi tiết ở `ml/model_card.md` mục 7.11.

| | precision | recall rủi ro | recall scam | cảnh báo nhầm tin thường |
|---|---|---|---|---|
| Model chính `90790e` | 0,971 | 0,680 | 0,700 | 4,0% |
| Mốc cũ `f60d69` (chỉ mô tả) | 0,953 | 0,680 | 0,660 | 6,7% |
| e5 (tham khảo) | 0,992 | 0,437 | 0,493 | 0,7% |

- **e5 không dùng:** recall kém hơn rõ (recall rủi ro −0,24; khoảng tin cậy −0,31 đến −0,18). Khớp kết quả validation.
- **Model chính so với mốc cũ: chưa kết luận được.** Mọi chênh lệch đều có khoảng tin cậy chứa 0. Dữ liệu mới có thể giúp nhẹ nhưng test v2 không chứng minh được.
- **Không đạt tiêu chí gốc (precision ≥ 0,90 tại recall ≥ 0,80):** precision tốt (0,971) nhưng recall rủi ro chỉ 0,680. Validation (recall 0,931) đã lạc quan. Không chỉnh ngưỡng theo test v2.
