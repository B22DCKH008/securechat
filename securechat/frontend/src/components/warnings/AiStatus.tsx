import { useEffect, useState } from 'react';
import type { AnalyzerState, ControllableAnalyzer } from '../../ai';
import { Icon } from '../ui/Icon';

export function useAnalyzerState(a: ControllableAnalyzer): AnalyzerState {
  const [s, setS] = useState(a.getState());
  useEffect(() => a.subscribe(setS), [a]);
  return s;
}

/**
 * Người dùng thấy "chế độ cảnh báo", không thấy chữ "AI". Nguyên tắc giữ nguyên: không bao giờ nói
 * "an toàn"; khi lỗi phải nói rõ là đang không hoạt động.
 */
export const MODE_TEXT: Record<AnalyzerState['phase'], string> = {
  idle: 'Chế độ cảnh báo đang bật',
  loading: 'Đang chuẩn bị chế độ cảnh báo…',
  ready: 'Chế độ cảnh báo đang bật',
  failed: 'Chế độ cảnh báo tạm không hoạt động',
  disabled: 'Chế độ cảnh báo đang tắt',
};

/** Dòng trạng thái gọn (thẻ chế độ cảnh báo ở danh sách chat). Trạng thái bình thường thì không hiện gì. */
export function AiStatus({ analyzer }: { analyzer: ControllableAnalyzer }) {
  const s = useAnalyzerState(analyzer);
  if (s.phase === 'ready' || s.phase === 'idle' || s.phase === 'disabled') {
    return s.info?.demo ? <span className="ai-status">Đang dùng mô hình DEMO</span> : null;
  }
  return (
    <span className={`ai-status ai-${s.phase}`} title={s.reason}>
      {MODE_TEXT[s.phase]}
      {s.phase === 'failed' && (
        <>
          {' '}
          <button type="button" className="link" onClick={() => void analyzer.retryInit()}>
            Thử lại
          </button>
        </>
      )}
    </span>
  );
}

/** Nhãn giữa đầu khung chat. */
export function ModePill({ analyzer }: { analyzer: ControllableAnalyzer }) {
  const s = useAnalyzerState(analyzer);
  const off = s.phase === 'disabled' || s.phase === 'failed';
  return (
    <div className={`mode-pill ai-${s.phase}`} role="status" title={s.reason}>
      <Icon name={off ? 'shieldOff' : 'shield'} size={15} />
      <span>{MODE_TEXT[s.phase]}</span>
      {s.phase === 'failed' && (
        <button type="button" className="link" onClick={() => void analyzer.retryInit()}>
          Thử lại
        </button>
      )}
      {s.info?.demo && <em> · mô hình DEMO</em>}
    </div>
  );
}

const TECH_TEXT: Record<AnalyzerState['phase'], string> = {
  idle: 'AI: sẵn sàng (sẽ nạp khi cần)',
  loading: 'AI: đang nạp mô hình…',
  ready: 'AI: đang bật',
  failed: 'AI: không khả dụng',
  disabled: 'AI: đã tắt',
};

/** Bản kỹ thuật cho trang đo /bench: luôn hiện trạng thái, gọi đúng tên là AI. */
export function AiTechStatus({ analyzer }: { analyzer: ControllableAnalyzer }) {
  const s = useAnalyzerState(analyzer);
  return (
    <span className={`ai-status ai-${s.phase}`} title={s.reason}>
      {TECH_TEXT[s.phase]}
      {s.phase === 'failed' && (
        <>
          {' '}
          <button type="button" className="link" onClick={() => void analyzer.retryInit()}>
            thử lại
          </button>
        </>
      )}
      {s.info?.demo && <em> · mô hình DEMO</em>}
    </span>
  );
}
