/** Mã hóa → xin chỗ upload → upload thẳng lên kho object → xác nhận; và chiều tải về. */
import type { ApiClient, FetchFn } from '../../transport/rest';
import { MAX_MEDIA_BYTES, MAX_FILE_NAME, kindOf, type MediaRef } from '../messages/content';
import { GCM_TAG_BYTES, MediaError, decryptFile, encryptFile } from './mediaCrypto';

export type MediaApi = Pick<ApiClient, 'createAttachment' | 'completeAttachment' | 'getAttachment'>;

/** Nhận mọi loại file; ảnh/video hiển thị trực tiếp, còn lại chỉ để tải về. */
export function validateFile(file: { type: string; size: number; name?: string }): string | null {
  if (file.name !== undefined && file.name.length > MAX_FILE_NAME) return 'Tên file quá dài';
  if (file.size < 1) return 'File rỗng';
  if (file.size > MAX_MEDIA_BYTES)
    return `File lớn hơn ${Math.floor(MAX_MEDIA_BYTES / 1024 / 1024)} MB`;
  return null;
}

export class MediaService {
  constructor(
    private readonly api: MediaApi,
    private readonly fetchFn: FetchFn = (i, init) => fetch(i, init),
  ) {}

  /**
   * Upload bản mã của file, trả về tham chiếu để đặt vào tin E2EE.
   * Server chỉ biết kích thước bản mã: không nhận tên file, kiểu file hay khóa.
   * Chat nhóm: nếu gửi tin bị `membership_changed` thì phải gọi lại hàm này để thành viên mới tải được.
   */
  async upload(conversationId: string, file: Blob): Promise<MediaRef> {
    const problem = validateFile(file);
    if (problem) throw new MediaError(problem);
    const name = (file as File).name as string | undefined;
    // Kiểu lạ/trống => file thường. Ảnh/video giả kiểu cũng chỉ là bytes đã mã hóa.
    const rawType = (file.type || '').toLowerCase();
    const mime =
      /^[\w.+-]+\/[\w.+-]+$/.test(rawType) && rawType.length <= 100
        ? rawType
        : 'application/octet-stream';
    const kind = kindOf(mime);
    if (kind === 'file' && !name) throw new MediaError('File thiếu tên');
    const plain = new Uint8Array(await file.arrayBuffer());
    const enc = await encryptFile(plain);
    const slot = await this.api.createAttachment(conversationId, enc.ciphertext.length);

    const form = new FormData();
    for (const [k, v] of Object.entries(slot.uploadFields)) form.append(k, v);
    form.append('file', new Blob([enc.ciphertext])); // S3 yêu cầu trường file đứng cuối
    // Kho trả redirect khi policy hết hạn/sai: coi là lỗi, không đi theo.
    const res = await this.fetchFn(slot.uploadUrl, {
      method: 'POST',
      body: form,
      redirect: 'error',
    });
    if (!res.ok) throw new MediaError(`Upload thất bại (HTTP ${res.status})`);
    await this.api.completeAttachment(slot.attachmentId);

    return {
      kind,
      mime,
      ...(kind === 'file' ? { name: name! } : {}),
      attachmentId: slot.attachmentId,
      key: enc.key,
      iv: enc.iv,
      sha256: enc.sha256,
      size: plain.length,
    };
  }

  async download(ref: MediaRef): Promise<Blob> {
    const slot = await this.api.getAttachment(ref.attachmentId);
    // Kiểm trước khi tải để không đọc một đối tượng lớn bất thường vào RAM.
    if (slot.sizeBytes !== ref.size + GCM_TAG_BYTES)
      throw new MediaError('Kích thước file trên server không khớp tin nhắn');
    const res = await this.fetchFn(slot.downloadUrl, { redirect: 'error' });
    if (!res.ok) throw new MediaError(`Tải file thất bại (HTTP ${res.status})`);
    const plain = await decryptFile(new Uint8Array(await res.arrayBuffer()), ref);
    // Ảnh/video đã qua allowlist khi parse nội dung. File thường luôn là octet-stream để không bao giờ
    // được trình duyệt mở/chạy (HTML, SVG...): chỉ lưu về máy.
    return new Blob([plain], { type: ref.kind === 'file' ? 'application/octet-stream' : ref.mime });
  }
}
