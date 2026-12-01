"""Nấc 2 (THÍ NGHIỆM): xuất mẫu đối chiếu Python <-> TypeScript cho e5-small đã cắt từ vựng và nén int8.

Kiểm tra điều kiện 4 của model_card.md mục 7.4: bộ tách token TypeScript trùng 100% với Python trên >= 2.000 chuỗi (có chuỗi
không dấu, teencode, emoji), xác suất lệch không quá 1e-3, quyết định trùng 100%.

Chỉ dùng VĂN BẢN của tập train (và chuỗi tự tạo). Lớp phân loại đối chiếu (hồi quy logistic trên embedding) chỉ dùng để kiểm tra
khớp số học giữa hai phía, KHÔNG phải model được chọn; nó huấn luyện trên tập train, không nhìn validation hay test.

Đầu ra (thư mục bị .gitignore): models/e5_work/out/parity_fixtures.json, tokenizer_config.json
Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/e5_export_fixtures.py
"""
from __future__ import annotations

import importlib.util
import json
import shutil
import unicodedata
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "models" / "e5_work" / "out"
ORIG = ROOT / "models" / "e5_work" / "orig" / "onnx"

_sp = importlib.util.spec_from_file_location("e5_prepare", ROOT / "scripts" / "e5_prepare.py")
e5 = importlib.util.module_from_spec(_sp)
_sp.loader.exec_module(e5)


def strip_marks(s: str) -> str:
    n = unicodedata.normalize("NFD", s)
    return unicodedata.normalize("NFC", "".join(c for c in n if not unicodedata.category(c).startswith("M"))).replace("đ", "d").replace("Đ", "D")


def edge_cases(base: list[str]) -> list[str]:
    rng = np.random.default_rng(0)
    pick = [base[i] for i in rng.choice(len(base), 150, replace=False)]
    out = []
    out += [strip_marks(t) for t in pick]                                   # không dấu
    out += [t.upper() for t in pick[:80]]                                   # VIẾT HOA
    out += [unicodedata.normalize("NFD", t) for t in pick[:60]]             # dấu tách rời (NFD)
    out += [t.replace(" ", "  ") for t in pick[:30]]                        # khoảng trắng đôi
    out += [t.replace(" ", "\t", 2) for t in pick[:20]]                     # tab
    out += [" ".join([t] * 12) for t in pick[:15]]                          # rất dài (bị cắt ở 128 token)
    out += [
        "ok", "k", "ko", "dc", "ck r nha", "t ve r", "oke m", "uh", "j", "z", "vl", "ib", "inbox e", "a ơi", "e ơi",
        "chuyển khoản 500k cho mình nhé 🙏", "Bạn ơi 😂😂😂", "❤️ cảm ơn nha", "👉 https://vcb-xacminh.top/abc bấm ngay",
        "OTP: 123456. KHÔNG chia sẻ mã này", "stk 0591 7720 3348 VCB", "giá 1.250.000đ", "10% off!!!", "100k/tháng",
        "https://bit.ly/3xYz", "www.example.com/a?b=c&d=e", "email: abc@example.com", "#hashtag @mention",
        "Đ đ Ư ư Ơ ơ Ă ă Â â Ê ê Ô ô", "ẠẢÃÀÁ ạảãàá", "x​y​z", "a b", "１２３ ＡＢＣ", "ﬁ ﬂ", "Ⅻ ①②",
        "", " ", "....", "???", "a", "A", "1", "-", "😀", "汉字 漢字", "Привет", "مرحبا", "नमस्ते", "café naïve façade",
    ]
    return out


def main() -> None:
    tr = pd.read_csv(ROOT / "data" / "splits" / "messages" / "train.csv", dtype=str, keep_default_na=False, encoding="utf-8-sig")
    texts = tr["text"].tolist()
    cases = texts + edge_cases(texts)
    tok = Tokenizer.from_file(str(OUT / "tokenizer.json"))
    tok.enable_truncation(e5.MAX_LEN)
    enc = tok.encode_batch([e5.PREFIX + unicodedata.normalize("NFKC", t) for t in cases])
    tok_cases = [{"text": t, "ids": e.ids} for t, e in zip(cases, enc)]

    # lớp phân loại đối chiếu (chỉ để kiểm tra khớp số học), huấn luyện trên tập train
    encoder = e5.Encoder(OUT / "model_int8.onnx", OUT / "tokenizer.json", threads=4)
    E_train = encoder.encode(texts)
    clf = LogisticRegression(C=10.0, class_weight="balanced", max_iter=3000, random_state=0).fit(E_train, tr["label"].to_numpy())
    rng = np.random.default_rng(1)
    emb_texts = [cases[i] for i in rng.choice(len(cases), 200, replace=False)]
    E = encoder.encode(emb_texts, batch=1)  # batch 1: không có padding, giống cách chạy trên trình duyệt
    P = clf.predict_proba(E)
    fixtures = {
        "prefix": e5.PREFIX, "max_len": e5.MAX_LEN, "classes": list(clf.classes_),
        "tokenizer_cases": tok_cases,
        "classifier": {"coef": clf.coef_.tolist(), "intercept": clf.intercept_.tolist()},
        "embedding_cases": [{"text": t, "embedding": e.tolist(), "proba": p.tolist()} for t, e, p in zip(emb_texts, E, P)],
    }
    (OUT / "parity_fixtures.json").write_text(json.dumps(fixtures, ensure_ascii=False), encoding="utf-8")
    shutil.copy(ORIG / "tokenizer_config.json", OUT / "tokenizer_config.json")
    print(f"tách token: {len(tok_cases)} chuỗi; embedding/xác suất: {len(emb_texts)} chuỗi -> {OUT / 'parity_fixtures.json'}")


if __name__ == "__main__":
    main()
