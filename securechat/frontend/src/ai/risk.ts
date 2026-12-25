/**
 * Gộp kết quả: luật nhạy cảm + model tin nhắn + model URL cho MỘT tin nhắn.
 *
 * level:
 *  - 'warn'    : có dấu hiệu rủi ro (nhãn spam/scam, URL độc hại, hoặc dữ liệu nhạy cảm khi gửi đi)
 *  - 'unknown' : chưa kết luận được (AI tắt/lỗi/quá hạn) — UI phải nói "AI không khả dụng", KHÔNG nói "an toàn"
 *  - 'none'    : đã quét và không thấy dấu hiệu (không đồng nghĩa với đảm bảo an toàn)
 */
import type { MessageAnalysis, RiskAnalyzer, UrlAnalysis } from './contract';
import { extractUrls, stripUrls, wordsOutsideUrls } from './features/text';
import { isTrustedUrl } from './features/trustedDomains';
import { isGreetingOnly } from './rules/greeting';
import { checkSensitive, type SensitiveFinding } from './rules/sensitive';

export type RiskLevel = 'none' | 'warn' | 'unknown';

export interface RiskAssessment {
  level: RiskLevel;
  message: MessageAnalysis;
  urls: UrlAnalysis[];
  sensitive: SensitiveFinding[];
  /** true khi có phần chưa kiểm tra được (model lỗi/quá hạn/chưa nạp), dù level là 'warn'. */
  incomplete: boolean;
  /** Số URL vượt giới hạn `maxUrls` nên không được phân tích. */
  skippedUrls: number;
}

export interface AssessOptions {
  /** true khi kiểm tra tin sắp gửi (có chạy luật nhạy cảm). Tin nhận về: false. */
  outgoing: boolean;
  /** Giới hạn số URL phân tích cho mỗi tin (tránh tốn thời gian). */
  maxUrls?: number;
}

/**
 * Tin có tối đa chừng này từ thì không dùng nhãn của model tin nhắn: quá ít chữ nên model đoán sai, báo
 * lừa đảo cả với "alo bạn" hay https://google.com. Liên kết vẫn được model URL chấm.
 * Tin có liên kết (không tính liên kết) chặt hơn, để "nhận quà <link>" vẫn được xét.
 */
const TOO_SHORT_MAX_WORDS = 2;
const TOO_SHORT_MAX_WORDS_WITH_URL = 1;
/** Tên miền viết trần ("a.vip/login") không được model URL chấm, nên vẫn để model tin nhắn xét. */
const BARE_DOMAIN_RE = /[\p{L}\p{N}]\.\p{L}{2,}/u;

export async function assessRisk(
  analyzer: RiskAnalyzer,
  text: string,
  { outgoing, maxUrls = 5 }: AssessOptions,
): Promise<RiskAssessment> {
  const sensitive = outgoing ? checkSensitive(text) : [];
  const allUrls = extractUrls(text);
  const urlList = allUrls.slice(0, maxUrls);
  const words = stripUrls(text);
  const bareDomain = BARE_DOMAIN_RE.test(words);
  // Model tin nhắn thấy mọi liên kết như nhau. Khi mọi liên kết đều tới tên miền tin cậy thì chỉ chấm phần
  // chữ, và chỉ giữ mức cảnh báo mạnh (bỏ mức nhắc nhẹ).
  const trustedOnly = allUrls.length > 0 && !bareDomain && allUrls.every(isTrustedUrl);
  const [rawMessage, urls] = await Promise.all([
    analyzer.analyzeMessage(trustedOnly ? words : text),
    Promise.all(urlList.map((u) => analyzer.analyzeUrl(u))),
  ]);

  const maxWords = allUrls.length > 0 ? TOO_SHORT_MAX_WORDS_WITH_URL : TOO_SHORT_MAX_WORDS;
  const tooShort = wordsOutsideUrls(text) <= maxWords && !bareDomain;
  const mildOnTrusted = trustedOnly && rawMessage.label === 'benign';
  const message: MessageAnalysis =
    rawMessage.status === 'ok' && (tooShort || mildOnTrusted || isGreetingOnly(text))
      ? { status: 'ok', label: 'benign', modelVersion: rawMessage.modelVersion }
      : rawMessage;

  const warn =
    sensitive.length > 0 ||
    (message.status === 'ok' && message.label !== undefined && message.label !== 'benign') ||
    urls.some((u) => u.status === 'ok' && u.label === 'malicious');
  const unknown = message.status !== 'ok' || urls.some((u) => u.status !== 'ok');

  return {
    level: warn ? 'warn' : unknown ? 'unknown' : 'none',
    message,
    urls,
    sensitive,
    incomplete: unknown,
    skippedUrls: allUrls.length - urlList.length,
  };
}
