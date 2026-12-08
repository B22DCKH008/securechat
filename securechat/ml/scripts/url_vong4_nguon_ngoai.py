"""Vòng 4, thí nghiệm N: thêm tên miền phishing từ Phishing.Database (MIT, toàn cầu) vào train.
Chỉ train, val_in, val_cross; KHÔNG đọc test. Không ghi đè model. Kết quả: reports/url_vong4_nguon_ngoai.json.
Nguồn: https://github.com/Phishing-Database/Phishing.Database (phishing-domains-ACTIVE.txt, tải 08/12/2026, lưu data/raw_ext/).
Chạy từ ml/:  python -X utf8 scripts/url_vong4_nguon_ngoai.py
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from urllib.parse import urlsplit

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.export import url_ngram as ng  # noqa: E402

s_ = importlib.util.spec_from_file_location("h", ROOT / "scripts" / "url_vong4_host_only.py")
H = importlib.util.module_from_spec(s_); s_.loader.exec_module(H)

def dom(u: str) -> str:
    h = urlsplit(u if "://" in u else "http://" + u).hostname or ""
    return h.lower().removeprefix("www.")

def main() -> None:
    d = ROOT / "data" / "splits" / "urls"
    data = {n: pd.read_csv(d / f"{n}.csv", dtype={"url": str}, keep_default_na=False) for n in H.ALLOWED}
    Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
    hosts = {n: [H.host_only(u) for u in df["url"]] for n, df in data.items()}
    X = {n: H.cached(n, hosts[n]) for n in H.ALLOWED}
    seen = {dom(u) for n in H.ALLOWED for u in data[n]["url"]}
    ext = [x.strip().lower() for x in (ROOT / "data/raw_ext/phishing-domains-ACTIVE.txt").read_text(encoding="utf-8").splitlines() if x.strip()]
    ext = sorted({x.removeprefix("www.") for x in ext if "." in x and x.removeprefix("www.") not in seen})
    rng = np.random.default_rng(42)
    vn = [x for x in ext if x.endswith(".vn")]
    rest = [x for x in ext if not x.endswith(".vn")]
    out: dict = {"note": "Chỉ train, val_in, val_cross", "ext_sau_loai_trung_voi_train_val": len(ext), "vn": len(vn)}
    plans = {"khong_them": [], "them_vn": vn,
             "them_vn_va_20k": vn + list(rng.choice(rest, 20000, replace=False)),
             "them_vn_va_60k": vn + list(rng.choice(rest, 60000, replace=False))}
    for name, add in plans.items():
        addh = ["http://" + x for x in add]
        Xa = H.feats(addh) if add else np.zeros((0, X["train"].shape[1]))
        Xt = np.vstack([X["train"], Xa])
        ht = hosts["train"] + addh
        yt = np.concatenate([Y["train"], np.ones(len(add), int)])
        sw = np.concatenate([np.where((data["train"]["source"] == "phishvn").to_numpy(), H.W_PHISHVN, 1.0), np.full(len(add), 1.0)])
        vec = TfidfVectorizer(analyzer="char", ngram_range=ng.NGRAM, max_features=20_000, sublinear_tf=True, dtype=np.float32)
        vec.fit([ng.normalize_url(u) for u in ht])
        sc = StandardScaler(with_mean=False).fit(Xt)
        M = lambda Xn, hs: sp.hstack([sp.csr_matrix(sc.transform(Xn)), vec.transform([ng.normalize_url(u) for u in hs])], format="csr")  # noqa: E731
        clf = LogisticRegression(C=0.3, max_iter=2000, class_weight="balanced", random_state=42).fit(M(Xt, ht), yt, sample_weight=sw)
        z = {n: clf.decision_function(M(X[n], hosts[n])) for n in ("val_in", "val_cross")}
        rc, ri = H.rep(Y["val_cross"], z["val_cross"]), H.rep(Y["val_in"], z["val_in"])
        L = [H.host_only(u) for u in H.legit_sample()]
        zl = clf.decision_function(M(H.feats(L), L))
        out[name] = {"n_them": len(add), "val_cross": rc, "val_in": ri, "hop_le_bi_canh_bao": float((zl >= rc["thr_z"]).mean())}
        print(name, rc["recall"], ri["recall"], out[name]["hop_le_bi_canh_bao"], flush=True)
    (ROOT / "reports" / "url_vong4_nguon_ngoai.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")

if __name__ == "__main__":
    main()
