"""Vòng 4, thí nghiệm H: chấm điểm URL CHỈ THEO PHẦN TÊN MIỀN (bỏ đường dẫn, tham số, mảnh).

Lý do (đo trên dữ liệu, không phải giả thuyết): trong train, URL hợp lệ có đường dẫn là 0% (PhiUSIIL hợp lệ toàn dạng gốc,
PhishVN toàn tên miền), còn 25% URL lừa đảo PhiUSIIL có đường dẫn. Model học "có đường dẫn = lừa đảo", nên cảnh báo nhầm gần
như mọi URL hợp lệ có đường dẫn (đo 01/12: 97/160). Dữ liệu không dạy được gì về ngữ nghĩa của đường dẫn, nên model không nên
nhìn đường dẫn.

QUY TẮC CỨNG (giữ như vòng 3): chỉ đọc train, val_in, val_cross. KHÔNG đọc test_in/test_cross. Ngưỡng chọn trên val_cross với
FPR <= 1%. Không ghi đè model đang dùng; kết quả vào reports/url_vong4_host_only.json.

Chạy từ ml/:  python -X utf8 scripts/url_vong4_host_only.py
"""
from __future__ import annotations

import json
import sys
import time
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
from securechat_ml.evaluation.metrics import binary_report, threshold_for_fpr  # noqa: E402
from securechat_ml.export import url_ngram as ng  # noqa: E402

ALLOWED = ("train", "val_in", "val_cross")
W_PHISHVN, MAX_FPR, SEED = 20.0, 0.01, 42
CACHE = ROOT / "data" / "interim" / "url_vong4_host_features"

# Mẫu chẩn đoán (KHÔNG phải tập test): URL hợp lệ có đường dẫn, mỗi tên miền 4 dạng. Tên miền chọn rộng để không chỉ là các trang lớn.
LEGIT_DOMAINS = """google.com youtube.com facebook.com wikipedia.org github.com stackoverflow.com microsoft.com apple.com amazon.com
netflix.com linkedin.com twitter.com instagram.com reddit.com medium.com zoom.us dropbox.com notion.so figma.com canva.com
vnexpress.net tuoitre.vn thanhnien.vn dantri.com.vn vietnamnet.vn zingnews.vn laodong.vn nld.com.vn baochinhphu.vn kenh14.vn
shopee.vn lazada.vn tiki.vn sendo.vn thegioididong.com fptshop.com.vn cellphones.com.vn highlands.com.vn grab.com momo.vn
vietcombank.com.vn bidv.com.vn techcombank.com.vn mbbank.com.vn acb.com.vn vpbank.com.vn tpb.vn agribank.com.vn
ptit.edu.vn hust.edu.vn neu.edu.vn hcmut.edu.vn uit.edu.vn vnu.edu.vn ctu.edu.vn
dichvucong.gov.vn vneid.gov.vn gdt.gov.vn molisa.gov.vn mof.gov.vn moh.gov.vn
vietnamairlines.com vietjetair.com booking.com agoda.com traveloka.com tripadvisor.com
coursera.org udemy.com khanacademy.org duolingo.com ted.com
docs.python.org developer.mozilla.org kubernetes.io golang.org nodejs.org reactjs.org
spotify.com soundcloud.com nhaccuatui.com zingmp3.vn vtv.vn vov.vn
bbc.com cnn.com nytimes.com theguardian.com reuters.com
drive.google.com docs.google.com meet.google.com forms.gle fb.com""".split()
PATHS = ["/", "/tin-tuc/bai-viet-123456.html", "/search?q=xin+chao&page=2", "/vi/gioi-thieu/lien-he"]


def legit_sample() -> list[str]:
    out = []
    for d in LEGIT_DOMAINS:
        out += [f"https://{d}", f"https://www.{d}", f"https://{d}{PATHS[1]}", f"https://www.{d}{PATHS[2]}", f"https://{d}{PATHS[3]}"]
    return out


def host_only(u: str) -> str:
    """scheme://netloc (giữ thông tin đăng nhập và cổng vì chúng là dấu hiệu lừa đảo); bỏ đường dẫn, tham số, mảnh."""
    s = u.strip()
    try:
        p = urlsplit(s if "://" in s else "http://" + s)
        if not p.netloc:
            return s
        return f"{p.scheme}://{p.netloc}" if "://" in s else p.netloc
    except ValueError:
        return s


def feats(urls: list[str]) -> np.ndarray:
    return np.array([ng.numeric_features(u) for u in urls], dtype=np.float64)


def cached(name: str, urls: list[str]) -> np.ndarray:
    CACHE.mkdir(parents=True, exist_ok=True)
    f = CACHE / f"{name}.npy"
    if f.exists():
        a = np.load(f)
        if a.shape[0] == len(urls):
            return a
    t = time.time()
    a = feats(urls)
    np.save(f, a)
    print(f"  đặc trưng {name}: {len(urls)} dòng, {time.time() - t:.0f}s", flush=True)
    return a


def rep(y, z):
    th = threshold_for_fpr(y, z, MAX_FPR)
    r = binary_report(y, z, th["threshold"])
    return {"thr_z": float(th["threshold"]), "recall": round(r["recall"], 4), "fpr": round(r["fpr"], 4), "precision": round(r["precision"], 4),
            "pr_auc": round(r["pr_auc"], 4)}


def main() -> None:
    d = ROOT / "data" / "splits" / "urls"
    data = {n: pd.read_csv(d / f"{n}.csv", dtype={"url": str}, keep_default_na=False) for n in ALLOWED}
    Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
    hosts = {n: [host_only(u) for u in df["url"]] for n, df in data.items()}
    print("đổi sang chỉ-tên-miền:", {n: sum(h != u for h, u in zip(hosts[n], data[n]["url"])) for n in ALLOWED}, "dòng bị cắt", flush=True)

    X = {n: cached(n, hosts[n]) for n in ALLOWED}
    vec = TfidfVectorizer(analyzer="char", ngram_range=ng.NGRAM, max_features=20_000, sublinear_tf=True, dtype=np.float32)
    vec.fit([ng.normalize_url(u) for u in hosts["train"]])
    tf = {n: vec.transform([ng.normalize_url(u) for u in hosts[n]]) for n in ALLOWED}
    scaler = StandardScaler(with_mean=False).fit(X["train"])
    mat = lambda n: sp.hstack([sp.csr_matrix(scaler.transform(X[n])), tf[n]], format="csr")  # noqa: E731
    sw = np.where((data["train"]["source"] == "phishvn").to_numpy(), W_PHISHVN, 1.0)

    out: dict = {"note": "Chỉ train, val_in, val_cross. Không đọc test."}
    # ---- H2: huấn luyện lại trên URL chỉ-tên-miền ----
    for C in (0.3, 1.0, 3.0):
        clf = LogisticRegression(C=C, max_iter=2000, class_weight="balanced", random_state=SEED)
        clf.fit(mat("train"), Y["train"], sample_weight=sw)
        z = {n: clf.decision_function(mat(n)) for n in ("val_in", "val_cross")}
        rc, ri = rep(Y["val_cross"], z["val_cross"]), rep(Y["val_in"], z["val_in"])
        # mẫu chẩn đoán: URL hợp lệ có đường dẫn, chấm sau khi cắt về tên miền (đúng như ứng dụng sẽ làm)
        L = legit_sample()
        Lh = [host_only(u) for u in L]
        Xl = feats(Lh)
        Ml = sp.hstack([sp.csr_matrix(scaler.transform(Xl)), vec.transform([ng.normalize_url(u) for u in Lh])], format="csr")
        zl = clf.decision_function(Ml)
        flagged = zl >= rc["thr_z"]
        by_form = {PATHS_NAME: float(np.mean([flagged[i] for i in range(len(L)) if i % 5 == k])) for k, PATHS_NAME in enumerate(["goc", "www", "duong_dan", "www_tham_so", "duong_dan_vi"])}
        out[f"H2_C{C}"] = {"val_cross": rc, "val_in": ri, "mau_chan_doan_hop_le": {"n": len(L), "bi_canh_bao": float(flagged.mean()), "theo_dang": by_form}}
        print(f"H2 C={C}: val_cross recall={rc['recall']} fpr={rc['fpr']} | val_in recall={ri['recall']} | hợp lệ có đường dẫn bị cảnh báo={flagged.mean():.3f}", flush=True)

    # ---- H0: model đang dùng (U5, huấn luyện trên URL đầy đủ), chấm trên URL đầy đủ và trên chỉ-tên-miền ----
    m = json.loads((ROOT / "models/artifacts_v3/url/url_lr_ngram.json").read_text(encoding="utf-8"))
    thr_z = m.get("thresholdZ") or m.get("threshold_z")
    L = legit_sample()
    def score(us): return np.array([ng.predict_json(m, u)[1] for u in us])
    zl_full, zl_host = score(L), score([host_only(u) for u in L])
    zc_full = score(data["val_cross"]["url"].tolist())
    rc0 = rep(Y["val_cross"], zc_full)
    out["H0_model_dang_dung"] = {"val_cross": rc0, "thr_z_da_luu": thr_z,
                                  "hop_le_co_duong_dan_bi_canh_bao_url_day_du": float((zl_full >= thr_z).mean()),
                                  "hop_le_co_duong_dan_bi_canh_bao_chi_ten_mien": float((zl_host >= thr_z).mean())}
    print("H0:", out["H0_model_dang_dung"], flush=True)
    (ROOT / "reports" / "url_vong4_host_only.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
