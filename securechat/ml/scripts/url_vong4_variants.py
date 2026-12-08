"""Vòng 4, thí nghiệm V: các biến thể huấn luyện trên URL chỉ-tên-miền. Chỉ train, val_in, val_cross (không đọc test).
Dùng bộ nhớ đệm đặc trưng do url_vong4_host_only.py tạo. Chạy từ ml/:  python -X utf8 scripts/url_vong4_variants.py
"""
from __future__ import annotations

import json
import sys
import importlib.util
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.evaluation.metrics import binary_report, threshold_for_fpr  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402

sp_ = importlib.util.spec_from_file_location("h", ROOT / "scripts" / "url_vong4_host_only.py")
H = importlib.util.module_from_spec(sp_); sp_.loader.exec_module(H)

d = ROOT / "data" / "splits" / "urls"
data = {n: pd.read_csv(d / f"{n}.csv", dtype={"url": str}, keep_default_na=False) for n in H.ALLOWED}
Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
hosts = {n: [H.host_only(u) for u in df["url"]] for n, df in data.items()}
X = {n: H.cached(n, hosts[n]) for n in H.ALLOWED}
vec = TfidfVectorizer(analyzer="char", ngram_range=ng.NGRAM, max_features=20_000, sublinear_tf=True, dtype=np.float32)
vec.fit([ng.normalize_url(u) for u in hosts["train"]])
TF = {n: vec.transform([ng.normalize_url(u) for u in hosts[n]]) for n in H.ALLOWED}
is_vn = (data["train"]["source"] == "phishvn").to_numpy()
phi_phish = (~is_vn) & (Y["train"] == 1)


def fit_eval(name, rows, w_vn, extra=None, C=0.3, folds=None):
    """rows: mặt nạ dòng train dùng; extra: (X, TF, y) bổ sung có trọng số w_vn. Trả recall@FPR<=1% trên val_cross."""
    Xt, Tt, yt = X["train"][rows], TF["train"][rows], Y["train"][rows]
    sw = np.where(is_vn[rows], w_vn, 1.0)
    if extra is not None:
        Xt = np.vstack([Xt, extra[0]]); Tt = sp.vstack([Tt, extra[1]]); yt = np.concatenate([yt, extra[2]]); sw = np.concatenate([sw, np.full(len(extra[2]), w_vn)])
    sc = StandardScaler(with_mean=False).fit(Xt)
    mk = lambda Xn, Tn: sp.hstack([sp.csr_matrix(sc.transform(Xn)), Tn], format="csr")  # noqa: E731
    clf = LogisticRegression(C=C, max_iter=3000, class_weight="balanced", random_state=H.SEED).fit(mk(Xt, Tt), yt, sample_weight=sw)
    return clf, mk


res = {}
allr = np.ones(len(is_vn), bool)
configs = [("U5_host_C0.3_w20", allr, 20.0), ("w5", allr, 5.0), ("w60", allr, 60.0),
           ("bo_PhiUSIIL_lua_dao", ~phi_phish, 20.0), ("chi_PhishVN_va_hop_le_PhiUSIIL", ~phi_phish, 60.0)]
for name, rows, w in configs:
    clf, mk = fit_eval(name, rows, w)
    z = clf.decision_function(mk(X["val_cross"], TF["val_cross"]))
    res[name] = H.rep(Y["val_cross"], z)
    print(name, res[name], flush=True)

# GBDT trên 40 đặc trưng số (chỉ-tên-miền)
g = HistGradientBoostingClassifier(max_iter=300, learning_rate=0.1, random_state=H.SEED)
sw = np.where(is_vn, 20.0, 1.0)
g.fit(X["train"], Y["train"], sample_weight=sw)
zg = g.decision_function(X["val_cross"]) if hasattr(g, "decision_function") else g.predict_proba(X["val_cross"])[:, 1]
res["GBDT_so_chi_ten_mien"] = H.rep(Y["val_cross"], zg)
print("GBDT", res["GBDT_so_chi_ten_mien"], flush=True)

# Thêm dữ liệu cùng miền: chia val_cross theo tên miền đăng ký thành 2 nửa, huấn luyện thêm 1 nửa, chọn ngưỡng và đo trên nửa kia
dom = data["val_cross"]["domain"].astype(str).to_numpy()
rng = np.random.default_rng(0)
ud = np.unique(dom); rng.shuffle(ud); half = set(ud[: len(ud) // 2])
inA = np.array([x in half for x in dom])
for tag, fit_mask, ev_mask in (("A->B", inA, ~inA), ("B->A", ~inA, inA)):
    for w in (20.0,):
        base_clf, mkb = fit_eval("base", allr, 20.0)
        zb = base_clf.decision_function(mkb(X["val_cross"][ev_mask], TF["val_cross"][ev_mask]))
        rb = H.rep(Y["val_cross"][ev_mask], zb)
        clf, mk = fit_eval("them", allr, w, extra=(X["val_cross"][fit_mask], TF["val_cross"][fit_mask], Y["val_cross"][fit_mask]))
        z = clf.decision_function(mk(X["val_cross"][ev_mask], TF["val_cross"][ev_mask]))
        r = H.rep(Y["val_cross"][ev_mask], z)
        res[f"them_cung_mien_{tag}"] = {"co_them": r, "khong_them": rb}
        print(f"thêm dữ liệu cùng miền {tag}: có thêm {r['recall']} / không thêm {rb['recall']}", flush=True)
(ROOT / "reports" / "url_vong4_variants.json").write_text(json.dumps(res, ensure_ascii=False, indent=1), encoding="utf-8")
