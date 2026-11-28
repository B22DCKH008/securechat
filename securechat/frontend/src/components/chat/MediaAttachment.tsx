import { useCallback, useEffect, useState } from 'react';
import type { MediaRef } from '../../features/messages/content';
import { errorText } from '../../features/messages/model';

export type LoadMedia = (ref: MediaRef) => Promise<Blob>;

/** Ảnh tự tải; video chỉ tải khi người dùng bấm. Object URL được thu hồi khi gỡ khỏi màn hình. */
export function MediaAttachment({ media, load }: { media: MediaRef; load?: LoadMedia }) {
  const [wanted, setWanted] = useState(media.kind === 'image');
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const id = media.attachmentId;
  // Danh sách tin được tải lại thường xuyên: chỉ tải file lại khi chính file đó đổi.
  const fetchBlob = useCallback(() => load?.(media), [id, media.sha256, load]);

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    let created: string | undefined;
    setError(undefined);
    fetchBlob()?.then(
      (blob) => {
        if (!alive) return;
        created = URL.createObjectURL(blob);
        setUrl(created);
      },
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
      setUrl(undefined);
    };
  }, [wanted, attempt, fetchBlob]);

  const label = media.kind === 'image' ? 'ảnh' : 'video';
  if (!load) return <p className="bubble-text muted">[{label}]</p>;
  if (error)
    return (
      <p className="bubble-error">
        Không tải được {label}: {error}{' '}
        <button type="button" className="link" onClick={() => setAttempt((n) => n + 1)}>
          Tải lại
        </button>
      </p>
    );
  if (!wanted)
    return (
      <button type="button" className="link" onClick={() => setWanted(true)}>
        ▶ Tải video ({(media.size / 1024 / 1024).toFixed(1)} MB)
      </button>
    );
  if (!url) return <p className="bubble-text muted">Đang tải {label}…</p>;
  return media.kind === 'image' ? (
    <img className="bubble-media" src={url} alt="Ảnh đính kèm" />
  ) : (
    <video className="bubble-media" src={url} controls />
  );
}
