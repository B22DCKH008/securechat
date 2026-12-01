/**
 * Đặc trưng URL v2 (vòng 3): thêm đặc trưng riêng cho Việt Nam lên trên bộ đặc trưng v1 (`./url.ts`).
 * SPEC: ml/src/securechat_ml/features/url_v2.py và ml/src/securechat_ml/export/url_ngram.py. Mọi hằng số đến từ model JSON
 * (`spec`), không viết cứng ở đây, để TS luôn dùng đúng danh sách lúc huấn luyện.
 *
 * Điểm cần giữ giống Python: độ dài và đếm theo code point; `in` là so khớp chuỗi con; `levenshtein` cắt ở 5.
 */
import { cpLen } from './pyCompat';
import { FEATURE_NAMES, extractFeatures, parseUrl, registeredDomain, type UrlSpec } from './url';

export interface UrlNgramSpec {
  suspiciousTlds: string[];
  shorteners: string[];
  keywords: string[];
  brands: string[];
  multiSuffix: string[];
  officialDomains: Record<string, string[]>;
  typoBrands: string[];
  shortBrands: string[];
  aliasBrands: string[];
  vnKeywords: string[];
  abusedTlds: string[];
}

/** Khoảng cách sửa chuỗi (chèn, xóa, thay), cắt ở `cap`. Giống `levenshtein` của Python (đếm theo code point). */
export function levenshtein(sa: string, sb: string, cap = 5): number {
  if (sa === sb) return 0;
  const a = Array.from(sa);
  const b = Array.from(sb);
  if (Math.abs(a.length - b.length) >= cap) return cap;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur.push(
        Math.min(
          (prev[j] as number) + 1,
          (cur[j - 1] as number) + 1,
          (prev[j - 1] as number) + (a[i - 1] !== b[j - 1] ? 1 : 0),
        ),
      );
    }
    prev = cur;
  }
  return Math.min(prev[prev.length - 1] as number, cap);
}

function longestDigitRun(s: string): number {
  let best = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch >= '0' && ch <= '9') {
      cur++;
      best = Math.max(best, cur);
    } else cur = 0;
  }
  return best;
}

function countDigits(s: string): number {
  let n = 0;
  for (const ch of s) if (ch >= '0' && ch <= '9') n++;
  return n;
}

function countChar(s: string, c: string): number {
  let n = 0;
  for (const ch of s) if (ch === c) n++;
  return n;
}

/** Spec v1 (cho `extractFeatures`) dựng từ spec của model. */
export function v1SpecOf(spec: UrlNgramSpec): UrlSpec {
  return {
    specVersion: 1,
    featureNames: FEATURE_NAMES,
    suspiciousTlds: spec.suspiciousTlds,
    shorteners: spec.shorteners,
    keywords: spec.keywords,
    brands: spec.brands,
    multiSuffix: spec.multiSuffix,
  };
}

/** 14 đặc trưng mới, theo thứ tự của `NEW_FEATURE_NAMES` bên Python. */
export function newFeatures(url: string, spec: UrlNgramSpec): number[] {
  const p = parseUrl(url);
  const { host, path, query } = p;
  const reg = registeredDomain(host, v1SpecOf(spec));
  const label = reg ? (reg.split('.')[0] as string) : '';
  const tld = host.includes('.') ? (host.split('.').pop() as string) : '';

  const official = Object.values(spec.officialDomains).some((doms) => doms.includes(reg));
  const parts = label.split('-').filter((x) => x);
  const brandHit = parts.some(
    (part) =>
      spec.typoBrands.some((b) => part.includes(b)) ||
      spec.shortBrands.includes(part) ||
      spec.aliasBrands.some((a) => part.startsWith(a)),
  );
  const brandUnofficial = brandHit && !official ? 1 : 0;

  let dist = 5;
  if (parts.length > 0 && !official) {
    for (const x of [...parts, label])
      for (const b of spec.typoBrands) dist = Math.min(dist, levenshtein(x, b));
  }
  const typoFlag = dist >= 1 && dist <= 2 && !official ? 1 : 0;

  const kwInLabel = [...spec.vnKeywords, ...spec.keywords].some((k) => label.includes(k));
  const brandKw = brandHit && kwInLabel && !official ? 1 : 0;

  const tail = path + '?' + query;
  const nKwHost = spec.vnKeywords.filter((k) => host.includes(k)).length;
  const nKwPath = spec.vnKeywords.filter((k) => tail.includes(k)).length;

  const digitsLabel = countDigits(label);
  const labelLen = cpLen(label);
  const govEdu =
    (host.includes('gov') || host.includes('edu')) &&
    !(reg.endsWith('gov.vn') || reg.endsWith('edu.vn'))
      ? 1
      : 0;

  return [
    brandUnofficial,
    dist,
    typoFlag,
    brandKw,
    nKwHost,
    nKwPath,
    spec.abusedTlds.includes(tld) ? 1 : 0,
    tld === 'vn' ? 1 : 0,
    labelLen,
    countChar(label, '-'),
    digitsLabel,
    labelLen ? digitsLabel / labelLen : 0,
    longestDigitRun(host),
    govEdu,
  ];
}

/** 40 đặc trưng số của model: v1 (bỏ `has_www`) rồi 14 đặc trưng mới. Khớp `numeric_features` bên Python. */
export function numericFeatures(url: string, spec: UrlNgramSpec): number[] {
  const all = extractFeatures(url, v1SpecOf(spec));
  const v1 = all.filter((_, i) => FEATURE_NAMES[i] !== 'has_www');
  return [...v1, ...newFeatures(url, spec)];
}
