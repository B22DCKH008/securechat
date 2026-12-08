"""Đo model URL vòng 4 (CHỈ CHẤM TÊN MIỀN + mức nhắc nhẹ) trên `test_cross` và `test_in` ĐÚNG MỘT LẦN, sau khi đã chốt.

Trọng số model không đổi so với vòng 3; thay đổi là (1) chỉ chấm phần tên miền (như frontend/src/ai/features/url.ts hostOnlyUrl),
(2) thêm ngưỡng nhẹ chọn trên val_cross (reports/url_vong4_muc_nhe.json). Không dùng kết quả này để chọn hay chỉnh gì.
`test_cross` đã bị xem nhiều lần ở các vòng trước nên không phải ước lượng độc lập. Script từ chối chạy lần hai.
Ghi cả cột "chấm URL đầy đủ" (cách vòng 3) để thấy sự đánh đổi.

Chạy từ ml/:  python -X utf8 scripts/url_v4_test_once.py
"""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.evaluation.metrics import binary_report, bootstrap_ci  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402

OUT = ROOT / "reports" / "url_v4_test_mot_lan.json"


def host_only(raw: str) -> str:
    """Giống hostOnlyUrl của frontend: giữ scheme và phần trước dấu / ? # đầu tiên."""
    u = raw.strip()
    low = u.lower()
    import re
    m = re.match(r"^[a-z][a-z0-9+.\-]*://", low)
    prefix = u[: m.end()] if m else ""
    rest = u[len(prefix):]
    cut = min([i for i in (rest.find(c) for c in "/?#") if i != -1], default=len(rest))
    return prefix + rest[:cut]


def main() -> None:
    if OUT.exists():
        raise SystemExit(f"TỪ CHỐI: đã đo một lần ({OUT.name}).")
    model = json.loads((ROOT / "models" / "artifacts_v3" / "url" / "url_lr_ngram.json").read_text(encoding="utf-8"))
    thr, mild = model["threshold"], model["thresholdMild"]
    res = {"modelVersion": model["modelVersion"], "threshold": thr, "thresholdMild": mild, "sets": {},
           "note": "Đo MỘT lần sau khi chốt. test_cross đã bị xem nhiều lần ở các vòng trước nên không phải ước lượng độc lập. Không dùng để chọn hay chỉnh."}
    for name in ("test_cross", "test_in"):
        f = ROOT / "data" / "splits" / "urls" / f"{name}.csv"
        df = pd.read_csv(f, dtype={"url": str}, keep_default_na=False)
        y = df["y"].astype(int).to_numpy()
        full = np.array([ng.predict_json(model, u)[2] for u in df["url"]])
        host = np.array([ng.predict_json(model, host_only(u))[2] for u in df["url"]])
        entry = {"sha256": hashlib.sha256(f.read_bytes()).hexdigest()}
        for tag, p, t in (("chi_ten_mien_manh", host, thr), ("chi_ten_mien_nhe", host, mild), ("url_day_du_manh_cach_cu", full, thr)):
            rep = binary_report(y, p, t)
            entry[tag] = {"n": rep["n"], "positives": rep["positives"], "precision": rep["precision"], "recall": rep["recall"],
                          "fpr": rep["fpr"], "pr_auc": rep["pr_auc"], "confusion": rep["confusion"], "ci95": bootstrap_ci(y, p, t, n=500, seed=0)}
            print(f"{name} {tag}: recall {rep['recall']:.3f}, FPR {rep['fpr']:.4f}, precision {rep['precision']:.3f}, PR-AUC {rep['pr_auc']:.3f} {rep['confusion']}", flush=True)
        res["sets"][name] = entry
    OUT.write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
    print("->", OUT)


if __name__ == "__main__":
    main()
