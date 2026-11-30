import { useEffect, useId, useRef } from 'react';
import { create } from 'zustand';

export interface ConfirmOptions {
  title: string;
  /** Có thể nhiều đoạn, ngăn cách bằng dòng trống. */
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Hành động không hoàn tác hoặc làm mất dữ liệu: nút xác nhận màu đỏ, và mặc định chọn sẵn nút Hủy. */
  danger?: boolean;
}

interface Pending extends ConfirmOptions {
  resolve(ok: boolean): void;
}

interface ConfirmState {
  current: Pending | null;
  /** Số `ConfirmHost` đang hiển thị. 0 = chưa có nơi hiển thị, dùng hộp thoại gốc của trình duyệt. */
  hosts: number;
  answer(ok: boolean): void;
}

const useConfirmStore = create<ConfirmState>((set, get) => ({
  current: null,
  hosts: 0,
  answer(ok) {
    const c = get().current;
    set({ current: null });
    c?.resolve(ok);
  },
}));

/**
 * Hộp thoại xác nhận cùng kiểu giao diện với các hộp thoại khác của ứng dụng, thay cho `window.confirm`.
 * Trả về `true` nếu người dùng xác nhận, `false` nếu bấm Hủy, nhấn Esc hoặc bấm ra ngoài.
 * Chưa có `ConfirmHost` (vd. test từng phần) thì dùng `window.confirm`.
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  const { hosts } = useConfirmStore.getState();
  if (hosts === 0) {
    return Promise.resolve(
      globalThis.confirm([options.title, options.message].filter(Boolean).join('\n\n')),
    );
  }
  return new Promise<boolean>((resolve) => {
    // Chỉ hiện một hộp thoại một lúc; hộp thoại đang mở bị coi là Hủy.
    useConfirmStore.getState().answer(false);
    useConfirmStore.setState({ current: { ...options, resolve } });
  });
}

/** Gắn MỘT lần ở gốc ứng dụng. */
export function ConfirmHost() {
  const current = useConfirmStore((s) => s.current);
  const answer = useConfirmStore((s) => s.answer);
  const titleId = useId();
  const messageId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    useConfirmStore.setState((s) => ({ hosts: s.hosts + 1 }));
    return () => {
      useConfirmStore.setState((s) => ({ hosts: s.hosts - 1 }));
      useConfirmStore.getState().answer(false);
    };
  }, []);

  // Chọn sẵn nút an toàn: Hủy với thao tác nguy hiểm, Xác nhận với thao tác bình thường.
  useEffect(() => {
    if (current) (current.danger ? cancelRef : okRef).current?.focus();
  }, [current]);

  if (!current) return null;
  const paragraphs = (current.message ?? '').split(/\n{2,}/).filter(Boolean);
  return (
    <div
      className="overlay confirm-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) answer(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') answer(false);
      }}
    >
      <div
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={paragraphs.length ? messageId : undefined}
      >
        <h2 id={titleId}>{current.title}</h2>
        {paragraphs.length > 0 && (
          <div id={messageId} className="confirm-message">
            {paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        )}
        <div className="dialog-actions">
          <button
            type="button"
            ref={cancelRef}
            className="confirm-cancel"
            onClick={() => answer(false)}
          >
            {current.cancelLabel ?? 'Hủy'}
          </button>
          <button
            type="button"
            ref={okRef}
            className={`confirm-ok ${current.danger ? 'danger-btn' : 'primary'}`}
            onClick={() => answer(true)}
          >
            {current.confirmLabel ?? 'Đồng ý'}
          </button>
        </div>
      </div>
    </div>
  );
}
