import { useId, type FormEvent, type ReactNode } from 'react';

interface Props {
  title: string;
  onClose(): void;
  onSubmit?(e: FormEvent): void;
  children: ReactNode;
}

/** Khung hộp thoại dùng chung (nền mờ, Esc để đóng). */
export function Modal({ title, onClose, onSubmit, children }: Props) {
  const titleId = useId();
  return (
    <div
      className="overlay"
      role="presentation"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.(e);
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {children}
      </form>
    </div>
  );
}
