"""Huấn luyện nhánh e5 THAM KHẢO cho phép đo test v2 (model_card.md mục 7.10). CHỈ validation, KHÔNG đọc tập test nào.

Cùng khung chia và cùng dữ liệu train với model chính `msg-29bd2d-90790e` (train_message_vong3.py), cấu hình e5 cố định
(6 tầng, gộp đồ thị, 64 token, int8), lớp LR có C chọn bằng kiểm chứng chéo THEO NHÓM chỉ trên train, ngưỡng chọn trên
validation với precision mục tiêu của configs/message.yaml (0,95). Ghi vào models/artifacts_v3/message_e5/ (gitignored).

Chạy từ ml/:  python -X utf8 scripts/train_e5_final.py
"""
from __future__ import annotations

import glob
import importlib.util
import json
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
from securechat_ml.evaluation.metrics import threshold_for_precision  # noqa: E402
from securechat_ml.models.message.train import read_split  # noqa: E402

OUT = ROOT / "models" / "artifacts_v3" / "message_e5"


def main() -> None:
    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed, risky = cfg["seed"], risky_labels(paths)
    old_train, old_val = read_split(paths, "train"), read_split(paths, "val")
    files = sorted(glob.glob(str(ROOT / "data/raw/messages_ai_synthetic_v2_*.csv")))
    assert files, "không thấy dữ liệu đợt 1"
    for f in files:
        v3.assert_not_test(f)
    new = pd.concat([read_messages(f, default_source="synthetic") for f in files], ignore_index=True)
    if "group" not in new:
        new["group"] = ""
    rows, stats = v3.build_common_split(old_train, old_val, {"w1": new}, cfg["dedupe"]["near_dup_cosine"], seed, 0.20)
    train = rows[rows["side"] == "train"].reset_index(drop=True)
    val = rows[rows["side"] == "val"].reset_index(drop=True)
    print(f"train {len(train)}, validation {len(val)}", flush=True)

    m = v3.EncoderLR(v3.e5_encoder(), seed).fit(train["text"].tolist(), train["label"].to_numpy(), groups=train["group_id"].to_numpy())
    P = m.proba(val["text"].tolist())
    s = v3.risk_score(P)
    yv = val["label"].isin(risky).astype(int).to_numpy()
    th = threshold_for_precision(yv, s, cfg["threshold"]["target_precision"])
    flag = s >= th["threshold"]
    lab = val["label"].to_numpy()
    per = {}
    for name, mk in (("all", np.ones(len(val), bool)), ("real", (val["source"] == "real").to_numpy()),
                     ("synthetic", (val["source"] == "synthetic").to_numpy())):
        per[name] = {"n": int(mk.sum()), "precision": float(yv[mk][flag[mk]].mean()) if flag[mk].any() else None,
                     "scam_recall": float(flag[mk & (lab == "scam")].mean()) if (mk & (lab == "scam")).any() else None,
                     "benign_fpr": float(flag[mk & (lab == "benign")].mean()) if (mk & (lab == "benign")).any() else None}
    OUT.mkdir(parents=True, exist_ok=True)
    head = {"schema": "securechat.message-e5/1", "classes": list(m.clf.classes_), "coef": m.clf.coef_.tolist(),
            "intercept": m.clf.intercept_.tolist(), "C": m.C, "threshold": th["threshold"],
            "encoder": {"model": v3.E5_MODEL, "maxLen": v3.E5_MAXLEN}, "targetPrecision": cfg["threshold"]["target_precision"]}
    write_json(OUT / "e5_head.json", head, indent=None)
    rep = {"C": m.C, "cv_pr_auc": m.cv, "threshold": th, "validation": per, "train_rows": int(len(train)), "validation_rows": int(len(val)),
           "note": "Chỉ validation; không đọc tập test. Nhánh tham khảo cho test v2 (model_card.md mục 7.10)."}
    write_json(ROOT / "reports" / "message_e5_final_train.json", rep)
    print(json.dumps(rep, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
