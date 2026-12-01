/**
 * Danh sách tên miền nổi tiếng được BỎ QUA model URL (quyết định 01/12/2026, docs/bao-cao-han-che.md mục 2.4b).
 *
 * Vì sao: model URL cảnh báo nhầm gần như mọi link hợp lệ có đường dẫn (kể cả `https://google.com/`), vì học "có đường dẫn nghĩa là
 * đáng ngờ" từ dữ liệu huấn luyện. Danh sách này giảm cảnh báo nhầm với các trang phổ biến; KHÔNG sửa model.
 *
 * Quy tắc khớp (cố ý chặt, để kẻ xấu không lợi dụng):
 *  - bắt buộc `https://` rõ ràng; không có userinfo (`https://google.com@evil.xyz`); cổng trống hoặc 443;
 *  - host phải BẰNG tên miền trong danh sách hoặc `www.` + tên miền. Tên miền con khác (docs.google.com, sites.google.com,
 *    xxx.github.io, forms…) KHÔNG được bỏ qua vì nơi đó người dùng tự đăng nội dung, kể cả trang lừa đảo;
 *  - `google.com.evil.xyz`, `evil.xyz/google.com`, tên miền punycode không khớp.
 *
 * Giới hạn đã biết: link thuộc tên miền này vẫn có thể dẫn tới trang lừa đảo (chuyển hướng mở, bài đăng hoặc hồ sơ do người dùng
 * tạo trên chính mạng xã hội). Danh sách chỉ nói "tên miền này nổi tiếng", không nói "nội dung an toàn"; giao diện không bao giờ
 * hiện chữ "an toàn".
 */
import { parseUrl } from './url';

export const TRUSTED_DOMAINS: readonly string[] = [
  // Tìm kiếm, nền tảng toàn cầu
  'google.com', 'youtube.com', 'youtu.be', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'linkedin.com',
  'wikipedia.org', 'github.com', 'stackoverflow.com', 'microsoft.com', 'apple.com', 'amazon.com', 'netflix.com',
  'medium.com', 'zoom.us', 'telegram.org',
  // Báo và tin tức Việt Nam
  'vnexpress.net', 'tuoitre.vn', 'thanhnien.vn', 'dantri.com.vn', 'cafef.vn', 'kenh14.vn', 'bongda.com.vn', 'vietnamnet.vn',
  // Mạng xã hội, thương mại, giải trí Việt Nam
  'zalo.me', 'zingmp3.vn', 'shopee.vn', 'tiki.vn', 'lazada.vn', 'sendo.vn', 'grab.com',
  // Ngân hàng, ví, nhà mạng, cơ quan
  'vietcombank.com.vn', 'bidv.com.vn', 'techcombank.com', 'mbbank.com.vn', 'vietinbank.vn', 'agribank.com.vn',
  'acb.com.vn', 'vpbank.com.vn', 'tpb.vn', 'momo.vn', 'fpt.vn', 'viettel.vn', 'vnpt.vn', 'mobifone.vn',
  'gov.vn', 'dichvucong.gov.vn', 'ptit.edu.vn', 'hust.edu.vn',
  // Bổ sung (01/12/2026): nền tảng và công cụ phổ biến
  'bing.com', 'openai.com', 'anthropic.com', 'mozilla.org', 'python.org', 'nodejs.org', 'npmjs.com', 'spotify.com',
  'tiktok.com', 'whatsapp.com', 'messenger.com', 'reddit.com', 'pinterest.com',
  // Bổ sung: báo, truyền hình, tra cứu Việt Nam
  'vov.vn', 'vtv.vn', 'vietnamplus.vn', 'nhandan.vn', 'laodong.vn', 'tienphong.vn', 'nld.com.vn', 'baomoi.com',
  'thuvienphapluat.vn', 'topcv.vn', 'vietnamworks.com',
  // Bổ sung: ngân hàng, ví, thanh toán
  'sacombank.com.vn', 'hdbank.com.vn', 'vib.com.vn', 'shb.com.vn', 'ocb.com.vn', 'msb.com.vn', 'seabank.com.vn',
  'scb.com.vn', 'eximbank.com.vn', 'zalopay.vn', 'vnpay.vn', 'viettelmoney.vn',
  // Bổ sung: nhà mạng, bán lẻ, vận chuyển, hàng không, điện lực
  'vinaphone.com.vn', 'vietnamobile.com.vn', 'vinfast.vn', 'thegioididong.com', 'dienmayxanh.com', 'cellphones.com.vn',
  'fptshop.com.vn', 'ghn.vn', 'ghtk.vn', 'vnpost.vn', 'vietjetair.com', 'vietnamairlines.com', 'evn.com.vn',
  // Bổ sung: cơ quan nhà nước và trường đại học
  'chinhphu.vn', 'vss.gov.vn', 'gdt.gov.vn', 'moh.gov.vn', 'vnu.edu.vn', 'neu.edu.vn', 'ftu.edu.vn', 'hcmut.edu.vn',
  'hcmus.edu.vn', 'uit.edu.vn',
];

const SET = new Set(TRUSTED_DOMAINS);

/** `true` nếu URL là link https tới đúng tên miền nổi tiếng (hoặc www.) theo quy tắc chặt ở đầu file. */
export function isTrustedUrl(url: string): boolean {
  const raw = url.trim();
  if (!/^https:\/\//i.test(raw)) return false;
  const p = parseUrl(raw);
  if (p.userinfo !== '' || (p.port !== '' && p.port !== '443')) return false;
  const host = p.host;
  if (!host || /[%\\\s]/.test(host)) return false;
  return SET.has(host) || (host.startsWith('www.') && SET.has(host.slice(4)));
}
