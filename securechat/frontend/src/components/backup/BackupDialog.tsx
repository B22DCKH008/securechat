import { useEffect, useId, useState } from 'react';
import type { BackupService, BackupStatus } from '../../features/backup/backupService';
import { MIN_PASSPHRASE } from '../../features/backup/backupCrypto';
import { fullDateTime } from '../../lib/dates';
import { Modal } from '../account/Modal';
import { confirmDialog } from '../ui/confirm';

export function useBackupStatus(backup: BackupService | null): BackupStatus | null {
  const [s, setS] = useState<BackupStatus | null>(backup?.status() ?? null);
  useEffect(() => {
    if (!backup) return;
    setS(backup.status());
    return backup.onStatus(setS);
  }, [backup]);
  return s;
}

/** Bật / xem / tắt sao lưu mã hóa đầu-cuối khóa và lịch sử chat. */
export function BackupDialog({ backup, onClose }: { backup: BackupService; onClose(): void }) {
  const status = useBackupStatus(backup);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const [changing, setChanging] = useState(false);
  const p1 = useId();
  const p2 = useId();
  const enabled = status?.enabled && !changing;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(undefined);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const enable = () =>
    run(async () => {
      if (pass.length < MIN_PASSPHRASE)
        throw new Error(`Mật khẩu cần ít nhất ${MIN_PASSPHRASE} ký tự`);
      if (pass !== again) throw new Error('Hai lần nhập chưa giống nhau');
      await backup.enable(pass);
      setPass('');
      setAgain('');
      setChanging(false);
    });

  return (
    <Modal title="Sao lưu tin nhắn" onClose={onClose} onSubmit={() => !enabled && void enable()}>
      <p className="dialog-hint">
        Lưu dự phòng tin nhắn của bạn, khóa bằng một mật khẩu riêng. Đổi máy hoặc xóa dữ liệu? Nhập
        mật khẩu này để lấy lại tin nhắn cũ.
      </p>
      {enabled && status?.conflict ? (
        <>
          <div className="banner banner-danger" role="alert">
            <strong>Sao lưu đang tạm dừng.</strong> Một thiết bị khác của bạn vừa lưu bản mới hơn
            {status.conflict.remoteAt ? ` (lúc ${fullDateTime(status.conflict.remoteAt)})` : ''}.
            Máy này tạm dừng để không ghi đè nhầm. Bạn muốn làm gì?
          </div>
          <div className="conflict-options">
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void confirmDialog({
                    title: 'Lưu bản của máy này?',
                    message:
                      'Bản đã lưu trước đó sẽ bị thay. Tin nhắn chỉ có ở thiết bị kia sẽ không còn trong bản sao lưu.',
                    confirmLabel: 'Lưu bản này',
                    danger: true,
                  }).then((ok) => ok && void run(() => backup.resolveConflict('overwrite')));
                }}
              >
                Lưu bản của máy này
              </button>
              <p>Dùng tin nhắn trên máy này, thay cho bản đã lưu.</p>
            </div>
            <div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => backup.resolveConflict('stopHere'))}
              >
                Giữ bản đã lưu
              </button>
              <p>Máy này ngừng sao lưu. Thiết bị kia vẫn sao lưu như cũ.</p>
            </div>
          </div>
        </>
      ) : enabled ? (
        <>
          <p className="notice">
            Sao lưu đang bật, tin nhắn tự được lưu mỗi khi có thay đổi.{' '}
            {status?.busy
              ? 'Đang sao lưu…'
              : status?.lastAt
                ? `Lần gần nhất: ${fullDateTime(status.lastAt)}.`
                : ''}
          </p>
          {status?.error && <p className="field-error">Chưa sao lưu được: {status.error}</p>}
          <div className="dialog-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => backup.backupNow())}
            >
              Sao lưu ngay
            </button>
            <button type="button" disabled={busy} onClick={() => setChanging(true)}>
              Đổi mật khẩu
            </button>
          </div>
          <button
            type="button"
            className="link danger-link"
            disabled={busy}
            onClick={() => {
              void confirmDialog({
                title: 'Tắt sao lưu?',
                message: 'Bản sao lưu đã lưu sẽ bị xóa. Tin nhắn trên máy này vẫn còn.',
                confirmLabel: 'Tắt sao lưu',
                danger: true,
              }).then((ok) => ok && void run(() => backup.disable()));
            }}
          >
            Tắt sao lưu
          </button>
        </>
      ) : (
        <>
          <p className="dialog-hint">
            Quên mật khẩu này thì không lấy lại được. Hãy ghi nhớ hoặc giữ cẩn thận.
          </p>
          <div className="field">
            <label htmlFor={p1}>Mật khẩu sao lưu (ít nhất {MIN_PASSPHRASE} ký tự)</label>
            <input
              id={p1}
              type="password"
              autoComplete="new-password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={p2}>Nhập lại mật khẩu</label>
            <input
              id={p2}
              type="password"
              autoComplete="new-password"
              value={again}
              onChange={(e) => setAgain(e.target.value)}
            />
          </div>
          <div className="dialog-actions">
            <button type="button" onClick={() => (changing ? setChanging(false) : onClose())}>
              Hủy
            </button>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Đang bật…' : 'Bật sao lưu'}
            </button>
          </div>
        </>
      )}
      {err && <p className="field-error">{err}</p>}
      {enabled && (
        <div className="dialog-actions single">
          <button type="button" className="primary" onClick={onClose}>
            Xong
          </button>
        </div>
      )}
    </Modal>
  );
}
