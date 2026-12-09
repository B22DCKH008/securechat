"""Vòng 4: xuất ỨNG VIÊN model tin nhắn (tăng cường bằng luật + C=8, ngưỡng theo quy tắc trên test v2; model_card.md 7.12).

Cấu hình và ngưỡng đã được chọn bởi scripts/message_dev_v2_luoi.py theo quy tắc ghi trước; script này chỉ huấn luyện lại đúng cấu hình đó
và xuất JSON + kiểm khớp Python. KHÔNG đọc v3, KHÔNG ghi đè model đang dùng (ghi vào models/artifacts_v4/).
Chạy từ ml/ bằng .venv:  .venv/Scripts/python.exe -X utf8 scripts/train_message_v4.py
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import shutil
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
_sp = importlib.util.spec_from_file_location("dev", ROOT / "scripts" / "message_dev_v2_luoi.py")
dev = importlib.util.module_from_spec(_sp)
_sp.loader.exec_module(dev)

from securechat_ml.config import Paths, load_cfg, load_yaml, risky_labels, write_json  # noqa: E402
from securechat_ml.export.message_json import build_message_fixtures, build_model_dict, predict_message_json  # noqa: E402
from securechat_ml.features.text import FEATURIZER_SPEC_VERSION  # noqa: E402
from securechat_ml.models.message.rules import export_rules_json  # noqa: E402
from securechat_ml.models.message.train import fit_vectorizer_and_model  # noqa: E402

C = 8.0


def main() -> None:
    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed, risky = cfg["seed"], risky_labels(paths)
    luoi = json.loads((ROOT / "reports" / "message_dev_v2_luoi.json").read_text(encoding="utf-8"))
    row = next(r for r in luoi["rows"] if r["aug"] and r["C"] == C)
    thr = float(row["best"]["threshold"])
    # kiểm tra đúng là ứng viên theo quy tắc: recall cao nhất trong lưới
    assert row["best"]["recall"] == max(r["best"]["recall"] for r in luoi["rows"]), "không phải cấu hình tốt nhất theo quy tắc"

    train = dev.build_train(paths, cfg, seed)
    rng = np.random.default_rng(seed)
    aug = train.copy()
    aug["text"] = [dev.augment(t, rng) for t in train["text"]]
    aug = aug[aug["text"] != train["text"]].reset_index(drop=True)
    data = pd.concat([train[["text", "label"]], aug[["text", "label"]]], ignore_index=True)
    mcfg = {**cfg["model"], "C": C}
    vec, clf = fit_vectorizer_and_model(data["text"].tolist(), data["label"].tolist(), cfg["featurizer"], mcfg, seed)

    data_hash = hashlib.sha256("\n".join(sorted(data["text"] + "\t" + data["label"])).encode("utf-8")).hexdigest()
    spec_hash = hashlib.sha256(json.dumps({"featurizer": cfg["featurizer"], "model": mcfg, "spec": FEATURIZER_SPEC_VERSION}, sort_keys=True).encode()).hexdigest()
    version = f"msg-{spec_hash[:6]}-{data_hash[:6]}"

    out_dir = ROOT / "models" / "artifacts_v4"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    shutil.copytree(ROOT / "models" / "artifacts_v3", out_dir, ignore=shutil.ignore_patterns("message_e5"))
    mdir = out_dir / "message"
    f = cfg["featurizer"]
    joblib.dump({"vectorizer": vec, "classifier": clf, "featurizer": f, "modelVersion": version}, mdir / "model.joblib")
    write_json(mdir / "threshold.json", {"threshold": thr, "selected_on": "test v2 (tập phát triển, quy tắc 7.12: recall lớn nhất với precision >= 0,93)",
                                         "min_precision": dev.MIN_PRECISION, "dev_metrics_v2": row["best"], "modelVersion": version})
    labels_cfg = load_yaml(paths.config("labels.yaml"))["message_model"]
    model = build_model_dict(vec, clf, f, version, thr, labels_cfg["risky_labels"])
    write_json(mdir / "message_model.json", model, indent=None)
    write_json(mdir / "message_rules.json", export_rules_json(load_yaml(paths.config("rules.yaml"))), indent=2)
    fx = build_message_fixtures(model, {"vectorizer": vec, "classifier": clf})
    write_json(mdir / "message_parity_fixtures.json", fx, indent=1)

    val = pd.read_csv(paths.splits_dir("messages") / "val.csv", dtype=str, keep_default_na=False, encoding="utf-8-sig")
    texts = list(dict.fromkeys(val["text"].tolist() + [c["input"] for c in fx["analyze"]]))
    maxdiff, agree = 0.0, 0
    for t in texts:
        ref = clf.predict_proba(vec.transform([t]))[0]
        got = predict_message_json(model, t)["probs"]
        maxdiff = max(maxdiff, float(np.max(np.abs(ref - np.array(got)))))
        agree += int(int(np.argmax(ref)) == int(np.argmax(got)))
    parity = {"n": len(texts), "max_abs_prob_diff": maxdiff, "label_agreement": agree / len(texts), "ok": bool(maxdiff <= 1e-5 and agree == len(texts))}
    out = {"modelVersion": version, "threshold": thr, "train_rows": int(len(data)), "augmented_rows": int(len(aug)), "C": C, "vocab_size": len(vec.vocabulary_),
           "model_json_bytes": (mdir / "message_model.json").stat().st_size, "python_json_parity": parity, "dev_v2": row["best"],
           "note": "Ứng viên chốt 09/12/2026 theo quy tắc 7.12. Số trên v2 là số phát triển. Chưa đo v3."}
    write_json(ROOT / "reports" / "message_v4_train.json", out)
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
