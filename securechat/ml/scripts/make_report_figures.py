"""Sinh hình và bảng cho báo cáo từ model tin nhắn ĐÃ LƯU. Chỉ đọc, không train lại, không đổi ngưỡng.

Chạy (trong ml/, đã bật .venv):  python scripts/make_report_figures.py

Ra:
  reports/figures/*.png                    hình cho báo cáo
  reports/message_test_predictions.csv     dự đoán từng tin của tập test (để phân tích lỗi)
  reports/message_error_analysis.md        bảng tin bị bỏ sót / cảnh báo nhầm

Quy tắc giữ kết quả đáng tin: ngưỡng lấy từ models/artifacts/message/threshold.json (đã chọn trên validation).
Đường cong theo ngưỡng chỉ vẽ trên VALIDATION. Tập test chỉ dùng để báo cáo, không dùng để chọn gì.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, precision_recall_curve

ROOT = Path(__file__).resolve().parents[1]
SPLITS = ROOT / "data" / "splits" / "messages"
ART = ROOT / "models" / "artifacts" / "message"
REPORTS = ROOT / "reports"
FIGS = REPORTS / "figures"
LABELS = ["benign", "spam", "scam"]
RISKY = ["spam", "scam"]
SHA_TEST = "8fe3ae9327b53ec340e3a9d17737ed73ec3d6b9ade180dee7418f4eb3bb63a75"
COLORS = {"benign": "#2e7d32", "spam": "#f9a825", "scam": "#c62828"}
VI = {"benign": "bình thường", "spam": "spam", "scam": "lừa đảo"}

plt.rcParams.update({"figure.dpi": 140, "savefig.dpi": 160, "font.size": 10, "axes.spines.top": False, "axes.spines.right": False})


def sha256(p: Path) -> str:
    import hashlib

    return hashlib.sha256(p.read_bytes()).hexdigest()


def risky_score(art, texts):
    vec, clf = art["vectorizer"], art["classifier"]
    P = clf.predict_proba(vec.transform(texts))
    cls = list(clf.classes_)
    return P[:, [cls.index(c) for c in RISKY]].sum(axis=1), P, cls


def save(fig, name):
    FIGS.mkdir(parents=True, exist_ok=True)
    fig.tight_layout()
    fig.savefig(FIGS / name)
    plt.close(fig)
    print("  ->", FIGS / name)


def main() -> None:
    raw = ROOT / "data" / "raw" / "messages_handlabeled.csv"
    if sha256(raw) != SHA_TEST:
        sys.exit("Tập test gán tay KHÔNG khớp SHA-256 đã khóa. Dừng.")
    art = joblib.load(ART / "model.joblib")
    thr = float(json.loads((ART / "threshold.json").read_text(encoding="utf-8"))["threshold"])
    print("model", art["modelVersion"], "ngưỡng", round(thr, 4))

    tr = pd.read_csv(SPLITS / "train.csv")
    va = pd.read_csv(SPLITS / "val.csv")
    te = pd.read_csv(SPLITS / "test.csv")

    # ------------------------------------------------ 1. thành phần dữ liệu
    fig, ax = plt.subplots(1, 3, figsize=(11, 3.6), sharey=False)
    for a, (name, df) in zip(ax, [("Train", tr), ("Validation", va), ("Test (gán tay)", te)]):
        src = df["source"].fillna("?")
        order = sorted(src.unique())
        bottom = np.zeros(len(LABELS))
        palette = ["#1565c0", "#ef6c00", "#6a1b9a", "#00838f"]
        for i, s in enumerate(order):
            counts = np.array([((df["label"] == l) & (src == s)).sum() for l in LABELS])
            a.bar([VI[l] for l in LABELS], counts, bottom=bottom, label=s, color=palette[i % 4])
            bottom += counts
        for x, t in enumerate(bottom):
            a.text(x, t, int(t), ha="center", va="bottom", fontsize=9)
        a.set_title(f"{name}: {len(df)} tin")
        a.legend(fontsize=8, title="nguồn", title_fontsize=8)
    ax[0].set_ylabel("số tin")
    save(fig, "message_data_composition.png")

    # ------------------------------------------------ 2. điểm và dự đoán
    s_va, _, _ = risky_score(art, va["text"].tolist())
    s_te, P_te, cls = risky_score(art, te["text"].tolist())
    y_va = va["label"].isin(RISKY).to_numpy()
    y_te = te["label"].isin(RISKY).to_numpy()
    pred_te = s_te >= thr
    pred3 = np.array(cls)[P_te.argmax(axis=1)]

    # ------------------------------------------------ 3. ma trận nhầm lẫn (test)
    M = np.zeros((3, 3), dtype=int)
    for t, p in zip(te["label"], pred3):
        M[LABELS.index(t), LABELS.index(p)] += 1
    fig, ax = plt.subplots(figsize=(4.8, 4.2))
    ax.imshow(M, cmap="Blues")
    for i in range(3):
        for j in range(3):
            ax.text(j, i, M[i, j], ha="center", va="center", color="white" if M[i, j] > M.max() / 2 else "black", fontsize=13)
    ax.set_xticks(range(3), [VI[l] for l in LABELS])
    ax.set_yticks(range(3), [VI[l] for l in LABELS])
    ax.set_xlabel("model dự đoán (nhãn có xác suất cao nhất)")
    ax.set_ylabel("nhãn thật")
    ax.set_title("Ma trận nhầm lẫn 3 nhãn, tập test (300 tin)")
    save(fig, "message_confusion_3class.png")

    # ma trận 2 lớp theo ngưỡng cảnh báo (kết quả sản phẩm thực sự dùng)
    tp = int((pred_te & y_te).sum())
    fn = int((~pred_te & y_te).sum())
    fp = int((pred_te & ~y_te).sum())
    tn = int((~pred_te & ~y_te).sum())
    fig, ax = plt.subplots(figsize=(4.6, 3.8))
    B = np.array([[tn, fp], [fn, tp]])
    ax.imshow(B, cmap="Blues")
    for i in range(2):
        for j in range(2):
            ax.text(j, i, B[i, j], ha="center", va="center", color="white" if B[i, j] > B.max() / 2 else "black", fontsize=14)
    ax.set_xticks(range(2), ["không cảnh báo", "cảnh báo"])
    ax.set_yticks(range(2), ["bình thường", "rủi ro"])
    ax.set_xlabel(f"quyết định tại ngưỡng {thr:.4f}")
    ax.set_ylabel("nhãn thật")
    ax.set_title("Cảnh báo hay không, tập test")
    save(fig, "message_confusion_risky.png")

    # ------------------------------------------------ 4. đường PR (test) + điểm vận hành
    p, r, _ = precision_recall_curve(y_te, s_te)
    fig, ax = plt.subplots(figsize=(5.2, 4.2))
    ax.plot(r, p, color="#1565c0", label=f"model (PR-AUC {average_precision_score(y_te, s_te):.3f})")
    prec_op, rec_op = tp / max(tp + fp, 1), tp / max(tp + fn, 1)
    ax.scatter([rec_op], [prec_op], color="#c62828", zorder=5, label=f"ngưỡng đang dùng: P={prec_op:.3f}, R={rec_op:.3f}")
    ax.axhline(0.90, ls="--", color="gray", lw=0.8)
    ax.axvline(0.80, ls="--", color="gray", lw=0.8, label="tiêu chí đạt: P ≥ 0,90, R ≥ 0,80")
    ax.axhline(y_te.mean(), ls=":", color="#999", lw=0.8, label=f"mức ngẫu nhiên (tỷ lệ rủi ro {y_te.mean():.2f})")
    ax.set_xlabel("recall")
    ax.set_ylabel("precision")
    ax.set_xlim(0, 1.01)
    ax.set_ylim(0.5, 1.01)
    ax.set_title("Đường precision-recall, nhóm rủi ro, tập test")
    ax.legend(fontsize=8, loc="lower left")
    save(fig, "message_pr_curve_test.png")

    # ------------------------------------------------ 5. phân bố điểm theo nhãn (test)
    fig, ax = plt.subplots(figsize=(6.4, 3.8))
    bins = np.linspace(0, 1, 26)
    for l in LABELS:
        ax.hist(s_te[(te["label"] == l).to_numpy()], bins=bins, alpha=0.55, label=f"{VI[l]} ({(te['label'] == l).sum()})", color=COLORS[l])
    ax.axvline(thr, color="black", ls="--", lw=1.2)
    ax.text(thr + 0.01, ax.get_ylim()[1] * 0.92, f"ngưỡng {thr:.3f}", fontsize=9)
    ax.set_xlabel("điểm rủi ro (1 trừ xác suất bình thường)")
    ax.set_ylabel("số tin")
    ax.set_title("Điểm rủi ro theo nhãn thật, tập test")
    ax.legend(fontsize=8)
    save(fig, "message_score_distribution_test.png")

    # ------------------------------------------------ 6. đánh đổi theo ngưỡng, CHỈ validation
    grid = np.linspace(0.05, 0.95, 91)
    P_, R_, F_ = [], [], []
    for t in grid:
        d = s_va >= t
        tp_ = (d & y_va).sum()
        P_.append(tp_ / max(d.sum(), 1))
        R_.append(tp_ / max(y_va.sum(), 1))
        F_.append((d & ~y_va).sum() / max((~y_va).sum(), 1))
    fig, ax = plt.subplots(figsize=(6.4, 3.9))
    ax.plot(grid, P_, label="precision", color="#1565c0")
    ax.plot(grid, R_, label="recall", color="#2e7d32")
    ax.plot(grid, F_, label="tỷ lệ cảnh báo nhầm (FPR)", color="#c62828")
    ax.axvline(thr, color="black", ls="--", lw=1.1)
    ax.axhline(0.95, color="gray", ls=":", lw=0.9)
    ax.text(thr + 0.01, 0.06, f"ngưỡng đã chọn {thr:.3f}\n(precision mục tiêu 0,95 trên validation)", fontsize=8)
    ax.set_xlabel("ngưỡng cảnh báo")
    ax.set_ylabel("giá trị")
    ax.set_title(f"Đánh đổi theo ngưỡng trên VALIDATION ({len(va)} tin)")
    ax.legend(fontsize=8, loc="center left")
    save(fig, "message_threshold_tradeoff_val.png")

    # ------------------------------------------------ 7. dự đoán từng tin + phân tích lỗi
    out = te.copy()
    out["risk_score"] = s_te.round(4)
    out["pred_label"] = pred3
    out["warned"] = pred_te.astype(int)
    out["outcome"] = np.where(y_te & pred_te, "TP", np.where(y_te & ~pred_te, "FN", np.where(~y_te & pred_te, "FP", "TN")))
    out.drop(columns=[c for c in ("group", "group_id", "lang") if c in out.columns]).to_csv(REPORTS / "message_test_predictions.csv", index=False, encoding="utf-8")
    print("  ->", REPORTS / "message_test_predictions.csv")
    summary = out.groupby(["label", "outcome"]).size().unstack(fill_value=0)
    print(summary)
    print(f"TP={tp} FN={fn} FP={fp} TN={tn}  precision={prec_op:.3f} recall={rec_op:.3f} FPR={fp / max(fp + tn, 1):.3f}")


if __name__ == "__main__":
    main()
