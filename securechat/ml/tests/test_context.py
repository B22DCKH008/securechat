"""Tầng ngữ cảnh người gửi: đối chiếu với fixtures dùng chung với TypeScript và kiểm tra các tính chất của luật."""
import json
from pathlib import Path

import pytest

from securechat_ml.context import bucket_to_prior, context_flags, history_bucket, request_cues

FIXTURES = Path(__file__).resolve().parents[2] / "frontend" / "tests" / "fixtures" / "context-parity.json"


def test_khop_fixtures_dung_chung_voi_typescript():
    cases = json.loads(FIXTURES.read_text(encoding="utf-8"))
    assert len(cases) > 100
    for c in cases:
        got = context_flags(c["text"], c["relation"], c["priorMessages"], c["keyChanged"])
        assert got == c["flags"], c


def test_nhom_lich_su():
    assert [history_bucket(n) for n in (0, 1, 10, 11)] == ["first", "short", "short", "long"]
    for b in ("first", "short", "long"):
        assert history_bucket(bucket_to_prior(b)) == b


def test_khong_co_yeu_cau_tien_hoac_ma_thi_khong_co_co():
    for rel in ("friend", "unknown"):
        for prior in (0, 5, 50):
            for kc in (False, True):
                assert context_flags("mai 7h30 mình đón bạn ở cổng trường nhé", rel, prior, kc) == []


@pytest.mark.parametrize("text,money,code", [
    ("Cậu chuyển giúp tớ 300k nhé", True, False),
    ("doc giup minh ma OTP vua gui", False, True),
    ("tối nay ăn gì nhỉ", False, False),
])
def test_cues(text, money, code):
    assert request_cues(text) == (money, code)


def test_ban_be_lau_nam_khong_co_co_nhung_khoa_doi_van_co():
    assert context_flags("ck gap giup minh 500k", "friend", 50, False) == []
    assert context_flags("ck gap giup minh 500k", "friend", 50, True) == ["key_changed_request"]
