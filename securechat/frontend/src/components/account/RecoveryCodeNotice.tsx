import { Modal } from './Modal';
import { RecoveryCodeHint, RecoveryCodeView } from './RecoveryCodeView';

/** Hiện ngay sau khi đăng ký: mã khôi phục chỉ có ở lần này. */
export function RecoveryCodeNotice({ code, onDone }: { code: string; onDone(): void }) {
  return (
    <Modal title="Lưu mã khôi phục" onClose={() => undefined} onSubmit={onDone}>
      <RecoveryCodeView code={code} />
      <RecoveryCodeHint />
      <p className="dialog-hint">Lỡ làm mất thì vào menu tài khoản để tạo mã mới.</p>
      <button type="submit" className="primary">
        Tôi đã lưu mã
      </button>
    </Modal>
  );
}
