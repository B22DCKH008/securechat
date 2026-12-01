/**
 * Nấc 2 (THÍ NGHIỆM): lõi e5 dùng chung cho Node (tính embedding để huấn luyện/đánh giá) và trình duyệt (đo, đối chiếu).
 * Hai phía dùng CÙNG bộ tách token (@huggingface/tokenizers) và CÙNG onnxruntime-web/wasm 1 luồng, nên embedding dùng để đánh
 * giá chính là embedding lúc chạy thật (nén int8 động cho kết quả khác nhau giữa onnxruntime C++ của Python và WebAssembly).
 *
 * Mỗi câu: chuẩn hóa NFKC -> thêm tiền tố "query: " -> tách token -> cắt còn tối đa `maxlen` token (giữ </s>) -> ONNX ->
 * trung bình theo token -> chuẩn hóa L2.
 */
export const EOS = 2;
export const PREFIX = 'query: ';

/** Mã nguồn module cho trình duyệt (phục vụ ở /core.mjs). */
export function coreSource(maxlen) {
  return `
import * as ort from '/ort/ort.wasm.min.mjs';
import { Tokenizer } from '/tok/tokenizers.min.mjs';
let tok, session;
const big = (a) => BigInt64Array.from(a, (x) => BigInt(x));
export async function init(tj, tc, bytes) {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = '/ort/';
  tok = new Tokenizer(tj, tc);
  session = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'] });
}
${embedSource(maxlen)}
export async function measure(texts) {
  const t1 = performance.now();
  await embed(texts[0]);
  const firstCallMs = performance.now() - t1;
  for (let i = 0; i < 3; i++) await embed(texts[i]);
  const lat = [], lens = [];
  for (const t of texts) { const s = performance.now(); lens.push((await embed(t)).L); lat.push(performance.now() - s); }
  return { firstCallMs, lat, lens };
}
export async function embedAll(texts) {
  const out = [];
  for (const t of texts) out.push(Array.from((await embed(t)).v));
  return out;
}`;
}

/** Thân hàm embed dùng chung (chuỗi), cần các biến `tok`, `session`, `ort`, `big` ở phạm vi ngoài. */
function embedSource(maxlen) {
  return `
export async function embed(text) {
  let ids = tok.encode('${PREFIX}' + text.normalize('NFKC')).ids;
  if (ids.length > ${maxlen}) ids = [...ids.slice(0, ${maxlen - 1}), ${EOS}];
  const L = ids.length;
  const feeds = { input_ids: new ort.Tensor('int64', big(ids), [1, L]), attention_mask: new ort.Tensor('int64', big(ids.map(() => 1)), [1, L]) };
  if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', big(ids.map(() => 0)), [1, L]);
  const h = (await session.run(feeds))[session.outputNames[0]].data;
  const d = h.length / L, v = new Float32Array(d);
  for (let t = 0; t < L; t++) for (let j = 0; j < d; j++) v[j] += h[t * d + j];
  let n = 0;
  for (let j = 0; j < d; j++) { v[j] /= L; n += v[j] * v[j]; }
  n = Math.sqrt(n);
  for (let j = 0; j < d; j++) v[j] /= n;
  return { v, L };
}`;
}

/** Bản cho Node: cùng thư viện, cùng thuật toán (mã embed sinh từ cùng một chuỗi nguồn). */
export async function createNodeE5({ dir, model, maxlen }) {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const ort = await import('onnxruntime-web/wasm');
  const { Tokenizer } = await import('@huggingface/tokenizers');
  ort.env.wasm.numThreads = 1;
  const tok = new Tokenizer(
    JSON.parse(readFileSync(join(dir, 'tokenizer.json'), 'utf8')),
    JSON.parse(readFileSync(join(dir, 'tokenizer_config.json'), 'utf8')),
  );
  const session = await ort.InferenceSession.create(readFileSync(join(dir, model)), { executionProviders: ['wasm'] });
  const big = (a) => BigInt64Array.from(a, (x) => BigInt(x));
  // Dựng hàm embed từ đúng chuỗi nguồn mà trình duyệt dùng.
  const body = embedSource(maxlen).replace('export async function embed', 'return async function embed');
  const factory = new Function('tok', 'session', 'ort', 'big', body);
  return { embed: factory(tok, session, ort, big) };
}
