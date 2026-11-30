import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { avatarClass } from '../ui/peer';

export interface GroupItem {
  id: string;
  title: string;
  memberCount: number;
  /** Tin cuối đã rút gọn (có thể trống). */
  preview?: string;
  time?: string;
  unread: number;
  pinned?: boolean;
  /** Mình đã rời hoặc bị xóa khỏi nhóm. */
  left?: boolean;
}

/**
 * Danh sách nhóm của mình, kèm nút "Tạo nhóm mới". Bấm vào một nhóm để mở cuộc trò chuyện.
 * Ô lọc chỉ lọc theo tên nhóm đang hiển thị.
 */
export function GroupsPanel({
  items,
  activeId,
  onCreate,
  onBack,
}: {
  items: GroupItem[];
  activeId?: string;
  onCreate(): void;
  onBack(): void;
}) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((g) => g.title.toLowerCase().includes(needle)) : items;
  return (
    <div className="groups-panel">
      <div className="trash-head">
        <button
          type="button"
          className="icon-btn ghost"
          aria-label="Quay lại danh sách chat"
          onClick={onBack}
        >
          <Icon name="back" />
        </button>
        <h2>Nhóm ({items.length})</h2>
      </div>
      <div className="groups-actions">
        <button type="button" className="primary" onClick={onCreate}>
          <Icon name="plus" size={16} />
          Tạo nhóm mới
        </button>
      </div>
      {items.length > 3 && (
        <input
          className="groups-filter"
          type="search"
          value={q}
          placeholder="Lọc nhóm theo tên"
          aria-label="Lọc nhóm theo tên"
          onChange={(e) => setQ(e.target.value)}
        />
      )}
      {items.length === 0 ? (
        <p className="empty">
          Bạn chưa có nhóm nào.
          <br />
          Bấm &quot;Tạo nhóm mới&quot; để bắt đầu.
        </p>
      ) : shown.length === 0 ? (
        <p className="empty">Không có nhóm nào khớp.</p>
      ) : (
        <ul className="conv-list groups-list">
          {shown.map((g) => (
            <li key={g.id}>
              <Link
                to={`/c/${g.id}`}
                className={`${g.id === activeId ? 'active' : ''}${g.unread ? ' has-unread' : ''}`}
                aria-current={g.id === activeId ? 'page' : undefined}
              >
                <span className={`avatar avatar-group ${avatarClass(g.id)}`} aria-hidden="true">
                  <Icon name="users" size={26} />
                </span>
                <span className="conv-main">
                  <span className="conv-top">
                    <span className="conv-name named">
                      <span className="group-mark" title="Nhóm" aria-label="Nhóm">
                        <Icon name="users" size={14} />
                      </span>
                      {g.title}
                    </span>
                    <span className={`conv-time${g.unread ? ' unread' : ''}`}>
                      {g.pinned && (
                        <span className="pin-mark" title="Đã ghim" aria-label="Đã ghim">
                          <Icon name="pin" size={12} />
                        </span>
                      )}
                      {g.time ?? ''}
                    </span>
                  </span>
                  <span className="conv-bottom">
                    <span className="conv-sub">
                      {g.left ? 'Bạn đã rời nhóm' : `${g.memberCount} thành viên`}
                      {!g.left && g.preview ? ` · ${g.preview}` : ''}
                    </span>
                    {g.unread > 0 && (
                      <span className="unread-badge" aria-label={`${g.unread} tin chưa đọc`}>
                        {g.unread > 99 ? '99+' : g.unread}
                      </span>
                    )}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
