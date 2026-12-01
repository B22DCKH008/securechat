"""Huấn luyện model URL BẢN CHÍNH THỨC của vòng 3 (cấu hình U5 của scripts/url_nac2_experiment.py) và xuất JSON.

QUY TẮC CỨNG:
  - CHỈ đọc train.csv, val_in.csv, val_cross.csv. Không đọc test_in.csv / test_cross.csv (đã bị xem nhiều lần). Ngưỡng chọn trên val_cross
    sao cho FPR <= 1% (như model cũ), không dùng tập test.
  - Không ghi đè model đang dùng: ghi vào models/artifacts_v3/url/ (bản sao của models/artifacts/url, thêm model mới).
  - Cấu hình đúng U5: LR(C=1, balanced) trên [40 đặc trưng số chia độ lệch chuẩn + TF-IDF char 3-5 20.000], trọng số PhishVN x20.

Điều kiện đưa vào ứng dụng (model_card.md mục 7.9): khớp Python JSON với sklearn <= 1e-5 (xác suất), khớp TypeScript với bộ tham chiếu JSON.

Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/train_url_vong3.py
"""
from __future__ import annotations

import hashlib
import json
import math
import shutil
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.config import write_json  # noqa: E402
from securechat_ml.evaluation.metrics import binary_report, threshold_for_fpr  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402
from securechat_ml.features.url_v2 import FEATURE_NAMES_V2, extract_features_v2  # noqa: E402

ALLOWED = ("train", "val_in", "val_cross")
SEED = 42
W_PHISHVN = 20.0
MAX_FPR = 0.01
CACHE = ROOT / "data" / "interim" / "url_v2_features"

EDGE_URLS = [
    "", " ", "http://", "https://", "a", "http://a.b", "HTTP://EXAMPLE.COM/PATH?Q=1#F", "  https://example.com/a  ",
    "http://192.168.1.10:8080/admin/login", "http://0x7f000001/x", "https://xn--vitcombank-hsb.com/verify",
    "https://user:pass@secure-update.example.com/a", "http://vietcombank.com.vn.xacminh-taikhoan.top/login.php?id=1",
    "https://vietcombank.com.vn/dang-nhap", "http://vietcornbank-xacminh.top/login", "https://vcb-xacminh.xyz/a",
    "http://m0mo-vn.cc/x", "https://momo.vn/", "http://shopee-vn.top", "https://shopee.vn/product/1", "http://tracuu-phatnguoi.vip/nop",
    "https://dichvucong-gov.cfd/", "https://khoa-cntt.edu.vn/lich", "https://tiki.vn", "http://bit.ly/3xYz", "https://bit.ly/abc",
    "http://viettelpost-vn.com/tracking", "http://evn-thanhtoan.top/hoadon", "https://zalopay.vn.verify-otp.icu/", "http://ghtk-giaohang.xyz/don",
    "https://www.google.com/", "www.example.com/a?b=c&d=e", "example.com", "EXAMPLE.COM.", "http://example.com./a",
    "http://a.b.c.d.e.f.g.example.co.uk/p", "https://sub.example.com.vn/x", "http://x.com.vn/", "https://abc.gov.vn/", "http://giaoduc.edu.vn.top/x",
    "https://cafe.vn/ca-phe-sữa-đá", "https://xn--caf-dma.vn/", "https://café.vn/menu", "https://例え.jp/テスト", "https://пример.рф/путь",
    "http://example.com/a  b", "http://example.com/a\tb", "http://example.com/a \t b", "http://example.com/a b", "http://example.com/a　b",
    "http://example.com/\U0001F600\U0001F600/x", "http://\U0001F600.example.com/", "http://example.com/" + "a" * 300, "http://example.com/" + "b/" * 150,
    "http://example.com/?" + "x=1&" * 80, "http://" + "a" * 80 + ".com", "http://" + "-".join(["ab"] * 30) + ".top", "http://123456789.top/12345678",
    "http://a1b2c3d4e5.vip/0000000000", "https://login-update-secure-account-verify.example.com/otp/password/wallet",
    "http://nganhang-vietcombank-xacminh.top/taikhoan/dangnhap", "http://khoa-tai-khoan-bidv.xyz", "http://trung-thuong-lazada.click/nhan-qua",
    "http://my.bank.agribank.com.vn.evil.top/", "https://tpb.vn/", "https://acb.com.vn/x", "http://acb-xacminh.top", "http://ghn.vn/x", "http://ghn-vn.top/x",
    "http://zalo-bikhoa.top/", "http://vneid-capnhat.vip/", "https://vneid.gov.vn/", "http://gov-capnhat.top/", "http://edu-hocphi.top/",
    "http://example.com:99999/x", "http://example.com:80/x", "http://example.com:443", "http://[::1]:8080/x", "http://[2001:db8::1]/x",
    "ftp://files.example.com/a", "javascript:alert(1)", "mailto:abc@example.com", "tel:0900000000", "data:text/html;base64,AAAA", "//example.com/a",
    "http://a@b@c.com/", "http://example.com/%E2%9C%93/%20/x", "http://example.com/a?b=%00", "http://example.com/a#frag?x", "http://.com", "http://-.com",
]


def sigmoid(z: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-z))


def main() -> None:
    d = ROOT / "data" / "splits" / "urls"
    data = {n: pd.read_csv(d / f"{n}.csv", dtype={"url": str}, keep_default_na=False) for n in ALLOWED}
    names = ng.numeric_feature_names()
    cols = [FEATURE_NAMES_V2.index(n) for n in names]
    X = {}
    for n, df in data.items():
        arr = np.load(CACHE / f"{n}.npy")
        assert arr.shape[0] == len(df), f"bộ nhớ đệm đặc trưng {n} không khớp số dòng: chạy lại scripts/url_nac2_experiment.py"
        X[n] = arr[:, cols]
    # kiểm tra bộ nhớ đệm còn đúng với định nghĩa đặc trưng hiện tại (mẫu 500 dòng mỗi tập)
    rng = np.random.default_rng(0)
    for n, df in data.items():
        for i in rng.choice(len(df), 500, replace=False):
            assert np.array_equal(np.array(ng.numeric_features(df["url"].iloc[i])), X[n][i]), f"đặc trưng đệm lệch ở {n}[{i}]"
    Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
    is_vn = (data["train"]["source"] == "phishvn").to_numpy()
    sw = np.where(is_vn, W_PHISHVN, 1.0)

    vec = TfidfVectorizer(analyzer="char", ngram_range=ng.NGRAM, max_features=20_000, sublinear_tf=True, dtype=np.float32)
    vec.fit([ng.normalize_url(u) for u in data["train"]["url"]])
    tf = {n: vec.transform([ng.normalize_url(u) for u in df["url"]]) for n, df in data.items()}
    scaler = StandardScaler(with_mean=False).fit(X["train"])

    def mat(n: str):
        return sp.hstack([sp.csr_matrix(scaler.transform(X[n])), tf[n]], format="csr")

    clf = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced", random_state=SEED)
    clf.fit(mat("train"), Y["train"], sample_weight=sw)
    z = {n: clf.decision_function(mat(n)) for n in ("val_in", "val_cross")}

    th = threshold_for_fpr(Y["val_cross"], z["val_cross"], MAX_FPR)
    thr_z = th["threshold"]
    thr_p = float(sigmoid(np.array([thr_z]))[0])
    rep_cross = binary_report(Y["val_cross"], z["val_cross"], thr_z)
    th_in = threshold_for_fpr(Y["val_in"], z["val_in"], MAX_FPR)
    rep_in = binary_report(Y["val_in"], z["val_in"], th_in["threshold"])
    print(f"val_cross recall@FPR<=1% = {rep_cross['recall']:.3f} (fpr {rep_cross['fpr']:.4f}); val_in recall = {rep_in['recall']:.3f}", flush=True)

    spec_hash = hashlib.sha256(json.dumps({"names": names, "ngram": ng.NGRAM, "w": W_PHISHVN, "C": 1.0, "spec": ng.feature_spec()}, sort_keys=True).encode()).hexdigest()
    data_hash = hashlib.sha256((d / "train.csv").read_bytes()).hexdigest()
    version = f"url-{spec_hash[:6]}-{data_hash[:6]}"
    model = ng.build_model_json(scaler, vec, clf, version, thr_p, thr_z)

    # ---- khớp: bộ tham chiếu JSON (float64) so với sklearn, trên TOÀN BỘ val_in và val_cross ----
    full = {}
    max_dz = max_dp = 0.0
    dec_ok = n_all = 0
    for n in ("val_in", "val_cross"):
        urls = data[n]["url"].tolist()
        zs, ps, feats = [], [], []
        for i, u in enumerate(urls):
            x, zz, pp = ng.predict_json(model, u, num=X[n][i].tolist())
            zs.append(zz); ps.append(pp); feats.append(x)
        zs, ps = np.array(zs), np.array(ps)
        max_dz = max(max_dz, float(np.max(np.abs(zs - z[n]))))
        max_dp = max(max_dp, float(np.max(np.abs(ps - sigmoid(z[n])))))
        dec_ok += int(((ps >= thr_p) == (z[n] >= thr_z)).sum())
        n_all += len(urls)
        full[n] = {"urls": urls, "features": feats, "z": zs.tolist(), "prob": ps.tolist()}
    parity = {"urls": n_all, "max_abs_z_diff": max_dz, "max_abs_prob_diff": max_dp, "decision_agreement": dec_ok / n_all,
              "ok": bool(max_dp <= 1e-5 and dec_ok == n_all), "tolerance_prob": 1e-5}
    print("khớp JSON so với sklearn:", parity, flush=True)

    # ---- fixtures nhỏ để commit (đối chiếu TypeScript) ----
    pick = []
    for n, k in (("val_cross", 150), ("val_in", 100)):
        idx = np.random.default_rng(1).choice(len(data[n]), k, replace=False)
        pick += [data[n]["url"].iloc[i] for i in idx]
    fx_urls = pick + EDGE_URLS
    cases = []
    for u in fx_urls:
        x, zz, pp = ng.predict_json(model, u)
        cases.append({"url": u, "features": x, "z": zz, "prob": pp})
    fixtures = {"note": "TS phải khớp: features (|diff| <= 1e-9), z (|diff| <= 1e-6), quyết định trùng 100% (prob >= threshold).",
                "modelVersion": version, "threshold": thr_p, "numericFeatureNames": names, "cases": cases}

    # ---- ghi ra thư mục riêng ----
    out_dir = ROOT / "models" / "artifacts_v3" / "url"
    out_dir.mkdir(parents=True, exist_ok=True)
    if not (ROOT / "models" / "artifacts_v3" / "message").exists():
        shutil.copytree(ROOT / "models" / "artifacts", ROOT / "models" / "artifacts_v3", dirs_exist_ok=True)
    write_json(out_dir / "url_lr_ngram.json", model, indent=None)
    write_json(out_dir / "url_ngram_parity_fixtures.json", fixtures, indent=None)
    write_json(out_dir / "url_ngram_full_check.json", full, indent=None)  # không commit (lớn): dùng cho script kiểm tra toàn bộ phía TS
    report = json.loads((out_dir / "url_export_report.json").read_text(encoding="utf-8"))
    report["deployed"] = "lr_ngram"
    report["models"]["lr_ngram"] = {"threshold": thr_p, "file": "url_lr_ngram.json", "bytes": (out_dir / "url_lr_ngram.json").stat().st_size,
                                    "runtime": "json+ts (LR + đặc trưng Việt Nam + TF-IDF n-gram ký tự)"}
    report["files"]["ngramFixtures"] = "url_ngram_parity_fixtures.json"
    write_json(out_dir / "url_export_report.json", report)

    out = {"modelVersion": version, "threshold_prob": thr_p, "threshold_z": thr_z, "val_cross": rep_cross, "val_in_at_own_threshold": rep_in,
           "python_json_vs_sklearn": parity, "model_json_bytes": (out_dir / "url_lr_ngram.json").stat().st_size,
           "fixtures": {"cases": len(cases), "bytes": (out_dir / "url_ngram_parity_fixtures.json").stat().st_size},
           "note": "Chỉ train, val_in, val_cross; không đọc test. Model cấu hình U5 (model_card.md mục 7.7, 7.9). meetsBar vẫn false."}
    write_json(ROOT / "reports" / "url_v3_train.json", out)
    print(json.dumps({k: out[k] for k in ("modelVersion", "threshold_prob", "model_json_bytes", "fixtures")}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
