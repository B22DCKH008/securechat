"""Xuất model URL "LR + đặc trưng Việt Nam + TF-IDF n-gram ký tự" (vòng 3) sang JSON tự chứa mọi hằng số, và bộ chạy tham chiếu
bằng Python thuần mô phỏng đúng việc TypeScript phải làm (số thực 64 bit, không dùng sklearn).

Cấu trúc điểm số: z = intercept + sum_i coef_num[i] * x_i / scale_i + sum_j coef_tf[j] * tfidf_j; xác suất = sigmoid(z).
  - x: 40 đặc trưng số (`url.FEATURE_NAMES` bỏ `has_www`, rồi `url_v2.NEW_FEATURE_NAMES`), chỉ chia theo độ lệch chuẩn (không trừ trung bình,
    vì khi ghép với ma trận thưa `StandardScaler(with_mean=False)`).
  - tfidf: TfidfVectorizer(analyzer="char", ngram_range=(3, 5), sublinear_tf, norm="l2", smooth_idf) trên chuỗi đã chuẩn hóa `normalize_url`.
"""
from __future__ import annotations

import math
import re
from collections import Counter

from securechat_ml.features import url as v1
from securechat_ml.features import url_v2 as v2

SCHEMA = "securechat.url-lr-ngram/1"
MAX_LEN = 200
NGRAM = (3, 5)
_SCHEME = re.compile(r"^[a-z][a-z0-9+.\-]*://")
_WS_RUNS = re.compile(r"\s\s+")  # đúng như sklearn `_white_spaces`


def _r(x: float) -> float:
    return float(f"{x:.9g}")


def normalize_url(u: str, max_len: int = MAX_LEN) -> str:
    """Bỏ scheme và 'www.' đứng đầu, chữ thường, cắt độ dài (theo code point), thêm cột mốc đầu/cuối."""
    s = _SCHEME.sub("", str(u).strip().lower())
    if s.startswith("www."):
        s = s[4:]
    return "^" + s[:max_len] + "$"


def char_ngrams(text: str, lo: int = NGRAM[0], hi: int = NGRAM[1]) -> list[str]:
    """Giống `CountVectorizer._char_ngrams` của sklearn (analyzer='char'): gộp chuỗi khoảng trắng 2+ thành một dấu cách, rồi lấy n-gram."""
    text = _WS_RUNS.sub(" ", text)
    n = len(text)
    out = []
    for k in range(lo, min(hi + 1, n + 1)):
        for i in range(n - k + 1):
            out.append(text[i:i + k])
    return out


def feature_spec() -> dict:
    """Mọi hằng số mà phía TypeScript cần để tính 40 đặc trưng số (lấy thẳng từ module Python để không lệch)."""
    return {
        "suspiciousTlds": v1.SUSPICIOUS_TLDS,
        "shorteners": v1.SHORTENERS,
        "keywords": v1.KEYWORDS,
        "brands": v1.BRANDS,
        "multiSuffix": v1.MULTI_SUFFIX,
        "officialDomains": {k: sorted(vs) for k, vs in v2.OFFICIAL_DOMAINS.items()},
        "typoBrands": v2.TYPO_BRANDS,
        "shortBrands": v2.SHORT_BRANDS,
        "aliasBrands": v2.ALIAS_BRANDS,
        "vnKeywords": v2.VN_KEYWORDS,
        "abusedTlds": v2.ABUSED_TLDS,
    }


def numeric_feature_names() -> list[str]:
    return [n for n in v2.FEATURE_NAMES_V2 if n != "has_www"]


def numeric_features(url: str) -> list[float]:
    names = v2.FEATURE_NAMES_V2
    allf = v2.extract_features_v2(url)
    return [allf[names.index(n)] for n in numeric_feature_names()]


def build_model_json(scaler, vec, clf, version: str, threshold_prob: float, threshold_z: float, extra: dict | None = None) -> dict:
    vocab = [None] * len(vec.vocabulary_)
    for term, j in vec.vocabulary_.items():
        vocab[int(j)] = term
    n_num = len(scaler.scale_)
    coef = clf.coef_[0]
    return {
        "schema": SCHEMA,
        "modelVersion": version,
        "threshold": threshold_prob,
        "thresholdZ": threshold_z,
        "spec": feature_spec(),
        "numericFeatureNames": numeric_feature_names(),
        "scale": [_r(x) for x in scaler.scale_],
        "coefNumeric": [_r(x) for x in coef[:n_num]],
        "tfidf": {
            "ngram": list(NGRAM), "maxLen": MAX_LEN, "sublinear": True,
            "vocab": vocab, "idf": [_r(x) for x in vec.idf_], "coef": [_r(x) for x in coef[n_num:]],
        },
        "intercept": _r(clf.intercept_[0]),
        **(extra or {}),
    }


def predict_json(m: dict, url: str, num: list[float] | None = None) -> tuple[list[float], float, float]:
    """Tham chiếu cho TypeScript: (đặc trưng số, z, xác suất) từ cấu trúc JSON đã xuất, tính bằng float64."""
    x = num if num is not None else numeric_features(url)
    z = m["intercept"]
    for c, v, sd in zip(m["coefNumeric"], x, m["scale"]):
        z += c * (v / sd)
    t = m["tfidf"]
    index = m.get("_vocab_index")
    if index is None:
        index = {term: j for j, term in enumerate(t["vocab"])}
        m["_vocab_index"] = index
    counts = Counter(g for g in char_ngrams(normalize_url(url, t["maxLen"]), *t["ngram"]) if g in index)
    if counts:
        w = {j: (1.0 + math.log(c)) * t["idf"][j] for g, c in counts.items() for j in [index[g]]}
        norm = math.sqrt(sum(v * v for v in w.values()))
        if norm > 0:
            z += sum(t["coef"][j] * (v / norm) for j, v in w.items())
    return x, z, (1.0 / (1.0 + math.exp(-z))) if z > -700 else 0.0
