"""KIỂM TRA ĐỘ NHẠY các quyết định chính của vòng 3 (phân tích SAU khi đã quyết định; không dùng để chọn lại). Chỉ validation.

Mục đích: các ngưỡng và chỉ tiêu ở model_card.md mục 7 phần lớn là quy ước. Script này trả lời "kết luận có đổi không nếu con số khác đi
một chút, hoặc nếu chia dữ liệu khác?". KHÔNG đọc tập test. Không ghi đè model.

Các phần:
  A. Bước D (thêm dữ liệu đợt 1): lặp lại với nhiều cách chia (seed băm) để xem mức tăng recall `scam` trên nhóm mới của validation
     có phụ thuộc vào việc nhóm nào rơi vào validation không; và với precision mục tiêu 0,90 / 0,93 / 0,95 / 0,97.
  B. Mức ngưỡng của tiêu chí (a'): kết luận đổi thế nào nếu ngưỡng là +0,01 ... +0,20 (suy ra từ A).
  C. Nấc 2: e5 đơn và nhánh ghép so với Nấc 1 qua nhiều cách chia; thêm biến thể e5 12 tầng 64 token (biến thể kế tiếp theo tốc độ).
  D. URL: recall tại các mức FPR khác nhau (mốc so với model đã chọn), mức FPR cần để đạt recall 0,40, trọng số PhishVN x5 / x20 / x50.
  E. Tin nhắn: đánh đổi precision/recall khi đổi precision mục tiêu của ngưỡng (0,90 ... 0,98) trên validation.

Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/sensitivity_vong3.py   (mất khoảng 15 đến 25 phút; kết quả: reports/nhay_vong3.json)
"""
from __future__ import annotations

import glob
import importlib.util
import json
import sys
import time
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
from securechat_ml.evaluation.metrics import binary_report, bootstrap_ci, threshold_for_fpr, threshold_for_precision  # noqa: E402
from securechat_ml.models.message.train import read_split  # noqa: E402

paths = Paths(ROOT, demo=False)
CFG = load_cfg(paths, "message.yaml")
RISKY = risky_labels(paths)
SEED0 = CFG["seed"]
OLD_TRAIN, OLD_VAL = read_split(paths, "train"), read_split(paths, "val")
NEW = pd.concat([read_messages(f, default_source="synthetic") for f in sorted(glob.glob(str(ROOT / "data/raw/messages_ai_synthetic_v2_*.csv")))], ignore_index=True)
OUT: dict = {"note": "Chỉ validation; không đọc tập test. Phân tích độ nhạy sau khi đã quyết định, không dùng để chọn lại."}
T0 = time.time()


def log(*a):
    print(f"[{time.time() - T0:5.0f}s]", *a, flush=True)


def split(seed: int):
    rows, _ = v3.build_common_split(OLD_TRAIN, OLD_VAL, {"w1": NEW}, CFG["dedupe"]["near_dup_cosine"], seed, 0.20)
    return rows[rows["side"] == "train"].reset_index(drop=True), rows[rows["side"] == "val"].reset_index(drop=True)


def run_arm(arm_key: str, train: pd.DataFrame, val: pd.DataFrame, use_new: bool, target_p: float = 0.95):
    tr = train if use_new else train[train["new_set"] == ""]
    m = v3.ARMS[arm_key](CFG, SEED0)
    if isinstance(m, (v3.EncoderLR, v3.Ensemble)):
        m.fit(tr["text"].tolist(), tr["label"].to_numpy(), groups=tr["group_id"].to_numpy())
    else:
        m.fit(tr["text"].tolist(), tr["label"].to_numpy())
    P = m.proba(val["text"].tolist())
    met = v3.arm_metrics(P, val, target_p, RISKY)
    return met, v3.risk_score(P) >= met["threshold"], P


def compare(base, cand, val, n_boot=200):
    (mb, fb), (mc, fc) = base, cand
    synth = (val["source"] == "synthetic").to_numpy()
    new = synth & (val["new_set"] != "").to_numpy()
    scam = (val["label"] == "scam").to_numpy()
    benign = (val["label"] == "benign").to_numpy()
    g = val["group_id"].to_numpy()
    bn = v3.paired_bootstrap_scam(fb[new], fc[new], g[new], scam[new], n_boot, SEED0)
    bf = v3.paired_bootstrap_scam(fb[synth], fc[synth], g[synth], benign[synth], n_boot, SEED0, exceed=0.02)
    crit = {"min_delta": 0.03, "p_positive": 0.90, "pr_auc_real_drop": 0.005, "scam_real_drop": 0.02, "fpr_increase": 0.02}
    v = v3.verdict(mb, mc, bn, bf, crit)
    return {"d_scam_new": v["delta_scam_recall_synthetic_new"], "p_pos_new": bn["p_positive"], "d_pr_auc_real": v["delta_pr_auc_real"],
            "d_scam_real": v["delta_scam_recall_real"], "d_fpr_synth": v["delta_benign_fpr_synthetic"], "p_exceed_fpr": bf.get("p_exceed"),
            "all_pass": v["ALL_PASS"], "a": v["a_scam_recall_gain_new"], "b": v["b_bootstrap_new"], "c": v["c_real_no_regression"], "d": v["d_fpr_no_clear_increase"],
            "new_val_scam_n": mc["synthetic_new"]["scam_n"]}


# ------------------------------------------------------------------ A, B: Bước D qua nhiều cách chia
def section_a():
    rows = []
    for seed in (42, 1, 2, 3, 4, 5, 6, 7, 8, 9):
        train, val = split(seed)
        cu = run_arm("tfidf_lr", train, val, False)[:2]
        moi = run_arm("tfidf_lr", train, val, True)[:2]
        r = compare(cu, moi, val)
        r.update({"seed": seed, "new_val_groups": int(val.loc[(val.source == "synthetic") & (val.new_set != ""), "group_id"].nunique())})
        rows.append(r)
        log(f"A seed {seed}: Δ scam nhóm mới {r['d_scam_new']:+.3f} (P>0 {r['p_pos_new']:.2f}), Δ PR-AUC real {r['d_pr_auc_real']:+.4f}, đạt tất cả: {r['all_pass']}")
    OUT["A_buoc_d_qua_cac_cach_chia"] = rows
    d = np.array([r["d_scam_new"] for r in rows])
    OUT["A_tom_tat"] = {"seeds": len(rows), "d_scam_new_min": float(d.min()), "d_scam_new_mean": float(d.mean()), "d_scam_new_max": float(d.max()),
                        "so_lan_dat_tat_ca": int(sum(r["all_pass"] for r in rows))}
    # B: kết luận (a') đổi thế nào theo mức ngưỡng
    OUT["B_nguong_a"] = {f"{x:+.2f}": int((d >= x).sum()) for x in (0.01, 0.02, 0.03, 0.05, 0.10, 0.15, 0.20)}
    log("B số cách chia (trên 10) đạt (a') theo mức ngưỡng:", OUT["B_nguong_a"])
    # precision mục tiêu khác nhau (seed gốc)
    train, val = split(42)
    res = {}
    for tp in (0.90, 0.93, 0.95, 0.97):
        cu = run_arm("tfidf_lr", train, val, False, tp)[:2]
        moi = run_arm("tfidf_lr", train, val, True, tp)[:2]
        r = compare(cu, moi, val)
        res[str(tp)] = {"d_scam_new": r["d_scam_new"], "p_pos_new": r["p_pos_new"], "d_pr_auc_real": r["d_pr_auc_real"], "d_fpr_synth": r["d_fpr_synth"], "all_pass": r["all_pass"]}
        log(f"A precision mục tiêu {tp}: Δ scam nhóm mới {r['d_scam_new']:+.3f}, đạt tất cả: {r['all_pass']}")
    OUT["A_theo_precision_muc_tieu"] = res


# ------------------------------------------------------------------ C: Nấc 2
def set_e5(model: str, maxlen: int):
    v3.E5_MODEL, v3.E5_MAXLEN = model, maxlen
    v3._E5.clear()


def section_c():
    out = {}
    for variant, (model, ml, seeds) in {"6 tầng, 64 token (đã chốt)": ("model_int8_L6_fused.onnx", 64, (42, 1, 2, 3, 4)),
                                         "12 tầng, 64 token (biến thể kế tiếp theo tốc độ)": ("model_int8_L12_fused.onnx", 64, (42, 1, 2))}.items():
        set_e5(model, ml)
        rows = []
        for seed in seeds:
            train, val = split(seed)
            base = run_arm("tfidf_lr", train, val, True)
            e5 = run_arm("e5_lr", train, val, True)
            ens = run_arm("ens_e5_tfidf", train, val, True)
            r5, rg = compare(base[:2], e5[:2], val), compare(base[:2], ens[:2], val)
            rows.append({"seed": seed, "e5": {k: r5[k] for k in ("d_scam_new", "p_pos_new", "d_pr_auc_real", "d_scam_real", "d_fpr_synth", "all_pass")},
                         "ghep": {k: rg[k] for k in ("d_scam_new", "p_pos_new", "d_pr_auc_real", "d_scam_real", "d_fpr_synth", "all_pass")}})
            log(f"C [{variant}] seed {seed}: e5 Δ nhóm mới {r5['d_scam_new']:+.3f} (đạt {r5['all_pass']}); ghép Δ {rg['d_scam_new']:+.3f}, P>0 {rg['p_pos_new']:.2f} (đạt {rg['all_pass']})")
        out[variant] = rows
    OUT["C_nac2"] = out
    set_e5("model_int8_L6_fused.onnx", 64)


# ------------------------------------------------------------------ D: URL
def section_d():
    import scipy.sparse as sp
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from securechat_ml.export import url_ngram as ng
    from securechat_ml.features.url import FEATURE_NAMES
    from securechat_ml.features.url_v2 import FEATURE_NAMES_V2

    d = ROOT / "data" / "splits" / "urls"
    data = {n: pd.read_csv(d / f"{n}.csv", dtype={"url": str}, keep_default_na=False) for n in ("train", "val_in", "val_cross")}  # KHÔNG có test
    cache = ROOT / "data" / "interim" / "url_v2_features"
    Xall = {n: np.load(cache / f"{n}.npy") for n in data}
    Y = {n: df["y"].astype(int).to_numpy() for n, df in data.items()}
    is_vn = (data["train"]["source"] == "phishvn").to_numpy()
    v2_cols = [FEATURE_NAMES_V2.index(n) for n in FEATURE_NAMES_V2 if n != "has_www"]
    base_cols = [FEATURE_NAMES_V2.index(n) for n in FEATURE_NAMES if n != "has_www"]

    def recall_at(y, s, fpr):
        t = threshold_for_fpr(y, s, fpr)
        r = binary_report(y, s, t["threshold"])
        return {"recall": r["recall"], "fpr": r["fpr"]}

    def fpr_needed(y, s, target=0.40):
        from sklearn.metrics import roc_curve
        f, t, _ = roc_curve(y, s)[0], roc_curve(y, s)[1], None
        ok = np.where(t >= target)[0]
        return float(f[ok[0]]) if len(ok) else None

    # B0: mốc (LR 26 đặc trưng, trọng số 1)
    sc = StandardScaler().fit(Xall["train"][:, base_cols])
    b0 = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced", random_state=SEED0).fit(sc.transform(Xall["train"][:, base_cols]), Y["train"])
    zb = b0.decision_function(sc.transform(Xall["val_cross"][:, base_cols]))
    # model đã chọn (U5, trọng số 20): dùng chính JSON đã xuất
    mj = json.loads((ROOT / "models" / "artifacts_v3" / "url" / "url_lr_ngram.json").read_text(encoding="utf-8"))
    zu = np.array([ng.predict_json(mj, u, num=Xall["val_cross"][i][v2_cols].tolist())[1] for i, u in enumerate(data["val_cross"]["url"])])
    res = {"mức FPR cho phép": {}}
    for f in (0.005, 0.01, 0.02, 0.05, 0.10):
        res["mức FPR cho phép"][str(f)] = {"mốc_B0": recall_at(Y["val_cross"], zb, f), "đã_chọn_U5": recall_at(Y["val_cross"], zu, f)}
        log(f"D FPR ≤ {f:.1%}: recall B0 {res['mức FPR cho phép'][str(f)]['mốc_B0']['recall']:.3f}, U5 {res['mức FPR cho phép'][str(f)]['đã_chọn_U5']['recall']:.3f}")
    res["FPR cần để đạt recall 0,40 (val_cross)"] = {"mốc_B0": fpr_needed(Y["val_cross"], zb), "đã_chọn_U5": fpr_needed(Y["val_cross"], zu)}
    log("D FPR cần để đạt recall 0,40:", res["FPR cần để đạt recall 0,40 (val_cross)"])
    # trọng số PhishVN cho U5
    vec = TfidfVectorizer(analyzer="char", ngram_range=ng.NGRAM, max_features=20_000, sublinear_tf=True, dtype=np.float32)
    vec.fit([ng.normalize_url(u) for u in data["train"]["url"]])
    tf = {n: vec.transform([ng.normalize_url(u) for u in df["url"]]) for n, df in data.items()}
    sc2 = StandardScaler(with_mean=False).fit(Xall["train"][:, v2_cols])

    def mat(n):
        return sp.hstack([sp.csr_matrix(sc2.transform(Xall[n][:, v2_cols])), tf[n]], format="csr")

    ws = {}
    for w in (1.0, 5.0, 20.0, 50.0):
        sw = np.where(is_vn, w, 1.0)
        clf = LogisticRegression(C=1.0, max_iter=2000, class_weight="balanced", random_state=SEED0).fit(mat("train"), Y["train"], sample_weight=sw)
        z = clf.decision_function(mat("val_cross"))
        zi = clf.decision_function(mat("val_in"))
        ws[str(w)] = {"val_cross_recall@FPR1%": recall_at(Y["val_cross"], z, 0.01)["recall"], "val_in_recall@FPR1%": recall_at(Y["val_in"], zi, 0.01)["recall"]}
        log(f"D trọng số PhishVN x{w:g} (U5): val_cross {ws[str(w)]['val_cross_recall@FPR1%']:.3f}, val_in {ws[str(w)]['val_in_recall@FPR1%']:.3f}")
    res["trọng số PhishVN (U5)"] = ws
    OUT["D_url"] = res


# ------------------------------------------------------------------ E: đánh đổi precision mục tiêu của tin nhắn
def section_e():
    import joblib
    train, val = split(42)
    b = joblib.load(ROOT / "models" / "artifacts_v3" / "message" / "model.joblib")
    P = b["classifier"].predict_proba(b["vectorizer"].transform(val["text"].tolist()))
    s = 1.0 - P[:, list(b["classifier"].classes_).index("benign")]
    y = val["label"].isin(RISKY).astype(int).to_numpy()
    res = {}
    for tp in (0.90, 0.93, 0.95, 0.97, 0.98):
        th = threshold_for_precision(y, s, tp)
        flag = s >= th["threshold"]
        row = {"ngưỡng": th["threshold"], "đạt_precision_mục_tiêu": bool(th["reached"]), "precision": float(y[flag].mean()), "recall": float(flag[y == 1].mean())}
        for src in ("real", "synthetic"):
            m = (val["source"] == src).to_numpy()
            ben = m & (val["label"] == "benign").to_numpy()
            scam = m & (val["label"] == "scam").to_numpy()
            row[f"{src}_cảnh_báo_nhầm_benign"] = float(flag[ben].mean())
            row[f"{src}_recall_scam"] = float(flag[scam].mean())
        res[str(tp)] = row
        log(f"E precision mục tiêu {tp}: ngưỡng {row['ngưỡng']:.3f}, recall {row['recall']:.3f}, cảnh báo nhầm real {row['real_cảnh_báo_nhầm_benign']:.3f} / chat tổng hợp {row['synthetic_cảnh_báo_nhầm_benign']:.3f}")
    OUT["E_tin_nhan_precision_muc_tieu"] = res


if __name__ == "__main__":
    which = sys.argv[1:] or ["A", "C", "D", "E"]
    for w in which:
        {"A": section_a, "C": section_c, "D": section_d, "E": section_e}[w]()
        (ROOT / "reports" / "nhay_vong3.json").write_text(json.dumps(OUT, ensure_ascii=False, indent=2), encoding="utf-8")
    log("xong ->", ROOT / "reports" / "nhay_vong3.json")
