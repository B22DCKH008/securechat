"""Sinh fixtures đối chiếu Python <-> TypeScript cho tầng ngữ cảnh: frontend/tests/fixtures/context-parity.json.

Các ca do người viết tự nghĩ ra để phủ mọi nhánh của luật (không lấy từ tập test hay dữ liệu huấn luyện).
Chạy (trong ml/):  python -X utf8 scripts/export_context_fixtures.py
"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from securechat_ml.context import context_flags  # noqa: E402

TEXTS = [
    "Cậu chuyển giúp tớ 300k nhé, STK 0123456789",
    "Đọc giúp mình mã OTP vừa gửi về máy",
    "mai 7h30 mình đón bạn ở cổng trường nhé",
    "ck gap giup minh 500k",
    "Cho mình mượn tiền đóng trọ được không",
    "gửi mình mật khẩu wifi nhé",
    "Quý khách vui lòng cung cấp mã xác thực để nhận quà",
    "tối nay ăn gì nhỉ",
    "Nạp thẻ 200k cho mình với",
    "Bạn đang đọc tài liệu nhóm chứ",
    "Mã PIN của bạn là bao nhiêu",
    "mình mua hộ thẻ 200k, mai trả",
    "Em gửi anh số tài khoản để chuyển tiền",
    "có 2 triệu cần chuyển gấp cho mẹ",
]
CTXS = [
    ("friend", 50, False),
    ("friend", 50, True),
    ("friend", 20, False),
    ("friend", 19, False),
    ("friend", 0, False),
    ("friend", 5, True),
    ("unknown", 0, False),
    ("unknown", 5, False),
    ("unknown", 50, False),
    ("unknown", 0, True),
    ("unknown", 50, True),
    (None, 0, False),
    (None, 50, True),
]

cases = []
for t in TEXTS:
    for rel, prior, kc in CTXS:
        cases.append({"text": t, "relation": rel, "priorMessages": prior, "keyChanged": kc, "flags": context_flags(t, rel, prior, kc)})

dest = ROOT.parent / "frontend" / "tests" / "fixtures" / "context-parity.json"
dest.write_text(json.dumps(cases, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(len(cases), "ca;", sum(1 for c in cases if c["flags"]), "ca có cờ ->", dest)
