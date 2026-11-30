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
        throw new Error(`Cụm mật khẩu tối thiểu ${MIN_PASSPHRASE} ký tự`);
      if (pass !== again) throw new Error('Hai lần nhập không khớp');
      await backup.enable(pass);
      setPass('');
      setAgain('');
      setChanging(false);
    });

  return (
    <Modal title="Sao lưu tin nhắn" onClose={onClose} onSubmit={() => !enabled && void enable()}>
      <p className="dialog-hint">
        Khóa mã hóa và lịch sử chat được <strong>mã hóa ngay trên máy</strong> bằng cụm mật khẩu của
        bạn rồi mới tải lên server; server không đọc được. Khi đổi trình duyệt, đổi địa chỉ hoặc dữ
        liệu trình duyệt bị xóa, chỉ cần đăng nhập và nhập cụm mật khẩu là đọc lại được toàn bộ tin
        nhắn.
      </p>
      {enabled && status?.conflict ? (
        <>
          <div className="banner banner-danger" role="alert">
            <strong>Sao lưu đang tạm dừng.</strong> Một trình duyệt hoặc máy khác của bạn vừa sao
            lưu bản mới hơn
            {status.conflict.remoteAt ? ` (lúc ${fullDateTime(status.conflict.remoteAt)})` : ''}.
            Máy này dừng tự sao lưu để không ghi đè bản đó, vì nó có thể chứa bộ khóa khác.
          </div>
          <div className="dialog-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void confirmDialog({
                  title: 'Ghi đè bản sao lưu trên server?',
                  message:
                    'Bản của máy này sẽ đè lên bản trên server. Tin nhắn và khóa chỉ có ở máy kia sẽ không còn trong bản sao lưu.',
                  confirmLabel: 'Ghi đè',
                  danger: true,
                }).then((ok) => ok && void run(() => backup.resolveConflict('overwrite')));
              }}
            >
              Ghi đè bằng dữ liệu máy này
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => backup.resolveConflict('stopHere'))}
            >
              Tắt sao lưu trên máy này
            </button>
          </div>
          <p className="dialog-hint">
            &quot;Tắt sao lưu trên máy này&quot; giữ nguyên bản trên server; máy kia vẫn tiếp tục
            sao lưu.
          </p>
        </>
      ) : enabled ? (
        <>
          <p className="notice">
            Đang bật, tự sao lưu sau mỗi thay đổi.{' '}
            {status?.busy
              ? 'Đang sao lưu…'
              : status?.lastAt
                ? `Lần gần nhất: ${fullDateTime(status.lastAt)}.`
                : ''}
          </p>
          {status?.error && <p className="field-error">Lỗi sao lưu: {status.error}</p>}
          <div className="dialog-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => backup.backupNow())}
            >
              Sao lưu ngay
            </button>
            <button type="button" disabled={busy} onClick={() => setChanging(true)}>
              Đổi cụm mật khẩu
            </button>
          </div>
          <button
            type="button"
            className="link danger-link"
            disabled={busy}
            onClick={() => {
              void confirmDialog({
                title: 'Tắt sao lưu?',
                message:
                  'Bản sao lưu trên server sẽ bị xóa. Khóa và lịch sử trên máy này vẫn được giữ.',
                confirmLabel: 'Tắt và xóa bản sao lưu',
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
            Không có cách nào lấy lại cụm mật khẩu này (server không biết nó). Hãy ghi lại ở nơi an
            toàn. Bật sao lưu sẽ thay bản sao lưu cũ (nếu có).
          </p>
          <div className="field">
            <label htmlFor={p1}>Cụm mật khẩu sao lưu (tối thiểu {MIN_PASSPHRASE} ký tự)</label>
            <input
              id={p1}
              type="password"
              autoComplete="new-password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor={p2}>Nhập lại</label>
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
              {busy ? 'Đang mã hóa…' : 'Bật sao lưu'}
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
