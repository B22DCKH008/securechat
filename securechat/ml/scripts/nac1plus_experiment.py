"""Nấc 1+ của model tin nhắn: thử các biến thể trên VALIDATION. Không đọc tập test, không ghi đè model đã lưu.

Chạy (trong ml/, đã bật .venv):  python -X utf8 scripts/nac1plus_experiment.py

Biến thể (so với baseline = cấu hình hiện tại trong configs/message.yaml):
  base        TF-IDF (bỏ dấu) + hồi quy logistic                       (model đang dùng)
  keep        thêm kênh đặc trưng GIỮ DẤU (hai TF-IDF nối với nhau) + LR
  svm         LinearSVC có hiệu chỉnh xác suất (Platt) trên đặc trưng của base
  svm_keep    như svm nhưng trên đặc trưng của keep
  w_scam      như base nhưng nặng thêm lớp scam (x1,5 so với balanced)
  keep_w      keep + nặng thêm lớp scam
  ens         trung bình xác suất của keep (LR) và svm_keep

Cách so sánh: (1) validation cố định (571 tin, như cách chọn ngưỡng của dự án); (2) kiểm chứng chéo 5 phần theo NHÓM
trên train+validation để xem kết quả có ổn định không. Chỉ số: PR-AUC (rủi ro so với benign), recall tại precision >= 0,95
(ngưỡng chọn trên chính tập đang đo, như dự án), recall của lớp scam tại cùng ngưỡng, FPR tại cùng ngưỡng.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from sklearn.model_selection import GroupKFold
from sklearn.svm import LinearSVC

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.config import Paths, load_cfg, risky_labels  # noqa: E402
from securechat_ml.evaluation.metrics import threshold_for_precision  # noqa: E402
from securechat_ml.features.text import make_analyzer  # noqa: E402
from securechat_ml.models.message.train import read_split  # noqa: E402

paths = Paths(ROOT, demo=False)
cfg = load_cfg(paths, "message.yaml")
SEED = cfg["seed"]
RISKY = risky_labels(paths)
LABELS = ["benign", "scam", "spam"]  # thứ tự lớp của sklearn (alphabet)
TARGET_P = cfg["threshold"]["target_precision"]


def vectorizer(strip: bool) -> TfidfVectorizer:
    f = dict(cfg["featurizer"])
    f["strip_diacritics"] = strip
    return TfidfVectorizer(
        analyzer=make_analyzer(f),
        sublinear_tf=bool(f["sublinear_tf"]),
        min_df=int(f["min_df"]),
        max_features=f["max_features"],
        norm="l2",
        smooth_idf=True,
        dtype=np.float64,
    )


class Model:
    """Một biến thể: đặc trưng (bỏ dấu hoặc thêm kênh giữ dấu) + bộ phân loại."""

    def __init__(self, keep: bool, clf: str, scam_weight: float = 1.0):
        self.keep, self.clf_kind, self.scam_weight = keep, clf, scam_weight

    def _feats(self, texts, fit: bool):
        if fit:
            self.v1 = vectorizer(True)
            X = [self.v1.fit_transform(texts)]
            if self.keep:
                self.v2 = vectorizer(False)
                X.append(self.v2.fit_transform(texts))
        else:
            X = [self.v1.transform(texts)]
            if self.keep:
                X.append(self.v2.transform(texts))
        return sparse.hstack(X).tocsr() if len(X) > 1 else X[0]

    def fit(self, texts, y):
        X = self._feats(texts, True)
        y = np.asarray(y)
        cw = {c: len(y) / (3 * (y == c).sum()) for c in LABELS}  # tương đương class_weight="balanced"
        cw["scam"] *= self.scam_weight
        if self.clf_kind == "lr":
            self.clf = LogisticRegression(C=cfg["model"]["C"], class_weight=cw, max_iter=cfg["model"]["max_iter"], random_state=SEED)
        else:
            self.clf = CalibratedClassifierCV(LinearSVC(C=0.5, class_weight=cw, random_state=SEED, max_iter=5000), method="sigmoid", cv=5)
        self.clf.fit(X, y)
        assert list(self.clf.classes_) == LABELS
        return self

    def proba(self, texts):
        return self.clf.predict_proba(self._feats(texts, False))


class Ensemble:
    def __init__(self, a: Model, b: Model):
        self.a, self.b = a, b

    def fit(self, texts, y):
        self.a.fit(texts, y)
        self.b.fit(texts, y)
        return self

    def proba(self, texts):
        return (self.a.proba(texts) + self.b.proba(texts)) / 2


VARIANTS = {
    "base": lambda: Model(False, "lr"),
    "keep": lambda: Model(True, "lr"),
    "svm": lambda: Model(False, "svm"),
    "svm_keep": lambda: Model(True, "svm"),
    "w_scam": lambda: Model(False, "lr", 1.5),
    "keep_w": lambda: Model(True, "lr", 1.5),
    "ens": lambda: Ensemble(Model(True, "lr"), Model(True, "svm")),
}


def score_set(P: np.ndarray, labels: np.ndarray) -> dict:
    """Chỉ số trên một tập: điểm rủi ro = 1 - P(benign)."""
    s = 1.0 - P[:, LABELS.index("benign")]
    y = np.isin(labels, RISKY).astype(int)
    th = threshold_for_precision(y, s, TARGET_P)
    d = s >= th["threshold"]
    scam = labels == "scam"
    return {
        "pr_auc": float(average_precision_score(y, s)),
        "recall_p95": float(th["val_recall"]),
        "reached": bool(th["reached"]),
        "scam_recall": float(d[scam].mean()) if scam.any() else float("nan"),
        "fpr": float(d[y == 0].mean()),
        "macro_f1": float(_macro_f1(P, labels)),
    }


def _macro_f1(P, labels):
    pred = np.array(LABELS)[P.argmax(axis=1)]
    f = []
    for c in LABELS:
        tp = ((pred == c) & (labels == c)).sum()
        pr = tp / max((pred == c).sum(), 1)
        rc = tp / max((labels == c).sum(), 1)
        f.append(0 if pr + rc == 0 else 2 * pr * rc / (pr + rc))
    return float(np.mean(f))


def main() -> None:
    tr, va = read_split(paths, "train"), read_split(paths, "val")
    assert tr is not None and va is not None
    texts_tr, y_tr = tr["text"].tolist(), tr["label"].to_numpy()
    texts_va, y_va = va["text"].tolist(), va["label"].to_numpy()
    src_va = va["source"].to_numpy()

    pool = pd.concat([tr, va], ignore_index=True)
    groups = pool["group_id"].astype(str).to_numpy()
    pool_texts, pool_y = pool["text"].tolist(), pool["label"].to_numpy()

    out: dict = {"validation": {}, "cv5": {}, "note": "Chỉ dùng train và validation. Không đọc tập test."}
    for name, make in VARIANTS.items():
        t0 = time.perf_counter()
        m = make().fit(texts_tr, y_tr)
        P = m.proba(texts_va)
        v = score_set(P, y_va)
        for srcname in ("real", "synthetic"):
            msk = src_va == srcname
            v[f"pr_auc_{srcname}"] = float(average_precision_score(np.isin(y_va[msk], RISKY).astype(int), 1.0 - P[msk, LABELS.index("benign")]))
        out["validation"][name] = v

        folds = []
        for tri, tei in GroupKFold(n_splits=5).split(pool_texts, pool_y, groups):
            mf = make().fit([pool_texts[i] for i in tri], pool_y[tri])
            folds.append(score_set(mf.proba([pool_texts[i] for i in tei]), pool_y[tei]))
        out["cv5"][name] = {k: {"mean": float(np.mean([f[k] for f in folds])), "std": float(np.std([f[k] for f in folds]))} for k in ("pr_auc", "recall_p95", "scam_recall", "fpr")}
        print(f"[{name}] xong sau {time.perf_counter() - t0:.0f}s", flush=True)

    base_v, base_c = out["validation"]["base"], out["cv5"]["base"]
    print("\nVALIDATION cố định (571 tin)  | PR-AUC  recall@P>=0,95  scam-recall  FPR   | PR-AUC chat tổng hợp | macro-F1")
    for n, v in out["validation"].items():
        print(f"  {n:9s} {v['pr_auc']:.4f} ({v['pr_auc'] - base_v['pr_auc']:+.4f})  {v['recall_p95']:.3f} ({v['recall_p95'] - base_v['recall_p95']:+.3f})   {v['scam_recall']:.3f}      {v['fpr']:.3f} | {v['pr_auc_synthetic']:.4f} | {v['macro_f1']:.3f}")
    print("\nKIỂM CHỨNG CHÉO 5 phần theo nhóm (train+validation, trung bình ± độ lệch chuẩn giữa các phần)")
    for n, c in out["cv5"].items():
        print(f"  {n:9s} PR-AUC {c['pr_auc']['mean']:.4f}±{c['pr_auc']['std']:.4f}  recall@P95 {c['recall_p95']['mean']:.3f}±{c['recall_p95']['std']:.3f}  scam-recall {c['scam_recall']['mean']:.3f}  FPR {c['fpr']['mean']:.3f}")

    dest = ROOT / "reports" / "nac1plus_validation.json"
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("\n->", dest)


if __name__ == "__main__":
    main()
