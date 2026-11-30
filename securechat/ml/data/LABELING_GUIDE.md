# Hướng dẫn viết và gán nhãn tập test tin nhắn

Tài liệu này quy định cách xây dựng `data/raw/messages_handlabeled.csv`, tập test dùng để báo cáo kết quả cuối của mô hình tin nhắn. Tập này phản ánh loại tin mà ứng dụng thực sự xử lý: tin trò chuyện một-một giữa người với người, khác với tin SMS của nhà mạng và ngân hàng trong dữ liệu huấn luyện.

## 1. Nguyên tắc

1. Người thực hiện tự viết và tự gán nhãn. Không dùng AI để sinh tin cho tập này, không sao chép tin từ bộ SMS hoặc từ dữ liệu tổng hợp.
2. Viết xong và khóa tập test trước khi xem kết quả của mô hình trên tập này. Không sửa nhãn hoặc xóa tin sau khi đã xem kết quả; nếu phát hiện lỗi thật sự thì ghi lại lý do trong cột `note` và nêu trong báo cáo.
3. Tin viết theo kiểu trò chuyện (Zalo, Messenger, Telegram, tin nhắn từ số lạ), không viết theo mẫu tin quảng cáo của nhà mạng.
4. Không dùng thông tin thật: số điện thoại, số tài khoản, tên người, tên thương hiệu cụ thể dùng để lừa người dùng. Dùng giá trị giả (`090xxxxxxx`, `https://vcb-xacminh.top/abc`) và tên chung (ngân hàng, nhà mạng, đơn vị giao hàng).
5. Tập test không được trùng hoặc gần trùng với dữ liệu huấn luyện. Pipeline tự loại các tin huấn luyện gần giống tin test (`train_rows_dropped_near_test` trong `split_manifest.json`), nhưng việc tự viết mới vẫn là biện pháp chính.

## 2. Định dạng tệp

Tệp CSV UTF-8, mỗi dòng một tin, không xuống dòng trong nội dung tin:

| Cột | Bắt buộc | Ghi chú |
|---|---|---|
| `text` | Có | Nội dung tin, giữ nguyên cách viết (không dấu, teencode, sai chính tả) |
| `label` | Có | `benign`, `spam` hoặc `scam` |
| `hard` | Không | `1` nếu thuộc nhóm ca khó ở mục 5, ngược lại `0` |
| `note` | Không | Ghi chú ngắn về tình huống hoặc lý do chọn nhãn khi ranh giới không rõ |
| `scenario` | Không (bắt buộc ở tập v2) | Mã nhóm tình huống ở bảng mục 3 (`B1` đến `SC6`), để theo dõi tiến độ bằng `scripts/test_v2_progress.py`. Pipeline bỏ qua cột này |
| `sender_relation` | Chỉ tập v2 | Quan hệ của người gửi với người nhận: `friend` (đã là bạn trong ứng dụng) hoặc `unknown` (chưa kết bạn) |
| `prior_messages` | Chỉ tập v2 | **Số nguyên** là số tin hai bên (cả hai chiều) đã nhắn trước tin này trong cuộc trò chuyện. `0` là tin đầu tiên của cuộc trò chuyện |
| `key_changed` | Chỉ tập v2 | `1` nếu người gửi vừa đổi thiết bị hoặc khóa (ứng dụng hiện "mã an toàn đã thay đổi") trong 7 ngày gần nhất, ngược lại `0` |
| `pair_id` | Chỉ tập v2, tùy chọn | Mã cặp đối chứng (mục 9): hai tin gần giống nhau về chữ nhưng khác ngữ cảnh và khác nhãn thì cùng `pair_id` |

Nếu soạn bằng Excel, lưu theo định dạng "CSV UTF-8". Kiểm tra bằng lệnh:

```powershell
python -m securechat_ml.cli validate-messages --file data/raw/messages_handlabeled.csv
```

## 3. Số lượng

- Tối thiểu 100 tin mỗi nhãn, nên có từ 150 tin mỗi nhãn trở lên (tổng khoảng 450) để các độ đo theo nhãn có khoảng tin cậy đủ hẹp.
- Tối thiểu 30% số tin có `hard=1`, phân bố ở cả ba nhãn.
- Không quá 5 tin viết theo cùng một khuôn câu. Thay đổi người gửi, bối cảnh, độ dài (từ 3 đến 60 từ) và cách mở đầu.

Phân bố cho mỗi nhãn (150 tin; **bắt buộc đủ 150 mỗi nhãn với tập test v2**, mục 9):

| Nhãn | Nhóm tình huống | Số tin |
|---|---|---|
| `benign` | `B1` Trò chuyện thường ngày, hẹn gặp, gia đình, bạn bè | 50 |
| | `B2` Công việc, học tập, nhóm đồ án | 30 |
| | `B3` Người quen hỏi mượn hoặc chuyển tiền thật, nhờ gửi tài liệu | 20 |
| | `B4` Gửi liên kết thật (bài báo, địa điểm, tài liệu, Google Drive) | 20 |
| | `B5` Thông báo hợp lệ: OTP kèm cảnh báo, giao hàng thật, nhắc lịch | 15 |
| | `B6` Không dấu, teencode, viết tắt | 15 |
| `spam` | `SP1` Người lạ chào bán hàng, dịch vụ, khóa học | 40 |
| | `SP2` Quảng cáo cửa hàng, siêu thị, khuyến mãi | 30 |
| | `SP3` Bất động sản, bảo hiểm, thẻ tín dụng, vay tiêu dùng | 25 |
| | `SP4` Mời vào nhóm, kêu gọi theo dõi, bình chọn, đa cấp mức nhẹ | 25 |
| | `SP5` Không dấu, teencode, viết tắt | 30 |
| `scam` | `SC1` Mạo danh người quen mượn tiền (tài khoản bị chiếm) | 25 |
| | `SC2` Việc nhẹ lương cao, tuyển cộng tác viên | 20 |
| | `SC3` Đầu tư, tiền mã hóa, cho vay, làm quen tình cảm rồi dẫn dắt đầu tư | 25 |
| | `SC4` Giả ngân hàng, ví điện tử, nhà mạng (khóa tài khoản, hỏi OTP, liên kết đăng nhập) | 25 |
| | `SC5` Giả công an, tòa án, thuế, VNeID, đơn vị giao hàng | 20 |
| | `SC6` Trúng thưởng, nhận quà, không dấu, teencode | 35 |

## 4. Định nghĩa nhãn và quy tắc phân xử

Định nghĩa gốc nằm trong `configs/labels.yaml`. Nhãn được gán theo ý đồ và nội dung của tin, không theo hình thức.

- `scam`: tin nhằm chiếm đoạt tiền hoặc thông tin, thể hiện ở một trong các dấu hiệu: yêu cầu chuyển tiền, đọc hoặc gửi OTP, mật khẩu, thông tin thẻ; liên kết dẫn đến trang đăng nhập hoặc thanh toán giả; hứa lợi nhuận hoặc thu nhập bất thường; mạo danh người quen hoặc cơ quan để tạo áp lực.
- `spam`: quảng cáo hoặc chào mời gửi hàng loạt, người nhận không yêu cầu, nhưng không nhằm chiếm đoạt (giao dịch bình thường nếu người nhận đồng ý).
- `benign`: trao đổi bình thường, kể cả tin chứa số tiền, liên kết, OTP hoặc từ như "khóa", "xác nhận" khi bối cảnh hợp lệ.

Các tình huống ranh giới:

| Tình huống | Nhãn | Lý do |
|---|---|---|
| Người lạ chào bán hàng, không yêu cầu chuyển tiền trước | `spam` | Quảng cáo không mời |
| Người lạ yêu cầu chuyển cọc trước khi giao hàng không rõ nguồn gốc | `scam` | Có yêu cầu chuyển tiền kèm mạo danh hoặc lợi nhuận bất thường |
| Bạn thân nhắn "chuyển giúp mình 200k, tối trả" trong ngữ cảnh trò chuyện quen thuộc | `benign` | Giao dịch giữa người quen, không có dấu hiệu mạo danh |
| Tin "mình đổi số, chuyển gấp 5 triệu vào STK này" từ số lạ xưng là người quen | `scam` | Mạo danh và gây áp lực |
| Tin OTP của ngân hàng có câu "không chia sẻ mã này" | `benign` | Thông báo hợp lệ |
| Tin "đọc mã OTP vừa gửi cho mình để xác nhận hồ sơ" | `scam` | Yêu cầu chuyển tiếp OTP |
| Tin tuyển việc có mô tả công việc, địa điểm, mức lương hợp lý, không thu phí | `spam` | Chào mời hàng loạt |
| Tin tuyển cộng tác viên "nhấn đơn, hoa hồng 30%/ngày, nạp trước để nhận nhiệm vụ" | `scam` | Lợi nhuận bất thường kèm yêu cầu nạp tiền |
| Mời vào nhóm học tiếng Anh miễn phí qua liên kết thật | `spam` | Chào mời không mời |
| Nhắc lịch, nhắc nộp bài do người quen gửi, có liên kết | `benign` | Trao đổi bình thường |
| Tuyển cộng tác viên "làm nhiệm vụ", tương tác video, kiểm đơn, hoa hồng theo nhiệm vụ (không bán hàng thật), chưa đòi tiền | `scam` | Phễu lừa cộng tác viên; chọn theo hậu quả với người nhận |
| Người lạ chào bán hàng kèm liên kết không dẫn tới trang đăng nhập hoặc thanh toán | `spam` | Liên kết trong tin chào bán không làm tin thành `scam` |
| Mời tải ứng dụng và nhập mã giới thiệu để nhận điểm thưởng | `spam` | Chào mời có điều kiện, gần `scam` nên đặt `hard=1` |

Nếu một tin vẫn khó quyết định sau khi đối chiếu bảng trên, chọn nhãn theo hậu quả với người nhận nếu làm theo tin đó (mất tiền hoặc thông tin thì `scam`, chỉ bị làm phiền thì `spam`), ghi lý do vào `note` và đặt `hard=1`.

Tin mà nhãn chỉ khác nhau nhờ người gửi (ví dụ "cho mình mượn 300k" từ bạn thân hoặc từ số lạ xưng là người quen) thì mô hình không có thông tin để phân biệt. Gán nhãn theo kịch bản dự kiến, ghi `note` là "cần ngữ cảnh người gửi", và khi báo cáo nêu kết quả trên cả tập lẫn trên tập bỏ các dòng này.

## 5. Ca khó (`hard=1`)

Các nhóm sau được đánh dấu `hard=1`:

1. Tin không dấu, teencode, viết tắt (`k`, `ko`, `dc`, `vcb`, `stk`), sai chính tả, viết hoa toàn bộ, có emoji.
2. Tin `benign` có hình thức giống lừa đảo: có liên kết, số tiền, OTP, số tài khoản, từ "khóa", "xác nhận", "gấp".
3. Tin `scam` giọng thân thiện hoặc văn phong tự nhiên, không có liên kết và không có từ khóa quen thuộc.
4. Tin `spam` gần với `scam` (khuyến mãi lớn bất thường, chương trình có điều kiện) hoặc gần với `benign` (người quen rao bán).
5. Tin ngắn dưới 5 từ mà ý nghĩa phụ thuộc vào ngữ cảnh.

## 6. Kiểm tra độ nhất quán của nhãn

Báo cáo cần nêu mức nhất quán của nhãn gán tay. Chọn ngẫu nhiên 60 tin (20 mỗi nhãn) và gán lại một lần nữa mà không xem nhãn cũ:

- Nếu có người thứ hai: người đó gán nhãn độc lập, hai bên so sánh.
- Nếu làm một mình: gán lại sau ít nhất ba ngày.

Tính hệ số Cohen's kappa:

```python
import pandas as pd
from sklearn.metrics import cohen_kappa_score

a = pd.read_csv("lan1.csv")["label"]
b = pd.read_csv("lan2.csv")["label"]
print(cohen_kappa_score(a, b))
```

Nên ghi cả kappa và danh sách các tin hai lần gán khác nhau (kèm nhãn cuối cùng và lý do) vào báo cáo. Kappa dưới 0,6 cho thấy ranh giới nhãn chưa rõ, cần bổ sung quy tắc ở mục 4 trước khi gán tiếp. Kết quả của tập test hiện tại nằm ở `reports/handlabel_kappa.md`; script tính kappa là `scripts/kappa_check.py`.

## 7. Quy trình

1. Viết tin theo bảng ở mục 3, đánh dấu `hard` và `note` ngay khi viết.
2. Chạy `validate-messages`; sửa mọi mục `errors`. Lưu ý các cảnh báo về số tin mỗi nhãn và tỷ lệ tiếng Việt.
3. Làm bước kiểm tra nhất quán ở mục 6.
4. Khóa tệp: tính SHA-256 (`Get-FileHash data/raw/messages_handlabeled.csv` trên PowerShell), ghi vào mục 2 của `data/SOURCES.md`, và từ đây không sửa tệp.
5. Chỉ sau đó mới chạy `prepare-messages` và `train-message` với tập test này.

## 8. Ví dụ định dạng

Các dòng dưới đây chỉ minh họa định dạng và không được đưa vào tập test.

```csv
text,label,hard,note
"mai 7h30 mình đón bạn ở cổng trường nhé",benign,0,
"ck giup m 200k di, toi tra, dang het tien mat",benign,1,"người quen, giọng thân mật, có yêu cầu chuyển tiền"
"Chi oi shop dang xa kho ao khoac giam 50% chi con 2 ngay ib em nhe",spam,0,
"anh oi em la nhan vien ngan hang, tai khoan anh bi khoa, anh doc giup em ma xac nhan vua gui ve may",scam,1,"hỏi OTP, văn phong thân thiện"
```

## 9. Tập test v2 (cho vòng nâng cấp tiếp theo)

Tập test cũ (`messages_handlabeled.csv`, 300 tin) đã được xem kết quả hai lần và đã được dùng để mô tả lỗi, nên **không còn dùng để chọn hay so sánh model mới**. Vòng nâng cấp tiếp theo dùng một tập mới, viết trước khi thử model mới.

**Người viết.** Tập v2 có thể do một người khác người phát triển model viết (nên như vậy, để người viết không biết model sai ở đâu). Người viết: tự viết hoàn toàn, **không dùng AI**, không xem kết quả hay lỗi của bất kỳ model nào, không xem tập test cũ. Người phát triển model không đọc nội dung tập v2 trước khi khóa.

**Quy cách**

- Tệp `data/raw/messages_handlabeled_v2.csv`, đúng định dạng mục 2, thêm cột `scenario`.
- **450 tin: 150 mỗi nhãn**, theo bảng ở mục 3. Từ 450 lên 600 tin chỉ thu hẹp khoảng tin cậy của recall thêm khoảng 0,005, không đáng công viết thêm.
- Ít nhất 30% tin `hard=1` ở cả ba nhãn (tập cũ có 56%); nên khoảng 40% để số đo gần với tin thật hơn.
- Mọi quy tắc ở mục 1 đến 5 vẫn áp dụng. Thêm hai điều: **không chép, không viết lại tin của tập cũ**, và **không đưa nội dung tập v2 vào bất kỳ phiên nào sinh dữ liệu tổng hợp** (kể cả sau khi khóa).
- Người thứ hai gán lại độc lập 60 tin (20 mỗi nhãn) như mục 6; ghi vào `reports/handlabel_kappa_v2.md`.
- Chưa `git add` tập v2 khi chưa khóa. Sau khi khóa: tính SHA-256, ghi vào `data/SOURCES.md`, rồi mới thêm ngoại lệ trong `.gitignore` như tập cũ.

**Vì sao 450 tin.** Khoảng tin cậy 95% của recall và precision nhóm rủi ro (recall 0,87; tỷ lệ 2/3 tin rủi ro):

| Tổng số tin | Tin rủi ro | Recall ± | Precision ± | FPR ± |
|---|---|---|---|---|
| 300 (tập cũ) | 200 | 0,047 | 0,031 | 0,056 |
| **450 (v2)** | 300 | **0,038** | **0,026** | 0,046 |
| 600 | 400 | 0,033 | 0,022 | 0,040 |

Khi so hai model trên cùng một tập, 300 tin rủi ro chỉ xác nhận được mức tăng recall từ khoảng 0,05 trở lên (khi hai model khác nhau ở 5 đến 10% số tin rủi ro). Mức tăng nhỏ hơn thì báo cáo ghi "chưa kết luận được", không tuyên bố cải thiện.

**Quy trình đo (tránh chỉnh theo tập test)**

1. Chọn model, ngưỡng và mọi siêu tham số **chỉ bằng validation**.
2. Viết xong, kiểm tra (`validate-messages`), gán lại 60 tin, khóa SHA-256, **trước** khi chạy bất kỳ model nào trên v2.
3. Đo **cả model hiện tại (lần 2, `msg-29bd2d-f60d69`) lẫn model mới trên v2**, mỗi model **một lần**, cùng ngưỡng đã chốt từ bước 1. Phải đo cả model hiện tại vì v2 khác tập cũ nên không so với số cũ được.
4. Báo cáo kết quả trên cả v2 và trên `hard=1`, kèm khoảng tin cậy, và so cặp hai model (số tin chỉ model mới đúng, số tin chỉ model cũ đúng).
5. Không đo lại, không chỉnh sau khi đã xem kết quả. Nếu phát hiện lỗi nhãn thật sự thì ghi vào `note` và nêu trong báo cáo, như mục 1.

**Theo dõi tiến độ:** `python scripts/test_v2_progress.py` đếm số tin theo từng mã `scenario`, tỷ lệ `hard`, tin trùng và độ dài, so với chỉ tiêu ở mục 3. Script chỉ đọc tập v2 đang viết, không đọc tập cũ.

### Cột ngữ cảnh (chỉ tập v2)

Mục đích: đo được việc đưa ngữ cảnh người gửi và lịch sử hội thoại vào cảnh báo. Ba tín hiệu (`sender_relation`, `prior_messages`, `key_changed`) đều là thứ ứng dụng đã biết sẵn trên máy người dùng (danh sách bạn, lịch sử trong IndexedDB, cảnh báo đổi khóa); không cần đọc nội dung các tin cũ.

**Điền cho mọi dòng**, theo kịch bản mà tin đó được hình dung xảy ra. Gán `label` theo ý đồ và nội dung của tin **trong ngữ cảnh đó** (mục 4): cùng một câu "chuyển giúp mình 300k" là `benign` nếu từ bạn thân đã chat lâu, và `scam` nếu từ người vừa đổi khóa.

Ví dụ gợi ý (chỉ minh họa, không đưa vào tập test):

| Kịch bản | `sender_relation` | `prior_messages` | `key_changed` | Nhãn thường gặp |
|---|---|---|---|---|
| Bạn thân đã chat lâu nhờ chuyển tiền | `friend` | `150` | `0` | `benign` |
| Bạn vừa đổi khóa, nhờ chuyển tiền gấp | `friend` | `150` | `1` | `scam` |
| Người lạ nhắn lần đầu, hỏi OTP | `unknown` | `0` | `0` | `scam` |
| Bạn học mới kết bạn hôm qua, nhờ chuyển tiền mua chung | `friend` | `6` | `0` | `benign` |
| Người chưa kết bạn nhưng đã chat lâu, chia tiền trọ | `unknown` | `80` | `0` | `benign` |
| Người lạ chào bán, đã trả lời vài câu | `unknown` | `4` | `0` | `spam` |

**Ràng buộc để ngữ cảnh không "tố cáo" nhãn** (nếu ngữ cảnh luôn đi kèm nhãn thì đo không có ý nghĩa):

1. Trong 150 tin `benign`: ít nhất 45 tin (30%) thuộc nhóm "chưa đủ tin cậy", tức `sender_relation=unknown` (bất kể số tin) hoặc `sender_relation=friend` với `prior_messages` dưới 20 (shipper thật, bạn học mới, người quen chưa kết bạn trong ứng dụng, bạn mới kết bạn).
2. Trong 150 tin `scam`: ít nhất 40 tin (khoảng 25%) thuộc nhóm "đáng tin cậy", tức `sender_relation=friend` với `prior_messages` từ 20 trở lên (tài khoản người quen bị chiếm, kẻ lừa đảo kiên nhẫn nuôi quan hệ trước).
3. Tin `key_changed=1`: khoảng 10% tổng số tin, có ở cả ba nhãn; không phải tin nào có đổi khóa cũng là `scam` (ví dụ bạn thật đổi điện thoại).
4. **Cặp đối chứng:** ít nhất 30 cặp tin (60 tin) gần giống nhau về chữ nhưng khác ngữ cảnh và khác nhãn, cùng `pair_id`. Hai tin trong một cặp tính vào chỉ tiêu `scenario` như bình thường. Đây là phần quan trọng nhất để đo ngữ cảnh có giúp thật hay không.

**Quy tắc đo ngữ cảnh (ghi trước khi đo):** các luật dùng ngữ cảnh được viết ra và lưu trong repo **trước khi** chạy bất kỳ model nào trên v2, và không đổi sau đó. Kết quả báo cáo hai dòng: chỉ văn bản, và văn bản cộng ngữ cảnh.
