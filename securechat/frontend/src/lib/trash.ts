/** Nhãn thời gian còn lại trước khi đoạn chat trong thùng rác bị xóa vĩnh viễn. */
export function trashTimeLeft(
  trashedAt: string,
  totalMs: number,
  now: number = Date.now(),
): string {
  const left = new Date(trashedAt).getTime() + totalMs - now;
  if (!Number.isFinite(left) || left <= 0) return 'Sắp xóa vĩnh viễn';
  const hours = Math.floor(left / 3_600_000);
  if (hours < 1) return 'Còn dưới 1 giờ';
  if (hours < 24) return `Còn ${hours} giờ`;
  const days = Math.floor(hours / 24);
  const rest = hours % 24;
  return rest === 0 ? `Còn ${days} ngày` : `Còn ${days} ngày ${rest} giờ`;
}
