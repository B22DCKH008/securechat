# Hạn chế và hướng phát triển

Phần này liệt kê các hạn chế của SecureChat tại thời điểm nộp (01/12/2026). Mỗi mục nêu rõ hạn chế là gì, vì sao còn, ảnh hưởng đến người dùng và hướng khắc phục. Các hạn chế được chia thành bốn nhóm: bảo mật và quyền riêng tư, mô hình AI, chức năng và khả năng mở rộng, đánh giá và kiểm thử.

## 1. Bảo mật và quyền riêng tư

**1.1. Thư viện mã hóa chưa được kiểm toán độc lập.** Mã hóa đầu-cuối dùng thư viện Signal Protocol bằng TypeScript của cộng đồng, chưa có kiểm toán bảo mật độc lập, giấy phép GPL-3.0. Nhóm đã chặn một lỗi kiểm tra danh tính phát hiện được trong quá trình tích hợp, nhưng không thể đảm bảo không còn lỗi khác. Ngoài ra, người dùng vẫn phải tin máy chủ ở hai điểm: mã JavaScript mà máy chủ phát cho trình duyệt, và lần ghim khóa đầu tiên của mỗi người. Hướng khắc phục: kiểm toán thư viện, đóng gói ứng dụng thành bản cài đặt có chữ ký thay cho trang web.

**1.2. Dữ liệu cục bộ không được mã hóa.** Khóa riêng và nội dung tin đã giải mã được lưu trong IndexedDB của trình duyệt ở dạng rõ. Người có quyền truy cập máy, hoặc khai thác được lỗ hổng XSS, đều đọc được. Mã hóa kho cục bộ cần một khóa sinh từ mật khẩu và buộc người dùng nhập mật khẩu mỗi lần mở ứng dụng, nên chưa được thực hiện. Khi đăng xuất thông thường, khóa và lịch sử vẫn được giữ trên máy; chỉ chức năng "Đăng xuất và xóa dữ liệu trên máy này" mới xóa. Phiên đăng nhập lưu ở `sessionStorage`, mất khi đóng tab.

**1.3. Một số dữ liệu không được mã hóa đầu-cuối.** Ảnh đại diện, ảnh nhóm và tên gợi nhớ lưu ở máy chủ và máy chủ đọc được. Đây là đánh đổi có chủ đích: ảnh đại diện và ảnh nhóm vốn là dữ liệu công khai với người trong nhóm, còn tên gợi nhớ lưu trên máy chủ để dùng được trên nhiều trình duyệt. Hướng khắc phục: chuyển tên gợi nhớ vào bản sao lưu đã mã hóa.

**1.4. Máy chủ vẫn thấy siêu dữ liệu.** Máy chủ biết ai nhắn với ai, thời điểm gửi, kích thước bản mã, thành viên và tên nhóm. Mã hóa đầu-cuối chỉ che nội dung, không che các thông tin này.

**1.5. Sao lưu phụ thuộc vào mật khẩu người dùng.** Bản sao lưu được mã hóa trên máy bằng mật khẩu (PBKDF2-SHA256 600.000 vòng, AES-256-GCM) rồi lưu trên máy chủ. Hệ quả: (a) quên mật khẩu thì không thể lấy lại, vì máy chủ không biết mật khẩu; (b) mật khẩu tối thiểu chỉ 8 ký tự, nên mật khẩu ngắn có thể bị dò ngoại tuyến nếu bản sao lưu bị lộ. Người dùng được khuyến nghị dùng mật khẩu dài.

**1.6. Một thiết bị hoạt động cho mỗi tài khoản.** Tài khoản chỉ có một bộ khóa có hiệu lực. Đăng nhập cùng tài khoản ở trình duyệt khác mà không khôi phục từ bản sao lưu sẽ thay khóa; người đang trò chuyện sẽ thấy thông báo "vừa đổi thiết bị" và tin cũ gửi cho bộ khóa trước không đọc lại được ở máy mới. Tin do chính người dùng gửi từ thiết bị khác cũng không đọc lại được. Lịch sử cũ trên máy chủ không dùng để dựng lại hội thoại, vì tin đã đi qua cơ chế ratchet của Signal không giải mã lại được. Hướng khắc phục: hỗ trợ nhiều thiết bị (mỗi thiết bị một bản mã).

## 2. Mô hình AI

**2.1. Cảnh báo chỉ là gợi ý.** Hai mô hình chạy ngay trong trình duyệt, nội dung chat không gửi ra dịch vụ ngoài. Mô hình có thể sai: "không thấy dấu hiệu" không có nghĩa là an toàn. Vì vậy giao diện không bao giờ hiển thị chữ "an toàn"; tin chưa được kiểm tra hoặc kiểm tra lỗi hiển thị dòng "Chưa kiểm tra được tin này".

**2.2. Mô hình tin nhắn còn bỏ sót lừa đảo.** Mô hình tin nhắn (TF-IDF kết hợp hồi quy logistic, ba nhãn: bình thường, spam, lừa đảo) ở bản của vòng 2 đạt precision 0,951 và recall 0,870 cho nhóm rủi ro trên tập test 300 tin, đạt tiêu chí đề ra (precision ≥ 0,90 và recall ≥ 0,80); 16/100 tin lừa đảo bị xếp là bình thường, loại lỗi nặng nhất. **Từ vòng 3, model đang dùng là bản huấn luyện thêm 1.116 tin chat tổng hợp (`msg-29bd2d-90790e`), và con số trên không áp dụng cho bản này:** bản mới đo đúng một lần trên tập test v2 (450 tin do một thành viên khác của nhóm viết): **precision 0,971, recall rủi ro 0,680, recall scam 0,700, không đạt tiêu chí recall ≥ 0,80**, và không tách được khỏi bản cũ (cùng recall 0,680; khoảng tin cậy các chênh lệch đều chứa 0). Số trên validation (recall 0,931) lạc quan. Xem `docs/bao-cao-ml-vong3.md` và `ml/model_card.md` mục 7.11. Dữ liệu huấn luyện chủ yếu là SMS tiếng Việt, còn tập test là tin chat tự gán nhãn, nên có chênh lệch miền dữ liệu. Mô hình chỉ hỗ trợ tiếng Việt.

**2.3. Số đo lần 2 không hoàn toàn độc lập.** Tập test gán tay đã được dùng để đánh giá hai lần huấn luyện. Để giữ kết quả đáng tin, nhóm áp dụng các quy tắc: khóa tập test bằng mã SHA-256, không chỉnh mô hình hay ngưỡng theo tập test, chỉ chọn trên tập validation, và không thực hiện vòng huấn luyện thứ ba trên tập test cũ. Dù vậy, vì tập này đã được xem qua một lần, số đo của lần 2 không thể coi là độc lập tuyệt đối. Nâng cấp tiếp theo cần tập test v2 mới (đã có quy cách, đang chờ gán nhãn) và chỉ đo một lần ở cuối.

**2.4. Mô hình URL chưa đạt tiêu chí.** Mô hình URL (26 đặc trưng cú pháp và hồi quy logistic) có recall 0,604 trên dữ liệu cùng nguồn (PhiUSIIL) nhưng chỉ 0,099 trên dữ liệu khác nguồn (PhishVN) tại tỉ lệ dương tính giả 1%. Do đó `meetsBar = false` và giao diện không được trình bày nó như một bộ lọc đáng tin. Nhóm đã thử rừng ngẫu nhiên (recall khác nguồn 0,185, tốt nhất) và n-gram ký tự (recall trên validation 0,225, dưới mục tiêu 0,40 nên dừng). Ở vòng 3, thử thêm đặc trưng riêng cho Việt Nam (tên ngân hàng, ví điện tử, tên miền nhái, đuôi tên miền lạm dụng), tăng trọng số PhishVN, cây quyết định GBDT và n-gram ký tự ghép (5 cấu hình): recall chéo nguồn trên validation tăng từ 0,128 lên tốt nhất 0,288, **vẫn dưới mục tiêu 0,40**. Người thực hiện vẫn quyết định đưa cấu hình tốt nhất vào ứng dụng; đo trên tập test đúng một lần sau khi chốt, recall chéo nguồn là 0,298 (bản trước 0,099) với tỉ lệ cảnh báo nhầm 0,24%, **nghĩa là vẫn bỏ sót khoảng 70% URL phishing từ nguồn khác, `meetsBar = false`, và giao diện không trình bày nó như bộ lọc đáng tin**. Validation chéo nguồn chỉ có 24 URL phishing thuộc tầng nhãn tin cậy, phần còn lại là nhãn độ tin cậy thấp; `test_cross` đã bị xem nhiều lần nên số đo trên đó không phải ước lượng độc lập. Nguyên nhân chính: dữ liệu huấn luyện bị nguồn PhiUSIIL áp đảo dù đã thêm dữ liệu PhishVN. Hướng khắc phục: tăng trọng số dữ liệu Việt Nam, thêm đặc trưng riêng cho Việt Nam (tên ngân hàng, ví điện tử trong tên miền, tên miền nhái, đuôi tên miền hay bị lạm dụng).

**2.4b. Model URL cảnh báo nhầm gần như mọi link hợp lệ có đường dẫn (phát hiện 01/12/2026, ở cả bản cũ lẫn bản mới).** Thử trên mẫu tự lập 160 URL (40 tên miền phổ biến như google.com, vnexpress.net, vietcombank.com.vn, zalo.me, shopee.vn, github.com, mỗi tên miền 4 dạng): link gốc không `www` (`https://google.com`) **không bị cảnh báo (0/40)**; link gốc có `www` bị cảnh báo 18/40 (bản mới) và 37/40 (bản cũ); link **có đường dẫn bị cảnh báo 40/40** ở cả hai bản; ngay cả `https://google.com/` có dấu gạch chéo cuối cũng bị cảnh báo. Tổng: bản mới 97/160 (61%), bản cũ 117/160 (73%). Nguyên nhân khả dĩ (chưa kiểm chứng): dữ liệu huấn luyện PhiUSIIL có link hợp lệ chủ yếu ở dạng gốc, link lừa đảo thường có đường dẫn, nên model học "có đường dẫn nghĩa là đáng ngờ". Mẫu này tự lập, không phải mẫu ngẫu nhiên các link người dùng thật nên **không dùng để ước tính tỉ lệ thật**; con số FPR 0,24% trên `test_cross` đo trên link hợp lệ của PhishVN, một phân bố khác. Hệ quả cho người dùng: link thường gặp (bài báo, tài liệu, trang sản phẩm) có thể hiện cảnh báo "link đáng ngờ" dù hợp lệ. Giao diện coi đó là gợi ý, không chặn tin. **Biện pháp (quyết định 01/12/2026):** thêm danh sách khoảng 110 tên miền nổi tiếng được bỏ qua model (`frontend/src/ai/features/trustedDomains.ts`, kiểm tra trong `tests/ai/trustedDomains.test.ts`). Chỉ khớp link `https://` tới đúng tên miền hoặc `www.` + tên miền, không userinfo, không cổng lạ; **không** nhận tên miền con như `docs.google.com`, `sites.google.com`, `*.github.io` vì ở đó người dùng tự đăng nội dung, kể cả trang lừa đảo. Đây không sửa model, và danh sách không bao quát mọi link hợp lệ: link hợp lệ thuộc tên miền ngoài danh sách vẫn có thể bị cảnh báo nhầm. Link thuộc tên miền trong danh sách vẫn có thể dẫn tới nội dung xấu (chuyển hướng mở, bài đăng hay hồ sơ do người dùng tạo); danh sách chỉ có nghĩa là "tên miền này nổi tiếng", giao diện không hiện chữ "an toàn". Chưa đo lại tỉ lệ cảnh báo nhầm trên mẫu link thật sau khi có danh sách.

**2.5. Mô hình ngôn ngữ lớn không mang lại cải thiện trong khuôn khổ chạy trên trình duyệt.** Phương án PhoBERT bị loại vì cần GPU để huấn luyện và bộ tách từ chạy bằng Java không chạy được trong trình duyệt. Phương án multilingual-e5-small đã được thử ở vòng 3: nén xuống 25,4 MB (cắt từ vựng, bỏ 6 tầng, tối đa 64 token, int8), chạy được trong trình duyệt với độ trễ p95 305 ms trên máy chậm giả lập; nhưng kém model TF-IDF cả trên chat (recall `scam` 0,796 so với 0,889) lẫn SMS thật (0,858 so với 0,953), và nhánh ghép hai model chỉ hơn +0,019 (dưới ngưỡng +0,03 đặt trước). Vì vậy giữ TF-IDF. Kết luận áp dụng cho cấu hình nhỏ chạy được trên trình duyệt, không cho e5 bản đầy đủ (quá chậm). Chi tiết: `docs/bao-cao-ml-vong3.md`.

**2.6. Lớp cảnh báo theo ngữ cảnh người gửi có lỗ hổng.** Lớp này nâng cảnh báo khi tin nhắc đến tiền hoặc mã mà người gửi chưa là bạn, mới nhắn dưới 20 tin, hoặc vừa đổi khóa trong 7 ngày. Kẻ lừa đảo có thể "làm quen trước": nhắn đủ 20 tin vô hại (số tin đếm cả hai chiều và cả trước lúc kết bạn) rồi mới xin tiền, khi đó dấu ngữ cảnh không hiện. Hướng cải thiện là chỉ đếm tin người đó gửi sau lúc kết bạn; chưa làm vì sẽ đổi định nghĩa của luật đã được đặt trước khi đo trên tập test v2.

**2.7. Một số tin không có kết quả kiểm tra.** Link thứ sáu trở đi trong một tin không được kiểm tra (giao diện có báo). Tin nhận trước khi có cơ chế "chưa xét", hoặc vừa khôi phục từ bản sao lưu cũ, không có kết quả AI nên không hiển thị dòng "Chưa kiểm tra được".

**2.8. Chi phí chạy trên máy người dùng.** Mô hình nạp lần đầu mất khoảng 4,2 giây trên máy chậm (giả lập CPU chậm 6 lần, mạng Fast 4G); mỗi lần gửi tin chậm thêm khoảng 52–58 ms ở p95 trong điều kiện đó, và khoảng 1,5 ms trên máy thường. Nếu nạp chưa xong, tin được xử lý như "chưa kiểm tra được" thay vì chờ.

## 3. Chức năng và khả năng mở rộng

**3.1. Nhóm dùng mã hóa từng cặp.** Gửi một tin vào nhóm là gửi một bản mã riêng cho mỗi thành viên, nên nhóm giới hạn 32 thành viên. Hướng khắc phục: Sender Keys, và về lâu dài là giao thức MLS. Mã an toàn trong nhóm mới hiện cho người đầu tiên có khóa mới.

**3.2. Một số thông tin cập nhật theo chu kỳ, chưa theo thời gian thực.** Lời mời kết bạn và trạng thái trực tuyến được hỏi lại định kỳ (lần lượt 15 giây và 8 giây). Có thể làm theo thời gian thực qua kênh sự kiện đã có, nhưng thay đổi này đụng đến hai phân hệ backend do thành viên khác phụ trách nên chưa thực hiện.

**3.3. Tìm người đánh đổi giữa tiện lợi và riêng tư.** Tìm theo từ khóa từ 1 ký tự giúp dễ kết nối nhưng cho phép người đã đăng nhập liệt kê gần hết danh bạ, mỗi lần tối đa 50 kết quả. Tìm theo từ khóa ở giữa tên không dùng được chỉ mục, nên danh bạ lớn cần chỉ mục `pg_trgm`.

**3.4. Xóa và ghim chỉ ở phía mình.** Các thao tác này lưu cục bộ và không ảnh hưởng người kia (không có "thu hồi tin"). Thùng rác tự xóa sau 2 ngày dựa vào đồng hồ của máy.

**3.5. Hạ tầng chưa chịu lỗi.** Hệ thống chạy hai bản backend, một Postgres, một broker Kafka. Chưa có bộ cân tải và chuyển dự phòng, bản sao Postgres, hay cụm Kafka nhiều broker; chưa có kiểm thử gây lỗi. Tin nhắn được định tuyến bằng cách phát tới mọi bản backend thay vì gửi có đích. Các hướng này đã được cân nhắc cho phát triển tiếp.

**3.6. Giới hạn tần suất.** Mỗi người dùng bị giới hạn 20 yêu cầu mỗi giây. Giao diện đã gộp các lần tải lặp (ví dụ danh sách thành viên nhóm) để không chạm giới hạn trong sử dụng bình thường.

## 4. Đánh giá và kiểm thử

**4.1. Phạm vi thử nghiệm giao diện.** Giao diện chỉ được thử trên Chrome (kể cả chế độ không giao diện) trên máy tính; chưa thử Firefox, Safari hay điện thoại thật. Lighthouse chỉ đo trang đăng nhập (hiệu năng 84 trên điện thoại giả lập, 100 trên máy tính), chưa đo các màn hình sau đăng nhập.

**4.2. Độ bao phủ kiểm thử không đều.** Test đơn vị đạt 396/396, độ bao phủ dòng 60,9% (đo ngày 30/11/2026). Lớp mã hóa (91,7%), AI (80,4%) và truyền tin (72,0%) được kiểm thử kỹ nhất. Các trang và hộp thoại sao lưu không có test đơn vị mà được kiểm bằng kịch bản Chrome; phần bạn bè và tìm người ít được kiểm thử nhất.

**4.3. Chưa đánh giá với người dùng thật.** Chưa có khảo sát khả năng sử dụng hay đo tỉ lệ người dùng làm theo hoặc bỏ qua cảnh báo. Hiệu quả thực tế của cảnh báo trong việc ngăn lừa đảo chưa được kiểm chứng ngoài các chỉ số trên tập test.

**4.4. Chưa chạy đầy đủ với Kafka trong mọi lần kiểm thử.** Các kiểm thử tự động hằng ngày chạy với đường chuyển tin qua Redis để tiết kiệm tài nguyên; nên chạy lại toàn bộ trên Kafka trước khi bảo vệ.

## 5. Tóm tắt hướng phát triển

| Ưu tiên | Việc | Lý do |
| --- | --- | --- |
| Cao | ~~Tập test v2, đo một lần cho mô hình mới~~ (đã đo 01/12/2026) → tăng recall trên chat thật: thêm dữ liệu chat thật, sát miền test v2 | Recall rủi ro hiện 0,680 so với mục tiêu 0,80 |
| Cao | Mô hình URL: tăng dữ liệu Việt Nam, đặc trưng riêng | Mô hình URL hiện chưa đạt tiêu chí |
| Cao | Chỉ đếm tin sau lúc kết bạn cho luật ngữ cảnh | Đóng lỗ hổng "làm quen trước" |
| Trung bình | Mã hóa kho dữ liệu cục bộ; chuyển tên gợi nhớ vào bản sao lưu | Giảm lộ dữ liệu khi mất máy hoặc bị XSS |
| Trung bình | Đa thiết bị, Sender Keys cho nhóm | Bỏ giới hạn một thiết bị và 32 thành viên |
| Trung bình | Lời mời kết bạn theo thời gian thực | Trải nghiệm tốt hơn |
| Thấp | Cân tải, chuyển dự phòng, bản sao Postgres, Kafka nhiều broker, kiểm thử gây lỗi | Chịu lỗi khi triển khai thật |
| Thấp | Kiểm toán thư viện mã hóa; thử trên trình duyệt và điện thoại khác | Độ tin cậy và phạm vi hỗ trợ |
