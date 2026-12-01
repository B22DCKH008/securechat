"""CHẨN ĐOÁN sau Bước D (không phải tiêu chí quyết định; ghi rõ là phân tích sau khi xem kết quả). Chỉ validation.

Câu hỏi: mức tăng recall `scam` trên các nhóm mới của validation (Bước D, +0,167) có phải do lối tắt `bit.ly` (scam 44, spam 0,
benign 1 trong dữ liệu đợt 1) hay do nội dung? Cách làm: xóa mọi link rút gọn (`bit.ly/...`, `tinyurl`, `cutt.ly`...) khỏi văn bản của TẤT CẢ
dữ liệu (train, validation, nhánh cũ và mới), huấn luyện lại hai nhánh và đo lại; kèm recall theo từng nhóm mới.

Chạy từ ml/:  python -X utf8 scripts/buoc_d_diagnostic.py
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

from securechat_ml.config import Paths, load_cfg, risky_labels  # noqa: E402
from securechat_ml.data.messages import read_messages  # noqa: E402
from securechat_ml.models.message.train import read_split  # noqa: E402

SHORT = re.compile(r"(?i)\b(?:https?://)?(?:bit\.ly|tinyurl\.com|cutt\.ly|rb\.gy|s\.id|t\.ly|is\.gd|goo\.gl|ow\.ly)/\S*")


def strip_short(df: pd.DataFrame) -> pd.DataFrame:
    d = df.copy()
    d["text"] = d["text"].map(lambda t: re.sub(r"\s+", " ", SHORT.sub("", t)).strip())
    return d[d["text"].str.len() > 0]


def run(old_train, old_val, new, cfg, seed, risky, label):
    rows, _ = v3.build_common_split(old_train, old_val, {"w1": new}, cfg["dedupe"]["near_dup_cosine"], seed, 0.2)
    train_all = rows[rows["side"] == "train"].reset_index(drop=True)
    val = rows[rows["side"] == "val"].reset_index(drop=True)
    new_mask = ((val["source"] == "synthetic") & (val["new_set"] != "")).to_numpy()
    out = {}
    for name, use in (("cu", set()), ("moi", {"w1"})):
        tr = train_all[(train_all["new_set"] == "") | (train_all["new_set"].isin(use))]
        m = v3.TfidfLR(cfg, seed).fit(tr["text"].tolist(), tr["label"].to_numpy())
        P = m.proba(val["text"].tolist())
        met = v3.arm_metrics(P, val, cfg["threshold"]["target_precision"], risky)
        flag = v3.risk_score(P) >= met["threshold"]
        out[name] = (met, flag)
    v = val[new_mask]
    res = {"label": label, "new_val_rows": int(new_mask.sum()), "new_val_groups": int(v["group_id"].nunique()),
           "cu_scam_recall_new": out["cu"][0]["synthetic_new"]["scam_recall"], "moi_scam_recall_new": out["moi"][0]["synthetic_new"]["scam_recall"],
           "cu_benign_fpr_new": out["cu"][0]["synthetic_new"]["benign_fpr"], "moi_benign_fpr_new": out["moi"][0]["synthetic_new"]["benign_fpr"],
           "real_pr_auc_cu": out["cu"][0]["real"]["pr_auc"], "real_pr_auc_moi": out["moi"][0]["real"]["pr_auc"]}
    g = []
    for gid, sub in v[v["label"] == "scam"].groupby("group"):
        idx = sub.index.to_numpy()
        g.append({"group": gid, "n": int(len(idx)), "cu": float(out["cu"][1][idx].mean()), "moi": float(out["moi"][1][idx].mean()),
                  "has_shortener": int(sub["text"].str.contains(SHORT).sum())})
    res["scam_groups_in_new_val"] = g
    return res


def main() -> None:
    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed = cfg["seed"]
    risky = risky_labels(paths)
    old_train, old_val = read_split(paths, "train"), read_split(paths, "val")
    new = pd.concat([read_messages(f, default_source="synthetic") for f in sorted(glob.glob(str(ROOT / "data/raw/messages_ai_synthetic_v2_*.csv")))],
                    ignore_index=True)
    if "group" not in new:
        new["group"] = ""
    results = [run(old_train, old_val, new, cfg, seed, risky, "gốc (như Bước D)"),
               run(strip_short(old_train), strip_short(old_val), strip_short(new), cfg, seed, risky, "đã xóa mọi link rút gọn khỏi tất cả dữ liệu")]
    for r in results:
        print(f"\n[{r['label']}] nhóm mới trong validation: {r['new_val_groups']} nhóm, {r['new_val_rows']} tin")
        print(f"  recall scam (nhóm mới): cũ {r['cu_scam_recall_new']:.3f} -> mới {r['moi_scam_recall_new']:.3f} (Δ {r['moi_scam_recall_new'] - r['cu_scam_recall_new']:+.3f}); "
              f"cảnh báo nhầm benign (nhóm mới): {r['cu_benign_fpr_new']:.3f} -> {r['moi_benign_fpr_new']:.3f}; PR-AUC real {r['real_pr_auc_cu']:.4f} -> {r['real_pr_auc_moi']:.4f}")
        for x in r["scam_groups_in_new_val"]:
            print(f"    {x['group']:38s} n={x['n']:2d}  cũ {x['cu']:.2f} -> mới {x['moi']:.2f}  (tin có link rút gọn: {x['has_shortener']})")
    (ROOT / "reports" / "nac_cao_message_buoc_d_chan_doan.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
