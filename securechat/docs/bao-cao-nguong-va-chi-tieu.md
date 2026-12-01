# Ngưỡng, chỉ tiêu và lý do chọn (kèm kiểm tra độ nhạy)

Ghi ngày 01/12/2026. Mục đích: khi bị hỏi "vì sao con số này", biết **nó từ đâu ra**, **bảo vệ được đến đâu** và **nếu đổi thì kết luận có đổi không**.

## 0. Đọc trước: các con số này có căn cứ gì?

**Các tiêu chí gốc là quy ước do nhóm thực hiện quyết định, không có cơ sở lý thuyết.** Không có định lý hay chuẩn ngành nào nói "precision 0,90" hay "FPR 1%" là đúng. Khi bảo vệ, không nên nói như thể có.

Vậy chúng có đáng tin không? Câu trả lời trung thực gồm ba ý:

1. **Giá trị của một chỉ tiêu nằm ở việc đặt trước và không chỉnh theo kết quả, chứ không nằm ở con số.** Chỉ tiêu được khai báo trong file cấu hình/model card trước khi xem kết quả đo; tập test khóa bằng SHA-256; không chỉnh model hay ngưỡng theo test. Nhờ vậy "đạt/không đạt" là thông tin thật, không phải tự chấm điểm.
2. **Con số được chọn theo cái giá người dùng phải trả**, nói được bằng lời thường (xem từng dòng bên dưới), nhưng đó là phán đoán, không phải số đo.
3. **Cái kiểm tra được thì đã kiểm tra** (mục 4): với mỗi quyết định chính, đổi con số thì kết luận có đổi không. Cái không kiểm tra được thì ghi rõ ở mục 5.

Phân loại cột "Loại căn cứ": **Đo** = chọn theo số đo trên validation; **Quy ước** = nhóm quyết định, có lý do dễ giải thích; **Suy luận** = ước lượng, chưa đo.

## 1. Model tin nhắn

| Giá trị | Dùng để | Loại | Nguồn gốc thật | Lý do bảo vệ được | Độ nhạy |
|---|---|---|---|---|---|
| precision ≥ 0,90 tại recall ≥ 0,80 (tiêu chí đạt trên test gán tay) | Quyết định "đạt/không đạt" | **Quy ước** | Nhóm đặt trước khi xem kết quả (`threshold.quality_precision`, `target_recall`) | Tối đa khoảng 1 trong 10 cảnh báo là nhầm; bắt được ít nhất 4 trong 5 tin lừa đảo. Cảnh báo sai nhiều thì người dùng bỏ qua mọi cảnh báo | Mục 4.1: dịch 0,90 sang 0,93 hay 0,97 làm recall validation giảm từ 0,945 xuống 0,857, vẫn trên 0,80 |
| `target_precision` = 0,95 (chọn ngưỡng trên validation) | Chọn ngưỡng cảnh báo | **Đo** | Lần 1 đặt 0,90: validation đạt đúng 0,902, **test chỉ 0,782**. Lần 2 nâng lên 0,95 vì recall còn dư | Validation lạc quan hơn test, nên chọn ngưỡng với biên an toàn. Đây là bài học đo được, không phải thẩm mỹ | Mục 4.1: 0,90 đến 0,98 đều giữ recall ≥ 0,82 trên validation |
| Ngưỡng 0,6437 (model `msg-29bd2d-90790e`) | Điểm cắt xác suất | **Đo** | Hệ quả của `target_precision` trên validation | Không tự chọn; thay đổi khi huấn luyện lại | Như dòng trên |
| C = 4, char 2–5, word 1–2, 50.000 đặc trưng, min_df 2 | Cấu hình TF-IDF + LR | **Quy ước** | Khai báo ở `configs/message.yaml` từ vòng 1, giữ nguyên sau đó; không có ghi chép quét tham số nên không nói là đã chọn theo số đo | Mô hình nhỏ, chạy trên trình duyệt, dễ giải thích | Chưa quét lại ở vòng 3 (ghi ở mục 5) |
| Gộp gần-trùng khi cosine ≥ 0,85 | Chống rò rỉ giữa train và test | **Suy luận** | Quy ước chống rò rỉ | Hai tin gần giống nhau không được nằm hai phía | Chưa quét |
| Validation ≥ 150 tin thật; chat tổng hợp chiếm 20% | Kích thước validation | **Quy ước** | Đủ lớn để chọn ngưỡng ổn định | Dưới 150 tin thật thì ngưỡng nhảy | Chưa quét |
| Bootstrap 500 lần (200 trong thí nghiệm nặng) | Khoảng tin cậy | **Quy ước** | Cân bằng thời gian chạy và độ mượt | Đủ cho khoảng 95% ở mức báo cáo | Không ảnh hưởng quyết định |

## 2. Model URL

| Giá trị | Dùng để | Loại | Nguồn gốc thật | Lý do bảo vệ được | Độ nhạy |
|---|---|---|---|---|---|
| FPR ≤ 1% | Ràng buộc khi chọn ngưỡng URL | **Quy ước** | `configs/url.yaml` (`max_fpr`), đặt trước | Link xuất hiện thường xuyên hơn "tin đáng ngờ"; cảnh báo nhầm 1 trong 100 link hợp lệ là mức tối đa chấp nhận được trước khi người dùng quen bỏ qua | Mục 4.4: cần FPR 2,2% mới đạt recall 0,40 (model cũ cần 4,2%) |
| recall ≥ 0,90 tại FPR ≤ 1% (bar URL, `meets_bar`) | Cho phép giao diện gọi nó là "bộ lọc" | **Quy ước** | Đặt trước; cố ý đặt cao | Chỉ tuyên bố là bộ lọc đáng tin khi bắt được gần hết | Mục 4.4: ngay cả ở FPR 10% recall chéo nguồn chỉ 0,70, nên **mức 0,90 ở xa tầm với với dữ liệu hiện có**; con số này không làm kết quả đổi hướng |
| recall chéo nguồn ≥ 0,40 (vòng 3, để dùng model cải tiến) | Tiêu chí đặt trước cho Nấc 2 | **Quy ước** | Mục tiêu đặt trước ở `model_card.md` mục 7, xấp xỉ gấp ba mốc 0,128; không có số đo nào quy định đúng 0,40 | Chỉ cải thiện lớn mới đáng chịu thêm 1 MB và mã phức tạp. Đây là phán đoán | Mục 4.4: bản chọn đạt 0,288 ở FPR 1% và 0,395 ở FPR 2% |
| Ngưỡng 0,8836 | Điểm cắt | **Đo** | Chọn trên `val_cross` với FPR ≤ 1% | Không tự chọn | Như trên |
| Chia 80/10/10 và `test_cross` tách theo nguồn | Đo khả năng tổng quát | **Quy ước** | Tách theo nguồn để không đo "nhớ nguồn" | Nếu chỉ chia ngẫu nhiên, recall cùng nguồn (0,7) làm tưởng model tốt | Nêu rõ: `test_cross` đã bị xem nhiều lần |
| Trọng số PhishVN ×20 | Bù lệch nguồn dữ liệu | **Đo** (trên validation chéo nguồn) | Thử vài mức ở Nấc 2 | PhishVN là nguồn Việt Nam nhưng ít mẫu, nên tăng trọng số để model học các mẫu này | Mục 4.4: ×1 đến ×50 đều trong khoảng 0,26–0,29; **không nhạy** |
| n-gram ký tự 3–5, tối đa 20.000 | Đặc trưng URL | **Quy ước** | Chọn trước ở Nấc 2 | Kích thước JSON < 2 MB | Chưa quét |

## 3. Chạy trên trình duyệt và tầng ngữ cảnh

| Giá trị | Loại | Nguồn gốc thật | Lý do bảo vệ được | Độ nhạy |
|---|---|---|---|---|
| `timeout_ms` = 500 | **Đo + quy ước** | Chốt 28/11 theo `/bench` giả lập máy yếu (p95 thêm 52–58 ms, tối đa 62 ms) | Dưới nửa giây gửi tin không thấy chậm; quá hạn thì trả "không kiểm tra được", không bao giờ "an toàn" | Đo trên máy tôi; bench máy chậm bằng cách giả lập có thể lệch (mục 5) |
| Tin nhắn mới: file ≤ 2 MB (URL), ≤ 50 MB (e5, ước tối ưu ~25 MB), nạp lần đầu ≤ 45 giây ở 9 Mbps, p95 ≤ 500 ms | **Quy ước** | Đặt trước ở vòng 3 | 45 giây là mức người dùng còn chờ khi mở app lần đầu; 9 Mbps là điều kiện mạng giả định khi đo, không phải số đo mạng người dùng | Không áp dụng: e5 bị loại vì độ chính xác, không vì kích thước |
| Người dùng "đáng tin" khi là bạn và đã nhắn ≥ 20 tin | **Suy luận** | Đề xuất của người thực hiện (`CONTEXT_RULES.md`), đặt trước khi có test v2 | Kẻ lừa đảo hay làm quen vài câu rồi xin tiền | **Chưa kiểm tra được** cho đến khi có test v2; không chỉnh sau khi đo |
| Đổi khóa trong 7 ngày | **Suy luận** | Như trên | Tài khoản bị chiếm thường đổi khóa | Như trên |
| Chỉ xác nhận được mức tăng recall ≥ 0,05 với 450 tin test | **Đo** (độ rộng khoảng tin cậy) | `LABELING_GUIDE.md` mục 9 | Dưới 0,05 thì nhiễu | Giới hạn của kích thước test, không phải lựa chọn |

## 4. Kiểm tra độ nhạy (`scripts/sensitivity_vong3.py`, `reports/nhay_vong3.json`)

Mọi số bên dưới chỉ dùng **validation** (tập test cũ không đụng đến). Chạy lại: `python -X utf8 scripts/sensitivity_vong3.py E A C D` (khoảng 16 phút).

### 4.1. Mục tiêu precision của model tin nhắn

Model cuối (`msg-29bd2d-90790e`), validation (seed 42):

| precision mục tiêu | Ngưỡng | Recall | Cảnh báo nhầm, tin thật | Cảnh báo nhầm, chat tổng hợp |
|---|---|---|---|---|
| 0,90 | 0,420 | 0,963 | 13,9% | 19,1% |
| 0,93 | 0,533 | 0,945 | 7,8% | 13,6% |
| **0,95 (đã chọn)** | **0,644** | **0,931** | **5,2%** | **9,0%** |
| 0,97 | 0,766 | 0,857 | 2,6% | 5,0% |
| 0,98 | 0,806 | 0,823 | 0,9% | 3,5% |

**Đọc:** đổi mục tiêu chỉ dịch điểm trên đường đánh đổi, không có "vách đá": recall còn trên 0,80 đến tận 0,98. Điều đáng nói là tỉ lệ cảnh báo nhầm giảm rất nhanh khi nâng mục tiêu (5,2% xuống 0,9%) trong khi recall mất chừng 0,11. Nếu muốn ít làm phiền người dùng hơn thì 0,97 là phương án hợp lý; 0,95 là điểm đã chọn từ bài học lần 1.

**Cảnh báo trung thực:** validation chat nhiều dữ liệu tổng hợp nên **lạc quan**; các recall trên chưa phải số đo trên chat thật. Số thật chỉ có khi đo trên test v2.

### 4.2. Kết luận "dữ liệu mới giúp" (Bước D) qua 10 cách chia

Mười hạt giống chia khác nhau (các nhóm tin nhắn mới được băm sang validation khác nhau):

- Mức tăng recall scam trên **nhóm mới**: nhỏ nhất +0,056, trung bình +0,113, lớn nhất +0,181. Dương ở cả 10/10; xác suất bootstrap dương từ 0,93 đến 1,00.
- Đạt cả bốn tiêu chí (a', b', c, d'): **9/10**. Lần trượt (seed 7) là tiêu chí (c): recall scam trên dữ liệu thật giảm 0,028, vượt giới hạn 0,02. Tức kết luận đúng hướng nhưng **không phải lúc nào cũng "sạch"**; trượt biên ở một cách chia.
- Mức ngưỡng cho tiêu chí (a'), số cách chia đạt: +0,01, +0,02, +0,03, +0,05 đều **10/10**; +0,10 đạt 7/10; +0,15 đạt 2/10; +0,20 đạt 0/10. Nên **chọn +0,03 không nhạy**: bất kỳ mức nào từ 0,01 đến 0,05 cho cùng kết luận. Chỉ khi đòi +0,10 trở lên mới đổi.
- Qua mục tiêu precision 0,90, 0,93, 0,95, 0,97: mức tăng lần lượt +0,065, +0,093, +0,167, +0,194, đều đạt. Đổi mục tiêu không đảo kết luận.

### 4.3. e5-small và nhánh ghép: kết luận loại có vững không

| Cấu hình | Số lần chạy | e5 đơn: Δ recall scam nhóm mới | Nhánh ghép TF-IDF + e5 |
|---|---|---|---|
| 6 tầng, 64 token (bản chọn theo tốc độ) | 5 hạt giống | −0,09 đến −0,26, **0/5 đạt** | Δ −0,03 đến +0,10; **2/5 đạt** (seed 2 và 4) |
| 12 tầng, 64 token | 3 hạt giống | −0,08 đến −0,34, **0/3 đạt** | Δ −0,01 đến +0,03; **0/3 đạt** |

- **e5 đơn: loại vững.** Kém hơn TF-IDF ở mọi cách chia và mọi cấu hình, không phụ thuộc hạt giống.
- **Nhánh ghép: không khẳng định được.** Kết quả dao động quanh 0, có lần dương rõ (+0,097) có lần âm; không vượt tiêu chí một cách ổn định, và phải trả thêm khoảng 25 MB và độ trễ. Câu trả lời đúng là "không có bằng chứng ổn định là có lợi", không phải "chắc chắn có hại".
- Sức mạnh của kết luận bị giới hạn bởi số hạt giống ít (5 và 3) vì mỗi lần chạy nặng.

### 4.4. URL: ràng buộc FPR và trọng số

Recall `val_cross` theo FPR cho phép (mốc cũ so với bản đã chọn):

| FPR cho phép | 0,5% | **1%** | 2% | 5% | 10% |
|---|---|---|---|---|---|
| Model cũ | 0,067 | 0,128 | 0,270 | 0,430 | 0,618 |
| **Model đã chọn** | 0,203 | **0,288** | 0,395 | 0,580 | 0,698 |

- FPR cần để đạt recall 0,40: model cũ 4,2%; model chọn **2,2%**. Tức "chưa đạt 0,40" là do ràng buộc 1%: nới lên 2% thì gần chạm (0,395). Đây là đánh đổi người dùng phải chấp nhận, không phải lỗi mô hình.
- Model đã chọn **tốt hơn mốc ở mọi mức FPR** (không chỉ ở 1%), nên quyết định đưa vào không phụ thuộc việc chọn 1%.
- Bar gốc 0,90 ở FPR 1%: ngay ở FPR 10% recall chỉ 0,70, nên không cách chỉnh con số nào ở vùng hợp lý làm model "đạt bar"; muốn đạt cần dữ liệu tốt hơn.
- Trọng số PhishVN, recall `val_cross` / `val_in` ở FPR 1%: ×1: 0,260 / 0,749; ×5: 0,273 / 0,738; ×20 (chọn): 0,288 / 0,707; ×50: 0,281 / 0,680. **Không nhạy** về `val_cross` (0,26 đến 0,29), nhưng càng tăng trọng số thì cùng nguồn càng giảm. Chọn ×20 trên chính `val_cross` nên hơi lạc quan.

## 5. Những gì chưa kiểm tra được hoặc chưa kiểm tra

- **Luật 20 tin / 7 ngày / mức 0,05 của tầng ngữ cảnh**: là suy luận, chỉ đo được khi có test v2, và theo quy ước đã nêu thì không chỉnh sau khi đo.
- **Chat thật**: validation tin nhắn là tổng hợp nên lạc quan; model mới chưa đo trên chat thật. Test v2 do bạn viết sẽ đo đúng một lần cho model mới và mốc cũ.
- **Cấu hình TF-IDF/LR (C, n-gram, min_df), ngưỡng gộp gần-trùng 0,85, n-gram URL 3–5/20.000**: chưa quét độ nhạy ở vòng 3.
- **Bench máy chậm** (CPU giả lập chậm, bandwidth 9 Mbps) là proxy; số đo có thể lệch so với máy thật.
- **`test_cross` URL** đã bị xem nhiều lần ở các vòng trước nên số trên đó không phải ước lượng độc lập.
- Số hạt giống ở 4.3 ít.

## 6. Hỏi đáp để bảo vệ

**"Vì sao precision ≥ 0,90 và recall ≥ 0,80?"**
Đây là quy ước của nhóm, đặt trước khi xem kết quả, không có căn cứ lý thuyết. Ý nghĩa với người dùng: tối đa khoảng 1 trong 10 cảnh báo là nhầm, và bắt được ít nhất 4 trong 5 tin lừa đảo. Em đã thử đổi mục tiêu precision từ 0,90 đến 0,98: recall validation còn trên 0,82 ở mọi mức, nên kết luận không phụ thuộc vào đúng con số này. Nhưng validation lạc quan nên số thật phải đo ở test v2.

**"Vì sao dùng target_precision 0,95 chứ không phải 0,90?"**
Lần đầu dùng 0,90: validation đạt đúng 0,902 nhưng test chỉ 0,782, tức validation lạc quan khoảng 0,12. Nâng lên 0,95 để có biên an toàn, vì recall còn dư. Đây là số rút từ một lần đo thất bại, không phải chọn ngẫu nhiên.

**"Vì sao FPR ≤ 1% cho URL và recall ≥ 0,90?"**
Cũng là quy ước đặt trước. 1% nghĩa là cứ 100 link hợp lệ có tối đa 1 link bị cảnh báo nhầm; link rất thường gặp nên nhầm nhiều thì người dùng bỏ qua. Recall 0,90 cố ý đặt cao để chỉ gọi là "bộ lọc" khi bắt được gần hết. Model hiện không đạt (0,288 trên validation, 0,298 trên test một lần) và em ghi `meetsBar = false`, giao diện không trình bày nó như bộ lọc đáng tin. Nếu nới FPR lên 2% thì recall là 0,395; ngay ở FPR 10% cũng chỉ 0,70, nên bar 0,90 cần dữ liệu tốt hơn, không phải chỉnh con số.

**"Vì sao 0,40 và +0,03 và 90% bootstrap?"**
Là tiêu chí đặt trước cho thí nghiệm vòng 3, nhóm quyết định. +0,03 là mức nhỏ nhưng vượt nhiễu: em thử +0,01 đến +0,05 đều cho kết quả giống nhau (10/10 cách chia); chỉ khi đòi +0,10 trở lên mới thay đổi. 0,40 cho URL không đạt, nhưng em vẫn đưa model vào theo quyết định có ghi lại, và đo trên test đúng một lần (recall 0,298, cảnh báo nhầm 0,24%).

**"Sao e5-small không dùng, nó đang là mô hình mạnh?"**
Em thử và loại theo tiêu chí đặt trước. e5 đơn kém TF-IDF ở mọi cách chia dữ liệu (0/8 lần chạy đạt). Nhánh ghép dao động quanh 0 (2/5 và 0/3 đạt), tức không có bằng chứng ổn định là có lợi, và phải trả thêm khoảng 25 MB. Kết luận có thể đổi nếu dữ liệu thay đổi.

**"Dữ liệu tổng hợp có làm kết quả ảo không?"**
Có thể, và em nói rõ: validation chat có phần tổng hợp nên lạc quan, em tách số đo theo nguồn (tin thật và tổng hợp) khi báo cáo và chỉ coi test v2 do người khác viết là ước lượng đáng tin cho model mới.

**"Sao không chỉnh ngưỡng theo test cho tốt?"**
Vì khi đó test không còn là thông tin độc lập. Tập test khóa bằng SHA-256, ngưỡng chọn trên validation, model mới đo đúng một lần trên test v2.

## 7. Cách cập nhật tài liệu này

Mỗi lần huấn luyện lại hoặc đổi tiêu chí, ghi một dòng vào `ml/model_card.md` (theo thứ tự thời gian), cập nhật bảng ở đây, và nếu có thể chạy lại `scripts/sensitivity_vong3.py`. Không sửa tiêu chí đã đặt trước sau khi xem kết quả; nếu cần đổi thì ghi là vòng mới.
