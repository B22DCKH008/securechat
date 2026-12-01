import { describe, expect, it } from 'vitest';
import { isTrustedUrl, TRUSTED_DOMAINS } from '../../src/ai/features/trustedDomains';

describe('isTrustedUrl: khớp tên miền nổi tiếng', () => {
  it('nhận link https tới tên miền trong danh sách, có hoặc không www, có đường dẫn', () => {
    for (const u of [
      'https://google.com',
      'https://www.google.com/',
      'https://www.google.com/search?q=thoi+tiet',
      'https://vnexpress.net/thoi-su/bai-bao-4567890.html',
      'https://github.com/torvalds/linux',
      'https://vietcombank.com.vn/dang-nhap',
      '  HTTPS://WWW.Zalo.me/abc  ',
      'https://google.com:443/maps',
    ]) {
      expect(isTrustedUrl(u), u).toBe(true);
    }
  });

  it('KHÔNG nhận các kiểu giả mạo thường gặp', () => {
    for (const u of [
      'http://google.com/a', // không https
      'google.com/a', // không scheme
      'https://google.com.evil.xyz/a', // tên miền là hậu tố
      'https://www.google.com.evil.top/login',
      'https://evil.xyz/google.com',
      'https://evil.xyz/?u=https://google.com',
      'https://google.com@evil.xyz/', // userinfo
      'https://google.com:8443@evil.xyz/',
      'https://google.com:8080/a', // cổng lạ
      'https://notgoogle.com/a', // không phải hậu tố có dấu chấm
      'https://google.com.vn.evil.com/',
      'https://xn--ggle-0nda.com/', // punycode
      'https://goog1e.com/',
      'https://vietcornbank.com.vn/dang-nhap', // nhái (rn thay m)
      'https://vcb-xacminh.xyz/a',
      'https://google.com\@evil.xyz/',
      'https://docs.google.com/forms/d/abc', // tên miền con do người dùng đăng nội dung
      'https://sites.google.com/view/abc',
      'https://abc.github.io/login',
      'https://bit.ly/3abc',
    ]) {
      expect(isTrustedUrl(u), u).toBe(false);
    }
  });

  it('danh sách không có mục trùng hoặc viết hoa, không chứa tên miền con của nền tảng đăng nội dung', () => {
    expect(new Set(TRUSTED_DOMAINS).size).toBe(TRUSTED_DOMAINS.length);
    for (const d of TRUSTED_DOMAINS) {
      expect(d).toBe(d.toLowerCase());
      expect(d.startsWith('www.')).toBe(false);
      expect(d).not.toMatch(/^(docs|sites|forms|drive)\./);
      expect(d).not.toMatch(/github\.io|blogspot|bit\.ly|tinyurl/);
    }
  });
});

describe('LocalEngine với model URL thật: bỏ qua link nổi tiếng, vẫn bắt link giả', () => {
  it('link hợp lệ có đường dẫn không bị cảnh báo; link giả vẫn bị', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { REAL_DIR, fsFetch } = await import('../helpers/fixtures');
    if (!existsSync(join(REAL_DIR, 'url_lr_ngram.json'))) return;
    const { LocalEngine } = await import('../../src/ai/runtime/engine');
    const e = new LocalEngine({ baseUrl: '/models/', fetchFn: fsFetch(REAL_DIR) });
    await e.init();
    const ok = await e.analyzeUrl('https://vnexpress.net/thoi-su/bai-bao-4567890.html');
    expect(ok.label).toBe('benign');
    expect(ok.modelVersion).toMatch(/\+trusted$/);
    for (const u of ['http://vcb-xacminh.xyz/a', 'https://google.com.evil.xyz/login', 'https://docs.google.com/forms/d/abc']) {
      const r = await e.analyzeUrl(u);
      expect(r.modelVersion, u).not.toMatch(/\+trusted$/);
    }
    expect((await e.analyzeUrl('http://vcb-xacminh.xyz/a')).label).toBe('malicious');
    e.dispose();
  }, 60_000);
});
