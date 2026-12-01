/**
 * Nấc 2 (THÍ NGHIỆM): đối chiếu e5-small (đã cắt từ vựng + int8) giữa Python và JavaScript, không nằm trong `npm test`
 * vì model 35 MB không được commit. Kiểm tra điều kiện 4 của ml/model_card.md mục 7.4:
 *   - tách token: @huggingface/tokenizers trùng 100% với Python `tokenizers` trên >= 2.000 chuỗi;
 *   - xác suất (embedding qua onnxruntime-web/wasm, 1 luồng, như ứng dụng + lớp phân loại đối chiếu) lệch không quá 1e-3,
 *     quyết định (nhãn có xác suất cao nhất) trùng 100%.
 *
 *   1. cd ml && python -X utf8 scripts/e5_prepare.py && python -X utf8 scripts/e5_export_fixtures.py
 *   2. cd frontend && npm i --no-save @huggingface/tokenizers@0.2.0
 *   3. node e2e/e5-parity.mjs            (E5_DIR mặc định ../ml/models/e5_work/out)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Tokenizer } from '@huggingface/tokenizers';
import * as ort from 'onnxruntime-web/wasm';

const DIR = process.env.E5_DIR ?? '../ml/models/e5_work/out';
const fx = JSON.parse(readFileSync(join(DIR, 'parity_fixtures.json'), 'utf8'));
const tok = new Tokenizer(
  JSON.parse(readFileSync(join(DIR, 'tokenizer.json'), 'utf8')),
  JSON.parse(readFileSync(join(DIR, 'tokenizer_config.json'), 'utf8')),
);
const EOS = 2;

/** Giống Python enable_truncation(128): giữ <s> + 126 token đầu + </s>. */
function encodeIds(text) {
  // NFKC trước khi tách token, như phía Python (scripts/e5_prepare.py).
  const ids = tok.encode(fx.prefix + text.normalize('NFKC')).ids;
  return ids.length > fx.max_len ? [...ids.slice(0, fx.max_len - 1), EOS] : ids;
}

// ---- 1. tách token
let mismatch = 0;
const examples = [];
for (const c of fx.tokenizer_cases) {
  const js = encodeIds(c.text);
  const same = js.length === c.ids.length && js.every((v, i) => v === c.ids[i]);
  if (!same) {
    mismatch++;
    if (examples.length < 5) examples.push({ text: c.text.slice(0, 60), py: c.ids.slice(0, 12), js: js.slice(0, 12) });
  }
}
const nTok = fx.tokenizer_cases.length;
console.log(`tách token: ${nTok - mismatch}/${nTok} chuỗi trùng (${((100 * (nTok - mismatch)) / nTok).toFixed(2)}%)`);
for (const e of examples) console.log('  lệch:', JSON.stringify(e));

// ---- 2. embedding + xác suất
ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(join(DIR, 'model_int8.onnx')), { executionProviders: ['wasm'] });
const W = fx.classifier.coef;
const b = fx.classifier.intercept;

async function embed(text) {
  const ids = encodeIds(text);
  const L = ids.length;
  const big = (a) => BigInt64Array.from(a, (x) => BigInt(x));
  const feeds = {
    input_ids: new ort.Tensor('int64', big(ids), [1, L]),
    attention_mask: new ort.Tensor('int64', big(ids.map(() => 1)), [1, L]),
  };
  if (session.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', big(ids.map(() => 0)), [1, L]);
  const out = await session.run(feeds);
  const h = out[session.outputNames[0]].data; // (1, L, d)
  const d = h.length / L;
  const v = new Float64Array(d);
  for (let t = 0; t < L; t++) for (let j = 0; j < d; j++) v[j] += h[t * d + j];
  let n = 0;
  for (let j = 0; j < d; j++) n += (v[j] / L) ** 2;
  n = Math.sqrt(n);
  return Array.from(v, (x) => x / L / n);
}

function proba(e) {
  const z = W.map((w, k) => w.reduce((s, wj, j) => s + wj * e[j], b[k]));
  const m = Math.max(...z);
  const ex = z.map((x) => Math.exp(x - m));
  const s = ex.reduce((a, x) => a + x, 0);
  return ex.map((x) => x / s);
}

let maxDp = 0;
let maxDe = 0;
let minCos = 1;
let decisionsSame = 0;
for (const c of fx.embedding_cases) {
  const e = await embed(c.text);
  const p = proba(e);
  let cos = 0;
  for (let j = 0; j < e.length; j++) {
    cos += e[j] * c.embedding[j];
    maxDe = Math.max(maxDe, Math.abs(e[j] - c.embedding[j]));
  }
  minCos = Math.min(minCos, cos);
  for (let k = 0; k < p.length; k++) maxDp = Math.max(maxDp, Math.abs(p[k] - c.proba[k]));
  const argmax = (a) => a.indexOf(Math.max(...a));
  if (argmax(p) === argmax(c.proba)) decisionsSame++;
}
const nE = fx.embedding_cases.length;
console.log(
  `embedding: lệch tối đa ${maxDe.toExponential(2)}, cosine nhỏ nhất ${minCos.toFixed(6)}; xác suất lệch tối đa ${maxDp.toExponential(2)}; quyết định trùng ${decisionsSame}/${nE}`,
);
const ok = mismatch === 0 && nTok >= 2000 && maxDp <= 1e-3 && decisionsSame === nE;
console.log(ok ? 'E5_PARITY_PASS' : 'E5_PARITY_FAIL');
process.exit(ok ? 0 : 1);
