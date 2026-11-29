// Chạy Vitest với thư mục hiện hành có ổ đĩa viết HOA (Windows).
//
// Lỗi gốc: terminal của VS Code / Git Bash hay mở thư mục dạng `d:\...` (thường), còn Vite chuẩn hóa
// thành `D:\...` (hoa). Với bộ nạp mô-đun đó là hai đường dẫn khác nhau, nên `vitest` bị nạp hai lần
// và MỌI file test báo "Vitest failed to find the runner" hoặc "Cannot read properties of undefined
// (reading 'config')". Cấu hình trong vite.config.ts không sửa được vì lỗi xảy ra trước khi đọc nó.
// Khởi chạy lại Vitest ở thư mục chữ hoa thì chạy từ terminal nào cũng được.
// Trên Linux/macOS đường dẫn không bắt đầu bằng "x:" nên đoạn này không làm gì.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const cwd = process.cwd().replace(/^[a-z]:/, (d) => d.toUpperCase());
const entry = join(cwd, 'node_modules', 'vitest', 'vitest.mjs');
const r = spawnSync(process.execPath, [entry, ...process.argv.slice(2)], { cwd, stdio: 'inherit' });
process.exit(r.status ?? 1);
