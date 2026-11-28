import { useState } from 'react';
import { formatRecoveryCode } from '../../features/auth/account';
import { copyText } from '../../lib/clipboard';
import { Icon } from '../ui/Icon';

/** Hiện mã khôi phục 6 số thật to, có nút chép. Mã không được lưu ở đâu trên máy. */
export function RecoveryCodeView({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="recovery-code">
      <output aria-label="Mã khôi phục" className="recovery-digits">
        {formatRecoveryCode(code)}
      </output>
      <button type="button" className="link" onClick={() => void copyText(code).then(setCopied)}>
        <Icon name={copied ? 'check' : 'copy'} size={15} />
        {copied ? 'Đã chép' : 'Chép mã'}
      </button>
    </div>
  );
}

export function RecoveryCodeHint() {
  return (
    <p className="dialog-hint">
      Dùng mã này khi quên mật khẩu. Hãy chép ra giấy hoặc chụp màn hình: mã chỉ hiện lần này,
      SecureChat không gửi lại được. Nhập sai 5 lần thì mã bị khóa tạm.
    </p>
  );
}
