/** Chưa biết tên thì dùng ID rút gọn. */
export function shortId(id: string | undefined): string {
  if (!id) return '—';
  return id.length > 8 ? `${id.slice(0, 8)}…` : id;
}

/** Chữ trên ảnh đại diện: chữ đầu của từ đầu và từ cuối trong tên; chưa có tên thì 2 ký tự đầu của ID. */
export function avatarText(id: string | undefined, name?: string): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const first = [...words[0]][0] ?? '';
    const last = words.length > 1 ? ([...words[words.length - 1]][0] ?? '') : '';
    return (first + last).toLocaleUpperCase('vi');
  }
  return (
    (id ?? '')
      .replace(/[^a-z0-9]/gi, '')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

/** Lớp màu ảnh đại diện cố định theo ID (cùng người luôn cùng màu); màu sáng/tối đặt ở styles.css. */
export function avatarClass(id: string | undefined): string {
  let h = 0;
  for (const ch of id ?? '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `av-${h % 6}`;
}

/** Tên hiển thị một người: tên gợi nhớ (chỉ mình thấy) > tên đăng nhập > ID rút gọn. */
export function peerTitle(id: string | undefined, nickname?: string, username?: string): string {
  return nickname ?? username ?? shortId(id);
}
