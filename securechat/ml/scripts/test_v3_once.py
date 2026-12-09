"""Đo ba nhánh trên tập test v3 ĐÚNG MỘT LẦN (model_card.md mục 7.13).

Nhánh A: 90790e @ ngưỡng đang dùng; B: 90790e @ ngưỡng 0,4315 (chỉ đổi ngưỡng); C: ứng viên 641c91-f66f3f @ 0,3988.
Không chọn lại model/ngưỡng sau khi xem kết quả. Script TỪ CHỐI chạy lần hai và TỪ CHỐI nếu SHA-256 tệp test hoặc
SHA-256 hai tệp message_model.json không khớp giá trị đã ghi ở 7.13.

Chạy từ ml/:
  .venv/Scripts/python -X utf8 scripts/test_v3_once.py --file data/raw/messages_handlabeled_v3.csv --sha256 <băm đã khóa>
Chạy thử trên VALIDATION cũ (không đụng v3):  .venv/Scripts/python -X utf8 scripts/test_v3_once.py --smoke
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.config import Paths, risky_labels  # noqa: E402
from securechat_ml.models.message.train import read_split, risky_score  # noqa: E402

OUT = ROOT / "reports" / "test_v3_mot_lan.json"
ART = ROOT / "models"
N_BOOT, SEED = 2000, 0
OLD_V, NEW_V = "msg-29bd2d-90790e", "msg-641c91-f66f3f"
THR_A, THR_B, THR_C = 0.6437, 0.4315144431738651, 0.39880048965009185
SHA_OLD_JSON = "a1c38025e1793e4ee15c8f7274ec6726786bd83d072c72e07f27f6f3bd9b4b25"
SHA_NEW_JSON = "28ab36894653f7dfefb9605198fa8d1168242f5c19668245069b1c21fce6307e"
NAMES = ["precision", "scam_recall", "spam_recall", "recall_risky", "benign_fpr"]


def load(sub: str, expect: str, sha_json: str):
    d = ART / sub
    got = hashlib.sha256((d / "message_model.json").read_bytes()).hexdigest()
    if got != sha_json:
        raise SystemExit(f"TỪ CHỐI: SHA-256 message_model.json của {expect} là {got}, không khớp {sha_json}.")
    m = joblib.load(d / "model.joblib")
    assert m["modelVersion"] == expect, m["modelVersion"]
    return m["vectorizer"], m["classifier"]


def stats(flag, y, lab) -> dict:
    tp, fp = int((flag & (y == 1)).sum()), int((flag & (y == 0)).sum())
    fn, tn = int((~flag & (y == 1)).sum()), int((~flag & (y == 0)).sum())
    r = lambda m: float(flag[m].mean()) if m.any() else None  # noqa: E731
    return {"n": int(len(y)), "precision": tp / (tp + fp) if tp + fp else None,
            "recall_risky": tp / (tp + fn) if tp + fn else None, "scam_recall": r(lab == "scam"),
            "spam_recall": r(lab == "spam"), "benign_fpr": r(lab == "benign"),
            "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn}}


def boot(flags, y, lab, groups) -> dict:
    rng = np.random.default_rng(SEED)
    ug, inv = np.unique(groups, return_inverse=True)
    members = [np.where(inv == i)[0] for i in range(len(ug))]
    M = {k: [] for k in flags}
    for _ in range(N_BOOT):
        idx = np.concatenate([members[i] for i in rng.integers(0, len(ug), len(ug))])
        for k, f in flags.items():
            s = stats(f[idx], y[idx], lab[idx])
            M[k].append([np.nan if s[n] is None else s[n] for n in NAMES])
    M = {k: np.array(v) for k, v in M.items()}
    ci = lambda a: [float(np.nanpercentile(a, 2.5)), float(np.nanpercentile(a, 97.5))]  # noqa: E731
    out = {"n_boot": N_BOOT, "units": int(len(ug)),
           "ci95": {k: {n: ci(M[k][:, i]) for i, n in enumerate(NAMES)} for k in M}, "paired": {}}
    for a, b in (("C", "B"), ("B", "A"), ("C", "A")):
        d = M[a] - M[b]
        out["paired"][f"{a}_minus_{b}"] = {n: {"ci95": ci(d[:, i]), "p_gt0": float(np.nanmean(d[:, i] > 0))}
                                           for i, n in enumerate(NAMES)}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--sha256")
    ap.add_argument("--smoke", action="store_true")
    a = ap.parse_args()
    paths = Paths(ROOT, demo=False)
    risky = risky_labels(paths)
    if a.smoke:
        df = read_split(paths, "val")
        out_path, meta = ROOT / "reports" / "test_v3_smoke_validation.json", {"smoke": True, "source": "validation cũ"}
    else:
        if OUT.exists():
            raise SystemExit(f"TỪ CHỐI: đã đo một lần ({OUT.name}).")
        if not a.file or not a.sha256:
            raise SystemExit("Cần --file và --sha256.")
        p = Path(a.file)
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        if got.lower() != a.sha256.lower():
            raise SystemExit(f"TỪ CHỐI: SHA-256 của {p.name} là {got}, không khớp {a.sha256}.")
        df = pd.read_csv(p, dtype=str, keep_default_na=False)
        out_path, meta = OUT, {"smoke": False, "file": p.name, "sha256": got}
    df = df.reset_index(drop=True)
    lab = df["label"].to_numpy()
    y = df["label"].isin(risky).astype(int).to_numpy()
    texts = df["text"].tolist()
    vo, co = load("artifacts_v3/message", OLD_V, SHA_OLD_JSON)
    vn, cn = load("artifacts_v4/message", NEW_V, SHA_NEW_JSON)
    so, sn = risky_score(vo, co, texts, risky)[0], risky_score(vn, cn, texts, risky)[0]
    flags = {"A": so >= THR_A, "B": so >= THR_B, "C": sn >= THR_C}
    if "pair_id" in df and (df["pair_id"] != "").any():
        groups = np.where(df["pair_id"] != "", "p:" + df["pair_id"], "r:" + df.index.astype(str)).astype(object)
    else:
        groups = np.arange(len(df))
    res = {**meta, "n": int(len(df)), "labels": {k: int(v) for k, v in pd.Series(lab).value_counts().items()},
           "arms": {"A": f"{OLD_V} @ {THR_A}", "B": f"{OLD_V} @ {THR_B}", "C": f"{NEW_V} @ {THR_C}"},
           "metrics": {k: stats(f, y, lab) for k, f in flags.items()}, "bootstrap": boot(flags, y, lab, groups)}
    if "hard" in df:  # mô tả thêm, không dùng để chọn gì
        res["by_hard"] = {h: {k: stats(f[m], y[m], lab[m]) for k, f in flags.items()}
                          for h in sorted(set(df["hard"])) for m in [(df["hard"] == h).to_numpy()]}
    out_path.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    for k, m in res["metrics"].items():
        print(f"{k}: precision {m['precision']:.3f}, recall {m['recall_risky']:.3f}, scam {m['scam_recall']:.3f}, "
              f"spam {m['spam_recall']:.3f}, FPR {m['benign_fpr']:.3f} {m['confusion']}")
    print("->", out_path)


if __name__ == "__main__":
    main()
