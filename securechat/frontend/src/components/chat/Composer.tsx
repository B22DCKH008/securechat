import { useEffect, useRef, useState } from 'react';
import { assessRisk, type ControllableAnalyzer, type RiskAssessment } from '../../ai';
import { kindOf } from '../../features/messages/content';
import { validateFile } from '../../features/media/mediaService';
import { formatBytes } from '../../lib/dates';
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
 * Luồng gửi (doc §3.1): kiểm tra tin sắp gửi → CHỈ khi có dữ liệu nhạy cảm (OTP, mật khẩu, số thẻ...)
 * mới hỏi lại → gửi. Nhãn lừa đảo/spam/link xấu của model không chặn, chỉ hiện dưới bong bóng sau khi
 * gửi. AI lỗi hoặc quá hạn KHÔNG chặn việc gửi (chỉ không có đánh giá).
 */
export function Composer({ analyzer, aiEnabled, disabled, onSend, onAttach }: Props) {
  const [text, setText] = useState('');
  const [uploading, setUploading] = useState(false);
  // File đã chọn nhưng CHƯA gửi: chỉ gửi khi bấm nút Gửi / Enter.
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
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

  useEffect(() => {
    if (!file || kindOf(file.type) !== 'image') return setPreview(undefined);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const pick = (f: File) => {
    const problem = validateFile(f);
    if (problem) return setAttachError(problem);
    setAttachError(undefined);
    setFile(f);
    area.current?.focus();
  };

  const sendText = async (t: string) => {
    if (!aiEnabled) return finish(t);
    setChecking(true);
    try {
      const a = await assessRisk(analyzer, t, { outgoing: true });
      const notes = notesForOutgoing(a);
      if (notes.length > 0) setPending({ text: t, assessment: a, notes });
      else finish(t, a);
    } finally {
      setChecking(false);
    }
  };

  const submit = async () => {
    const t = text.trim();
    if ((!t && !file) || checking || uploading || disabled) return;
    if (file && onAttach) {
      setUploading(true);
      setAttachError(undefined);
      try {
        await onAttach(file);
        setFile(null);
      } catch (e) {
        setAttachError(e instanceof Error ? e.message : String(e));
        return; // giữ file và chữ để người dùng thử lại
      } finally {
        setUploading(false);
      }
    }
    if (t) await sendText(t);
    else area.current?.focus();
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
            aria-label="Chọn tệp để gửi"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // chọn lại cùng một file vẫn kích hoạt onChange
              if (f) pick(f);
            }}
          />
          <button
            type="button"
            className="icon-btn attach"
            aria-label={uploading ? 'Đang tải lên…' : 'Đính kèm tệp'}
            title="Đính kèm ảnh, video hoặc tệp"
            aria-busy={uploading}
            disabled={disabled || uploading}
            onClick={() => filePicker.current?.click()}
          >
            <Icon name="paperclip" />
          </button>
        </>
      )}
      {file && (
        <div className="attach-preview" role="group" aria-label="Tệp chờ gửi">
          {preview ? (
            <img src={preview} alt="" />
          ) : (
            <span className="file-icon" aria-hidden="true">
              <Icon name="file" size={24} />
            </span>
          )}
          <span className="file-info">
            <span className="file-name" title={file.name}>
              {file.name}
            </span>
            <span className="file-size">
              {formatBytes(file.size)}
              {uploading && ' · Đang tải lên…'}
            </span>
          </span>
          <button
            type="button"
            className="icon-btn ghost"
            aria-label="Bỏ tệp đã chọn"
            disabled={uploading}
            onClick={() => setFile(null)}
          >
            <Icon name="close" />
          </button>
        </div>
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
        aria-label={checking || uploading ? 'Đang gửi…' : 'Gửi'}
        title="Gửi"
        aria-busy={checking || uploading}
        disabled={disabled || checking || uploading || (!text.trim() && !file)}
      >
        <Icon name={checking || uploading ? 'clock' : 'send'} size={20} />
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
