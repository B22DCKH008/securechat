import { describe, expect, it } from 'vitest';
import { checkSensitive, luhnValid } from '../../src/ai/rules/sensitive';

const kinds = (t: string) => checkSensitive(t).map((f) => f.kind);

describe('checkSensitive', () => {
  it('số thẻ hợp lệ (Luhn), có dấu cách/gạch', () => {
    expect(luhnValid('4111111111111111')).toBe(true);
    expect(kinds('thẻ của mình 4111 1111 1111 1111 nhé')).toContain('card_number');
    expect(kinds('4111-1111-1111-1111')).toContain('card_number');
  });
  it('dãy số dài nhưng không qua Luhn => không phải thẻ', () => {
    expect(kinds('mã đơn 1234567890123456')).not.toContain('card_number');
  });
  it('CCCD/CMND theo ngữ cảnh', () => {
    expect(kinds('CCCD: 012345678901')).toContain('national_id');
    expect(kinds('số cmnd 123456789')).toContain('national_id');
    expect(kinds('liên hệ 012345678901')).not.toContain('national_id');
  });
  it('OTP / mã xác thực (có dấu tiếng Việt)', () => {
    expect(kinds('Mã OTP của tôi là 123456')).toContain('otp');
    expect(kinds('mã xác thực: 8841')).toContain('otp');
    expect(kinds('mã giảm giá 123456')).not.toContain('otp');
  });
  it('mật khẩu, số tài khoản, khóa bí mật', () => {
    expect(kinds('mật khẩu là Abc12345')).toContain('password');
    expect(kinds('mật khẩu của bạn là gì')).not.toContain('password');
    expect(kinds('STK: 0123456789 Vietcombank')).toContain('bank_account');
    expect(kinds('-----BEGIN RSA PRIVATE KEY-----')).toContain('private_key');
  });
  it('cách nói thực tế: viết tắt, tên ngân hàng, mã đăng nhập, CVV, cụm từ khôi phục ví', () => {
    expect(kinds('mã xác thực 6 số: 482913')).toContain('otp');
    expect(kinds('đây là mã đăng nhập 482913 đừng chia sẻ')).toContain('otp');
    expect(kinds('pass của mình là Abc12345')).toContain('password');
    expect(kinds('mk: Abc12345')).toContain('password');
    expect(kinds('mật mã: Abc12345')).toContain('password');
    expect(kinds('tk của mình 0123456789 mb bank')).toContain('bank_account');
    expect(kinds('chuyển vào 0123456789 vcb nhé')).toContain('bank_account');
    expect(kinds('cvv 123 hết hạn 12/28')).toContain('card_cvv');
    expect(
      kinds('seed phrase: apple banana cat dog elephant fish goat hat ice jam kite lamp'),
    ).toContain('seed_phrase');
  });
  it('câu bình thường dễ nhầm KHÔNG bị bắt (luật này chặn hỏi lại nên báo nhầm rất phiền)', () => {
    for (const t of [
      'alo',
      'mình sinh năm 2004, sđt 0912345678',
      'hẹn 7h tối, phòng 1203',
      'đừng cho ai otp nhé',
      'mật khẩu của bạn phải dài hơn 8 ký tự',
      'đổi mật khẩu ở đâu vậy',
      'chuyển 500000 nhé',
      'mã đơn hàng 1234567890',
      'pass bài thi toán rồi',
      'pass là được',
      'mk đi ăn nhé',
      'mk là 1m70 nè',
      'hotpot 123456',
      'tk zalo mình 0912345678',
      'tài khoản của bạn bị khóa 3 lần',
      'cụm từ khôi phục là gì vậy bạn ơi cách lưu thế nào cho an toàn nhỉ',
      'vcb 500000 nhé',
      'file nặng 500mb 12345678',
    ])
      expect(kinds(t), t).toEqual([]);
  });
  it('tin bình thường không có phát hiện', () => {
    expect(checkSensitive('mai 9h họp nhóm nhé, nhớ mang laptop')).toEqual([]);
  });
  it('không trả về giá trị nhạy cảm (chỉ loại)', () => {
    for (const f of checkSensitive('OTP 123456')) expect(Object.keys(f)).toEqual(['kind']);
  });
});
