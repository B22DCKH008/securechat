import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import { App } from './app/App';
import './app/styles.css';

// 127.0.0.1 và localhost là HAI origin khác nhau (hai kho khóa + lịch sử khác nhau). Khi chạy local, luôn
// dùng một địa chỉ để dữ liệu không "biến mất" chỉ vì gõ địa chỉ khác.
if (import.meta.env.DEV && location.hostname === '127.0.0.1') {
  location.replace(location.href.replace('//127.0.0.1', '//localhost'));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
