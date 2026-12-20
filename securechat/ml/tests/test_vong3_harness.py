"""Khung đo vòng 3 (scripts/message_vong3_eval.py): chia cố định, không đọc tập test, bootstrap ghép cặp."""
from __future__ import annotations

import importlib.util
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("vong3", ROOT / "scripts" / "message_vong3_eval.py")
vong3 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(vong3)


def _rows(texts, label, source, group):
    return pd.DataFrame({"text": texts, "label": label, "source": source, "group": group})


def test_hash_side_co_dinh_va_dung_ti_le():
    keys = [f"scam_chat_x_{i:03d}" for i in range(2000)]
    a = [vong3.hash_side(k, 42, 0.2) for k in keys]
    b = [vong3.hash_side(k, 42, 0.2) for k in reversed(keys)][::-1]
    assert a == b  # không phụ thuộc thứ tự
    share = a.count("val") / len(a)
    assert 0.17 < share < 0.23
    assert vong3.hash_side("abc", 42, 0.2) == vong3.hash_side("abc", 42, 0.2)
    assert [vong3.hash_side(k, 7, 0.2) for k in keys] != a  # đổi seed thì đổi cách chia


@pytest.mark.parametrize("name", ["messages_handlabeled.csv", "test.csv", "test_hard.csv", "messages_handlabeled_v2.csv"])
def test_tu_choi_doc_tap_test(name):
    with pytest.raises(SystemExit):
        vong3.assert_not_test(f"data/raw/{name}")


def test_cho_phep_du_lieu_tong_hop():
    vong3.assert_not_test("data/raw/messages_ai_synthetic_v2_scam_01.csv")


def test_tin_cu_giu_ben_cu_tin_moi_khong_ro_ri():
    old_train = _rows(["anh oi chuyen tien giup em voi", "hen gap o quan ca phe luc 7h"], ["scam", "benign"], "synthetic", ["g_scam_a", "g_ben_a"])
    old_val = _rows(["khuyen mai lon cuoi tuan giam 50 phan tram"], ["spam"], "synthetic", ["g_spam_a"])
    # tin mới gần giống tin cũ ở val thì phải vào val; tin mới hoàn toàn mới thì chia theo băm
    new = _rows(["khuyen mai lon cuoi tuan giam 50 phan tram nhe", "bao hiem xa hoi hoan tien bam link nay", "toi nay an lau khong may"],
                ["spam", "scam", "benign"], "synthetic", ["g_new_1", "g_new_2", "g_new_3"])
    rows, st = vong3.build_common_split(old_train, old_val, {"w1": new}, 0.85, 42, 0.2)
    assert st["old_rows_kept"] == 3
    old = rows[rows["new_set"] == ""]
    assert dict(zip(old["text"], old["side"])) == {
        "anh oi chuyen tien giup em voi": "train", "hen gap o quan ca phe luc 7h": "train",
        "khuyen mai lon cuoi tuan giam 50 phan tram": "val"}
    near = rows[rows["text"] == "khuyen mai lon cuoi tuan giam 50 phan tram nhe"]
    assert near["side"].tolist() == ["val"]
    assert (rows.groupby("group_id")["side"].nunique() == 1).all()


def test_nhom_bac_cau_bo_tin_moi():
    old_train = _rows(["xac minh tai khoan ngan hang ngay"], ["scam"], "synthetic", ["g1"])
    old_val = _rows(["xac minh tai khoan ngan hang ngay hom nay"], ["scam"], "synthetic", ["g2"])
    # tin mới giống cả hai thì nối train cũ với val cũ
    new = _rows(["xac minh tai khoan ngan hang ngay nhe"], ["scam"], "synthetic", ["g_new"])
    rows, st = vong3.build_common_split(old_train, old_val, {"w1": new}, 0.6, 42, 0.2)
    assert st["new_rows_dropped_bridging_old_train_and_val"] == 1
    assert (rows["new_set"] == "w1").sum() == 0
    # tin cũ vẫn ở đúng bên của lần chia chính thức
    assert dict(zip(rows["text"], rows["side"])) == {
        "xac minh tai khoan ngan hang ngay": "train", "xac minh tai khoan ngan hang ngay hom nay": "val"}


def test_bootstrap_ghep_cap():
    g = np.repeat(np.arange(20), 5)
    is_scam = np.ones(100, dtype=bool)
    a = np.zeros(100, dtype=bool)
    same = vong3.paired_bootstrap_scam(a, a.copy(), g, is_scam, 200, 0)
    assert same["mean"] == 0 and same["p_positive"] == 0  # bằng nhau thì không tính là dương
    better = vong3.paired_bootstrap_scam(a, np.ones(100, dtype=bool), g, is_scam, 200, 0)
    assert better["mean"] == 1 and better["p_positive"] == 1


CRIT = {"min_delta": 0.03, "p_positive": 0.9, "pr_auc_real_drop": 0.005, "scam_real_drop": 0.02, "fpr_increase": 0.02}
BASE = {"synthetic": {"scam_recall": 0.98, "benign_fpr": 0.10}, "synthetic_new": {"scam_recall": 0.70, "scam_n": 100},
        "real": {"pr_auc": 0.99, "scam_recall": 0.95}}


def test_verdict_ban_sua_do_tren_nhom_moi():
    good = {"synthetic": {"scam_recall": 0.98, "benign_fpr": 0.13}, "synthetic_new": {"scam_recall": 0.75, "scam_n": 100},
            "real": {"pr_auc": 0.988, "scam_recall": 0.94}}
    # phần tổng hợp chung đứng yên (bão hòa) nhưng nhóm mới tăng +0,05 thì đạt (a'); FPR tăng 0,03 nhưng bootstrap chưa chắc thì đạt (d')
    v = vong3.verdict(BASE, good, {"p_positive": 0.95}, {"p_exceed": 0.5}, CRIT)
    assert v["a_scam_recall_gain_new"] and v["b_bootstrap_new"] and v["c_real_no_regression"] and v["d_fpr_no_clear_increase"]
    assert v["ALL_PASS"]
    # FPR tăng rõ (>0,02 ở 95% số lần bootstrap) thì loại
    assert not vong3.verdict(BASE, good, {"p_positive": 0.95}, {"p_exceed": 0.95}, CRIT)["ALL_PASS"]
    bad_real = {**good, "real": {"pr_auc": 0.98, "scam_recall": 0.95}}
    assert not vong3.verdict(BASE, bad_real, {"p_positive": 0.95}, {"p_exceed": 0.0}, CRIT)["c_real_no_regression"]


def test_verdict_khong_co_nhom_moi_thi_khong_dat():
    none_new = {**BASE, "synthetic_new": {"scam_recall": float("nan"), "scam_n": 0}}
    v = vong3.verdict(none_new, none_new, {"p_positive": 0.0}, {"p_exceed": 0.0}, CRIT)
    assert not v["has_new_val_groups"] and not v["ALL_PASS"]


def test_bootstrap_ty_le_vuot_nguong():
    g = np.repeat(np.arange(20), 5)
    mask = np.ones(100, dtype=bool)
    a = np.zeros(100, dtype=bool)
    b = np.zeros(100, dtype=bool); b[::10] = True  # tăng 0,10 ở mọi nhóm
    r = vong3.paired_bootstrap_scam(a, b, g, mask, 200, 0, exceed=0.02)
    assert r["p_exceed"] == 1.0
    empty = vong3.paired_bootstrap_scam(a[:0], b[:0], g[:0], mask[:0], 50, 0, exceed=0.02)
    assert empty["n_boot"] == 0 and empty["p_exceed"] == 0.0
