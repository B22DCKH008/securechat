import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Avatar } from '../ui/Avatar';
import type { UserRef } from '../../transport/types';
import { useFriends } from '../../features/contacts/friends';
import { useNicknames } from '../../features/contacts/nicknames';
import { Icon } from '../ui/Icon';

export interface SearchApi {
  searchUsers(q: string, limit?: number): Promise<{ users: UserRef[]; hasMore: boolean }>;
}

interface Props {
  api: SearchApi;
  /** Chọn một người trong danh sách thả xuống. */
  onPick(u: UserRef): void;
  /** Ẩn những người này khỏi kết quả (vd. đã chọn / đã ở trong nhóm). */
  exclude?: string[];
  placeholder?: string;
  ariaLabel?: string;
  /** Nút phụ ở cuối mỗi dòng (vd. Kết bạn). */
  action?(u: UserRef): ReactNode;
  /** Enter khi không chọn dòng nào (vd. mở theo ID dán vào). */
  onSubmitRaw?(text: string): void;
  inputRef?: React.Ref<HTMLInputElement>;
  autoFocus?: boolean;
  className?: string;
}

const DEBOUNCE_MS = 250;
const KEYWORD = /^@?[A-Za-z0-9_]{1,32}$/;

/** Tìm người có tên CHỨA từ khóa; danh sách thả xuống, không giới hạn ở bạn bè. */
export function UserSearch({
  api,
  onPick,
  exclude = [],
  placeholder = 'Tìm tên người dùng',
  ariaLabel = 'Tìm người dùng',
  action,
  onSubmitRaw,
  inputRef,
  autoFocus,
  className,
}: Props) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<UserRef[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);
  const names = useNicknames((s) => s.names);
  const relation = useFriends((s) => s.relation);
  useFriends((s) => s.friends.length + s.incoming.length + s.outgoing.length); // vẽ lại khi đổi

  useEffect(() => {
    const kw = q.trim();
    if (!KEYWORD.test(kw)) {
      setResults([]);
      setHasMore(false);
      return;
    }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      api.searchUsers(kw.replace(/^@/, ''), 10).then(
        (r) => {
          if (!alive) return;
          setResults(r.users);
          setHasMore(r.hasMore);
          setActive(-1);
          setLoading(false);
        },
        () => alive && setLoading(false),
      );
    }, DEBOUNCE_MS);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, api]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const shown = results.filter((u) => !exclude.includes(u.userId));
  const pick = (u: UserRef) => {
    onPick(u);
    setQ('');
    setResults([]);
    setOpen(false);
  };

  return (
    <div className={`user-search ${className ?? ''}`} ref={wrap}>
      <div className="search-box">
        <Icon name="search" size={18} />
        <input
          ref={inputRef}
          value={q}
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={open && q.trim() !== ''}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          placeholder={placeholder}
          autoCapitalize="none"
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) => Math.min(i + 1, shown.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) => Math.max(i - 1, -1));
            } else if (e.key === 'Escape') {
              setOpen(false);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (active >= 0 && shown[active]) pick(shown[active]);
              else if (shown.length === 1) pick(shown[0]!);
              else if (onSubmitRaw && q.trim()) onSubmitRaw(q.trim());
            }
          }}
        />
        {q && (
          <button
            type="button"
            className="icon-btn ghost clear-btn"
            aria-label="Xóa ô tìm kiếm"
            onClick={() => {
              setQ('');
              setResults([]);
            }}
          >
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {open && q.trim() !== '' && (
        <ul className="search-results" role="listbox" aria-label="Kết quả tìm kiếm">
          {loading && shown.length === 0 && <li className="search-note">Đang tìm…</li>}
          {!loading && shown.length === 0 && (
            <li className="search-note">
              {KEYWORD.test(q.trim())
                ? 'Không tìm thấy ai có tên chứa từ khóa này'
                : 'Tên chỉ gồm chữ không dấu, số và dấu gạch dưới'}
            </li>
          )}
          {shown.map((u, i) => {
            const rel = relation(u.userId);
            const nick = names[u.userId];
            return (
              <li
                key={u.userId}
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : undefined}
                onMouseEnter={() => setActive(i)}
              >
                <button type="button" className="result-main" onClick={() => pick(u)}>
                  <Avatar userId={u.userId} name={nick ?? u.username} size="sm" />
                  <span className="result-text">
                    <span className="result-name">{nick ?? u.username}</span>
                    <span className="result-sub">
                      @{u.username}
                      {rel === 'friend' && ' · Bạn bè'}
                      {rel === 'outgoing' && ' · Đã gửi lời mời'}
                      {rel === 'incoming' && ' · Đã mời bạn kết bạn'}
                    </span>
                  </span>
                </button>
                {action?.(u)}
              </li>
            );
          })}
          {hasMore && <li className="search-note">Còn nữa — gõ thêm để thu hẹp kết quả</li>}
        </ul>
      )}
    </div>
  );
}

/** Nút kết bạn theo trạng thái quan hệ (dùng trong danh sách tìm kiếm). */
export function FriendButton({ userId }: { userId: string }) {
  const relation = useFriends((s) => s.relation(userId));
  const { request, accept } = useFriends();
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<void>) => {
    setBusy(true);
    void fn().finally(() => setBusy(false));
  };
  if (relation === 'friend') return null;
  if (relation === 'outgoing')
    return (
      <span className="friend-tag" title="Đang chờ người kia đồng ý">
        Đã mời
      </span>
    );
  if (relation === 'incoming')
    return (
      <button
        type="button"
        className="friend-btn"
        disabled={busy}
        onClick={() => run(() => accept(userId))}
      >
        Đồng ý
      </button>
    );
  return (
    <button
      type="button"
      className="friend-btn"
      disabled={busy}
      title="Gửi lời mời kết bạn"
      onClick={() => run(() => request(userId))}
    >
      <Icon name="userPlus" size={16} />
      Kết bạn
    </button>
  );
}
