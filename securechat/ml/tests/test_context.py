"""Tầng ngữ cảnh người gửi: đối chiếu với fixtures dùng chung với TypeScript và kiểm tra các tính chất của luật."""
import json
from pathlib import Path

import pytest

from securechat_ml.context import context_flags, request_cues, trusted_min_messages

FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "tests" / "fixtures" / "context-parity.json"
ASK = "Cậu chuyển giúp tớ 300k nhé"


def test_khop_fixtures_dung_chung_voi_typescript():
    cases = json.loads(FIXTURES.read_text(encoding="utf-8"))
    assert len(cases) > 150
    for c in cases:
        got = context_flags(c["text"], c["relation"], c["priorMessages"], c["keyChanged"])
        assert got == c["flags"], c


def test_nguong_tin_cay_la_20():
    assert trusted_min_messages() == 20


def test_khong_co_yeu_cau_tien_hoac_ma_thi_khong_co_co():
    for rel in ("friend", "unknown", None):
        for prior in (0, 5, 50):
            for kc in (False, True):
                assert context_flags("alo", rel, prior, kc) == []


@pytest.mark.parametrize("text,money,code", [
    ("Cậu chuyển giúp tớ 300k nhé", True, False),
    ("doc giup minh ma OTP vua gui", False, True),
    ("tối nay ăn gì nhỉ", False, False),
])
def test_cues(text, money, code):
    assert request_cues(text) == (money, code)


def test_chua_ket_ban_luon_co_co():
    for n in (0, 5, 20, 500):
        assert context_flags(ASK, "unknown", n, False) == ["unknown_sender_request"]


def test_ban_be_chi_duoc_tin_khi_du_20_tin():
    assert context_flags(ASK, "friend", 19, False) == ["new_contact_request"]
    assert context_flags(ASK, "friend", 20, False) == []


def test_doi_khoa_luon_dang_ngo_ke_ca_ban_lau_nam():
    assert context_flags(ASK, "friend", 500, True) == ["key_changed_request"]


def test_chua_biet_quan_he_thi_khong_doan():
    assert context_flags(ASK, None, 0, False) == []
    assert context_flags(ASK, None, 0, True) == ["key_changed_request"]
