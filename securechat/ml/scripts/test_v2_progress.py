"""Theo dõi tiến độ viết tập test v2 (data/raw/messages_handlabeled_v2.csv) so với chỉ tiêu ở LABELING_GUIDE.md, mục 3 và 9.

Chạy (trong ml/):  python -X utf8 scripts/test_v2_progress.py [đường dẫn tệp]

Chỉ ĐỌC tập v2 đang viết. Không đọc tập test cũ, không chạy model, không ghi gì.
Cột `scenario` là mã nhóm tình huống (B1..B6, SP1..SP5, SC1..SC6); cột này tùy chọn nên các dòng chưa có mã
được đếm riêng.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DEFAULT = ROOT / "data" / "raw" / "messages_handlabeled_v2.csv"

# Chỉ tiêu theo LABELING_GUIDE.md, mục 3 (150 tin mỗi nhãn, tổng 450).
QUOTA = {
    "benign": {"B1": 50, "B2": 30, "B3": 20, "B4": 20, "B5": 15, "B6": 15},
    "spam": {"SP1": 40, "SP2": 30, "SP3": 25, "SP4": 25, "SP5": 30},
    "scam": {"SC1": 25, "SC2": 20, "SC3": 25, "SC4": 25, "SC5": 20, "SC6": 35},
}
PER_LABEL = 150
MIN_HARD = 0.30  # tối thiểu theo hướng dẫn; mục tiêu khoảng 0,40
MAX_SAME_TEMPLATE = 5


def norm(t: str) -> str:
    return " ".join(str(t).lower().split())


def main() -> int:
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    if not path.exists():
        print(f"Chưa có {path}. Tạo từ data/templates/messages_handlabeled_v2.template.csv.")
        return 1
    df = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    for c in ("text", "label"):
        if c not in df.columns:
            print(f"Thiếu cột bắt buộc: {c}")
            return 1
    if "scenario" not in df.columns:
        df["scenario"] = ""
    if "hard" not in df.columns:
        df["hard"] = "0"
    df["label"] = df["label"].str.strip().str.lower()
    df["scenario"] = df["scenario"].str.strip().str.upper()
    df["hard"] = pd.to_numeric(df["hard"], errors="coerce").fillna(0).astype(int)

    total_quota = sum(sum(g.values()) for g in QUOTA.values())
    print(f"Tệp: {path.name}   Tổng: {len(df)}/{total_quota} tin\n")

    problems: list[str] = []
    bad_label = sorted(set(df["label"]) - set(QUOTA))
    if bad_label:
        problems.append(f"Nhãn không hợp lệ: {bad_label}")
    if (df["text"].str.strip() == "").any():
        problems.append(f"{int((df['text'].str.strip() == '').sum())} dòng text rỗng")

    for label, groups in QUOTA.items():
        sub = df[df["label"] == label]
        print(f"== {label}: {len(sub)}/{PER_LABEL}   hard: {int(sub['hard'].sum())} ({sub['hard'].mean() * 100 if len(sub) else 0:.0f}%)")
        for code, need in groups.items():
            have = int((sub["scenario"] == code).sum())
            bar = "#" * min(have * 20 // need, 20)
            mark = "" if have >= need else f"  còn thiếu {need - have}"
            if have > need:
                mark = f"  thừa {have - need}"
            print(f"   {code:<4} {have:3d}/{need:<3d} {bar:<20}{mark}")
        other = int((~sub["scenario"].isin(groups)).sum())
        if other:
            print(f"   (chưa có mã hoặc mã lạ: {other})")
        if len(sub) and sub["hard"].mean() < MIN_HARD:
            problems.append(f"Nhãn {label}: tỷ lệ hard {sub['hard'].mean():.0%} < {MIN_HARD:.0%}")
        print()

    # ---- cột ngữ cảnh (LABELING_GUIDE.md, mục 9)
    TRUSTED = 20  # ngưỡng tin cậy: đã là bạn và đã nhắn từ 20 tin (frontend/src/ai/context/rules.json)
    for c, allowed in (("sender_relation", {"friend", "unknown"}), ("key_changed", {"0", "1"})):
        if c not in df.columns:
            problems.append(f"Thiếu cột ngữ cảnh `{c}`")
            continue
        v = df[c].astype(str).str.strip().str.lower()
        miss = int((v == "").sum())
        bad = sorted(set(v) - allowed - {""})
        if miss:
            problems.append(f"Cột {c}: {miss} dòng chưa điền")
        if bad:
            problems.append(f"Cột {c}: giá trị lạ {bad}; cho phép {sorted(allowed)}")
        df[c] = v
    if "prior_messages" not in df.columns:
        problems.append("Thiếu cột ngữ cảnh `prior_messages`")
    else:
        pm = pd.to_numeric(df["prior_messages"].astype(str).str.strip(), errors="coerce")
        miss = int(df["prior_messages"].astype(str).str.strip().eq("").sum())
        nonempty = ~df["prior_messages"].astype(str).str.strip().eq("")
        bad_n = int((pm.isna() & nonempty).sum() + ((pm < 0) | ((pm % 1) != 0))[pm.notna()].sum())
        if miss:
            problems.append(f"Cột prior_messages: {miss} dòng chưa điền")
        if bad_n:
            problems.append(f"Cột prior_messages: {bad_n} giá trị không phải số nguyên không âm")
        df["prior_messages"] = pm
    if {"sender_relation", "prior_messages", "key_changed"} <= set(df.columns):
        trusted = (df["sender_relation"] == "friend") & (df["prior_messages"] >= TRUSTED)
        ben, sca = df[df["label"] == "benign"], df[df["label"] == "scam"]
        nb = int((~trusted[ben.index]).sum())
        ns = int(trusted[sca.index].sum())
        kc = df[df["key_changed"] == "1"]
        print("Ngữ cảnh:")
        print(f"   benign chưa đủ tin cậy (unknown, hoặc friend dưới {TRUSTED} tin): {nb}/45 tối thiểu")
        print(f"   scam từ người đáng tin cậy (friend, từ {TRUSTED} tin):          {ns}/40 tối thiểu")
        print(f"   key_changed=1: {len(kc)} tin ({len(kc) / max(len(df), 1) * 100:.0f}%, mục tiêu khoảng 10%); theo nhãn: {kc['label'].value_counts().to_dict()}")
        if len(ben) >= 30 and nb < 45:
            problems.append(f"benign có {nb} tin thuộc nhóm chưa đủ tin cậy, cần tối thiểu 45")
        if len(sca) >= 30 and ns < 40:
            problems.append(f"scam có {ns} tin từ người đáng tin cậy, cần tối thiểu 40")
        if len(kc) and kc["label"].nunique() < 3 and len(kc) >= 15:
            problems.append("key_changed=1 chỉ có ở một số nhãn; cần có ở cả ba nhãn")
        if "pair_id" in df.columns:
            pid = df[df["pair_id"].str.strip() != ""]
            g = pid.groupby("pair_id")
            full = int(sum(1 for _, x in g if len(x) == 2 and x["label"].nunique() == 2))
            odd = int(sum(1 for _, x in g if not (len(x) == 2 and x["label"].nunique() == 2)))
            print(f"   cặp đối chứng hợp lệ (2 tin, khác nhãn): {full}/30 tối thiểu")
            if odd:
                problems.append(f"{odd} pair_id không phải cặp 2 tin khác nhãn")
            if len(df) >= 300 and full < 30:
                problems.append(f"chỉ có {full} cặp đối chứng, cần tối thiểu 30")
        print()

    dup = int(df["text"].map(norm).duplicated().sum())
    if dup:
        problems.append(f"{dup} tin trùng nguyên văn (sau khi gộp khoảng trắng, chữ thường)")

    # "Khuôn câu": 4 từ đầu giống nhau (xấp xỉ, chỉ để cảnh báo sớm; không thay thế việc tự rà).
    head = df["text"].map(lambda t: " ".join(norm(t).split()[:4]))
    same = head.value_counts()
    same = same[(same > MAX_SAME_TEMPLATE) & (same.index != "")]
    for h, n in same.items():
        problems.append(f"{n} tin cùng mở đầu \"{h}…\" (hướng dẫn: không quá {MAX_SAME_TEMPLATE} tin cùng khuôn)")

    words = df["text"].map(lambda t: len(str(t).split()))
    if len(df):
        short = int((words < 3).sum())
        long_ = int((words > 60).sum())
        print(f"Độ dài: trung vị {int(words.median())} từ, ngắn nhất {int(words.min())}, dài nhất {int(words.max())} (hướng dẫn 3 đến 60 từ)")
        if short or long_:
            problems.append(f"{short} tin dưới 3 từ, {long_} tin trên 60 từ")
    note_ctx = int(df.get("note", pd.Series(dtype=str)).astype(str).str.contains("cần ngữ cảnh người gửi", case=False).sum()) if "note" in df else 0
    print(f"Tin ghi chú \"cần ngữ cảnh người gửi\": {note_ctx}\n")

    if problems:
        print("Cần xem lại:")
        for p in problems:
            print("  -", p)
    else:
        print("Chưa thấy vấn đề (kiểm tra này chỉ là gợi ý, vẫn cần `validate-messages` và rà thủ công).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
