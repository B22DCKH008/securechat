const vnDay = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
const vnTime = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit' });
const vnWeekday = new Intl.DateTimeFormat('vi-VN', { weekday: 'long' });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function parseDate(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const clockTime = (iso: string): string => {
  const d = parseDate(iso);
  return d ? vnTime.format(d) : '';
};

/** Khóa ngày (theo giờ máy) để gom tin cùng ngày. */
export const dayKey = (iso: string): string => {
  const d = parseDate(iso);
  return d ? String(startOfDay(d)) : '';
};

/** Hôm nay / Hôm qua / thứ trong tuần (6 ngày gần nhất) / dd/mm/yyyy. */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = parseDate(iso);
  if (!d) return '';
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  if (diff > 1 && diff < 7) return vnWeekday.format(d);
  return vnDay.format(d);
}

/** Giờ + ngày đầy đủ cho tooltip. */
export function fullDateTime(iso: string): string {
  const d = parseDate(iso);
  return d ? `${vnTime.format(d)} ${vnDay.format(d)}` : '';
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const vnShortDay = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' });

/** Nhãn thời gian ở danh sách chat: giờ nếu hôm nay, "Hôm qua", thứ (6 ngày gần nhất), dd/mm, dd/mm/yyyy. */
export function listTime(iso: string, now: Date = new Date()): string {
  const d = parseDate(iso);
  if (!d) return '';
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diff <= 0) return vnTime.format(d);
  if (diff === 1) return 'Hôm qua';
  if (diff < 7) return vnWeekday.format(d);
  return d.getFullYear() === now.getFullYear() ? vnShortDay.format(d) : vnDay.format(d);
}
