/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Backend dev: 2 instance Go ở :8081/:8082 (docker-compose). Proxy giúp tránh CORS khi dev.
const backend = process.env.VITE_BACKEND ?? 'http://localhost:8081';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Cổng CỐ ĐỊNH: mỗi địa chỉ (cổng) là một kho IndexedDB riêng của trình duyệt (khóa Signal + lịch sử).
  // Nếu Vite âm thầm nhảy sang 5174 khi 5173 bận, người dùng mở trang ở "máy mới" => lịch sử như bị mất
  // và khóa bị tạo lại. strictPort: báo lỗi ngay thay vì đổi cổng. Đổi bằng VITE_PORT nếu thật cần.
  server: {
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/v1': { target: backend, changeOrigin: true },
      '/ws': { target: backend, ws: true, changeOrigin: true },
    },
  },
  preview: {
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: true,
    proxy: {
      '/v1': { target: backend, changeOrigin: true },
      '/ws': { target: backend, ws: true, changeOrigin: true },
    },
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  test: {
    environment: 'node', // file nào cần DOM thì ghi `// @vitest-environment jsdom` ở đầu file
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
  },
});
