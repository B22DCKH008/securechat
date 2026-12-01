"""Nấc 2 (THÍ NGHIỆM): chuẩn bị multilingual-e5-small để chạy trong trình duyệt. Không dùng nhãn, không đọc tập test.

Các bước:
  1. Cắt từ vựng: giữ token đặc biệt và token chỉ gồm chữ Latin (kể cả chữ có dấu tiếng Việt), chữ số, dấu câu, ký hiệu ASCII,
     biểu tượng cảm xúc; bỏ token có chữ viết khác (Hán, kana, hangul, Kirin, Ả Rập, Devanagari, Thái...). Không phụ thuộc tập
     huấn luyện nên không bỏ sót token chỉ gặp khi chạy thật. Token tiếng Anh được giữ vì tin chat có lẫn tiếng Anh.
  2. Viết lại `tokenizer.json` (Unigram) với id mới, cắt hàng tương ứng của ma trận embedding trong ONNX.
  3. Nén int8 động (onnxruntime.quantization.quantize_dynamic).
  4. Kiểm tra: (a) độ phủ: tỉ lệ token của các câu mẫu (văn bản train, KHÔNG có nhãn, không có validation/test) vẫn tách giống
     hệt sau khi cắt; (b) cosine giữa embedding bản gốc (fp32, đủ từ vựng) và bản đã cắt + nén trên các câu mẫu; (c) dung lượng,
     độ trễ CPU trong Python (chỉ tham khảo; độ trễ chính thức đo bằng /bench trong trình duyệt).

Đầu vào: models/e5_work/orig/onnx/{model.onnx,tokenizer.json} (tải từ intfloat/multilingual-e5-small, giấy phép MIT).
Đầu ra: models/e5_work/out/{model_int8.onnx, tokenizer.json, vocab_map.json, report.json} (thư mục bị .gitignore).

Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/e5_prepare.py
"""
from __future__ import annotations

import argparse
import json
import time
import unicodedata
from pathlib import Path

import numpy as np
import onnx
import pandas as pd
from onnx import numpy_helper
from tokenizers import Tokenizer

ROOT = Path(__file__).resolve().parents[1]
ORIG = ROOT / "models" / "e5_work" / "orig" / "onnx"
OUT = ROOT / "models" / "e5_work" / "out"
SPECIAL = ["<s>", "<pad>", "</s>", "<unk>", "<mask>"]
PREFIX = "query: "  # quy ước của e5 cho bài toán phân loại / so khớp đối xứng
MAX_LEN = 128


def keep_piece(piece: str) -> bool:
    """Giữ token nếu mọi ký tự (bỏ dấu ▁ của SentencePiece) là chữ Latin, số, dấu câu, ký hiệu hoặc emoji."""
    s = piece.replace("▁", "")
    if not s:
        return True
    for ch in s:
        if ch.isascii():
            continue
        cat = unicodedata.category(ch)
        if cat.startswith("L"):
            name = unicodedata.name(ch, "")
            if "LATIN" not in name:
                return False
        elif cat.startswith("M"):  # dấu kết hợp: chỉ giữ dấu dùng trong tiếng Việt (khối Combining Diacritical Marks)
            if not (0x0300 <= ord(ch) <= 0x036F):
                return False
        elif cat.startswith(("N", "P", "S", "Z")):
            if cat.startswith("N") and not unicodedata.name(ch, "").startswith(("DIGIT", "SUPERSCRIPT", "SUBSCRIPT", "VULGAR", "ROMAN", "CIRCLED", "FULLWIDTH DIGIT")):
                return False
            continue
        else:
            return False
    return True


VI_LETTERS = set("àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ")
VI_LETTERS |= {c.upper() for c in VI_LETTERS}
ONSETS = ["", "b", "c", "ch", "d", "g", "gh", "gi", "h", "k", "kh", "l", "m", "n", "ng", "ngh", "nh", "p", "ph", "qu", "r", "s",
          "t", "th", "tr", "v", "x"]
RHYMES = ("a ai ao au ay an ang anh am ap at ac ach e eo en eng em ep et ec i ia iu in inh im ip it ich iem ien iep iet ieu "
          "o oa oai oan oang oanh oac oach oat oay oe oen oet oeo oi on ong om op ot oc ooc oong u ua ui un ung um up ut uc uan "
          "uat uay uon uong uot uoc uoi uom uu uy uya uyen uyet uynh uych uyu ue uen uet uenh y yen yet yeu yem uan uang uap uac "
          "uau uon oam oap oi uom ung uoc ach ech enh ep eu ieng").split()


def vietnamese_syllables_ascii() -> list[str]:
    """Âm tiết tiếng Việt viết KHÔNG DẤU (phụ âm đầu x vần, có thể dư vài tổ hợp không có thật: vô hại)."""
    syl = {o + r for o in ONSETS for r in RHYMES}
    return sorted(syl)


def piece_kind(piece: str) -> str:
    t = piece.replace("▁", "")
    if piece in SPECIAL:
        return "special"
    if all(c.isascii() for c in t):
        return "ascii"
    if any((not c.isascii()) and unicodedata.category(c).startswith("L") and c not in VI_LETTERS for c in t):
        return "other_latin_or_script"
    if not keep_piece(piece):
        return "other_latin_or_script"
    return "viet" if any(c in VI_LETTERS for c in t) else "symbol"


def select_vocab(tok_json: dict, corpus: list[str], ascii_top: int) -> tuple[list[int], dict]:
    """Chế độ 'vi': giữ token tiếng Việt có dấu, ký hiệu/emoji, token đặc biệt; phần ASCII chỉ giữ hợp của (1) token dùng khi
    tách các âm tiết tiếng Việt không dấu (chữ thường, HOA, Hoa đầu), (2) token dùng khi tách `corpus`, (3) `ascii_top` token
    ASCII có điểm cao nhất, (4) mọi token một ký tự."""
    vocab = tok_json["model"]["vocab"]
    kinds = [piece_kind(p) for p, _ in vocab]
    tok = Tokenizer.from_str(json.dumps(tok_json))
    used: set[int] = set()
    syl = vietnamese_syllables_ascii()
    probes = syl + [x.upper() for x in syl] + [x.capitalize() for x in syl]
    for batch in range(0, len(probes), 2000):
        for e in tok.encode_batch(probes[batch:batch + 2000]):
            used.update(e.ids)
    for batch in range(0, len(corpus), 500):
        for e in tok.encode_batch([PREFIX + t for t in corpus[batch:batch + 500]]):
            used.update(e.ids)
    ascii_ids = [i for i, k in enumerate(kinds) if k == "ascii"]
    top = set(sorted(ascii_ids, key=lambda i: -vocab[i][1])[:ascii_top])
    single = {i for i in ascii_ids if len(vocab[i][0].replace("▁", "")) <= 1}
    keep = sorted(i for i, k in enumerate(kinds)
                  if k in ("special", "viet", "symbol") or (k == "ascii" and (i in used or i in top or i in single)))
    stats = {"kinds": {k: kinds.count(k) for k in set(kinds)}, "ascii_kept": sum(1 for i in keep if kinds[i] == "ascii"),
             "ascii_from_probes_or_corpus": len({i for i in used if kinds[i] == "ascii"}), "ascii_top": ascii_top}
    return keep, stats


def prune_tokenizer(tok_json: dict, keep_ids: list[int] | None = None) -> tuple[dict, list[int]]:
    model = tok_json["model"]
    assert model["type"] == "Unigram", model["type"]
    vocab = model["vocab"]  # [[piece, score], ...] theo id
    if keep_ids is None:
        keep_ids = [i for i, (piece, _) in enumerate(vocab) if piece in SPECIAL or keep_piece(piece)]
    # token đặc biệt phải giữ nguyên id (0..3) để bộ hậu xử lý <s> ... </s> vẫn đúng
    for i, sp in enumerate(SPECIAL[:4]):
        assert vocab[i][0] == sp and keep_ids[i] == i, (i, vocab[i][0])
    new_vocab = [vocab[i] for i in keep_ids]
    old2new = {old: new for new, old in enumerate(keep_ids)}
    model = dict(model)
    model["vocab"] = new_vocab
    model["unk_id"] = old2new[model["unk_id"]]
    tj = dict(tok_json)
    tj["model"] = model
    # id của token thêm (added_tokens) và trong post_processor
    tj["added_tokens"] = [dict(t, id=old2new[t["id"]]) for t in tok_json.get("added_tokens", []) if t["id"] in old2new]
    pp = json.loads(json.dumps(tok_json.get("post_processor")))
    if pp and "special_tokens" in pp:
        for v in pp["special_tokens"].values():
            v["ids"] = [old2new[i] for i in v["ids"]]
    tj["post_processor"] = pp
    return tj, keep_ids


def prune_onnx(model_path: Path, keep_ids: list[int], out_path: Path) -> dict:
    m = onnx.load(str(model_path))
    emb = None
    for init in m.graph.initializer:
        arr_shape = list(init.dims)
        if len(arr_shape) == 2 and arr_shape[0] > 200_000:
            emb = init
            break
    assert emb is not None, "không tìm thấy ma trận embedding từ vựng"
    W = numpy_helper.to_array(emb)
    W2 = W[np.array(keep_ids)]
    new = numpy_helper.from_array(W2, emb.name)
    emb.CopyFrom(new)
    onnx.save(m, str(out_path))
    return {"embedding": emb.name, "rows_before": int(W.shape[0]), "rows_after": int(W2.shape[0]), "dim": int(W.shape[1])}


class Encoder:
    """Chạy ONNX e5: mean pooling theo attention mask rồi chuẩn hóa L2 (đúng cách dùng của e5)."""

    def __init__(self, onnx_path: Path, tok_path: Path, threads: int = 2):
        import onnxruntime as ort
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.sess = ort.InferenceSession(str(onnx_path), so, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.sess.get_inputs()}
        self.tok = Tokenizer.from_file(str(tok_path))
        self.tok.enable_truncation(MAX_LEN)

    def encode(self, texts: list[str], batch: int = 32) -> np.ndarray:
        out = []
        for s in range(0, len(texts), batch):
            # NFKC trước khi tách token: văn bản ở dạng dấu tách rời (NFD) làm bộ chuẩn hóa Precompiled của Python và
            # JavaScript cho kết quả khác nhau; chuẩn hóa trước ở cả hai phía thì trùng.
            enc = self.tok.encode_batch([PREFIX + unicodedata.normalize("NFKC", t) for t in texts[s:s + batch]])
            L = max(len(e.ids) for e in enc)
            ids = np.full((len(enc), L), 1, dtype=np.int64)  # <pad> = 1
            mask = np.zeros((len(enc), L), dtype=np.int64)
            for i, e in enumerate(enc):
                ids[i, :len(e.ids)] = e.ids
                mask[i, :len(e.ids)] = 1
            feed = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.inputs:
                feed["token_type_ids"] = np.zeros_like(ids)
            h = self.sess.run(None, feed)[0]  # (b, L, d)
            mf = mask[..., None].astype(np.float32)
            v = (h * mf).sum(1) / np.maximum(mf.sum(1), 1e-9)
            out.append(v / np.linalg.norm(v, axis=1, keepdims=True))
        return np.vstack(out)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sample", type=int, default=600, help="số câu mẫu (văn bản train, không nhãn) để kiểm tra")
    ap.add_argument("--vocab-mode", choices=["latin", "vi"], default="vi")
    ap.add_argument("--ascii-top", type=int, default=20000)
    ap.add_argument("--weight-type", choices=["qint8", "quint8"], default="qint8")
    ap.add_argument("--reduce-range", action="store_true", help="trọng số 7 bit: tránh tràn số của phép nhân int8 trên CPU x86")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    rep: dict = {"vocab_mode": args.vocab_mode}

    # Văn bản train (không nhãn, không validation, không test), chia đôi cố định: nửa A dùng để chọn từ vựng, nửa B để đo độ phủ.
    tr = pd.read_csv(ROOT / "data" / "splits" / "messages" / "train.csv", dtype=str, keep_default_na=False, encoding="utf-8-sig")
    shuffled = tr["text"].sample(frac=1.0, random_state=0).tolist()
    half_a, half_b = shuffled[: len(shuffled) // 2], shuffled[len(shuffled) // 2:]

    tj = json.loads((ORIG / "tokenizer.json").read_text(encoding="utf-8"))
    keep_sel = None
    if args.vocab_mode == "vi":
        keep_sel, rep["vocab_select"] = select_vocab(tj, half_a, args.ascii_top)
        print("chọn từ vựng:", rep["vocab_select"], flush=True)
    tj2, keep_ids = prune_tokenizer(tj, keep_sel)
    (OUT / "tokenizer.json").write_text(json.dumps(tj2, ensure_ascii=False), encoding="utf-8")
    (OUT / "vocab_map.json").write_text(json.dumps(keep_ids), encoding="utf-8")
    rep["vocab"] = {"before": len(tj["model"]["vocab"]), "after": len(keep_ids)}
    print("từ vựng:", rep["vocab"], flush=True)

    t0 = time.time()
    rep["onnx_prune"] = prune_onnx(ORIG / "model.onnx", keep_ids, OUT / "model_pruned_fp32.onnx")
    print("cắt ONNX xong", rep["onnx_prune"], f"{time.time() - t0:.0f}s", flush=True)

    from onnxruntime.quantization import QuantType, quantize_dynamic
    t0 = time.time()
    wt = QuantType.QInt8 if args.weight_type == "qint8" else QuantType.QUInt8
    quantize_dynamic(str(OUT / "model_pruned_fp32.onnx"), str(OUT / "model_int8.onnx"), weight_type=wt, reduce_range=args.reduce_range)
    rep["quantization"] = {"weight_type": args.weight_type, "reduce_range": bool(args.reduce_range)}
    sizes = {p.name: round(p.stat().st_size / 1e6, 2) for p in (ORIG / "model.onnx", OUT / "model_pruned_fp32.onnx", OUT / "model_int8.onnx", OUT / "tokenizer.json")}
    rep["sizes_mb"] = sizes
    print("nén int8 xong", sizes, f"{time.time() - t0:.0f}s", flush=True)

    # câu mẫu để đo: nửa B của văn bản train (không dùng khi chọn từ vựng)
    texts = half_b[: args.sample]

    tok_a, tok_b = Tokenizer.from_file(str(ORIG / "tokenizer.json")), Tokenizer.from_file(str(OUT / "tokenizer.json"))
    same, total_tok, unk_b = 0, 0, 0
    inv = {old: new for new, old in enumerate(keep_ids)}
    for t in texts:
        a = tok_a.encode(PREFIX + t).ids
        b = tok_b.encode(PREFIX + t).ids
        total_tok += len(a)
        unk_b += sum(1 for x in b if x == tj2["model"]["unk_id"])
        if [inv.get(x, -1) for x in a] == b:
            same += 1
    rep["coverage"] = {"sentences": len(texts), "identical_tokenization": same / len(texts), "unk_tokens_after": unk_b, "tokens": total_tok}
    print("độ phủ:", rep["coverage"], flush=True)

    full = Encoder(ORIG / "model.onnx", ORIG / "tokenizer.json")
    small = Encoder(OUT / "model_int8.onnx", OUT / "tokenizer.json")
    t0 = time.time(); Ea = full.encode(texts); ta = time.time() - t0
    t0 = time.time(); Eb = small.encode(texts); tb = time.time() - t0
    cos = (Ea * Eb).sum(1)
    rep["fidelity"] = {"cos_mean": float(cos.mean()), "cos_p01": float(np.percentile(cos, 1)), "cos_min": float(cos.min())}
    # độ trễ từng câu (batch 1), tham khảo
    lat = []
    for t in texts[:100]:
        s = time.perf_counter(); small.encode([t], batch=1); lat.append((time.perf_counter() - s) * 1000)
    rep["python_cpu_latency_ms_batch1"] = {"p50": float(np.percentile(lat, 50)), "p95": float(np.percentile(lat, 95)), "threads": 2}
    rep["python_cpu_batch_seconds"] = {"fp32_full": ta, "int8_pruned": tb, "sentences": len(texts)}
    print("độ trung thực:", rep["fidelity"], "| độ trễ (Python, 2 luồng):", rep["python_cpu_latency_ms_batch1"], flush=True)
    (OUT / "report.json").write_text(json.dumps(rep, ensure_ascii=False, indent=2), encoding="utf-8")
    print("->", OUT / "report.json")


if __name__ == "__main__":
    main()
