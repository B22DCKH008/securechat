import { useCallback, useEffect, useState } from 'react';
import type { MediaRef } from '../../features/messages/content';
import { errorText } from '../../features/messages/model';
import { formatBytes } from '../../lib/dates';
import { Icon } from '../ui/Icon';

export type LoadMedia = (ref: MediaRef) => Promise<Blob>;

/** Lưu blob về máy. File thường luôn là octet-stream nên không bao giờ được mở/chạy trong trình duyệt. */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fileTitle = (m: MediaRef): string =>
  m.name ?? (m.kind === 'image' ? 'anh' : m.kind === 'video' ? 'video' : 'tep');

/** Tải một media về dạng object URL; thu hồi khi gỡ khỏi màn hình. */
export function useMediaUrl(media: MediaRef, load: LoadMedia | undefined, enabled: boolean) {
  const [attempt, setAttempt] = useState(0);
  const [url, setUrl] = useState<string>();
  const [error, setError] = useState<string>();
  const id = media.attachmentId;
  // Danh sách tin được tải lại thường xuyên: chỉ tải file lại khi chính file đó đổi.
  const fetchBlob = useCallback(() => load?.(media), [id, media.sha256, load]);

  useEffect(() => {
    if (!enabled) return;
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
  }, [enabled, attempt, fetchBlob]);

  return { url, error, retry: () => setAttempt((n) => n + 1) };
}

/** Xem ảnh/video cỡ lớn. */
export function Lightbox({
  media,
  load,
  onClose,
}: {
  media: MediaRef;
  load?: LoadMedia;
  onClose(): void;
}) {
  const { url, error } = useMediaUrl(media, load, true);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh"
      onClick={onClose}
    >
      <button type="button" className="lightbox-close" aria-label="Đóng" onClick={onClose}>
        ✕
      </button>
      <div className="lightbox-body" onClick={(e) => e.stopPropagation()}>
        {error && <p className="bubble-error">{error}</p>}
        {!url && !error && <p className="muted">Đang tải…</p>}
        {url &&
          (media.kind === 'video' ? (
            <video src={url} controls autoPlay />
          ) : (
            <img src={url} alt="Ảnh đính kèm" />
          ))}
      </div>
    </div>
  );
}

/** Ảnh tự tải; video và file chỉ tải khi người dùng bấm. */
export function MediaAttachment({ media, load }: { media: MediaRef; load?: LoadMedia }) {
  const [wanted, setWanted] = useState(media.kind === 'image');
  const [zoom, setZoom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();
  const { url, error, retry } = useMediaUrl(media, load, wanted && media.kind !== 'file');

  if (media.kind === 'file') {
    const download = async () => {
      if (!load || saving) return;
      setSaving(true);
      setSaveError(undefined);
      try {
        saveBlob(await load(media), fileTitle(media));
      } catch (e) {
        setSaveError(errorText(e));
      } finally {
        setSaving(false);
      }
    };
    return (
      <div className="file-card">
        <span className="file-icon" aria-hidden="true">
          <Icon name="file" size={26} />
        </span>
        <span className="file-info">
          <span className="file-name" title={fileTitle(media)}>
            {fileTitle(media)}
          </span>
          <span className="file-size">{formatBytes(media.size)}</span>
          {saveError && <span className="bubble-error">{saveError}</span>}
        </span>
        <button
          type="button"
          className="icon-btn ghost"
          aria-label={`Tải xuống ${fileTitle(media)}`}
          title="Tải xuống"
          disabled={!load || saving}
          onClick={() => void download()}
        >
          <Icon name={saving ? 'clock' : 'download'} />
        </button>
      </div>
    );
  }

  const label = media.kind === 'image' ? 'ảnh' : 'video';
  if (!load) return <p className="bubble-text muted">[{label}]</p>;
  if (error)
    return (
      <p className="bubble-error">
        Không tải được {label}: {error}{' '}
        <button type="button" className="link" onClick={retry}>
          Tải lại
        </button>
      </p>
    );
  if (!wanted)
    return (
      <button type="button" className="link" onClick={() => setWanted(true)}>
        ▶ Tải video ({formatBytes(media.size)})
      </button>
    );
  if (!url) return <p className="bubble-text muted">Đang tải {label}…</p>;
  return media.kind === 'image' ? (
    <>
      <img
        className="bubble-media zoomable"
        src={url}
        alt="Ảnh đính kèm"
        onClick={() => setZoom(true)}
      />
      {zoom && <Lightbox media={media} load={load} onClose={() => setZoom(false)} />}
    </>
  ) : (
    <video className="bubble-media" src={url} controls />
  );
}
