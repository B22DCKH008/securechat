"""Đo model URL vòng 3 trên `test_cross` và `test_in` ĐÚNG MỘT LẦN, SAU KHI đã chốt model và ngưỡng (model_card.md mục 7.5 và 7.9).

QUY TẮC: không dùng kết quả này để chọn hay chỉnh bất cứ thứ gì (model, ngưỡng, cấu hình đã chốt từ trước). `test_cross` đã bị xem nhiều
lần ở các vòng trước, nên kết quả phải đi kèm ghi chú đó. Script TỪ CHỐI chạy lần thứ hai (có tệp kết quả thì dừng).
Ngưỡng là ngưỡng đã chọn trên val_cross (models/artifacts_v3/url/url_lr_ngram.json), không đổi.

Chạy từ ml/:  python -X utf8 scripts/url_v3_test_once.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.evaluation.metrics import binary_report, bootstrap_ci  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402

OUT = ROOT / "reports" / "url_v3_test_mot_lan.json"


def main() -> None:
    if OUT.exists():
        raise SystemExit(f"TỪ CHỐI: đã đo một lần ({OUT.name}). Không đo lại trên tập test để tránh chọn theo test.")
    model = json.loads((ROOT / "models" / "artifacts_v3" / "url" / "url_lr_ngram.json").read_text(encoding="utf-8"))
    thr = model["threshold"]
    res = {"modelVersion": model["modelVersion"], "threshold": thr, "sets": {},
           "note": "Đo MỘT lần sau khi chốt. test_cross đã bị xem nhiều lần ở các vòng trước nên không phải ước lượng độc lập. Không dùng để chọn hay chỉnh."}
    for name in ("test_cross", "test_in"):
        df = pd.read_csv(ROOT / "data" / "splits" / "urls" / f"{name}.csv", dtype={"url": str}, keep_default_na=False)
        y = df["y"].astype(int).to_numpy()
        p = np.array([ng.predict_json(model, u)[2] for u in df["url"]])
        rep = binary_report(y, p, thr)
        ci = bootstrap_ci(y, p, thr, n=500, seed=0)
        res["sets"][name] = {"n": rep["n"], "positives": rep["positives"], "precision": rep["precision"], "recall": rep["recall"],
                             "fpr": rep["fpr"], "pr_auc": rep["pr_auc"], "confusion": rep["confusion"], "ci95": ci}
        print(f"{name}: n={rep['n']} (phishing {rep['positives']}): recall {rep['recall']:.3f}, FPR {rep['fpr']:.4f}, precision {rep['precision']:.3f}, PR-AUC {rep['pr_auc']:.3f}  {rep['confusion']}", flush=True)
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    print("->", OUT)


if __name__ == "__main__":
    main()
