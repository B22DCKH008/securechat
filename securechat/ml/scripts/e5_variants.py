"""Nấc 2 (THÍ NGHIỆM): tạo biến thể e5-small để ĐO TỐC ĐỘ (không xét chất lượng ở đây).

  - gộp đồ thị (onnxruntime.transformers.optimizer: Attention, LayerNormalization, Gelu...): cùng phép toán, thường nhanh hơn;
  - giữ N tầng đầu (cắt đồ thị ở đầu ra của tầng thứ N): cấu hình phụ của model_card.md mục 7.4 (chỉ dùng nếu vẫn đạt chất lượng).
Mỗi biến thể được nén int8 (QUInt8, như bản đang kiểm tra). Đầu vào: models/e5_work/out/model_pruned_fp32.onnx (đã cắt từ vựng).
Đầu ra: models/e5_work/out/model_int8_L{N}{_fused}.onnx

Chạy từ ml/ với .venv đang bật:  python -X utf8 scripts/e5_variants.py
"""
from __future__ import annotations

from pathlib import Path

import onnx
from onnx.utils import extract_model
from onnxruntime.quantization import QuantType, quantize_dynamic

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "models" / "e5_work" / "out"
SRC = OUT / "model_pruned_fp32.onnx"
INPUTS = ["input_ids", "attention_mask", "token_type_ids"]


def keep_layers(n: int, dst: Path) -> None:
    out = f"/encoder/layer.{n - 1}/output/LayerNorm/Add_1_output_0"
    m = onnx.load(str(SRC))
    names = {o for node in m.graph.node for o in node.output}
    assert out in names, out
    inputs = [i.name for i in m.graph.input if i.name in INPUTS]
    extract_model(str(SRC), str(dst), inputs, [out], check_model=False)


def fuse(src: Path, dst: Path) -> None:
    from onnxruntime.transformers.optimizer import optimize_model
    opt = optimize_model(str(src), model_type="bert", num_heads=12, hidden_size=384, opt_level=0, use_gpu=False)
    print("  gộp:", {k: v for k, v in opt.get_fused_operator_statistics().items() if v})
    opt.save_model_to_file(str(dst))


def main() -> None:
    for n in (12, 6):
        base = OUT / f"_L{n}_fp32.onnx"
        if n == 12:
            base.write_bytes(SRC.read_bytes())
        else:
            keep_layers(n, base)
        fused = OUT / f"_L{n}_fused_fp32.onnx"
        print(f"L{n}:")
        fuse(base, fused)
        for name, src in ((f"model_int8_L{n}.onnx", base), (f"model_int8_L{n}_fused.onnx", fused)):
            quantize_dynamic(str(src), str(OUT / name), weight_type=QuantType.QUInt8,
                             extra_options={"DefaultTensorType": onnx.TensorProto.FLOAT})
            print(f"  {name}: {(OUT / name).stat().st_size / 1e6:.1f} MB")
        base.unlink()
        fused.unlink()


if __name__ == "__main__":
    main()
