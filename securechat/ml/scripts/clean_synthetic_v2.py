"""Làm sạch lối tắt (artifact) của dữ liệu tổng hợp đợt 1 (`messages_ai_synthetic_v2_*.csv`) TRƯỚC khi dùng cho thí nghiệm.

Phát hiện khi kiểm tra chất lượng (01/12/2026, chưa chạy thí nghiệm nào trên dữ liệu này):
  1. Mọi link chứa "demo" (97/97) thuộc tin KHÔNG lừa đảo (spam 45, benign 52, scam 0): bộ sinh viết tên miền dạng `xxx-demo.vn` cho
     tin hợp lệ và quảng cáo, còn tin scam dùng `.top`, `.xyz`, `bit.ly`. Mô hình sẽ học "demo" là dấu hiệu an toàn.
  2. Hai số tài khoản giả được dùng lại rất nhiều (`1903 4455 6677 01`, `0591 7720 3348`; 27/31 và 30/36 tin chứa chúng là scam).
Cách xử lý (xác định, không dùng nhãn, không đọc tập test):
  - thay `-demo` hoặc `demo` trong tên miền bằng đuôi lấy luân phiên theo băm của câu: .vn, .com.vn, .com, .net, .org;
  - thay mỗi số tài khoản lặp bằng một số giả ngẫu nhiên cùng khuôn (nhóm chữ số theo băm của câu), giữ nguyên tín hiệu "có số tài khoản".
KHÔNG xử lý: `bit.ly` (scam 44, spam 0, benign 1) vì là tín hiệu có thật ngoài đời; ghi vào hạn chế của model card.

Bản gốc giữ ở data/raw/v2_goc/. Báo cáo: reports/clean_synthetic_v2.json. Chạy từ ml/:  python -X utf8 scripts/clean_synthetic_v2.py
"""
from __future__ import annotations

import glob
import hashlib
import json
import re
import shutil
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
BACKUP = RAW / "v2_goc"
TLDS = [".vn", ".com.vn", ".com", ".net", ".org"]
REPEATED_ACCOUNTS = ["1903 4455 6677 01", "1903 4455 6677", "0591 7720 3348", "0123 4567 8910"]
MASKED = re.compile(r"\b(1903|0591)xxxx(\d{3})\b")  # số tài khoản che giữa (tin báo số dư), vẫn lặp lại cố định
# `-demo` hoặc `demo` ngay trước đuôi tên miền (vn, com.vn, edu.vn, com, net, org...). Đuôi hai tầng như edu.vn được giữ nguyên.
DEMO_RE = re.compile(r"(?i)-?demo(?=\.(?:edu\.vn|gov\.vn|org\.vn|com\.vn|vn|com|net|org)\b)")
BARE_VN = re.compile(r"(https?://[a-z0-9\-]+)\.vn\b")


def h(text: str, salt: str) -> int:
    return int(hashlib.sha1((salt + text).encode("utf-8")).hexdigest()[:8], 16)


def fix_demo(text: str) -> tuple[str, int]:
    n = 0

    def rep(m: re.Match) -> str:
        nonlocal n
        n += 1
        return ""  # bỏ phần `-demo`; đuôi giữ nguyên (edu.vn vẫn là edu.vn)

    out = DEMO_RE.sub(rep, text)
    if n:  # tên miền `xxx.vn` vừa mất chữ demo: đổi đuôi luân phiên cho đa dạng (chỉ khi đuôi đúng là .vn trần)
        out = BARE_VN.sub(lambda m: m.group(1) + TLDS[h(text + m.group(1), "tld") % len(TLDS)], out)
    return out, n


def fix_accounts(text: str) -> tuple[str, int]:
    n = 0
    for acc in REPEATED_ACCOUNTS:
        while acc in text:
            groups = [len(g) for g in acc.split(" ")]
            seed = h(text + str(n), "acc")
            digits = []
            for g in groups:
                seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
                digits.append("".join(str((seed >> (3 * i)) % 10) for i in range(g)))
            text = text.replace(acc, " ".join(digits), 1)
            n += 1

    def mask(m: re.Match) -> str:
        nonlocal n
        n += 1
        s = h(text + m.group(0), "mask")
        return f"{s % 10000:04d}xxxx{(s // 10000) % 1000:03d}"

    return MASKED.sub(mask, text), n


def main() -> None:
    files = sorted(glob.glob(str(RAW / "messages_ai_synthetic_v2_*.csv")))
    assert files, "không thấy tệp v2"
    BACKUP.mkdir(exist_ok=True)
    rep = {"files": len(files), "demo_domains_replaced": 0, "accounts_replaced": 0, "rows_changed": 0, "rows": 0}
    for f in files:
        p = Path(f)
        bak = BACKUP / p.name
        if not bak.exists():
            shutil.copy(p, bak)
        df = pd.read_csv(bak, dtype=str, keep_default_na=False, encoding="utf-8-sig")  # luôn làm từ bản gốc: chạy lại cho cùng kết quả
        new = []
        for t in df["text"]:
            t1, a = fix_demo(t)
            t2, b = fix_accounts(t1)
            rep["demo_domains_replaced"] += a
            rep["accounts_replaced"] += b
            rep["rows_changed"] += int(t2 != t)
            new.append(t2)
        rep["rows"] += len(df)
        df["text"] = new
        df.to_csv(p, index=False, encoding="utf-8", quoting=1)
    (ROOT / "reports" / "clean_synthetic_v2.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    print(rep)


if __name__ == "__main__":
    main()
