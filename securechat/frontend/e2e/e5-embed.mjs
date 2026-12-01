/**
 * Nấc 2 (THÍ NGHIỆM): tính embedding e5 bằng onnxruntime-web trong Node (giống hệt trình duyệt) cho phía Python gọi.
 *   node e2e/e5-embed.mjs --dir <thư mục model> --model <tệp .onnx> --maxlen 64 --in texts.json --out emb.f32
 * texts.json: mảng chuỗi. emb.f32: float32 liên tiếp, n x d (little-endian). In ra "n d" khi xong.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createNodeE5 } from './e5-core.mjs';

const arg = (k, d) => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : d;
};
const dir = arg('dir');
const model = arg('model');
const maxlen = Number(arg('maxlen', '64'));
const texts = JSON.parse(readFileSync(arg('in'), 'utf8'));
const e5 = await createNodeE5({ dir, model, maxlen });
let d = 0;
const parts = [];
for (const t of texts) {
  const { v } = await e5.embed(t);
  d = v.length;
  parts.push(Buffer.from(v.buffer, v.byteOffset, v.byteLength));
}
writeFileSync(arg('out'), Buffer.concat(parts));
console.log(`${texts.length} ${d}`);
