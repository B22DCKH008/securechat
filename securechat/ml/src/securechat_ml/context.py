"""Tầng ngữ cảnh người gửi, bản Python. PHẢI cho kết quả giống hệt bản TypeScript (frontend/src/ai/context/context.ts).

Luật và từ khóa nằm ở MỘT nơi: frontend/src/ai/context/rules.json (cả hai phía đọc cùng tệp).
Luật được ghi trước khi đo trên tập test v2 và không đổi sau đó (ml/CONTEXT_RULES.md).

"Đủ tin cậy" = đã là bạn VÀ đã nhắn ít nhất `trustedMinMessages` tin. Người vừa đổi khóa luôn đáng ngờ.
Chỉ NÂNG cảnh báo: warn_with_context = model cảnh báo HOẶC có cờ ngữ cảnh. Không bao giờ hạ.
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

from securechat_ml.features.text import normalize_text

RULES_PATH = Path(__file__).resolve().parents[3] / "frontend" / "src" / "ai" / "context" / "rules.json"


@lru_cache(maxsize=1)
def _rules() -> dict:
    return json.loads(RULES_PATH.read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def _compiled() -> tuple[list[re.Pattern], list[re.Pattern]]:
    cues = _rules()["cues"]
    return [re.compile(p) for p in cues["money"]], [re.compile(p) for p in cues["code"]]


def trusted_min_messages() -> int:
    return int(_rules()["trustedMinMessages"])


def request_cues(text: str) -> tuple[bool, bool]:
    s = normalize_text(text)
    money, code = _compiled()
    return any(r.search(s) for r in money), any(r.search(s) for r in code)


def context_flags(text: str, relation: str | None, prior_messages: int, key_changed: bool) -> list[str]:
    """`relation`: "friend", "unknown" hoặc None (chưa biết: bỏ qua các luật dựa trên quan hệ)."""
    money, code = request_cues(text)
    if not (money or code):
        return []
    flags: list[str] = []
    if relation == "unknown":
        flags.append("unknown_sender_request")
    if relation == "friend" and prior_messages < trusted_min_messages():
        flags.append("new_contact_request")
    if key_changed:
        flags.append("key_changed_request")
    return flags
