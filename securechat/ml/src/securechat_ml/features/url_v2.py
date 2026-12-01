"""Đặc trưng URL v2 (THÍ NGHIỆM vòng 3): thêm đặc trưng riêng cho Việt Nam lên trên 26 đặc trưng cũ.

Chỉ dùng thao tác chuỗi đơn giản (find, split, so khớp chuỗi con, khoảng cách Levenshtein bằng quy hoạch động) để nếu
được chọn thì port sang TypeScript và kiểm tra khớp từng bit được. CHƯA là một phần của pipeline chính.

Ý tưởng chung: URL lừa đảo nhắm vào người Việt thường (1) nhái tên miền của ngân hàng, ví, nhà mạng, giao hàng, cơ quan nhà
nước (tên thương hiệu nằm trong tên miền đăng ký nhưng tên miền đó không phải tên miền chính thức, hoặc sai 1-2 ký tự),
(2) ghép thương hiệu với từ khóa tiếng Việt không dấu (vcb-xacminh), (3) dùng đuôi tên miền rẻ hay bị lạm dụng.
"""
from __future__ import annotations

from securechat_ml.features.url import (
    BRANDS,
    FEATURE_NAMES,
    KEYWORDS,
    SUSPICIOUS_TLDS,
    extract_features,
    parse_url,
    registered_domain,
)

# Tên miền đăng ký chính thức (registered domain) theo thương hiệu. Thương hiệu xuất hiện trong tên miền khác = nghi nhái.
OFFICIAL_DOMAINS: dict[str, set[str]] = {
    "vietcombank": {"vietcombank.com.vn", "vietcombank.com"},
    "techcombank": {"techcombank.com.vn", "techcombank.com"},
    "vietinbank": {"vietinbank.vn", "vietinbank.com.vn"},
    "bidv": {"bidv.com.vn", "bidv.vn"},
    "mbbank": {"mbbank.com.vn"},
    "agribank": {"agribank.com.vn"},
    "vpbank": {"vpbank.com.vn"},
    "tpbank": {"tpb.vn", "tpbank.com.vn"},
    "sacombank": {"sacombank.com.vn", "sacombank.com"},
    "acb": {"acb.com.vn"},
    "momo": {"momo.vn"},
    "zalopay": {"zalopay.vn"},
    "shopee": {"shopee.vn", "shopee.com"},
    "lazada": {"lazada.vn", "lazada.com"},
    "tiki": {"tiki.vn"},
    "viettel": {"viettel.com.vn", "viettel.vn"},
    "vnpt": {"vnpt.vn", "vnpt.com.vn"},
    "mobifone": {"mobifone.vn"},
    "vneid": {"vneid.gov.vn"},
    "ghn": {"ghn.vn"},
    "ghtk": {"ghtk.vn"},
    "viettelpost": {"viettelpost.vn", "viettelpost.com.vn"},
    "vnpost": {"vnpost.vn"},
    "evn": {"evn.com.vn"},
    "paypal": {"paypal.com"},
    "apple": {"apple.com"},
    "microsoft": {"microsoft.com"},
    "google": {"google.com", "google.com.vn"},
    "facebook": {"facebook.com"},
}
# Tên cần so khoảng cách (đủ dài để khoảng cách 1-2 ký tự có nghĩa).
TYPO_BRANDS = [b for b in OFFICIAL_DOMAINS if len(b) >= 5]
# Cụm thương hiệu ngắn, chỉ so khớp chuỗi con (acb, ghn, evn... quá ngắn để so khớp chuỗi con an toàn: chỉ dùng khi nhãn = đúng tên).
SHORT_BRANDS = [b for b in OFFICIAL_DOMAINS if len(b) < 5]

# Tên viết tắt hay dùng để nhái (đứng riêng hoặc làm tiền tố của một phần nhãn).
ALIAS_BRANDS = ["vcb", "tcb", "vietin", "vietcom", "techcom", "vnpay", "zalo", "ems", "vnpost"]

# Từ khóa tiếng Việt không dấu hay thấy trong URL lừa đảo.
VN_KEYWORDS = [
    "xacminh", "xac-minh", "xacthuc", "xac-thuc", "taikhoan", "tai-khoan", "dangnhap", "dang-nhap", "khoataikhoan",
    "khoa-tai-khoan", "hoantien", "hoan-tien", "nhanqua", "nhan-qua", "trungthuong", "trung-thuong", "uudai", "uu-dai",
    "khuyenmai", "khuyen-mai", "hotro", "ho-tro", "cskh", "tracuu", "tra-cuu", "nopphat", "nop-phat", "phatnguoi",
    "phat-nguoi", "thuedientu", "thue-dien-tu", "dichvucong", "dich-vu-cong", "bhxh", "baohiem", "bao-hiem", "vayvon",
    "vay-von", "vaytien", "vay-tien", "nganhang", "ngan-hang", "capnhat", "cap-nhat", "giaohang", "giao-hang",
    "vandon", "van-don", "tuyendung", "tuyen-dung", "kiemtien", "kiem-tien", "lienhe", "lien-he",
]
# Đuôi tên miền rẻ hay bị lạm dụng, mở rộng danh sách cũ.
ABUSED_TLDS = sorted(set(SUSPICIOUS_TLDS) | {"club", "live", "store", "fun", "buzz", "win", "bid", "cyou", "pw", "rest", "monster", "today", "life", "world", "space", "website", "tech", "bond", "quest", "men", "loan"})

NEW_FEATURE_NAMES = [
    "brand_in_reg_label_unofficial",  # có tên thương hiệu trong nhãn của tên miền đăng ký, nhưng tên miền không chính thức
    "typosquat_min_dist",             # khoảng cách sửa chuỗi nhỏ nhất (tối đa 5) giữa nhãn và các tên thương hiệu
    "typosquat_flag",                 # 1 nếu khoảng cách 1-2 và tên miền không chính thức
    "brand_plus_keyword_label",       # thương hiệu và từ khóa cùng nằm trong nhãn (vcb-xacminh)
    "n_vn_kw_host",                   # số từ khóa tiếng Việt trong host
    "n_vn_kw_path",                   # số từ khóa tiếng Việt trong đường dẫn và query
    "tld_abused_ext",                 # đuôi thuộc danh sách lạm dụng mở rộng
    "tld_is_vn",                      # đuôi .vn
    "reg_label_len",
    "reg_label_hyphens",
    "reg_label_digits",
    "reg_label_digit_ratio",
    "longest_digit_run_host",
    "gov_edu_lookalike",              # host chứa gov/edu nhưng tên miền không thuộc gov.vn/edu.vn
]
FEATURE_NAMES_V2 = FEATURE_NAMES + NEW_FEATURE_NAMES


def levenshtein(a: str, b: str, cap: int = 5) -> int:
    """Khoảng cách sửa chuỗi (chèn, xóa, thay), cắt ở `cap` để nhanh. Quy hoạch động, parity TypeScript dễ."""
    if a == b:
        return 0
    if abs(len(a) - len(b)) >= cap:
        return cap
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return min(prev[-1], cap)


def _longest_digit_run(s: str) -> int:
    best = cur = 0
    for ch in s:
        if "0" <= ch <= "9":
            cur += 1
            best = max(best, cur)
        else:
            cur = 0
    return best


def new_features(url: str) -> list[float]:
    p = parse_url(url)
    host, path, query = p["host"], p["path"], p["query"]
    reg = registered_domain(host)
    label = reg.split(".")[0] if reg else ""
    tld = host.split(".")[-1] if "." in host else ""

    official = any(reg in doms for doms in OFFICIAL_DOMAINS.values())
    parts = [x for x in label.split("-") if x]  # nhãn có gạch nối: xét từng phần (vcb-xacminh, vietcornbank-xacminh)
    brand_hit = any(
        any(b in part for b in TYPO_BRANDS) or part in SHORT_BRANDS or any(part.startswith(a) for a in ALIAS_BRANDS)
        for part in parts
    )
    brand_unofficial = 1.0 if (brand_hit and not official) else 0.0

    dist = 5
    if parts and not official:
        dist = min((levenshtein(x, b) for x in parts + [label] for b in TYPO_BRANDS), default=5)
    typo_flag = 1.0 if (1 <= dist <= 2 and not official) else 0.0

    kw_in_label = any(k in label for k in VN_KEYWORDS + KEYWORDS)
    brand_kw = 1.0 if (brand_hit and kw_in_label and not official) else 0.0

    tail = path + "?" + query
    n_kw_host = sum(1 for k in VN_KEYWORDS if k in host)
    n_kw_path = sum(1 for k in VN_KEYWORDS if k in tail)

    digits_label = sum(ch in "0123456789" for ch in label)
    gov_edu = 1.0 if (("gov" in host or "edu" in host) and not (reg.endswith("gov.vn") or reg.endswith("edu.vn"))) else 0.0

    return [
        brand_unofficial,
        float(dist),
        typo_flag,
        brand_kw,
        float(n_kw_host),
        float(n_kw_path),
        1.0 if tld in ABUSED_TLDS else 0.0,
        1.0 if tld == "vn" else 0.0,
        float(len(label)),
        float(label.count("-")),
        float(digits_label),
        (digits_label / len(label)) if label else 0.0,
        float(_longest_digit_run(host)),
        gov_edu,
    ]


def extract_features_v2(url: str) -> list[float]:
    return extract_features(url) + new_features(url)
