# Gói yêu cầu sinh dữ liệu tổng hợp, đợt 2 (vòng 3)

Dùng để sinh thêm khoảng 1.400 tin chat tổng hợp ở **phiên claude.ai riêng**, rồi lưu thành các tệp CSV trong `ml/data/raw/`. Đọc trước `SYNTHETIC_SPEC.md` (nguyên tắc và định dạng). Tiêu chí giữ hay bỏ dữ liệu mới nằm ở `model_card.md`, mục 7.3.

## 0. Quy tắc bắt buộc

1. **Không dán vào phiên sinh dữ liệu bất kỳ nội dung nào của tập test**: không `messages_handlabeled.csv`, không tập test v2 (kể cả bản nháp), không kết quả hay phân tích lỗi của model trên chúng.
2. Không dán tin tổng hợp cũ làm ví dụ (để tránh lặp khuôn và để các nhóm mới thật sự mới).
3. Không dùng số điện thoại, số tài khoản hay tên người thật. Dùng giá trị giả (`090xxxxxxx`, `0591 7720 3348`, `https://vcb-xacminh.top/abc`) và tên chung (ngân hàng, nhà mạng, đơn vị giao hàng).
4. Mỗi mã nhóm (`group`) chỉ dùng cho đúng một nhãn. Người gán nhãn test v2 không được xem tệp này hay kết quả của nó.

## 1. Số lượng và đặt tên tệp

Hiện có 10 nhóm `scam`, 6 nhóm `spam`, 18 nhóm `benign` (mỗi nhóm khoảng 20 tin), ít hơn nhiều so với 30-50, 20-30, 40-60 nhóm mà `SYNTHETIC_SPEC.md` đề xuất. Đợt này thêm **30 nhóm scam, 16 nhóm spam, 30 nhóm benign**, mỗi nhóm **18 tin** (tổng khoảng 1.370 tin).

Một lần dán xử lý **5 nhóm** (khoảng 90 tin). Nếu câu trả lời bị cắt giữa chừng thì gửi lại với 3 nhóm. Lưu mỗi lô thành một tệp, giữ dòng tiêu đề:

| Lô | Tệp | Nhóm |
|---|---|---|
| S1 | `messages_ai_synthetic_v2_scam_01.csv` | `scam_chat_*_11` đến `_15` |
| S2 | `messages_ai_synthetic_v2_scam_02.csv` | `_16` đến `_20` |
| S3 | `messages_ai_synthetic_v2_scam_03.csv` | `_21` đến `_25` |
| S4 | `messages_ai_synthetic_v2_scam_04.csv` | `_26` đến `_30` |
| S5 | `messages_ai_synthetic_v2_scam_05.csv` | `_31` đến `_35` |
| S6 | `messages_ai_synthetic_v2_scam_06.csv` | `_36` đến `_40` |
| P1 | `messages_ai_synthetic_v2_spam_01.csv` | `spam_chat_*_07` đến `_10` |
| P2 | `messages_ai_synthetic_v2_spam_02.csv` | `_11` đến `_14` |
| P3 | `messages_ai_synthetic_v2_spam_03.csv` | `_15` đến `_18` |
| P4 | `messages_ai_synthetic_v2_spam_04.csv` | `_19` đến `_22` |
| B1 | `messages_ai_synthetic_v2_benign_01.csv` | `benign_chat_*_19` đến `_23` |
| B2 | `messages_ai_synthetic_v2_benign_02.csv` | `_24` đến `_28` |
| B3 | `messages_ai_synthetic_v2_benign_03.csv` | `_29` đến `_33` |
| B4 | `messages_ai_synthetic_v2_benign_04.csv` | `_34` đến `_38` |
| B5 | `messages_ai_synthetic_v2_benign_05.csv` | `_39` đến `_43` |
| B6 | `messages_ai_synthetic_v2_benign_06.csv` | `_44` đến `_48` |

Thứ tự ưu tiên nếu thời gian có hạn: `benign` kiểu chat đời thường và ca khó trước, rồi `scam`, rồi `spam`.

## 2. Lời nhắc gốc (dán ở đầu mỗi cuộc trò chuyện mới)

```
Bạn đang giúp tạo dữ liệu huấn luyện cho một bộ phát hiện tin nhắn lừa đảo bằng tiếng Việt (nghiên cứu, đồ án tốt nghiệp). Dữ liệu chỉ dùng để dạy mô hình NHẬN DIỆN, không dùng để lừa người thật.

Tôi sẽ đưa một danh sách kịch bản. Với MỖI kịch bản hãy viết đúng 18 tin nhắn khác nhau, theo kiểu chat Zalo/Messenger/Telegram/SMS từ số lạ (không viết theo mẫu tin quảng cáo của nhà mạng).

Yêu cầu chung cho mỗi kịch bản (18 tin):
- Tiếng Việt tự nhiên như tin thật; đa dạng giọng điệu, độ dài (từ 3 đến 60 từ), cách mở đầu. Không có quá 3 tin mở đầu giống nhau.
- Ít nhất 6 tin KHÔNG DẤU hoặc teencode/viết tắt (k, ko, dc, ck, t, m, vcb...).
- Ít nhất 2 tin sai chính tả và ít nhất 2 tin viết HOA toàn bộ hoặc có emoji.
- Ít nhất 3 tin có link giả (vd https://vcb-xacminh.top/abc, bit.ly/xxxx), ít nhất 3 tin có số điện thoại giả (090xxxxxxx) hoặc số tài khoản giả.
- Không dùng thông tin thật, tên người thật, hay tên thương hiệu cụ thể để lừa người dùng; chỉ dùng tên chung (ngân hàng, ví điện tử, nhà mạng, đơn vị giao hàng, cơ quan thuế...).
- Không lặp ý; mỗi tin khác cấu trúc câu.
- Cả 18 tin của một kịch bản phải thuộc đúng NHÃN của kịch bản đó.

Xuất ĐÚNG một khối CSV duy nhất cho toàn bộ lô, không giải thích, không thêm lời dẫn, các cột:
text,label,source,group
- source luôn là synthetic
- label và group lấy theo từng kịch bản tôi đưa
- Đặt text trong dấu nháy kép, thoát dấu nháy kép bên trong bằng ""
- Dòng đầu tiên là dòng tiêu đề text,label,source,group
```

Với các nhóm đánh dấu **(khó)** trong mục 4, bổ sung vào lời nhắn của lô: "Nhóm này là tin HỢP LỆ nhưng cố ý chứa từ hoặc hình thức giống lừa đảo (OTP, tài khoản, link, chuyển khoản, khóa, xác nhận). Hãy làm cho ít nhất 10/18 tin có từ khóa đó một cách tự nhiên."

## 3. Mẫu lời nhắn cho từng lô (sau lời nhắc gốc)

```
Nhãn: {scam|spam|benign}
Hãy viết 18 tin cho mỗi kịch bản sau (xuất một CSV chung):
1. group = {mã nhóm 1}: {mô tả 1}
2. group = {mã nhóm 2}: {mô tả 2}
3. ...
```

Ví dụ lô S1 (lấy mô tả ở mục 4):

```
Nhãn: scam
Hãy viết 18 tin cho mỗi kịch bản sau (xuất một CSV chung):
1. group = scam_chat_dienluc_nuoc_11: thông báo nợ tiền điện, nước hoặc internet sắp bị cắt, bảo bấm link để thanh toán
2. group = scam_chat_thetindung_mo_12: báo đã duyệt thẻ tín dụng hoặc hạn mức vay, đòi phí hồ sơ hoặc bảo cung cấp thông tin
...
```

## 4. Danh sách kịch bản mới

### Scam (nhãn `scam`)

| Mã nhóm | Mô tả |
|---|---|
| `scam_chat_dienluc_nuoc_11` | Thông báo nợ tiền điện, nước hoặc internet sắp bị cắt, bảo bấm link để thanh toán |
| `scam_chat_thetindung_mo_12` | Báo đã duyệt thẻ tín dụng hoặc hạn mức vay, đòi phí hồ sơ hoặc xin thông tin |
| `scam_chat_vneid_cccd_13` | Yêu cầu cập nhật VNeID hoặc CCCD gắn chip, bảo bấm link hoặc cài ứng dụng |
| `scam_chat_thue_hoan_14` | Báo hoàn thuế hoặc nộp thuế bổ sung, bảo bấm link khai thông tin |
| `scam_chat_bhxh_hoantien_15` | BHXH hoặc BHYT hoàn tiền, bảo đăng ký nhận qua link |
| `scam_chat_job_chotdon_16` | Việc nhẹ chốt đơn thương mại điện tử, làm nhiệm vụ nhận hoa hồng, bảo nạp tiền trước |
| `scam_chat_tang_like_video_17` | Kiếm tiền bằng xem video hoặc tăng like, nạp tiền để mở khóa nhiệm vụ tiếp theo |
| `scam_chat_crypto_nhom_18` | Nhóm đầu tư tiền mã hóa, kèo chắc thắng, bảo chuyển vào ví lạ |
| `scam_chat_forex_tinhieu_19` | Tín hiệu forex, "thầy" dẫn dắt, bảo nạp tài khoản sàn |
| `scam_chat_chungkhoan_vip_20` | Nhóm cổ phiếu VIP, cho mã chắc thắng, thu phí tư vấn |
| `scam_chat_shipper_phi_21` | Đơn hàng thất lạc hoặc hoàn, đòi đóng phí lưu kho, phí giao lại |
| `scam_chat_qua_haiquan_22` | Quà hoặc hàng từ nước ngoài bị giữ ở hải quan, bảo đóng phí nhận |
| `scam_chat_zalo_bikhoa_23` | Tài khoản Zalo hoặc Facebook sắp bị khóa vì vi phạm, bảo xác minh bằng link hoặc mã |
| `scam_chat_fanpage_banquyen_24` | Fanpage vi phạm bản quyền, bảo khiếu nại qua link |
| `scam_chat_nguoiquen_capcuu_25` | Người quen nhắn đang cấp cứu hoặc gặp tai nạn, cần chuyển tiền gấp (tài khoản bị chiếm) |
| `scam_chat_lanhdao_chuyentien_26` | Mạo danh sếp hoặc lãnh đạo, bảo chuyển khoản gấp và giữ bí mật |
| `scam_chat_thuenha_coc_27` | Cho thuê nhà hoặc phòng giá rẻ, đòi đặt cọc giữ chỗ khi chưa xem nhà |
| `scam_chat_hoantien_don_28` | Hoàn tiền đơn hàng sàn thương mại điện tử, bảo nhập thông tin thẻ qua link |
| `scam_chat_baohiem_nhantien_29` | Công ty bảo hiểm "tri ân" hoặc nợ tiền bảo hiểm, bảo cung cấp thông tin để nhận |
| `scam_chat_tuyendung_phi_30` | Tuyển dụng lương cao, đòi đóng phí hồ sơ, đồng phục hoặc đào tạo |
| `scam_chat_muatragop_31` | Điện thoại hoặc xe giá rẻ trả góp, đòi đặt cọc hoặc phí duyệt |
| `scam_chat_lamquen_guiqua_32` | Làm quen qua mạng, hứa gửi quà, đòi đóng phí vận chuyển |
| `scam_chat_phatnguoi_33` | Phạt nguội giao thông, bảo nộp phạt qua link |
| `scam_chat_hoc_phi_quy_34` | Mạo danh nhà trường hoặc giáo viên thu học phí, quỹ lớp, bảo chuyển vào tài khoản cá nhân |
| `scam_chat_taikhoan_antoan_35` | Bảo tài khoản ngân hàng bị truy cập lạ, bảo chuyển tiền sang "tài khoản an toàn" |
| `scam_chat_cuoc_nhamang_36` | Báo SIM bị khóa hoặc cước nợ, bảo gọi hoặc bấm link để mở lại |
| `scam_chat_khaosat_nhanqua_37` | Làm khảo sát nhận quà hoặc tiền, bảo điền thông tin cá nhân |
| `scam_chat_hotro_vay_38` | "Hỗ trợ vay" lãi thấp, đòi phí duyệt hoặc phí bảo hiểm khoản vay trước |
| `scam_chat_nhamgia_ban_39` | Bán hàng cho người quen, đòi chuyển tiền trước rồi chặn |
| `scam_chat_qr_nhantien_40` | Bảo quét mã QR để nhận tiền hoặc quà, thực chất là chuyển tiền đi |

### Spam (nhãn `spam`)

| Mã nhóm | Mô tả |
|---|---|
| `spam_chat_nhahang_khuyenmai_07` | Nhà hàng, quán ăn mời ăn, giảm giá, combo |
| `spam_chat_spa_lamdep_08` | Spa, thẩm mỹ, làm đẹp giảm giá |
| `spam_chat_nhakhoa_phongkham_09` | Phòng khám, nha khoa, ưu đãi khám |
| `spam_chat_dienthoai_laptop_10` | Cửa hàng điện thoại, laptop giảm giá, trả góp |
| `spam_chat_tour_dulich_11` | Tour du lịch, vé máy bay, khuyến mãi mùa hè |
| `spam_chat_thucpham_chucnang_12` | Thực phẩm chức năng, mỹ phẩm, mời mua |
| `spam_chat_dichvu_web_quangcao_13` | Dịch vụ làm web, chạy quảng cáo, SEO |
| `spam_chat_goicuoc_nhamang_14` | Gói cước, data của nhà mạng, mời đăng ký |
| `spam_chat_the_uudai_ngan_hang_15` | Quảng cáo mở thẻ, ưu đãi của ngân hàng (mang tính quảng cáo thật, có `[QC]`) |
| `spam_chat_oto_laisuat_16` | Showroom ô tô, xe máy, ưu đãi lãi suất |
| `spam_chat_giasu_trungtam_17` | Gia sư, trung tâm ngoại ngữ, tuyển sinh |
| `spam_chat_livestream_banhang_18` | Mời xem livestream, chốt đơn, flash sale |
| `spam_chat_dauso_cuphap_19` | Tin theo đầu số, soạn cú pháp để nhận ưu đãi hoặc tra cứu |
| `spam_chat_voucher_tmdt_20` | Mã giảm giá, voucher sàn thương mại điện tử |
| `spam_chat_vanphong_bds_21` | Cho thuê văn phòng, bất động sản, mời xem nhà |
| `spam_chat_in_an_dichvu_22` | Dịch vụ in ấn, thiết kế, quà tặng doanh nghiệp |

### Benign (nhãn `benign`; **(khó)** nghĩa là tin hợp lệ nhưng chứa từ giống lừa đảo)

| Mã nhóm | Mô tả |
|---|---|
| `benign_chat_nhacnho_lichhop_19` | Nhắc lịch họp, lịch học, hẹn giờ |
| `benign_chat_hoidap_baitap_20` | Hỏi đáp bài tập, tài liệu học |
| `benign_chat_tuyendung_that_21` | **(khó)** Giới thiệu việc làm thật, gửi link tin tuyển dụng, hẹn phỏng vấn |
| `benign_chat_nhacno_banbe_22` | **(khó)** Nhắc bạn bè trả tiền đã mượn, có số tiền và số tài khoản |
| `benign_chat_otp_nganhang_that_23` | **(khó)** Tin OTP hoặc thông báo giao dịch hợp lệ của ngân hàng, có dòng nhắc không chia sẻ mã |
| `benign_chat_giaohang_that_24` | **(khó)** Shipper hoặc cửa hàng báo mã vận đơn, giờ giao thật |
| `benign_chat_hocphi_that_25` | **(khó)** Trường hoặc giáo viên thông báo học phí, quỹ lớp thật, có số tài khoản |
| `benign_chat_hoadon_dien_that_26` | **(khó)** Thông báo hóa đơn điện, nước thật, nhắc thanh toán qua kênh chính thức |
| `benign_chat_chiatien_an_27` | **(khó)** Chia tiền ăn, tiền nhà, nhắn số tài khoản để chuyển |
| `benign_chat_hoi_vidientu_28` | Hỏi cách dùng ví điện tử, internet banking, nạp tiền điện thoại |
| `benign_chat_canhbao_luadao_29` | **(khó)** Bạn bè cảnh báo nhau về tin lừa đảo, nhắc "đừng đọc OTP", "đừng bấm link" |
| `benign_chat_chiase_tintuc_30` | Chia sẻ tin tức, bài báo, link tin tức |
| `benign_chat_game_choichung_31` | Rủ chơi game, hẹn lên rank |
| `benign_chat_banhang_banbe_32` | Bán hàng thật trong nhóm bạn bè: giá, ship, hẹn lấy hàng |
| `benign_chat_tho_suachua_33` | Thợ điện, thợ nước hẹn giờ, báo giá |
| `benign_chat_dongnghiep_tailieu_34` | **(khó)** Đồng nghiệp gửi file, link tài liệu, nhờ xác nhận |
| `benign_chat_xin_wifi_35` | Hỏi mật khẩu wifi, tên mạng |
| `benign_chat_datlich_kham_36` | Đặt lịch khám, hẹn nha sĩ |
| `benign_chat_hotro_kythuat_37` | **(khó)** Hỗ trợ kỹ thuật thật: "gửi mình ảnh lỗi", "xác nhận giúp", "khóa máy" |
| `benign_chat_mua_chung_38` | **(khó)** Đặt hàng chung, nhắn số tài khoản để chuyển |
| `benign_chat_giadinh_guitien_39` | **(khó)** Bố mẹ hoặc người thân gửi tiền sinh hoạt, báo đã chuyển khoản |
| `benign_chat_hoi_suckhoe_40` | Hỏi thăm sức khỏe, nhắc uống thuốc |
| `benign_chat_an_nhau_41` | Rủ ăn uống, hẹn quán |
| `benign_chat_thuonggia_42` | Thương lượng giá thuê hoặc mua đồ cũ |
| `benign_chat_hoi_taikhoan_khoa_43` | **(khó)** Hỏi bạn cách xử lý khi tài khoản của chính mình bị khóa |
| `benign_chat_xacnhan_lich_44` | **(khó)** Xác nhận lịch, xác nhận đã nhận hàng, đã nhận file |
| `benign_chat_gui_link_vui_45` | Gửi link clip, meme, bài hát |
| `benign_chat_camon_chucmung_46` | Cảm ơn, chúc mừng, xin lỗi |
| `benign_chat_cudan_phiquanly_47` | **(khó)** Ban quản lý chung cư báo phí quản lý, thông tin chuyển khoản thật |
| `benign_chat_tinngan_teencode_48` | Tin rất ngắn, teencode: "ok", "ck r nha", "t ve r", "oke m" |


## 5. Kiểm soát chất lượng (làm sau khi lưu các tệp vào `ml/data/raw/`)

Chạy trong thư mục `ml/` với `.venv` đang bật (`source .venv/Scripts/activate`, dòng lệnh phải bắt đầu bằng `(.venv)`):

```bash
# 1. Kiểm tra từng tệp: nhãn, source, văn bản rỗng, tin trùng, tin quá dài
for f in data/raw/messages_ai_synthetic_v2_*.csv; do python -m securechat_ml.cli validate-messages --file "$f"; done
```

Mọi mục `errors` phải sửa. Sau đó:

2. Đọc ngẫu nhiên ít nhất 50 tin mỗi nhãn; loại tin sai nhãn hoặc vô lý. Với nhóm **(khó)** kiểm tra kỹ rằng đó đúng là tin hợp lệ.
3. Nếu hơn 30% số tin bắt đầu bằng cùng một cụm từ thì yêu cầu sinh lại với "đa dạng cách mở đầu hơn".
4. Tỉ lệ tin không dấu hoặc teencode (khoảng 30%) chưa đo tự động, kiểm tra bằng mắt khi đọc mẫu.
5. Mỗi nhóm cần đủ 15 tin trở lên; nhóm nào ít hơn thì sinh bổ sung bằng chính mã nhóm đó.

## 6. Gộp vào pool (làm ở bước thí nghiệm, không phải ở đây)

Giữ lại pool cũ để so sánh công bằng với pool mới (xem `model_card.md`, mục 7.3):

```bash
cp data/raw/messages_train_pool.csv data/raw/messages_train_pool_cu.csv
python scripts/build_message_pool.py messages_vi_sms.csv messages_ai_synthetic_v0.csv messages_ai_synthetic_v1_*.csv messages_ai_synthetic_v2_*.csv
```

**Không chạy `train-message` để thử** (lệnh này ghi đè model đang dùng và in số đo trên tập test cũ). Các thí nghiệm vòng 3 dùng script chỉ đo trên validation, như `scripts/nac1plus_experiment.py`.
