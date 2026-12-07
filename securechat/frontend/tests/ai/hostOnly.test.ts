import { describe, expect, it } from 'vitest';
import { hostOnlyUrl } from '../../src/ai/features/url';

describe('hostOnlyUrl: chỉ giữ phần giao thức và tên miền', () => {
  it('bỏ đường dẫn, tham số và mảnh', () => {
    expect(hostOnlyUrl('https://vnexpress.net/thoi-su/bai-bao-4567890.html')).toBe('https://vnexpress.net');
    expect(hostOnlyUrl('https://www.nhaccuatui.com/search?q=xin+chao#top')).toBe('https://www.nhaccuatui.com');
    expect(hostOnlyUrl('http://example.com?a=1')).toBe('http://example.com');
    expect(hostOnlyUrl('http://example.com#frag')).toBe('http://example.com');
    expect(hostOnlyUrl('  https://abc.edu.vn/tai-lieu/x.pdf  ')).toBe('https://abc.edu.vn');
  });

  it('giữ cổng và thông tin đăng nhập, vì đó là dấu hiệu lừa đảo', () => {
    expect(hostOnlyUrl('http://192.168.1.10:8080/admin/login')).toBe('http://192.168.1.10:8080');
    expect(hostOnlyUrl('https://user:pass@secure-update.example.com/a')).toBe('https://user:pass@secure-update.example.com');
    expect(hostOnlyUrl('https://google.com@evil.xyz/login')).toBe('https://google.com@evil.xyz');
  });

  it('không đổi khi không có đường dẫn hoặc không có giao thức', () => {
    expect(hostOnlyUrl('https://vcb-xacminh.xyz')).toBe('https://vcb-xacminh.xyz');
    expect(hostOnlyUrl('example.com/a?b=c')).toBe('example.com');
    expect(hostOnlyUrl('example.com')).toBe('example.com');
    expect(hostOnlyUrl('')).toBe('');
    expect(hostOnlyUrl('http://')).toBe('http://');
  });

  it('tên miền giả mạo ẩn trong đường dẫn vẫn còn trong tên miền thật, không bị che', () => {
    expect(hostOnlyUrl('https://evil.xyz/google.com')).toBe('https://evil.xyz');
    expect(hostOnlyUrl('http://vietcombank.com.vn.xacminh-taikhoan.top/login.php?id=1')).toBe('http://vietcombank.com.vn.xacminh-taikhoan.top');
  });
});

describe('LocalEngine với model URL thật: URL hợp lệ có đường dẫn không bị cảnh báo nhầm', () => {
  it('các trang không nằm trong danh sách nổi tiếng nhưng có đường dẫn đều không bị đánh dấu độc hại', async () => {
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { REAL_DIR, fsFetch } = await import('../helpers/fixtures');
    if (!existsSync(join(REAL_DIR, 'url_lr_ngram.json'))) return;
    const { LocalEngine } = await import('../../src/ai/runtime/engine');
    const e = new LocalEngine({ baseUrl: '/models/', fetchFn: fsFetch(REAL_DIR) });
    await e.init();
    const legit = [
      'https://zingnews.vn/tin-tuc/bai-viet-123456.html',
      'https://www.nhaccuatui.com/search?q=xin+chao&page=2',
      'https://developer.mozilla.org/vi/docs/Web/JavaScript',
      'https://docs.python.org/3/library/json.html',
      'https://www.coursera.org/learn/machine-learning/home/welcome',
      'https://thuvien.hcmut.edu.vn/tai-lieu/abc.pdf',
      'https://www.tripadvisor.com/Hotel_Review-g293924-d1234.html',
      'https://kubernetes.io/docs/concepts/overview/',
    ];
    for (const u of legit) {
      const r = await e.analyzeUrl(u);
      expect(r.label, u).not.toBe('malicious');
    }
    expect((await e.analyzeUrl('http://vcb-xacminh.xyz/dang-nhap/otp?id=1')).label).toBe('malicious');
    e.dispose();
  }, 60_000);
});
