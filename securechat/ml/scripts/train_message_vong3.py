"""Huấn luyện model tin nhắn BẢN CHÍNH THỨC của vòng 3 (Nấc 1 + dữ liệu cũ cộng đợt 1), xuất JSON và kiểm khớp Python.

QUY TẮC CỨNG:
  - KHÔNG đọc tập test nào (test gán tay cũ, test v2). Ngưỡng chọn CHỈ trên validation chung (như phép so quyết định ở model_card.md mục 7).
  - KHÔNG ghi đè model đang dùng: ghi vào models/artifacts_v3/ (bản sao của models/artifacts với phần tin nhắn thay mới).
  - Cùng khung chia, cùng cấu hình (configs/message.yaml), cùng ngưỡng mục tiêu precision 0,95 như nhánh "mới" của Bước D, nên model
    này chính là model đã được đánh giá ở Bước D và phép so quyết định (cùng validation chung 823 tin).
  - KHÔNG chạy `train-message` (lệnh đó ghi đè model đang dùng và in số đo trên tập test cũ).

Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/train_message_vong3.py
"""
from __future__ import annotations

import glob
import hashlib
import importlib.util
import json
import shutil
import sys
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
_sp = importlib.util.spec_from_file_location("vong3", ROOT / "scripts" / "message_vong3_eval.py")
v3 = importlib.util.module_from_spec(_sp)
_sp.loader.exec_module(v3)

from securechat_ml.config import Paths, load_cfg, load_yaml, risky_labels, write_json  # noqa: E402
from securechat_ml.data.messages import read_messages  # noqa: E402
from securechat_ml.evaluation.metrics import threshold_for_precision  # noqa: E402
from securechat_ml.export.message_json import build_message_fixtures, build_model_dict, predict_message_json  # noqa: E402
from securechat_ml.features.text import FEATURIZER_SPEC_VERSION  # noqa: E402
from securechat_ml.models.message.rules import export_rules_json  # noqa: E402
from securechat_ml.models.message.train import fit_vectorizer_and_model, read_split, risky_score  # noqa: E402


def main() -> None:
    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed = cfg["seed"]
    risky = risky_labels(paths)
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
    print(f"train {len(train)} tin ({train['group_id'].nunique()} nhóm), validation {len(val)} tin", flush=True)

    t0 = time.perf_counter()
    vec, clf = fit_vectorizer_and_model(train["text"].tolist(), train["label"].tolist(), cfg["featurizer"], cfg["model"], seed)
    fit_s = time.perf_counter() - t0

    sv, _ = risky_score(vec, clf, val["text"].tolist(), risky)
    yv = val["label"].isin(risky).astype(int).to_numpy()
    th = threshold_for_precision(yv, sv, cfg["threshold"]["target_precision"])
    thr = th["threshold"]

    data_hash = hashlib.sha256("\n".join(sorted(train["text"] + "\t" + train["label"])).encode("utf-8")).hexdigest()
    spec_hash = hashlib.sha256(json.dumps({"featurizer": cfg["featurizer"], "model": cfg["model"], "spec": FEATURIZER_SPEC_VERSION}, sort_keys=True).encode()).hexdigest()
    version = f"msg-{spec_hash[:6]}-{data_hash[:6]}"

    # ---- thư mục riêng: bản sao của artifacts (giữ phần URL) rồi thay phần tin nhắn ----
    src_dir, out_dir = paths.artifacts_dir("").parent / "artifacts", ROOT / "models" / "artifacts_v3"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    shutil.copytree(ROOT / "models" / "artifacts", out_dir)
    mdir = out_dir / "message"
    f = cfg["featurizer"]
    joblib.dump({"vectorizer": vec, "classifier": clf, "featurizer": f, "modelVersion": version}, mdir / "model.joblib")
    write_json(mdir / "threshold.json", {"threshold": thr, "selected_on": "val (chung, 823 tin)", "target_precision": cfg["threshold"]["target_precision"], **th, "modelVersion": version})
    labels_cfg = load_yaml(paths.config("labels.yaml"))["message_model"]
    model = build_model_dict(vec, clf, f, version, thr, labels_cfg["risky_labels"])
    write_json(mdir / "message_model.json", model, indent=None)
    write_json(mdir / "message_rules.json", export_rules_json(load_yaml(paths.config("rules.yaml"))), indent=2)
    fx = build_message_fixtures(model, {"vectorizer": vec, "classifier": clf})
    write_json(mdir / "message_parity_fixtures.json", fx, indent=1)

    # ---- khớp Python: model JSON (mô phỏng việc TypeScript phải làm) so với sklearn, trên văn bản validation (KHÔNG có test) ----
    texts = list(dict.fromkeys(val["text"].tolist() + [c["input"] for c in fx["analyze"]]))
    maxdiff, agree = 0.0, 0
    for t in texts:
        ref = clf.predict_proba(vec.transform([t]))[0]
        got = predict_message_json(model, t)["probs"]
        maxdiff = max(maxdiff, float(np.max(np.abs(ref - np.array(got)))))
        agree += int(int(np.argmax(ref)) == int(np.argmax(got)))
    parity = {"n": len(texts), "max_abs_prob_diff": maxdiff, "label_agreement": agree / len(texts), "ok": bool(maxdiff <= 1e-5 and agree == len(texts)), "tolerance": 1e-5}

    # ---- số đo trên validation (tham chiếu; đã nằm trong phép so quyết định) ----
    flag = sv >= thr
    per = {}
    for name, m in (("all", np.ones(len(val), bool)), ("real", (val["source"] == "real").to_numpy()),
                    ("synthetic", (val["source"] == "synthetic").to_numpy()),
                    ("synthetic_new", ((val["source"] == "synthetic") & (val["new_set"] != "")).to_numpy())):
        y, fl, lab = yv[m], flag[m], val["label"].to_numpy()[m]
        per[name] = {"n": int(m.sum()), "precision": float(y[fl].mean()) if fl.any() else float("nan"), "recall": float(fl[y == 1].mean()),
                     "scam_recall": float(fl[lab == "scam"].mean()) if (lab == "scam").any() else float("nan"),
                     "benign_fpr": float(fl[lab == "benign"].mean()) if (lab == "benign").any() else float("nan")}
    out = {"modelVersion": version, "threshold": th, "fit_seconds": round(fit_s, 2), "vocab_size": len(vec.vocabulary_),
           "train_rows": int(len(train)), "train_groups": int(train["group_id"].nunique()), "validation_rows": int(len(val)),
           "split_stats": stats, "python_json_parity": parity, "validation_metrics": per,
           "model_json_bytes": (mdir / "message_model.json").stat().st_size,
           "note": "Chỉ validation; không đọc tập test. Model này là nhánh 'mới' của Bước D (model_card.md mục 7.3)."}
    write_json(ROOT / "reports" / "message_v3_train.json", out)
    print(json.dumps({k: out[k] for k in ("modelVersion", "threshold", "vocab_size", "model_json_bytes", "python_json_parity")}, ensure_ascii=False, indent=1))
    print(json.dumps(per, ensure_ascii=False, indent=1))
    print("->", out_dir)


if __name__ == "__main__":
    main()
