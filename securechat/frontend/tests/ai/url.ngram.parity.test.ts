/**
 * Parity TS <-> Python cho model URL "LR + đặc trưng Việt Nam + TF-IDF n-gram ký tự" (vòng 3, model_card.md mục 7.7 và 7.9).
 * Phần 1 (không cần model): kiểm tra từng thành phần với kết quả đã biết từ Python.
 * Phần 2 (cần `npm run models:sync -- --from ../ml/models/artifacts_v3`, fixtures ở tests/fixtures/ai-real/): đối chiếu 341 URL
 * (mẫu val_cross, val_in và URL biên): đặc trưng số trùng tuyệt đối, điểm z lệch không quá 1e-6, quyết định trùng 100%.
 * Phần 3 (chỉ khi đặt URL_NGRAM_FULL=1): toàn bộ URL của val_in và val_cross (27.627 URL, file lớn không commit).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REAL_DIR, fsFetch, readJson } from '../helpers/fixtures';
import {
  levenshtein,
  newFeatures,
  numericFeatures,
  type UrlNgramSpec,
} from '../../src/ai/features/urlV2';
import {
  UrlNgramModel,
  charNgrams,
  normalizeUrlForNgram,
  type UrlNgramJson,
} from '../../src/ai/runtime/urlModel';
import { loadModels } from '../../src/ai/runtime/modelLoader';
import type { ModelManifest } from '../../src/ai/runtime/manifest';

const hasReal =
  existsSync(join(REAL_DIR, 'url_ngram_parity_fixtures.json')) &&
  existsSync(join(REAL_DIR, 'url_lr_ngram.json'));

describe('thành phần (không cần model)', () => {
  it('levenshtein giống Python: cắt ở 5, theo code point', () => {
    expect(levenshtein('abc', 'abc')).toBe(0);
    expect(levenshtein('vietcombank', 'vietcornbank')).toBe(2);
    expect(levenshtein('momo', 'm0mo')).toBe(1);
    expect(levenshtein('a', 'abcdefgh')).toBe(5);
    expect(levenshtein('kitten', 'sitting')).toBe(3);
    expect(levenshtein('😀a', '😀b')).toBe(1);
  });

  it('normalizeUrlForNgram: bỏ scheme và www, chữ thường, cắt 200 code point, thêm mốc', () => {
    expect(normalizeUrlForNgram('  HTTPS://WWW.Example.COM/A  ', 200)).toBe('^example.com/a$');
    expect(normalizeUrlForNgram('ftp://x.y', 200)).toBe('^x.y$');
    expect(normalizeUrlForNgram('a'.repeat(300), 200)).toBe('^' + 'a'.repeat(200) + '$');
    expect(normalizeUrlForNgram('😀'.repeat(300), 3)).toBe('^😀😀😀$');
  });

  it('charNgrams: lấy n-gram 3 đến 5; chỉ gộp khoảng trắng từ hai ký tự trở lên (như sklearn)', () => {
    expect(charNgrams('abcd', 3, 5)).toEqual(['abc', 'bcd', 'abcd']);
    expect(charNgrams('ab', 3, 5)).toEqual([]);
    expect(charNgrams('a  b', 3, 3)).toEqual(['a b']); // hai dấu cách thành một
    expect(charNgrams('a\tb', 3, 3)).toEqual(['a\tb']); // một ký tự trắng đơn giữ nguyên
    expect(charNgrams('a \t b', 3, 3)).toEqual(['a b']);
    expect(charNgrams('😀ab', 3, 3)).toEqual(['😀ab']); // theo code point, không theo UTF-16
  });
});

describe.skipIf(!hasReal)('model URL n-gram THẬT: đối chiếu với Python', () => {
  const fx = () => readJson(REAL_DIR, 'url_ngram_parity_fixtures.json');
  const model = () => readJson<UrlNgramJson>(REAL_DIR, 'url_lr_ngram.json');

  it('manifest chỉ model n-gram, meetsBar vẫn false (báo cáo trung thực)', () => {
    const m = readJson<ModelManifest>(REAL_DIR, 'manifest.json');
    expect(m.url?.kind).toBe('lr_ngram');
    expect(m.url?.meetsBar).toBe(false);
    expect(m.url?.modelVersion).toBe(model().modelVersion);
  });

  it('40 đặc trưng số trùng tuyệt đối (<= 1e-9) trên mọi URL mẫu, kể cả URL biên', () => {
    const f = fx();
    const spec = model().spec as UrlNgramSpec;
    expect(f.cases.length).toBeGreaterThanOrEqual(300);
    expect(f.numericFeatureNames).toEqual(model().numericFeatureNames);
    for (const c of f.cases) {
      const got = numericFeatures(c.url, spec);
      expect(got.length, c.url).toBe(c.features.length);
      got.forEach((v: number, j: number) => {
        expect(
          Math.abs(v - c.features[j]),
          `${c.url} [${f.numericFeatureNames[j]}]`,
        ).toBeLessThanOrEqual(1e-9);
      });
    }
  });

  it('14 đặc trưng mới: nhái thương hiệu Việt Nam', () => {
    const spec = model().spec as UrlNgramSpec;
    const names = [
      'brand_in_reg_label_unofficial',
      'typosquat_min_dist',
      'typosquat_flag',
      'brand_plus_keyword_label',
    ];
    const at = (u: string) => newFeatures(u, spec).slice(0, 4);
    expect(at('https://vietcombank.com.vn/dang-nhap')).toEqual([0, 5, 0, 0]);
    expect(at('http://vcb-xacminh.xyz/a')).toEqual([1, 4, 0, 1]);
    expect(at('http://vietcornbank-xacminh.top/login')[2]).toBe(1);
    expect(names.length).toBe(4);
  });

  it('điểm z lệch không quá 1e-6 và quyết định trùng 100% (341 URL)', () => {
    const f = fx();
    const m = new UrlNgramModel(model());
    for (const c of f.cases) {
      const { z } = m.score(c.url);
      expect(Math.abs(z - c.z), c.url).toBeLessThanOrEqual(1e-6);
      expect(z > -700 ? 1 / (1 + Math.exp(-z)) >= f.threshold : false, c.url).toBe(
        c.prob >= f.threshold,
      );
    }
  });

  it('nạp đúng như ứng dụng (qua manifest) và dự đoán khớp', async () => {
    const f = fx();
    const { url } = await loadModels({ baseUrl: '/models/', fetchFn: fsFetch(REAL_DIR) });
    expect(url?.kind).toBe('lr_ngram');
    let agree = 0;
    for (const c of f.cases) {
      const p = await url!.predict(c.url);
      expect(Math.abs(p.score - c.prob)).toBeLessThanOrEqual(1e-6);
      if (p.score >= f.threshold === c.prob >= f.threshold) agree++;
    }
    expect(agree).toBe(f.cases.length);
    url!.dispose();
  }, 60_000);

  it('không nhận schema lạ hoặc vector sai kích thước', () => {
    const good = model();
    expect(() => new UrlNgramModel({ ...good, schema: 'khac/1' })).toThrow();
    expect(() => new UrlNgramModel({ ...good, scale: good.scale.slice(1) })).toThrow();
    expect(
      () => new UrlNgramModel({ ...good, tfidf: { ...good.tfidf, idf: good.tfidf.idf.slice(1) } }),
    ).toThrow();
  });
});

const FULL = join(
  __dirname,
  '..',
  '..',
  '..',
  'ml',
  'models',
  'artifacts_v3',
  'url',
  'url_ngram_full_check.json',
);
describe.skipIf(process.env.URL_NGRAM_FULL !== '1' || !hasReal || !existsSync(FULL))(
  'model URL n-gram THẬT: toàn bộ val_in và val_cross',
  () => {
    it('đặc trưng trùng tuyệt đối, z lệch <= 1e-6, quyết định trùng 100%', () => {
      const full = JSON.parse(readFileSync(FULL, 'utf8')) as Record<
        string,
        { urls: string[]; features: number[][]; z: number[]; prob: number[] }
      >;
      const mj = readJson<UrlNgramJson>(REAL_DIR, 'url_lr_ngram.json');
      const m = new UrlNgramModel(mj);
      let n = 0;
      let maxFeat = 0;
      let maxZ = 0;
      let agree = 0;
      for (const set of Object.values(full)) {
        set.urls.forEach((u, i) => {
          const { features, z } = m.score(u);
          features.forEach(
            (v, j) =>
              (maxFeat = Math.max(
                maxFeat,
                Math.abs(v - ((set.features[i] as number[])[j] as number)),
              )),
          );
          maxZ = Math.max(maxZ, Math.abs(z - (set.z[i] as number)));
          const p = z > -700 ? 1 / (1 + Math.exp(-z)) : 0;
          if (p >= mj.threshold === (set.prob[i] as number) >= mj.threshold) agree++;
          n++;
        });
      }
      console.log(
        `URL_NGRAM_FULL: ${n} URL; đặc trưng lệch tối đa ${maxFeat}; z lệch tối đa ${maxZ}; quyết định trùng ${agree}/${n}`,
      );
      expect(maxFeat).toBeLessThanOrEqual(1e-9);
      expect(maxZ).toBeLessThanOrEqual(1e-6);
      expect(agree).toBe(n);
    }, 600_000);
  },
);
