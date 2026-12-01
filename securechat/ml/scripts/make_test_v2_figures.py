"""Vẽ hình cho kết quả test v2 CHỈ từ reports/test_v2_mot_lan.json (số tổng hợp đã lưu).

Không đọc tập test, không nạp model. Chạy (trong ml/):  python scripts/make_test_v2_figures.py
Ra: reports/figures/test_v2_confusion_risky.png, reports/figures/test_v2_so_sanh_ci.png
"""

from __future__ import annotations

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
REP = ROOT / "reports"
FIGS = REP / "figures"
d = json.loads((REP / "test_v2_mot_lan.json").read_text(encoding="utf-8"))

plt.rcParams.update({"figure.dpi": 140, "savefig.dpi": 160, "font.size": 10, "axes.spines.top": False, "axes.spines.right": False})

NAMES = {"main": "Model chính (90790e)", "old": "Mốc vòng 2 (f60d69)", "e5": "e5-small (không dùng)"}
COL = {"main": "#1565c0", "old": "#9e9e9e", "e5": "#ef6c00"}

# 1. Ma trận nhầm lẫn nhị phân (rủi ro / bình thường), 3 model
fig, axes = plt.subplots(1, 3, figsize=(11, 3.8))
for ax, k in zip(axes, ["main", "old", "e5"]):
    c = d["metrics"][k]["confusion"]
    m = np.array([[c["tn"], c["fp"]], [c["fn"], c["tp"]]])
    ax.imshow(m, cmap="Blues")
    for i in range(2):
        for j in range(2):
            ax.text(j, i, m[i, j], ha="center", va="center", color="white" if m[i, j] > m.max() / 2 else "black", fontsize=13)
    ax.set_xticks([0, 1], ["không cảnh báo", "cảnh báo"])
    ax.set_yticks([0, 1], ["thật: bình thường", "thật: rủi ro"])
    ax.set_title(NAMES[k], fontsize=10)
fig.suptitle("Tập test v2 (450 tin): cảnh báo hay không, theo từng model", y=1.02)
fig.tight_layout()
fig.savefig(FIGS / "test_v2_confusion_risky.png", bbox_inches="tight")
plt.close(fig)

# 2. So sánh số đo với khoảng tin cậy 95% (bootstrap theo nhóm)
metrics = [("precision", "precision"), ("recall_risky", "recall rủi ro"), ("scam_recall", "recall scam"), ("benign_fpr", "cảnh báo nhầm tin thường")]
fig, axes = plt.subplots(1, 4, figsize=(12, 3.6))
for ax, (key, label) in zip(axes, metrics):
    for i, k in enumerate(["main", "old", "e5"]):
        v = d["metrics"][k][key]
        lo, hi = d["bootstrap"]["ci95"][k][key]
        ax.errorbar(i, v, yerr=[[v - lo], [hi - v]], fmt="o", color=COL[k], capsize=4)
        ax.text(i, hi + 0.02, f"{v:.3f}".replace(".", ","), ha="center", fontsize=8)
    ax.set_xticks(range(3), ["chính", "vòng 2", "e5"])
    ax.set_ylim(0, 1.12)
    ax.set_title(label, fontsize=10)
fig.suptitle("Tập test v2: giá trị đo và khoảng tin cậy 95% (bootstrap theo nhóm, 2.000 lần)", y=1.02)
fig.tight_layout()
fig.savefig(FIGS / "test_v2_so_sanh_ci.png", bbox_inches="tight")
plt.close(fig)
print("ok")
