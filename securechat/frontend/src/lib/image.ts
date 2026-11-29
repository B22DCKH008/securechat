/**
 * Cắt ảnh thành hình vuông ở giữa và thu nhỏ còn `size` px, xuất WebP (hoặc JPEG nếu trình duyệt không
 * hỗ trợ). Ảnh vẽ lại qua canvas nên mọi metadata (EXIF, vị trí GPS) bị bỏ đi trước khi tải lên.
 */
export const AVATAR_INPUT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
export const MAX_AVATAR_INPUT_BYTES = 15 * 1024 * 1024;

export async function squareImage(file: Blob, size = 256): Promise<Blob> {
  if (!AVATAR_INPUT_TYPES.includes(file.type))
    throw new Error('Chỉ nhận ảnh JPEG, PNG, WebP hoặc GIF');
  if (file.size > MAX_AVATAR_INPUT_BYTES) throw new Error('Ảnh lớn hơn 15 MB');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Không đọc được ảnh này');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - side) / 2;
  const sy = (bitmap.height - side) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
  bitmap.close();
  const out = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  // Trình duyệt không hỗ trợ WebP sẽ âm thầm trả PNG (to hơn nhiều): khi đó dùng JPEG.
  const webp = await out('image/webp');
  const blob = webp?.type === 'image/webp' ? webp : await out('image/jpeg');
  if (!blob) throw new Error('Không xử lý được ảnh');
  return blob;
}
