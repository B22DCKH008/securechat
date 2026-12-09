"""Vòng 4, tin nhắn: lưới sáu cấu hình ứng viên, chọn ngưỡng và ứng viên trên test v2 (đã là tập PHÁT TRIỂN từ 09/12/2026, model_card.md 7.12).

KHÔNG đọc test v3 và test cũ `messages_handlabeled.csv`. Quy tắc ngưỡng và chọn ứng viên đã ghi trước ở 7.12:
  ngưỡng = điểm có recall rủi ro lớn nhất trên v2 với precision trên v2 >= 0,93; ứng viên = cấu hình có recall cao nhất theo quy tắc đó,
  hòa thì chọn cấu hình đơn giản hơn (không tăng cường, rồi C nhỏ hơn).
Chạy từ ml/ bằng .venv:  .venv/Scripts/python.exe -X utf8 scripts/message_dev_v2_luoi.py
"""
from __future__ import annotations

import glob
import importlib.util
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
_sp = importlib.util.spec_from_file_location("vong3", ROOT / "scripts" / "message_vong3_eval.py")
v3 = importlib.util.module_from_spec(_sp)
_sp.loader.exec_module(v3)

from securechat_ml.config import Paths, load_cfg, risky_labels, write_json  # noqa: E402
from securechat_ml.data.messages import read_messages  # noqa: E402
from securechat_ml.models.message.train import fit_vectorizer_and_model, read_split, risky_score  # noqa: E402

MIN_PRECISION = 0.93
V2 = ROOT / "data" / "raw" / "messages_handlabeled_v2.csv"
V2_SHA = "1c15618b053a35877bfaab114afaf0289a23a7e938c7750fe5e0b19d980ce611"

# Dạng viết tắt phổ biến của tin nhắn Việt (không dấu vì featurizer bỏ dấu); nguồn: kiến thức chung về cách gõ tin nhắn, không lấy từ test v3.
SUBS = [
    (r"\bkhông\b", ["ko", "k", "hok", "khong"]), (r"\bđược\b", ["dc", "đc", "duoc"]), (r"\bbạn\b", ["b", "bn", "ban"]),
    (r"\bmình\b", ["mk", "m", "minh"]), (r"\banh\b", ["a"]), (r"\bchị\b", ["c", "chj"]), (r"\bem\b", ["e"]),
    (r"\bnhắn\b", ["ib", "nhan"]), (r"\bvới\b", ["vs", "voi"]), (r"\brồi\b", ["r", "roi"]), (r"\bchuyển khoản\b", ["ck"]),
    (r"\bsố tài khoản\b", ["stk"]), (r"\bđiện thoại\b", ["dt", "đt"]), (r"\bnhư\b", ["nhu", "như"]), (r"\btrước\b", ["trc"]),
    (r"\bngười\b", ["ng"]), (r"\bhôm nay\b", ["hnay", "hom nay"]), (r"\bbây giờ\b", ["bh", "bay gio"]), (r"\bmới\b", ["ms"]),
    (r"\bvậy\b", ["v", "vay"]), (r"\bđang\b", ["dg", "đg"]), (r"\bquan tâm\b", ["qt"]), (r"\bđăng ký\b", ["dk", "đk"]),
]
SUBS = [(re.compile(p, re.I), c) for p, c in SUBS]


def augment(text: str, rng: np.random.Generator) -> str:
    t = text
    for rx, choices in SUBS:
        if rng.random() < 0.6:
            t = rx.sub(lambda m: str(rng.choice(choices)), t)
    if rng.random() < 0.5:
        t = re.sub(r"[,.;!?]+", "" if rng.random() < 0.5 else " ", t)
    if rng.random() < 0.4:  # lỗi gõ nhỏ: lặp hoặc đổi chỗ hai ký tự liền nhau trong một từ dài
        w = t.split(" ")
        i = int(rng.integers(0, len(w)))
        if len(w[i]) >= 5:
            j = int(rng.integers(1, len(w[i]) - 1))
            w[i] = w[i][:j] + w[i][j + 1] + w[i][j] + w[i][j + 2:]
            t = " ".join(w)
    return re.sub(r"\s+", " ", t).strip()


def threshold_rule(y: np.ndarray, s: np.ndarray, min_precision: float) -> dict:
    best = None
    for t in np.unique(s):
        f = s >= t
        tp = int((f & (y == 1)).sum())
        fp = int((f & (y == 0)).sum())
        if tp + fp == 0:
            continue
        prec, rec = tp / (tp + fp), tp / int((y == 1).sum())
        if prec >= min_precision and (best is None or rec > best["recall"]):
            best = {"threshold": float(t), "precision": prec, "recall": rec, "fpr": fp / int((y == 0).sum()), "fp": fp}
    return best


def build_train(paths, cfg, seed):
    old_train, old_val = read_split(paths, "train"), read_split(paths, "val")
    files = sorted(glob.glob(str(ROOT / "data/raw/messages_ai_synthetic_v2_*.csv")))
    for f in files:
        v3.assert_not_test(f)
    new = pd.concat([read_messages(f, default_source="synthetic") for f in files], ignore_index=True)
    if "group" not in new:
        new["group"] = ""
    rows, _ = v3.build_common_split(old_train, old_val, {"w1": new}, cfg["dedupe"]["near_dup_cosine"], seed, 0.20)
    return rows[rows["side"] == "train"].reset_index(drop=True)


def main() -> None:
    import hashlib
    assert hashlib.sha256(V2.read_bytes()).hexdigest() == V2_SHA, "v2 không khớp SHA-256 đã khóa"
    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed, risky = cfg["seed"], risky_labels(paths)
    train = build_train(paths, cfg, seed)
    v2 = read_messages(V2, default_source="real").reset_index(drop=True)
    y2 = v2["label"].isin(risky).astype(int).to_numpy()
    lab2 = v2["label"].to_numpy()
    print(f"train {len(train)} tin; v2 {len(v2)} tin (phát triển)", flush=True)

    rng = np.random.default_rng(seed)
    aug = train.copy()
    aug["text"] = [augment(t, rng) for t in train["text"]]
    aug = aug[aug["text"] != train["text"]].reset_index(drop=True)
    print(f"bản tăng cường: {len(aug)} tin khác bản gốc", flush=True)
    both = pd.concat([train[["text", "label"]], aug[["text", "label"]]], ignore_index=True)

    out = {"note": "Phát triển trên test v2 (7.12). Không đọc v3.", "min_precision": MIN_PRECISION, "rows": []}
    for use_aug in (False, True):
        data = both if use_aug else train
        for C in (2.0, 4.0, 8.0):
            mcfg = {**cfg["model"], "C": C}
            vec, clf = fit_vectorizer_and_model(data["text"].tolist(), data["label"].tolist(), cfg["featurizer"], mcfg, seed)
            s, _ = risky_score(vec, clf, v2["text"].tolist(), risky)
            best = threshold_rule(y2, s, MIN_PRECISION)
            row = {"aug": use_aug, "C": C, "train_rows": int(len(data)), "best": best,
                   "recall_at_090790e_threshold": None}
            f = s >= 0.6436968351377748
            row["at_old_threshold"] = {"recall": float(f[y2 == 1].mean()), "fpr": float(f[y2 == 0].mean()),
                                       "precision": float(y2[f].mean()) if f.any() else None}
            if best:
                f = s >= best["threshold"]
                best["scam_recall"] = float(f[lab2 == "scam"].mean())
                best["spam_recall"] = float(f[lab2 == "spam"].mean())
            out["rows"].append(row)
            print(row, flush=True)
    write_json(ROOT / "reports" / "message_dev_v2_luoi.json", out)


if __name__ == "__main__":
    main()
