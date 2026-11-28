import { useRef, useState } from 'react';
import { assessRisk, type ControllableAnalyzer, type RiskAssessment } from '../../ai';
import { MEDIA_TYPES } from '../../features/messages/content';
import { Icon } from '../ui/Icon';
import { notesForOutgoing, type RiskNote } from '../warnings/riskText';
import { SendWarningDialog } from '../warnings/SendWarningDialog';

export const MAX_CHARS = 4000;

interface Props {
  analyzer: ControllableAnalyzer;
  aiEnabled: boolean;
  disabled?: boolean;
  onSend(text: string, assessment?: RiskAssessment): void;
  /** Không truyền => ẩn nút đính kèm. Ném lỗi => hiện thông báo lỗi. */
  onAttach?(file: File): Promise<void>;
}

/**
 * Luồng gửi (doc §3.1): kiểm tra tin sắp gửi → nếu có cảnh báo (nhạy cảm/spam/scam/URL xấu) hỏi lại →
 * gửi. AI lỗi hoặc quá hạn KHÔNG chặn việc gửi (chỉ không có đánh giá).
 */
export function Composer({ analyzer, aiEnabled, disabled, onSend, onAttach }: Props) {
  const [text, setText] = useState('');
  const [uploading, setUploading] = useState(false);
  const [attachError, setAttachError] = useState<string>();
  const filePicker = useRef<HTMLInputElement>(null);
  const [checking, setChecking] = useState(false);
  const [pending, setPending] = useState<{
    text: string;
    assessment: RiskAssessment;
    notes: RiskNote[];
  } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const finish = (t: string, a?: RiskAssessment) => {
    onSend(t, a);
    setText('');
    setPending(null);
    area.current?.focus();
  };

  const attach = async (file: File) => {
    if (!onAttach || uploading || disabled) return;
    setUploading(true);
    setAttachError(undefined);
    try {
      await onAttach(file);
    } catch (e) {
      setAttachError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    const t = text.trim();
    if (!t || checking || disabled) return;
    if (!aiEnabled) return finish(t);
    setChecking(true);
    try {
      const a = await assessRisk(analyzer, t, { outgoing: true });
      const notes = notesForOutgoing(a);
      if (notes.some((n) => n.kind !== 'info')) setPending({ text: t, assessment: a, notes });
      else finish(t, a);
    } finally {
      setChecking(false);
    }
  };

  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {onAttach && (
        <>
          <input
            ref={filePicker}
            type="file"
            hidden
            accept={Object.keys(MEDIA_TYPES).join(',')}
            aria-label="Chọn ảnh hoặc video"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ''; // chọn lại cùng một file vẫn kích hoạt onChange
              if (file) void attach(file);
            }}
          />
          <button
            type="button"
            className="icon-btn attach"
            aria-label={uploading ? 'Đang tải lên…' : 'Đính kèm ảnh hoặc video'}
            aria-busy={uploading}
            disabled={disabled || uploading}
            onClick={() => filePicker.current?.click()}
          >
            <Icon name="plus" />
          </button>
        </>
      )}
      <textarea
        ref={area}
        value={text}
        maxLength={MAX_CHARS}
        rows={1}
        placeholder="Nhập tin nhắn…"
        aria-label="Nhập tin nhắn"
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          // Không gửi khi đang gõ dấu tiếng Việt (IME/Telex): Enter lúc đó chỉ để chốt chữ.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <button
        type="submit"
        className="primary send"
        disabled={disabled || checking || !text.trim()}
      >
        {checking ? 'Đang kiểm tra…' : 'Gửi'}
        {!checking && <Icon name="send" size={18} />}
      </button>
      {attachError && (
        <p className="bubble-error" role="alert">
          {attachError}
        </p>
      )}
      {pending && (
        <SendWarningDialog
          notes={pending.notes}
          onCancel={() => setPending(null)}
          onSend={() => finish(pending.text, pending.assessment)}
        />
      )}
    </form>
  );
}
