"""Đo ba nhánh trên tập test v2 ĐÚNG MỘT LẦN (model_card.md mục 7.10): 90790e (chính), f60d69 (mốc cũ, chỉ mô tả), e5 (tham khảo).

QUY TẮC: không dùng kết quả để chọn lại model, ngưỡng hay cấu hình. Chỉ phép so e5 với model chính dùng để quyết định (điều kiện ở 7.10);
phép so model chính với mốc cũ chỉ báo cáo. Script TỪ CHỐI chạy lần hai (có tệp kết quả thì dừng) và TỪ CHỐI nếu SHA-256 của tệp
test không khớp giá trị bạn đưa vào (tệp phải đã khóa trước khi đo).

Chạy từ ml/:
  python -X utf8 scripts/test_v2_once.py --file data/raw/messages_handlabeled_v2.csv --sha256 <băm đã khóa>
Chạy thử mã trên VALIDATION (không đụng test, không khóa):  python -X utf8 scripts/test_v2_once.py --smoke
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
_sp = importlib.util.spec_from_file_location("vong3", ROOT / "scripts" / "message_vong3_eval.py")
v3 = importlib.util.module_from_spec(_sp)
_sp.loader.exec_module(v3)

from securechat_ml.config import Paths, risky_labels  # noqa: E402
from securechat_ml.data.messages import read_messages  # noqa: E402
from securechat_ml.models.message.train import read_split, risky_score  # noqa: E402

OUT = ROOT / "reports" / "test_v2_mot_lan.json"
ART = ROOT / "models"
N_BOOT, SEED = 2000, 0
MAIN, OLD = "msg-29bd2d-90790e", "msg-29bd2d-f60d69"


def load_sk(dirpath: Path, expect: str):
    d = joblib.load(dirpath / "model.joblib")
    thr = json.loads((dirpath / "threshold.json").read_text(encoding="utf-8"))
    assert d["modelVersion"] == expect == thr["modelVersion"], (d["modelVersion"], expect)
    return d["vectorizer"], d["classifier"], float(thr["threshold"])


def scores(df: pd.DataFrame, risky: list[str]) -> dict[str, tuple[np.ndarray, float]]:
    texts = df["text"].tolist()
    out = {}
    for name, ver, sub in (("main", MAIN, "artifacts_v3/message"), ("old", OLD, "artifacts/message")):
        vec, clf, thr = load_sk(ART / sub, ver)
        out[name] = (risky_score(vec, clf, texts, risky)[0], thr)
    head = json.loads((ART / "artifacts_v3/message_e5/e5_head.json").read_text(encoding="utf-8"))
    X = v3.e5_encoder()(texts)
    z = X @ np.array(head["coef"]).T + np.array(head["intercept"])
    z -= z.max(axis=1, keepdims=True)
    P = np.exp(z) / np.exp(z).sum(axis=1, keepdims=True)
    assert head["classes"] == v3.LABELS
    out["e5"] = (1.0 - P[:, v3.LABELS.index("benign")], float(head["threshold"]))
    return out


def stats(flag: np.ndarray, y: np.ndarray, lab: np.ndarray) -> dict:
    tp, fp = int((flag & (y == 1)).sum()), int((flag & (y == 0)).sum())
    fn, tn = int((~flag & (y == 1)).sum()), int((~flag & (y == 0)).sum())
    r = lambda m: float(flag[m].mean()) if m.any() else None  # noqa: E731
    return {"n": int(len(y)), "precision": tp / (tp + fp) if tp + fp else None, "recall_risky": tp / (tp + fn) if tp + fn else None,
            "scam_recall": r(lab == "scam"), "spam_recall": r(lab == "spam"), "benign_fpr": r(lab == "benign"),
            "confusion": {"tp": tp, "fp": fp, "fn": fn, "tn": tn}}


def boot(flags: dict[str, np.ndarray], y: np.ndarray, lab: np.ndarray, groups: np.ndarray) -> dict:
    """Bootstrap theo nhóm (mỗi dòng là một nhóm nếu không có cột group); cùng mẫu cho mọi nhánh nên so cặp được."""
    rng = np.random.default_rng(SEED)
    ug, inv = np.unique(groups, return_inverse=True)
    members = [np.where(inv == i)[0] for i in range(len(ug))]
    metrics = {k: [] for k in flags}
    for _ in range(N_BOOT):
        idx = np.concatenate([members[i] for i in rng.integers(0, len(ug), len(ug))])
        for k, f in flags.items():
            s = stats(f[idx], y[idx], lab[idx])
            metrics[k].append([np.nan if s[n] is None else s[n] for n in ('precision', 'scam_recall', 'recall_risky', 'benign_fpr')])
    names = ["precision", "scam_recall", "recall_risky", "benign_fpr"]
    M = {k: np.array(v) for k, v in metrics.items()}
    ci = lambda a: [float(np.nanpercentile(a, 2.5)), float(np.nanpercentile(a, 97.5))]  # noqa: E731
    out = {"n_boot": N_BOOT, "units": int(len(ug)), "ci95": {k: {n: ci(M[k][:, i]) for i, n in enumerate(names)} for k in M}, "paired": {}}
    for a, b in (("e5", "main"), ("main", "old")):
        d = M[a] - M[b]
        out["paired"][f"{a}_minus_{b}"] = {n: {"ci95": ci(d[:, i]), "p_gt0": float(np.nanmean(d[:, i] > 0))} for i, n in enumerate(names)}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file")
    ap.add_argument("--sha256")
    ap.add_argument("--smoke", action="store_true", help="chạy thử trên validation, không khóa, không đọc test")
    a = ap.parse_args()
    paths = Paths(ROOT, demo=False)
    risky = risky_labels(paths)
    if a.smoke:
        df = read_split(paths, "val")
        out_path = ROOT / "reports" / "test_v2_smoke_validation.json"
        meta = {"smoke": True, "source": "validation cũ (không phải test)"}
    else:
        if OUT.exists():
            raise SystemExit(f"TỪ CHỐI: đã đo một lần ({OUT.name}). Không đo lại trên tập test.")
        if not a.file or not a.sha256:
            raise SystemExit("Cần --file và --sha256 (băm đã khóa trước khi đo).")
        p = Path(a.file)
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        if got.lower() != a.sha256.lower():
            raise SystemExit(f"TỪ CHỐI: SHA-256 của {p.name} là {got}, không khớp {a.sha256}.")
        df = read_messages(p, default_source="real")
        out_path, meta = OUT, {"smoke": False, "file": p.name, "sha256": got}
    df = df.reset_index(drop=True)
    lab = df["label"].to_numpy()
    y = df["label"].isin(risky).astype(int).to_numpy()
    if "pair_id" in df and (df["pair_id"] != "").any():  # cặp đối chứng cùng một đơn vị bootstrap
        groups = np.where(df["pair_id"] != "", "p:" + df["pair_id"], "r:" + df.index.astype(str)).astype(object)
    elif "group" in df and (df["group"] != "").any():
        groups = df["group"].to_numpy()
    else:
        groups = np.arange(len(df))
    sc = scores(df, risky)
    flags = {k: s >= thr for k, (s, thr) in sc.items()}
    res = {**meta, "n": int(len(df)), "labels": {k: int(v) for k, v in pd.Series(lab).value_counts().items()},
           "versions": {"main": MAIN, "old": OLD, "e5": "e5-6L-64-int8 + LR"}, "thresholds": {k: thr for k, (_, thr) in sc.items()},
           "metrics": {k: stats(flags[k], y, lab) for k in flags}, "bootstrap": boot(flags, y, lab, groups),
           "roles": {"main": "model chính", "old": "mốc cũ, chỉ mô tả, không dùng để đổi model", "e5": "tham khảo; chỉ e5 so với main dùng để quyết định (mục 7.10)"}}
    pe = res["bootstrap"]["paired"]["e5_minus_main"]
    res["decision_7_10"] = {"e5_beats_main_statistically": bool(pe["scam_recall"]["ci95"][0] > 0 and pe["precision"]["ci95"][0] >= 0),
                            "note": "Còn phải thêm điều kiện kích thước, nạp lần đầu, độ trễ ở mục 7.3 mới được đổi sang e5."}
    out_path.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    for k, m in res["metrics"].items():
        print(f"{k}: precision {m['precision']}, recall {m['recall_risky']:.3f}, scam {m['scam_recall']:.3f}, FPR benign {m['benign_fpr']:.3f}  {m['confusion']}")
    print("e5 - main:", json.dumps(pe["scam_recall"]), "| quyết định:", res["decision_7_10"])
    print("->", out_path)


if __name__ == "__main__":
    main()
