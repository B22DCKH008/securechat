"""THÍ NGHIỆM vòng 3, URL Nấc 2 (không phải pipeline chính). CHỈ ĐO TRÊN VALIDATION.

Tiêu chí đặt trước nằm ở `model_card.md`, mục 7.5. Mục tiêu: recall >= 0,40 tại FPR 1% trên `val_cross`
(ngưỡng chọn trên chính `val_cross`, như quy ước của thí nghiệm n-gram ký tự trước đó). Ràng buộc: recall `val_in`
(tại FPR 1%, ngưỡng chọn trên `val_in`) giảm không quá 0,03 so với mốc B0.

QUY TẮC CỨNG của script này:
  - Chỉ đọc train.csv, val_in.csv, val_cross.csv. KHÔNG bao giờ đọc test_in.csv / test_cross.csv (đã bị xem nhiều lần).
  - Không ghi đè model đang dùng; không xuất model. Chỉ ghi `reports/nac_cao_url.json`.

CẤU HÌNH ĐẶT TRƯỚC (tối đa 6, theo model card 7.5; mọi cấu hình đã chạy đều được ghi lại, kể cả thất bại):
  B0  (mốc, không tính vào 6): LR + 26 đặc trưng cũ (bỏ has_www), trọng số PhishVN = 1. Dùng để kiểm tra script tái lập số cũ.
  U1  LR + đặc trưng v2 (26 cũ + 14 mới, `features/url_v2.py`), trọng số PhishVN = 1   (tách riêng tác dụng của đặc trưng mới)
  U2  LR + đặc trưng v2, trọng số PhishVN = 5
  U3  LR + đặc trưng v2, trọng số PhishVN = 20
  U4  GBDT (n_estimators=200, max_depth=4, learning_rate=0.1, subsample=0.8) + v2, trọng số = tốt nhất trong U1-U3 (theo val_cross)
  U5  LR + v2 + TF-IDF n-gram ký tự (3-5, tối đa 20.000 đặc trưng), trọng số = tốt nhất trong U1-U3
  U6  CHỈ chạy nếu U4 đạt recall val_cross >= 0,30: GBDT (n_estimators=300, max_depth=5), trọng số như U4
Trọng số PhishVN = hệ số nhân sample_weight cho các dòng train có source == 'phishvn' (PhiUSIIL luôn 1).

Số hiệu chỉnh thêm, chỉ để tham khảo (KHÔNG phải tiêu chí): recall nửa-chia (chọn ngưỡng trên một nửa val_cross, đo trên nửa
còn lại, 50 lần) để thấy mức lạc quan của việc chọn ngưỡng trên chính tập đo.

Chạy từ thư mục ml/ với .venv đang bật:   python scripts/url_nac2_experiment.py
"""
from __future__ import annotations

import argparse
import json
import re
import time
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.ensemble import GradientBoostingClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

from securechat_ml.evaluation.metrics import binary_report, threshold_for_fpr
from securechat_ml.features.url import FEATURE_NAMES
from securechat_ml.features.url_v2 import FEATURE_NAMES_V2, extract_features_v2

ALLOWED = ("train", "val_in", "val_cross")  # không có test_*
EXCLUDE = {"has_www"}
MAX_FPR = 0.01
_SCHEME = re.compile(r"^[a-z][a-z0-9+.\-]*://")


def norm(u: str, max_len: int = 200) -> str:
    s = _SCHEME.sub("", str(u).strip().lower())
    if s.startswith("www."):
        s = s[4:]
    return "^" + s[:max_len] + "$"


def load(dirp: Path) -> dict[str, pd.DataFrame]:
    out = {}
    for n in ALLOWED:
        out[n] = pd.read_csv(dirp / f"{n}.csv", dtype={"url": str}, keep_default_na=False)
    return out


def featurize(df: pd.DataFrame, cache: Path | None) -> np.ndarray:
    if cache is not None and cache.exists():
        arr = np.load(cache)
        if arr.shape[0] == len(df):
            return arr
    arr = np.array([extract_features_v2(u) for u in df["url"].tolist()], dtype=np.float64)
    if cache is not None:
        cache.parent.mkdir(parents=True, exist_ok=True)
        np.save(cache, arr)
    return arr


def cols(names: list[str]) -> list[int]:
    return [FEATURE_NAMES_V2.index(n) for n in names if n not in EXCLUDE]


def recall_at_fpr(y: np.ndarray, score: np.ndarray) -> dict:
    t = threshold_for_fpr(y, score, MAX_FPR)
    rep = binary_report(y, score, t["threshold"])
    return {"threshold": t["threshold"], "recall": rep["recall"], "fpr": rep["fpr"], "pr_auc": rep["pr_auc"], "reached": t["reached"]}


def halfsplit_recall(y: np.ndarray, score: np.ndarray, n: int = 50, seed: int = 0) -> float:
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(n):
        idx = np.arange(len(y))
        rng.shuffle(idx)
        half = len(idx) // 2
        a, b = idx[:half], idx[half:]
        if len(np.unique(y[a])) < 2 or len(np.unique(y[b])) < 2:
            continue
        thr = threshold_for_fpr(y[a], score[a], MAX_FPR)["threshold"]
        out.append(binary_report(y[b], score[b], thr)["recall"])
    return float(np.mean(out)) if out else float("nan")


def tier_recall(df: pd.DataFrame, y: np.ndarray, score: np.ndarray, thr: float) -> dict:
    pred = score >= thr
    out = {}
    for tiers, name in ((["gold", "silver"], "gold_silver"), (["gold"], "gold"), (["silver"], "silver"), (["bronze"], "bronze")):
        m = (y == 1) & df["tier"].isin(tiers).to_numpy()
        out[name] = {"positives": int(m.sum()), "recall": float(pred[m].mean()) if m.sum() else float("nan")}
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--splits", default="data/splits/urls")
    ap.add_argument("--out", default="reports/nac_cao_url.json")
    ap.add_argument("--cache", default="data/interim/url_v2_features")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    data = load(Path(args.splits))
    cache_dir = Path(args.cache)
    X = {n: featurize(df, cache_dir / f"{n}.npy") for n, df in data.items()}
    Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
    is_vn = (data["train"]["source"] == "phishvn").to_numpy()
    print({n: X[n].shape for n in X}, "phishvn train:", int(is_vn.sum()), flush=True)

    base_cols = cols(FEATURE_NAMES)
    v2_cols = cols(FEATURE_NAMES_V2)

    results: dict[str, dict] = {}
    scores: dict[str, dict[str, np.ndarray]] = {}

    def evaluate(name: str, desc: str, pred_fn, extra: dict) -> None:
        t0 = time.time()
        s_cross = pred_fn("val_cross")
        s_in = pred_fn("val_in")
        cross = recall_at_fpr(Y["val_cross"], s_cross)
        vin = recall_at_fpr(Y["val_in"], s_in)
        res = {
            "description": desc,
            "val_cross": {**cross, "recall_halfsplit_mean": halfsplit_recall(Y["val_cross"], s_cross),
                          "by_tier_at_threshold": tier_recall(data["val_cross"], Y["val_cross"], s_cross, cross["threshold"])},
            "val_in": vin,
            **extra,
        }
        results[name] = res
        print(f"{name}: val_cross recall@FPR1% = {cross['recall']:.3f} (nửa-chia {res['val_cross']['recall_halfsplit_mean']:.3f}, "
              f"PR-AUC {cross['pr_auc']:.3f}); val_in recall = {vin['recall']:.3f}  [{extra.get('fit_seconds', 0):.0f}s fit, {time.time() - t0:.0f}s eval]", flush=True)

    def fit_lr(cols_: list[int], w: float, sparse_extra=None):
        t0 = time.time()
        sw = np.where(is_vn, w, 1.0)
        sc = StandardScaler(with_mean=sparse_extra is None).fit(X["train"][:, cols_])
        def mat(split: str):
            a = sc.transform(X[split][:, cols_])
            if sparse_extra is not None:
                a = sp.hstack([sp.csr_matrix(a), sparse_extra(split)], format="csr")
            return a
        clf = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced", random_state=args.seed)
        clf.fit(mat("train"), Y["train"], sample_weight=sw)
        return (lambda split: clf.decision_function(mat(split))), time.time() - t0, clf

    def fit_gbdt(cols_: list[int], w: float, n: int, depth: int):
        t0 = time.time()
        sw = np.where(is_vn, w, 1.0)
        clf = GradientBoostingClassifier(n_estimators=n, max_depth=depth, learning_rate=0.1, subsample=0.8, random_state=args.seed)
        clf.fit(X["train"][:, cols_], Y["train"], sample_weight=sw)
        nodes = int(sum(e[0].tree_.node_count for e in clf.estimators_))
        return (lambda split: clf.decision_function(X[split][:, cols_])), time.time() - t0, nodes

    # B0: mốc
    fn, secs, clf = fit_lr(base_cols, 1.0)
    evaluate("B0", "LR + 26 đặc trưng cũ (bỏ has_www), trọng số PhishVN 1 (mốc, không tính vào 6 cấu hình)", fn,
             {"counted": False, "fit_seconds": secs, "n_params": int(clf.coef_.size + 1), "approx_json_kb": round((clf.coef_.size + 1) * 0.03, 2)})

    # U1-U3: đặc trưng v2, ba mức trọng số
    best_w, best_recall = 1.0, -1.0
    for name, w in (("U1", 1.0), ("U2", 5.0), ("U3", 20.0)):
        fn, secs, clf = fit_lr(v2_cols, w)
        evaluate(name, f"LR + đặc trưng v2, trọng số PhishVN {w:g}", fn,
                 {"counted": True, "phishvn_weight": w, "fit_seconds": secs, "n_params": int(clf.coef_.size + 1), "approx_json_kb": round((clf.coef_.size + 1) * 0.03, 2)})
        r = results[name]["val_cross"]["recall"]
        if r > best_recall + 1e-12:  # hòa thì giữ trọng số nhỏ hơn
            best_recall, best_w = r, w
    print(f"trọng số tốt nhất trong U1-U3 (theo val_cross): {best_w:g}", flush=True)

    # U4: GBDT
    fn, secs, nodes = fit_gbdt(v2_cols, best_w, 200, 4)
    evaluate("U4", f"GBDT (200 cây, độ sâu 4) + v2, trọng số PhishVN {best_w:g}", fn,
             {"counted": True, "phishvn_weight": best_w, "fit_seconds": secs, "tree_nodes": nodes, "approx_json_kb": round(nodes * 0.05, 1)})

    # U5: LR + v2 + TF-IDF n-gram ký tự
    t0 = time.time()
    vec = TfidfVectorizer(analyzer="char", ngram_range=(3, 5), max_features=20_000, sublinear_tf=True, dtype=np.float32)
    vec.fit([norm(u) for u in data["train"]["url"]])
    tf = {n: vec.transform([norm(u) for u in df["url"]]) for n, df in data.items()}
    print(f"TF-IDF xong ({time.time() - t0:.0f}s), từ vựng {len(vec.vocabulary_)}", flush=True)
    fn, secs, clf = fit_lr(v2_cols, best_w, sparse_extra=lambda s: tf[s])
    evaluate("U5", f"LR + v2 + TF-IDF n-gram ký tự (3-5, 20k), trọng số PhishVN {best_w:g}", fn,
             {"counted": True, "phishvn_weight": best_w, "fit_seconds": secs, "n_params": int(clf.coef_.size + 1), "approx_json_kb": round(clf.coef_.size * 0.03 + len(vec.vocabulary_) * 0.03, 1)})

    # U6: chỉ khi U4 hứa hẹn
    if results["U4"]["val_cross"]["recall"] >= 0.30:
        fn, secs, nodes = fit_gbdt(v2_cols, best_w, 300, 5)
        evaluate("U6", f"GBDT (300 cây, độ sâu 5) + v2, trọng số PhishVN {best_w:g}", fn,
                 {"counted": True, "phishvn_weight": best_w, "fit_seconds": secs, "tree_nodes": nodes, "approx_json_kb": round(nodes * 0.05, 1)})
    else:
        results["U6"] = {"description": "không chạy: U4 chưa đạt recall val_cross 0,30 (điều kiện đặt trước)", "counted": False, "skipped": True}
        print("U6 bỏ qua (U4 < 0,30)", flush=True)

    b0 = results["B0"]["val_in"]["recall"]
    verdict = {}
    for k, v in results.items():
        if v.get("skipped") or k == "B0":
            continue
        rc = v["val_cross"]["recall"]
        verdict[k] = {
            "meets_target_0.40": bool(rc >= 0.40),
            "val_in_regress_ok": bool(v["val_in"]["recall"] >= b0 - 0.03),
        }
    out = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "note": "Chỉ validation. Tiêu chí: model_card.md mục 7.5 (recall val_cross >= 0,40 tại FPR 1%; val_in giảm không quá 0,03 so với B0).",
        "n_features_v2": len(v2_cols),
        "val_cross": {"n": int(len(Y["val_cross"])), "positives": int(Y["val_cross"].sum()), "negatives": int((Y["val_cross"] == 0).sum())},
        "best_phishvn_weight_u1_u3": best_w,
        "results": results,
        "verdict_vs_pre_registered_criteria": verdict,
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print("ĐÃ GHI", args.out, flush=True)


if __name__ == "__main__":
    main()
