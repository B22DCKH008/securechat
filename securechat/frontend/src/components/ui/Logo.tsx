/**
 * Logo "Chìa khóa trò chuyện": đầu chìa khóa là bong bóng chat có ba chấm đang gõ, chấm cuối màu cam
 * là tin bị chế độ cảnh báo gắn cờ. Màu cam chỉ dùng trong logo, không dùng cho cảnh báo thật.
 */
export function LogoMark({
  size = 32,
  variant = 'color',
}: {
  size?: number;
  variant?: 'color' | 'onAccent';
}) {
  const main = variant === 'onAccent' ? '#fff' : 'var(--accent)';
  const cut = variant === 'onAccent' ? 'var(--accent)' : 'var(--surface)';
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle cx="25" cy="25" r="19" fill={main} />
      <path d="M38 38L55 55" stroke={main} strokeWidth="9" strokeLinecap="round" />
      <path d="M47 47l-5.5 5.5M54 54l-4 4" stroke={main} strokeWidth="7" strokeLinecap="round" />
      <circle cx="17.5" cy="25" r="3" fill={cut} />
      <circle cx="25" cy="25" r="3" fill={cut} />
      <circle cx="32.5" cy="25" r="3" fill="var(--logo-dot)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      Secure<span className="wordmark-accent">Chat</span>
    </span>
  );
}
