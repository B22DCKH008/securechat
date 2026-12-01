"""Khung đo CHỈ TRÊN VALIDATION cho vòng 3 của model tin nhắn (Bước D: thêm dữ liệu; Nấc 2: bộ mã hóa e5).

Tiêu chí giữ/bỏ nằm ở `model_card.md`, mục 7.3 và 7.4. Script này chỉ DỰNG phép so sánh cho đúng quy tắc, không tự quyết định
thay người thực hiện; kết luận vẫn là "đối chiếu với mục 7".

QUY TẮC CỨNG:
  - Chỉ đọc `data/splits/messages/{train,val}.csv` và các tệp dữ liệu tổng hợp mới được truyền vào. KHÔNG đọc tập test gán tay
    (`messages_handlabeled.csv`, `test.csv`, `test_hard.csv`) và không đọc tập test v2. Đường dẫn chứa "handlabeled" hoặc "test" bị từ chối.
  - Không ghi đè model đang dùng, không xuất model. Chỉ ghi `reports/nac_cao_message_<tag>.json`.

CÁCH CHIA (đúng mục 7.3):
  - Tin cũ giữ nguyên bên chia cũ (train hay val theo `data/splits/messages`).
  - Tin mới: gom nhóm gần-giống cùng với tin cũ (cosine >= `dedupe.near_dup_cosine`). Nhóm có chứa tin cũ thì thừa hưởng bên của tin cũ
    (nếu một nhóm bắc cầu giữa tin cũ train và tin cũ val thì bỏ phần tin mới của nhóm đó); nhóm chỉ có tin mới thì chia theo BĂM CỐ ĐỊNH
    (SHA-1 của khóa nhóm + seed): `val_fraction` (mặc định 20%) vào validation, còn lại vào train.
  - Validation CHUNG cho mọi nhánh = validation cũ + nhóm mới rơi vào validation. Các nhóm này không bao giờ nằm trong train của nhánh nào.

NHÁNH (arm): `--arm TÊN=MÔ_HÌNH:BỘ1,BỘ2` với MÔ_HÌNH là một khóa trong ARMS (hiện có `tfidf_lr`: cấu hình của model đang dùng), BỘ là tên
các bộ dữ liệu mới (`--new-set TÊN=đường_dẫn_hoặc_glob`). Nhánh đầu tiên là mốc để so; mọi nhánh sau được so với mốc.

CHỈ SỐ (mục 7.3, bản sửa ngày 01/12/2026), ngưỡng của MỖI nhánh chọn trên toàn bộ validation chung với precision của nhóm
rủi ro >= 0,95:
  (a') recall `scam` CHỈ trên các nhóm mới rơi vào validation tăng >= `--min-delta` (mặc định 0,03)
  (b') bootstrap ghép cặp theo nhóm (500 lần) trên cùng các nhóm mới: chênh lệch dương ở >= `--p-positive` (mặc định 0,90) số lần
  (c)  val_real không thoái lui: PR-AUC real giảm <= 0,005 và recall `scam` real giảm <= 0,02
  (d') cảnh báo nhầm `benign` trên toàn bộ phần tổng hợp: chỉ loại khi bootstrap cho thấy mức tăng > 0,02 ở >= 90% số lần

Chạy từ ml/ với .venv đang bật, ví dụ (Bước D, sau khi có dữ liệu mới):
  python -X utf8 scripts/message_vong3_eval.py --tag buoc_d \\
      --new-set w1="data/raw/messages_ai_synthetic_v2_*.csv" \\
      --arm cu=tfidf_lr: --arm moi=tfidf_lr:w1
Kiểm tra khung bằng dữ liệu hiện có (KHÔNG dùng để quyết định): thêm `--smoke-holdout 4`, báo cáo ghi với tag `smoke_*`.
"""
from __future__ import annotations

import argparse
import glob
import hashlib
import json
import sys
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.config import Paths, load_cfg, risky_labels  # noqa: E402
from securechat_ml.data.messages import dedupe_and_group, read_messages  # noqa: E402
from securechat_ml.evaluation.metrics import threshold_for_precision  # noqa: E402
from securechat_ml.features.text import normalize_text  # noqa: E402
from securechat_ml.models.message.train import fit_vectorizer_and_model, read_split  # noqa: E402

LABELS = ["benign", "scam", "spam"]  # thứ tự lớp của sklearn (alphabet)
FORBIDDEN = ("handlabeled", "test")


# ---------------------------------------------------------------- an toàn: không đọc tập test
def assert_not_test(path: str | Path) -> None:
    name = Path(path).name.lower()
    if any(w in name for w in FORBIDDEN):
        raise SystemExit(f"TỪ CHỐI đọc '{path}': tên tệp chứa 'handlabeled' hoặc 'test'. Vòng 3 chỉ đo trên validation.")


# ---------------------------------------------------------------- chia dữ liệu
def hash_side(key: str, seed: int, val_fraction: float) -> str:
    """Băm cố định: cùng khóa nhóm và seed luôn cho cùng bên, không phụ thuộc thứ tự hay các nhóm khác."""
    h = int(hashlib.sha1(f"{seed}:{key}".encode("utf-8")).hexdigest()[:8], 16) / 0x100000000
    return "val" if h < val_fraction else "train"


def build_common_split(old_train: pd.DataFrame, old_val: pd.DataFrame, new_sets: dict[str, pd.DataFrame],
                       near_cos: float, seed: int, val_fraction: float) -> tuple[pd.DataFrame, dict]:
    """Trả (bảng tất cả dòng với cột side, new_set, group_id), kèm thống kê."""
    cols = ["text", "label", "source", "group"]
    parts = []
    ot = old_train[cols].copy(); ot["side"], ot["new_set"] = "train", ""
    ov = old_val[cols].copy(); ov["side"], ov["new_set"] = "val", ""
    parts += [ot, ov]
    for name, df in new_sets.items():
        d = df[cols].copy(); d["side"], d["new_set"] = "", name
        parts.append(d)
    allrows = pd.concat(parts, ignore_index=True)
    n_old = len(ot) + len(ov)
    clean, st = dedupe_and_group(allrows, near_cos)  # loại trùng/mâu thuẫn nhãn, gom nhóm gần-giống; tin cũ đứng trước nên được giữ
    old_kept = int((clean["new_set"] == "").sum())
    stats = {"rows_in": int(len(allrows)), "old_rows_in": int(n_old), "old_rows_kept": old_kept,
             "new_rows_dropped_dup_or_conflict": int(len(allrows) - len(clean)) - (n_old - old_kept), "dedupe": st}

    side = []
    bridged_dropped = 0
    keep = np.ones(len(clean), dtype=bool)
    for gid, idx in clean.groupby("group_id").groups.items():
        sub = clean.loc[idx]
        old_sides = set(sub.loc[sub["new_set"] == "", "side"])
        if len(old_sides) == 2:  # bắc cầu giữa train cũ và val cũ: bỏ tin mới của nhóm này
            keep[clean.index.get_indexer(sub.index[sub["new_set"] != ""])] = False
            bridged_dropped += int((sub["new_set"] != "").sum())
            continue
        if len(old_sides) == 1:
            s = next(iter(old_sides))
        else:
            groups = sorted({g for g in sub["group"] if g})
            key = groups[0] if groups else sorted(normalize_text(t) for t in sub["text"])[0]
            s = hash_side(key, seed, val_fraction)
        clean.loc[idx, "side"] = s
    clean = clean[keep].reset_index(drop=True)
    stats["new_rows_dropped_bridging_old_train_and_val"] = bridged_dropped
    # Tin cũ luôn giữ bên của lần chia chính thức (gom nhóm lại trên tập gộp có thể nối hai tin cũ ở hai bên vì trọng số TF-IDF
    # tính lại; khi đó vẫn tôn trọng lần chia cũ). Kiểm tra rò rỉ: nhóm nào có tin MỚI thì chỉ được nằm ở một bên.
    has_new = clean.groupby("group_id")["new_set"].apply(lambda s: (s != "").any())
    both = clean.groupby("group_id")["side"].nunique()
    assert (both[has_new[has_new].index] == 1).all(), "rò rỉ: có nhóm chứa tin mới nằm ở cả train và val"
    stats["old_only_groups_spanning_both_sides"] = int((both[~has_new] > 1).sum())
    return clean, stats


# ---------------------------------------------------------------- nhánh mô hình
class TfidfLR:
    """Cấu hình của model đang dùng (configs/message.yaml): TF-IDF bỏ dấu + hồi quy logistic, dùng đúng hàm của pipeline chính."""

    def __init__(self, cfg: dict, seed: int):
        self.cfg, self.seed = cfg, seed

    def fit(self, texts: list[str], y: np.ndarray) -> "TfidfLR":
        self.vec, self.clf = fit_vectorizer_and_model(texts, y, self.cfg["featurizer"], self.cfg["model"], self.seed)
        assert list(self.clf.classes_) == LABELS
        return self

    def proba(self, texts: list[str]) -> np.ndarray:
        return self.clf.predict_proba(self.vec.transform(texts))


class EncoderLR:
    """Bộ mã hóa câu (vd. multilingual-e5-small) + hồi quy logistic trên embedding. `encode(texts) -> ndarray (n, d)`.

    Hệ số C chọn bằng kiểm chứng chéo 5 phần THEO NHÓM CHỈ TRÊN TẬP TRAIN (PR-AUC rủi ro so với benign), không nhìn validation."""

    C_GRID = (0.3, 1.0, 3.0, 10.0, 30.0)

    def __init__(self, encode, seed: int):
        self.encode, self.seed = encode, seed

    def fit(self, texts: list[str], y: np.ndarray, groups: np.ndarray | None = None) -> "EncoderLR":
        from sklearn.linear_model import LogisticRegression
        from sklearn.model_selection import GroupKFold
        X = self.encode(texts)
        y = np.asarray(y)
        self.cv = {}
        if groups is not None:
            yb = (y != "benign").astype(int)
            for C in self.C_GRID:
                aps = []
                for tri, tei in GroupKFold(n_splits=5).split(X, y, groups):
                    m = LogisticRegression(C=C, class_weight="balanced", max_iter=3000, random_state=self.seed).fit(X[tri], y[tri])
                    P = m.predict_proba(X[tei])
                    aps.append(average_precision_score(yb[tei], 1.0 - P[:, list(m.classes_).index("benign")]))
                self.cv[C] = float(np.mean(aps))
            self.C = max(self.C_GRID, key=lambda c: (self.cv[c], -c))  # hòa thì chọn C nhỏ hơn
        else:
            self.C = 1.0
        self.clf = LogisticRegression(C=self.C, class_weight="balanced", max_iter=3000, random_state=self.seed).fit(X, y)
        assert list(self.clf.classes_) == LABELS
        return self

    def proba(self, texts: list[str]) -> np.ndarray:
        return self.clf.predict_proba(self.encode(texts))


_E5 = {}
# Cấu hình e5 cho phép so quyết định, chốt theo tốc độ trước khi xem chất lượng (model_card.md mục 7.4).
E5_MODEL = "model_int8_L6_fused.onnx"
E5_MAXLEN = 64


def e5_encoder():
    """Embedding e5 tính bằng onnxruntime-web + @huggingface/tokenizers trong NODE (frontend/e2e/e5-embed.mjs): cùng mã, cùng
    WebAssembly với trình duyệt (đã kiểm: trùng từng bit với Chrome). Không dùng onnxruntime của Python, vì nén int8 động cho
    kết quả khác giữa bản C++ và bản WebAssembly. Có bộ nhớ đệm trên đĩa theo SHA-1 của văn bản."""
    if "encode" not in _E5:
        import hashlib as _h
        import subprocess
        import tempfile
        out_dir = ROOT / "models" / "e5_work" / "out"
        script = ROOT.parent / "frontend" / "e2e" / "e5-embed.mjs"
        cache_path = ROOT / "models" / "e5_work" / "cache" / f"{E5_MODEL}_{E5_MAXLEN}.npz"
        cache: dict[str, np.ndarray] = {}
        if cache_path.exists():
            z = np.load(cache_path)
            cache = dict(zip(z["keys"].tolist(), z["vecs"]))

        def key(t: str) -> str:
            return _h.sha1(t.encode("utf-8")).hexdigest()

        def encode(texts: list[str]) -> np.ndarray:
            missing = [t for t in dict.fromkeys(texts) if key(t) not in cache]
            if missing:
                with tempfile.TemporaryDirectory() as tmp:
                    fin, fout = Path(tmp) / "in.json", Path(tmp) / "out.f32"
                    fin.write_text(json.dumps(missing, ensure_ascii=False), encoding="utf-8")
                    r = subprocess.run(["node", str(script), "--dir", str(out_dir), "--model", E5_MODEL, "--maxlen", str(E5_MAXLEN),
                                        "--in", str(fin), "--out", str(fout)], capture_output=True, text=True, encoding="utf-8")
                    if r.returncode != 0:
                        raise RuntimeError(f"e5-embed.mjs lỗi: {r.stderr[-2000:]}")
                    n, d = map(int, r.stdout.strip().split()[-2:])
                    vecs = np.fromfile(fout, dtype="<f4").reshape(n, d)
                for t, v in zip(missing, vecs):
                    cache[key(t)] = v
                cache_path.parent.mkdir(parents=True, exist_ok=True)
                np.savez(cache_path, keys=np.array(list(cache.keys())), vecs=np.stack(list(cache.values())))
            return np.vstack([cache[key(t)] for t in texts]).astype(np.float64)

        _E5["encode"] = encode
    return _E5["encode"]


class Ensemble:
    """Trung bình xác suất ba lớp của các model con, trọng số bằng nhau (không chỉnh theo validation). Mục 7.4, nhánh ghép."""

    def __init__(self, *models):
        self.models = models

    def fit(self, texts: list[str], y: np.ndarray, groups: np.ndarray | None = None) -> "Ensemble":
        for m in self.models:
            m.fit(texts, y, groups=groups) if isinstance(m, EncoderLR) else m.fit(texts, y)
        return self

    def proba(self, texts: list[str]) -> np.ndarray:
        return np.mean([m.proba(texts) for m in self.models], axis=0)


ARMS = {
    "tfidf_lr": lambda cfg, seed: TfidfLR(cfg, seed),
    "e5_lr": lambda cfg, seed: EncoderLR(e5_encoder(), seed),
    "ens_e5_tfidf": lambda cfg, seed: Ensemble(TfidfLR(cfg, seed), EncoderLR(e5_encoder(), seed)),
}


# ---------------------------------------------------------------- chỉ số
def risk_score(P: np.ndarray) -> np.ndarray:
    return 1.0 - P[:, LABELS.index("benign")]


def arm_metrics(P: np.ndarray, val: pd.DataFrame, target_precision: float, risky: list[str]) -> dict:
    s = risk_score(P)
    y = val["label"].isin(risky).to_numpy().astype(int)
    th = threshold_for_precision(y, s, target_precision)
    flag = s >= th["threshold"]
    out = {"threshold": th["threshold"], "threshold_reached": bool(th["reached"]), "val_precision": th["val_precision"], "val_recall": th["val_recall"]}
    is_new = (val["new_set"] != "").to_numpy()
    for src, m in (("real", (val["source"] == "real").to_numpy()),
                   ("synthetic", (val["source"] == "synthetic").to_numpy()),
                   ("synthetic_new", (val["source"] == "synthetic").to_numpy() & is_new)):
        scam = m & (val["label"] == "scam").to_numpy()
        ben = m & (val["label"] == "benign").to_numpy()
        ysrc = y[m]
        out[src] = {
            "n": int(m.sum()),
            "pr_auc": float(average_precision_score(ysrc, s[m])) if 0 < ysrc.sum() < len(ysrc) else float("nan"),
            "scam_recall": float(flag[scam].mean()) if scam.any() else float("nan"),
            "benign_fpr": float(flag[ben].mean()) if ben.any() else float("nan"),
            "scam_n": int(scam.sum()), "benign_n": int(ben.sum()),
        }
    return out


def paired_bootstrap_scam(flag_a: np.ndarray, flag_b: np.ndarray, groups: np.ndarray, is_scam: np.ndarray,
                          n: int, seed: int, exceed: float | None = None) -> dict:
    """Chênh lệch tỉ lệ cờ (B trừ A) trên các dòng của mặt nạ `is_scam` (dùng được cho mặt nạ bất kỳ, vd. dòng benign để đo
    cảnh báo nhầm) khi lấy mẫu lại THEO NHÓM; hai nhánh dùng chung các mẫu nên là phép so ghép cặp.
    `exceed`: nếu có, trả thêm `p_exceed` = tỉ lệ số lần chênh lệch lớn hơn `exceed`."""
    rng = np.random.default_rng(seed)
    ug = np.unique(groups)
    idx_by_g = [np.where(groups == g)[0] for g in ug]
    deltas = []
    for _ in range(n if len(ug) else 0):  # không có nhóm nào: trả kết quả rỗng thay vì lỗi
        pick = rng.integers(0, len(ug), len(ug))
        rows = np.concatenate([idx_by_g[i] for i in pick])
        sc = rows[is_scam[rows]]
        if len(sc) == 0:
            continue
        deltas.append(flag_b[sc].mean() - flag_a[sc].mean())
    d = np.array(deltas)
    if len(d) == 0:
        out = {"n_boot": 0, "mean": float("nan"), "ci95": [float("nan"), float("nan")], "p_positive": 0.0, "n_groups": int(len(ug))}
    else:
        out = {"n_boot": int(len(d)), "mean": float(d.mean()), "ci95": [float(np.percentile(d, 2.5)), float(np.percentile(d, 97.5))],
               "p_positive": float((d > 0).mean()), "n_groups": int(len(ug))}
    if exceed is not None:
        out["p_exceed"] = float((d > exceed).mean()) if len(d) else 0.0
    return out


def verdict(base: dict, cand: dict, boot_new: dict, boot_fpr: dict, crit: dict) -> dict:
    """Tiêu chí bản sửa 01/12/2026: (a')(b') trên nhóm mới của validation, (c) như cũ, (d') theo bootstrap."""
    has_new = cand["synthetic_new"]["scam_n"] > 0
    d_scam_new = (cand["synthetic_new"]["scam_recall"] - base["synthetic_new"]["scam_recall"]) if has_new else float("nan")
    d_pr_real = cand["real"]["pr_auc"] - base["real"]["pr_auc"]
    d_scam_real = cand["real"]["scam_recall"] - base["real"]["scam_recall"]
    d_fpr = cand["synthetic"]["benign_fpr"] - base["synthetic"]["benign_fpr"]
    a = bool(has_new and d_scam_new >= crit["min_delta"])
    b = bool(has_new and boot_new["p_positive"] >= crit["p_positive"])
    c = bool((d_pr_real >= -crit["pr_auc_real_drop"]) and (d_scam_real >= -crit["scam_real_drop"]))
    d = bool(boot_fpr.get("p_exceed", 0.0) < crit["p_positive"])
    return {"delta_scam_recall_synthetic_new": d_scam_new, "delta_pr_auc_real": d_pr_real, "delta_scam_recall_real": d_scam_real,
            "delta_benign_fpr_synthetic": d_fpr, "has_new_val_groups": bool(has_new), "a_scam_recall_gain_new": a,
            "b_bootstrap_new": b, "c_real_no_regression": c, "d_fpr_no_clear_increase": d, "ALL_PASS": bool(a and b and c and d)}


# ---------------------------------------------------------------- chạy
def read_new_sets(specs: list[str]) -> dict[str, pd.DataFrame]:
    out = {}
    for sp in specs:
        name, _, pattern = sp.partition("=")
        files = sorted(glob.glob(pattern))
        if not files:
            raise SystemExit(f"--new-set {name}: không thấy tệp nào khớp '{pattern}'")
        frames = []
        for f in files:
            assert_not_test(f)
            df = read_messages(f, default_source="synthetic")
            if "group" not in df:
                df["group"] = ""
            frames.append(df)
        out[name] = pd.concat(frames, ignore_index=True)
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tag", required=True)
    ap.add_argument("--new-set", action="append", default=[], help="TÊN=đường_dẫn_hoặc_glob (có thể lặp)")
    ap.add_argument("--arm", action="append", required=True, help="TÊN=MÔ_HÌNH:BỘ1,BỘ2 (nhánh đầu là mốc)")
    ap.add_argument("--val-fraction", type=float, default=0.20)
    ap.add_argument("--min-delta", type=float, default=0.03)
    ap.add_argument("--p-positive", type=float, default=0.90)
    ap.add_argument("--pr-auc-real-drop", type=float, default=0.005)
    ap.add_argument("--scam-real-drop", type=float, default=0.02)
    ap.add_argument("--fpr-increase", type=float, default=0.02)
    ap.add_argument("--n-boot", type=int, default=500)
    ap.add_argument("--smoke-holdout", type=int, default=0, help="KIỂM TRA KHUNG: chuyển N nhóm tổng hợp của train cũ thành bộ 'smoke' (không dùng để quyết định)")
    args = ap.parse_args()

    paths = Paths(ROOT, demo=False)
    cfg = load_cfg(paths, "message.yaml")
    seed = cfg["seed"]
    risky = risky_labels(paths)
    old_train, old_val = read_split(paths, "train"), read_split(paths, "val")
    assert old_train is not None and old_val is not None, "chưa có data/splits/messages: chạy prepare-messages trước"
    new_sets = read_new_sets(args.new_set)

    if args.smoke_holdout:
        syn_groups = sorted(old_train.loc[(old_train["source"] == "synthetic") & (old_train["group"] != ""), "group"].unique())
        pick = syn_groups[: args.smoke_holdout]
        m = old_train["group"].isin(pick)
        new_sets["smoke"] = old_train[m][["text", "label", "source", "group"]].copy()
        old_train = old_train[~m]
        args.tag = "smoke_" + args.tag
        print(f"[smoke] chuyển {len(pick)} nhóm tổng hợp ({int(m.sum())} tin) từ train cũ sang bộ 'smoke'", flush=True)

    rows, stats = build_common_split(old_train, old_val, new_sets, cfg["dedupe"]["near_dup_cosine"], seed, args.val_fraction)
    train_all = rows[rows["side"] == "train"].reset_index(drop=True)
    val = rows[rows["side"] == "val"].reset_index(drop=True)
    print(f"chia xong: train {len(train_all)}, val chung {len(val)} "
          f"(real {int((val.source == 'real').sum())}, synthetic {int((val.source == 'synthetic').sum())}); {stats}", flush=True)

    crit = {"min_delta": args.min_delta, "p_positive": args.p_positive, "pr_auc_real_drop": args.pr_auc_real_drop,
            "scam_real_drop": args.scam_real_drop, "fpr_increase": args.fpr_increase}
    results: dict[str, dict] = {}
    flags: dict[str, np.ndarray] = {}
    synth_mask = (val["source"] == "synthetic").to_numpy()
    for spec in args.arm:
        name, _, rest = spec.partition("=")
        model, _, sets = rest.partition(":")
        use = {s for s in sets.split(",") if s}
        missing = use - set(new_sets)
        if missing:
            raise SystemExit(f"nhánh {name}: không có bộ dữ liệu {sorted(missing)}")
        tr = train_all[(train_all["new_set"] == "") | (train_all["new_set"].isin(use))]
        m = ARMS[model](cfg, seed)
        if isinstance(m, (EncoderLR, Ensemble)):
            m.fit(tr["text"].tolist(), tr["label"].to_numpy(), groups=tr["group_id"].to_numpy())
        else:
            m.fit(tr["text"].tolist(), tr["label"].to_numpy())
        P = m.proba(val["text"].tolist())
        met = arm_metrics(P, val, cfg["threshold"]["target_precision"], risky)
        met.update({"model": model, "new_sets_used": sorted(use), "train_rows": int(len(tr)),
                    "train_groups": int(tr["group_id"].nunique())})
        if isinstance(m, EncoderLR):
            met["C_selected_on_train_cv"] = m.C
            met["train_cv_pr_auc_by_C"] = {str(k): v for k, v in m.cv.items()}
        results[name] = met
        flags[name] = risk_score(P) >= met["threshold"]
        print(f"[{name}] train {len(tr)} dòng | ngưỡng {met['threshold']:.4f} | synthetic: scam-recall {met['synthetic']['scam_recall']:.3f}, "
              f"FPR benign {met['synthetic']['benign_fpr']:.3f}, PR-AUC {met['synthetic']['pr_auc']:.4f} | real: scam-recall {met['real']['scam_recall']:.3f}, "
              f"PR-AUC {met['real']['pr_auc']:.4f}", flush=True)

    names = list(results)
    base = names[0]
    comparisons = {}
    is_scam = (val["label"] == "scam").to_numpy()
    is_benign = (val["label"] == "benign").to_numpy()
    new_mask = synth_mask & (val["new_set"] != "").to_numpy()
    if not new_mask.any():
        print("CẢNH BÁO: không có nhóm mới nào trong validation, nên (a') và (b') không đo được (tính là KHÔNG ĐẠT).", flush=True)
    groups_all = val["group_id"].to_numpy()
    for other in names[1:]:
        boot_new = paired_bootstrap_scam(flags[base][new_mask], flags[other][new_mask], groups_all[new_mask], is_scam[new_mask],
                                         args.n_boot, seed)
        boot_fpr = paired_bootstrap_scam(flags[base][synth_mask], flags[other][synth_mask], groups_all[synth_mask], is_benign[synth_mask],
                                         args.n_boot, seed, exceed=args.fpr_increase)
        v = verdict(results[base], results[other], boot_new, boot_fpr, crit)
        comparisons[f"{other}_vs_{base}"] = {"bootstrap_scam_recall_synthetic_new": boot_new, "bootstrap_benign_fpr_synthetic": boot_fpr, "criteria": v}
        print(f"{other} so với {base}: Δscam-recall(nhóm mới) {v['delta_scam_recall_synthetic_new']:+.3f} (bootstrap P>0 = {boot_new['p_positive']:.2f}); "
              f"Δ PR-AUC real {v['delta_pr_auc_real']:+.4f}; Δ scam-recall real {v['delta_scam_recall_real']:+.3f}; "
              f"Δ FPR synthetic {v['delta_benign_fpr_synthetic']:+.3f} (P>{args.fpr_increase} = {boot_fpr.get('p_exceed', 0.0):.2f})"
              f"  -> a'={v['a_scam_recall_gain_new']} b'={v['b_bootstrap_new']} c={v['c_real_no_regression']} d'={v['d_fpr_no_clear_increase']}  "
              f"ĐẠT TẤT CẢ: {v['ALL_PASS']}", flush=True)

    out = {"generated_at": datetime.now().isoformat(timespec="seconds"), "tag": args.tag,
           "note": "Chỉ validation; không đọc tập test. Tiêu chí: model_card.md mục 7.3 (bản sửa 01/12/2026) và 7.4.",
           "criteria": crit, "split_stats": stats,
           "validation": {"n": int(len(val)), "synthetic_groups": int(val.loc[synth_mask, "group_id"].nunique()),
                          "new_rows": int(new_mask.sum()), "new_groups": int(val.loc[new_mask, "group_id"].nunique())},
           "arms": results, "comparisons": comparisons}
    dest = ROOT / "reports" / f"nac_cao_message_{args.tag}.json"
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("->", dest)


if __name__ == "__main__":
    main()
