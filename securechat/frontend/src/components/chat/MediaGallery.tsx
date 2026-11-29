import { useMemo, useState } from 'react';
import { parseContent, type MediaRef } from '../../features/messages/content';
import type { LocalMessage } from '../../storage';
import { dayLabel, formatBytes, fullDateTime } from '../../lib/dates';
import { Icon } from '../ui/Icon';
import { Lightbox, fileTitle, saveBlob, useMediaUrl, type LoadMedia } from './MediaAttachment';

interface Item {
  id: string;
  media: MediaRef;
  at: string;
  mine: boolean;
}

/** Mọi ảnh/video/tệp đã gửi và nhận trong cuộc trò chuyện, mới nhất trước. */
export function collectMedia(messages: LocalMessage[]): Item[] {
  const out: Item[] = [];
  for (const m of messages) {
    if (m.text === null || m.status === 'failed') continue;
    const c = parseContent(m.text);
    if (c.type === 'media')
      out.push({ id: m.id, media: c.media, at: m.createdAt, mine: m.direction === 'out' });
  }
  return out.reverse();
}

function Thumb({ item, load, onOpen }: { item: Item; load: LoadMedia; onOpen(): void }) {
  // Ảnh tải ngay để làm hình thu nhỏ; video chỉ hiện khung, mở ra mới tải.
  const { url, error } = useMediaUrl(item.media, load, item.media.kind === 'image');
  return (
    <button
      type="button"
      className="gallery-thumb"
      title={fullDateTime(item.at)}
      onClick={onOpen}
      aria-label={`Mở ${item.media.kind === 'image' ? 'ảnh' : 'video'} ${fullDateTime(item.at)}`}
    >
      {item.media.kind === 'image' && url && <img src={url} alt="" />}
      {item.media.kind === 'image' && !url && (
        <span className="muted small">{error ? 'Lỗi' : '…'}</span>
      )}
      {item.media.kind === 'video' && <Icon name="play" size={32} />}
    </button>
  );
}

function FileRow({ item, load }: { item: Item; load: LoadMedia }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const save = async () => {
    setBusy(true);
    setErr(undefined);
    try {
      saveBlob(await load(item.media), fileTitle(item.media));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="gallery-file">
      <span className="file-icon" aria-hidden="true">
        <Icon name="file" size={22} />
      </span>
      <span className="file-info">
        <span className="file-name" title={fileTitle(item.media)}>
          {fileTitle(item.media)}
        </span>
        <span className="file-size">
          {formatBytes(item.media.size)} · {dayLabel(item.at)} · {item.mine ? 'Bạn gửi' : 'Nhận'}
        </span>
        {err && <span className="bubble-error">{err}</span>}
      </span>
      <button
        type="button"
        className="icon-btn ghost"
        aria-label={`Tải xuống ${fileTitle(item.media)}`}
        disabled={busy}
        onClick={() => void save()}
      >
        <Icon name={busy ? 'clock' : 'download'} />
      </button>
    </li>
  );
}

export function MediaGallery({
  messages,
  load,
  onClose,
}: {
  messages: LocalMessage[];
  load: LoadMedia;
  onClose(): void;
}) {
  const items = useMemo(() => collectMedia(messages), [messages]);
  const visual = items.filter((i) => i.media.kind !== 'file');
  const files = items.filter((i) => i.media.kind === 'file');
  const [tab, setTab] = useState<'visual' | 'files'>('visual');
  const [open, setOpen] = useState<Item | null>(null);
  const shown = tab === 'visual' ? visual : files;

  return (
    <aside className="gallery" aria-label="Ảnh, video và tệp đã gửi">
      <header className="gallery-head">
        <button type="button" className="icon-btn ghost" aria-label="Đóng" onClick={onClose}>
          <Icon name="close" />
        </button>
        <h2>Ảnh, video và tệp</h2>
      </header>
      <div className="gallery-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'visual'}
          onClick={() => setTab('visual')}
        >
          Ảnh &amp; video ({visual.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'files'}
          onClick={() => setTab('files')}
        >
          Tệp ({files.length})
        </button>
      </div>
      <div className="gallery-body">
        {shown.length === 0 && (
          <p className="empty">
            {tab === 'visual' ? 'Chưa có ảnh hoặc video nào.' : 'Chưa có tệp nào.'}
          </p>
        )}
        {tab === 'visual' ? (
          <div className="gallery-grid">
            {visual.map((i) => (
              <Thumb key={i.id} item={i} load={load} onOpen={() => setOpen(i)} />
            ))}
          </div>
        ) : (
          <ul className="gallery-files">
            {files.map((i) => (
              <FileRow key={i.id} item={i} load={load} />
            ))}
          </ul>
        )}
      </div>
      {open && <Lightbox media={open.media} load={load} onClose={() => setOpen(null)} />}
    </aside>
  );
}
