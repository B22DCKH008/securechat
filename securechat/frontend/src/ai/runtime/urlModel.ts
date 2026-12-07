/**
 * Model URL: LR chạy bằng TypeScript (JSON), LR + đặc trưng Việt Nam + n-gram ký tự (JSON), GBDT/RF bằng onnxruntime-web (WASM).
 * Tham chiếu Python: ml/src/securechat_ml/export/url_export.py.
 */
import type { UrlLabel } from '../contract';
import { URL_SPEC_VERSION, extractFeatures, type UrlSpec } from '../features/url';
import { numericFeatures, type UrlNgramSpec } from '../features/urlV2';
import { PY_WS_CLASS, cpSlice, pyStrip } from '../features/pyCompat';
import { ModelContractError } from './messageModel';

export interface UrlLrJson {
  schema: string;
  modelVersion: string;
  featureNames: string[];
  threshold: number;
  mean: number[];
  scale: number[];
  coef: number[];
  intercept: number;
}

export interface UrlPrediction {
  /** Xác suất độc hại (0..1). */
  score: number;
  label: UrlLabel;
  /** Độ tin cậy của `label`. */
  confidence: number;
  modelVersion: string;
  /** Dưới ngưỡng cảnh báo mạnh nhưng từ mức nhẹ trở lên: chỉ nhắc kiểm tra kỹ. */
  caution?: boolean;
}

export interface UrlModel {
  readonly kind: 'lr' | 'lr_ngram' | 'onnx';
  readonly modelVersion: string;
  readonly threshold: number;
  readonly thresholdMild?: number;
  predict(url: string): Promise<UrlPrediction>;
  dispose(): void;
}

function toPrediction(
  score: number,
  threshold: number,
  modelVersion: string,
  thresholdMild?: number,
): UrlPrediction {
  const malicious = score >= threshold;
  return {
    score,
    label: malicious ? 'malicious' : 'benign',
    confidence: malicious ? score : 1 - score,
    modelVersion,
    caution: !malicious && thresholdMild !== undefined && score >= thresholdMild,
  };
}

/** Lấy các feature mà model dùng (theo tên) từ vector đầy đủ của spec. */
export function pickFeatures(url: string, spec: UrlSpec, names: string[]): number[] {
  if (spec.specVersion !== URL_SPEC_VERSION) {
    throw new ModelContractError(`url spec ${spec.specVersion} != ${URL_SPEC_VERSION}`);
  }
  const all = extractFeatures(url, spec);
  return names.map((n) => {
    const i = spec.featureNames.indexOf(n);
    if (i < 0) throw new ModelContractError(`model dùng feature không có trong spec: ${n}`);
    return all[i] as number;
  });
}

export class UrlLrModel implements UrlModel {
  readonly kind = 'lr' as const;
  readonly modelVersion: string;
  readonly threshold: number;

  constructor(
    private readonly m: UrlLrJson,
    private readonly spec: UrlSpec,
  ) {
    if (!m.schema?.startsWith('securechat.url-lr/')) {
      throw new ModelContractError(`schema không hỗ trợ: ${m.schema}`);
    }
    this.modelVersion = m.modelVersion;
    this.threshold = m.threshold;
    pickFeatures('example.com', spec, m.featureNames); // fail sớm nếu lệch spec
  }

  async predict(url: string): Promise<UrlPrediction> {
    const x = pickFeatures(url, this.spec, this.m.featureNames);
    let z = this.m.intercept;
    for (let i = 0; i < x.length; i++) {
      z +=
        (this.m.coef[i] as number) *
        (((x[i] as number) - (this.m.mean[i] as number)) / (this.m.scale[i] as number));
    }
    return toPrediction(1 / (1 + Math.exp(-z)), this.threshold, this.modelVersion);
  }

  dispose(): void {}
}

export interface UrlNgramJson {
  schema: string;
  modelVersion: string;
  threshold: number;
  thresholdMild?: number;
  spec: UrlNgramSpec;
  numericFeatureNames: string[];
  scale: number[];
  coefNumeric: number[];
  intercept: number;
  tfidf: {
    ngram: [number, number];
    maxLen: number;
    sublinear: boolean;
    vocab: string[];
    idf: number[];
    coef: number[];
  };
}

const SCHEME_RE = /^[a-z][a-z0-9+.\-]*:\/\//;
/** `re.sub(r"\s\s+", " ", s)` của Python (hai khoảng trắng trở lên; khoảng trắng đơn giữ nguyên, như sklearn). */
const WS_RUNS_RE = new RegExp(`[${PY_WS_CLASS}]{2,}`, 'g');

/** Chuẩn hóa URL cho bộ n-gram: bỏ scheme và `www.` đầu, chữ thường, cắt theo code point, thêm mốc đầu và cuối. */
export function normalizeUrlForNgram(u: string, maxLen: number): string {
  let s = pyStrip(u).toLowerCase().replace(SCHEME_RE, '');
  if (s.startsWith('www.')) s = s.slice(4);
  return '^' + cpSlice(s, 0, maxLen) + '$';
}

/** n-gram ký tự (theo code point) như `CountVectorizer._char_ngrams` của sklearn (analyzer='char'). */
export function charNgrams(text: string, lo: number, hi: number): string[] {
  const chars = Array.from(text.replace(WS_RUNS_RE, ' '));
  const n = chars.length;
  const out: string[] = [];
  for (let k = lo; k < Math.min(hi + 1, n + 1); k++)
    for (let i = 0; i + k <= n; i++) out.push(chars.slice(i, i + k).join(''));
  return out;
}

/** LR trên 40 đặc trưng số (chia độ lệch chuẩn) cộng TF-IDF n-gram ký tự. Tham chiếu: ml/src/securechat_ml/export/url_ngram.py. */
export class UrlNgramModel implements UrlModel {
  readonly kind = 'lr_ngram' as const;
  readonly modelVersion: string;
  readonly threshold: number;
  readonly thresholdMild?: number;
  private readonly index: Map<string, number>;

  constructor(private readonly m: UrlNgramJson) {
    if (!m.schema?.startsWith('securechat.url-lr-ngram/')) {
      throw new ModelContractError(`schema không hỗ trợ: ${m.schema}`);
    }
    const nNum = m.numericFeatureNames.length;
    if (
      m.coefNumeric.length !== nNum ||
      m.scale.length !== nNum ||
      m.tfidf.coef.length !== m.tfidf.vocab.length ||
      m.tfidf.idf.length !== m.tfidf.vocab.length
    ) {
      throw new ModelContractError('kích thước vector của model URL n-gram không khớp');
    }
    this.modelVersion = m.modelVersion;
    this.threshold = m.threshold;
    this.thresholdMild = m.thresholdMild;
    this.index = new Map(m.tfidf.vocab.map((t, j) => [t, j]));
  }

  /** Điểm thô z (trước sigmoid) và vector đặc trưng số; dùng cho test đối chiếu. */
  score(url: string): { features: number[]; z: number } {
    const x = numericFeatures(url, this.m.spec);
    let z = this.m.intercept;
    for (let i = 0; i < x.length; i++) {
      z += (this.m.coefNumeric[i] as number) * ((x[i] as number) / (this.m.scale[i] as number));
    }
    const t = this.m.tfidf;
    const counts = new Map<number, number>();
    for (const g of charNgrams(normalizeUrlForNgram(url, t.maxLen), t.ngram[0], t.ngram[1])) {
      const j = this.index.get(g);
      if (j !== undefined) counts.set(j, (counts.get(j) ?? 0) + 1);
    }
    if (counts.size > 0) {
      const w = new Map<number, number>();
      let sq = 0;
      for (const [j, c] of counts) {
        const v = (t.sublinear ? 1 + Math.log(c) : c) * (t.idf[j] as number);
        w.set(j, v);
        sq += v * v;
      }
      const norm = Math.sqrt(sq);
      if (norm > 0) for (const [j, v] of w) z += (t.coef[j] as number) * (v / norm);
    }
    return { features: x, z };
  }

  async predict(url: string): Promise<UrlPrediction> {
    const { z } = this.score(url);
    const p = z > -700 ? 1 / (1 + Math.exp(-z)) : 0;
    return toPrediction(p, this.threshold, this.modelVersion, this.thresholdMild);
  }

  dispose(): void {}
}

/** Phần tối thiểu của onnxruntime-web mà ta dùng (để dễ giả lập khi test). */
export interface OrtSessionLike {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: ArrayLike<number> }>>;
  release?(): Promise<void>;
}
export interface OrtModuleLike {
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
}

export class UrlOnnxModel implements UrlModel {
  readonly kind = 'onnx' as const;

  constructor(
    private readonly session: OrtSessionLike,
    private readonly ort: OrtModuleLike,
    private readonly spec: UrlSpec,
    private readonly featureNames: string[],
    readonly modelVersion: string,
    readonly threshold: number,
  ) {}

  async predict(url: string): Promise<UrlPrediction> {
    const x = Float32Array.from(pickFeatures(url, this.spec, this.featureNames));
    const input = new this.ort.Tensor('float32', x, [1, x.length]);
    const out = await this.session.run({ features: input });
    const probs = out['probabilities']?.data;
    if (!probs || probs.length < 2) throw new Error('ONNX không trả về "probabilities"');
    return toPrediction(probs[1] as number, this.threshold, this.modelVersion);
  }

  dispose(): void {
    void this.session.release?.();
  }
}
