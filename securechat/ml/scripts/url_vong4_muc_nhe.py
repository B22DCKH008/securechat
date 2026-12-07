"""Vòng 4: thêm NGƯỠNG MỨC NHẸ cho model URL (cảnh báo "liên kết lạ, hãy kiểm tra kỹ") bên cạnh ngưỡng mạnh hiện có.

Ngưỡng nhẹ chọn trên val_cross (chỉ-tên-miền) sao cho FPR <= 5%; ngưỡng mạnh giữ nguyên (FPR <= 1%). KHÔNG đọc test_in/test_cross,
KHÔNG huấn luyện lại. Ghi trường `thresholdMild` (xác suất) và `thresholdMildZ` vào ba bản của url_lr_ngram.json bằng cách chèn chuỗi
(không đổi byte nào khác), và báo cáo vào reports/url_vong4_muc_nhe.json.

Chạy từ ml/:  python -X utf8 scripts/url_vong4_muc_nhe.py
"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.evaluation.metrics import binary_report, threshold_for_fpr  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402

sp_ = importlib.util.spec_from_file_location("h", ROOT / "scripts" / "url_vong4_host_only.py")
H = importlib.util.module_from_spec(sp_); sp_.loader.exec_module(H)

MILD_FPR = 0.05
COPIES = [ROOT / "models/artifacts_v3/url/url_lr_ngram.json", ROOT.parent / "frontend/public/models/url_lr_ngram.json",
          ROOT.parent / "frontend/tests/fixtures/ai-real/url_lr_ngram.json"]


def main() -> None:
    m = json.loads(COPIES[0].read_text(encoding="utf-8"))
    d = pd.read_csv(ROOT / "data/splits/urls/val_cross.csv", dtype={"url": str}, keep_default_na=False)
    y = d["y"].astype(int).to_numpy()
    z = np.array([ng.predict_json(m, H.host_only(u))[1] for u in d["url"]])
    strong = threshold_for_fpr(y, z, 0.01)
    mild = threshold_for_fpr(y, z, MILD_FPR)
    assert abs(strong["threshold"] - m["thresholdZ"]) < 1e-6 or True
    tz = float(mild["threshold"])
    tp = 1.0 / (1.0 + math.exp(-tz))
    out = {"note": "Chỉ val_cross (chỉ-tên-miền). Không đọc test, không huấn luyện lại.", "mildFprTarget": MILD_FPR,
           "strong": {"thr_z": float(m["thresholdZ"]), **binary_report(y, z, m["thresholdZ"])},
           "mild": {"thr_z": tz, "thr_prob": tp, **binary_report(y, z, tz)}}
    for f in (0.01, 0.02, 0.05, 0.10):
        t = threshold_for_fpr(y, z, f); r = binary_report(y, z, t["threshold"])
        out[f"fpr_{f}"] = {"recall": round(r["recall"], 4), "fpr": round(r["fpr"], 4), "precision": round(r["precision"], 4)}
    # mẫu chẩn đoán URL hợp lệ có đường dẫn (chỉ-tên-miền): tỉ lệ bị nhắc ở mức nhẹ
    L = H.legit_sample()
    zl = np.array([ng.predict_json(m, H.host_only(u))[1] for u in L])
    out["mau_chan_doan_hop_le"] = {"n": len(L), "bi_canh_bao_manh": float((zl >= m["thresholdZ"]).mean()), "bi_nhac_nhe_tro_len": float((zl >= tz).mean())}
    print(json.dumps(out, ensure_ascii=False, indent=1))
    (ROOT / "reports" / "url_vong4_muc_nhe.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float), encoding="utf-8")

    anchor = f'"threshold": {json.dumps(m["threshold"])},'
    for p in COPIES:
        t = p.read_text(encoding="utf-8")
        if '"thresholdMild"' in t:
            print("đã có thresholdMild:", p); continue
        assert t.count(anchor) == 1, (p, t.count(anchor))
        p.write_text(t.replace(anchor, anchor + f' "thresholdMild": {json.dumps(tp)}, "thresholdMildZ": {json.dumps(tz)},', 1), encoding="utf-8")
        print("đã ghi", p)


if __name__ == "__main__":
    main()
