/** Mã hóa → xin chỗ upload → upload thẳng lên kho object → xác nhận; và chiều tải về. */
import type { ApiClient, FetchFn } from '../../transport/rest';
import { MAX_MEDIA_BYTES, MEDIA_TYPES, isMediaMime, type MediaRef } from '../messages/content';
import { GCM_TAG_BYTES, MediaError, decryptFile, encryptFile } from './mediaCrypto';

export type MediaApi = Pick<ApiClient, 'createAttachment' | 'completeAttachment' | 'getAttachment'>;

export function validateFile(file: { type: string; size: number }): string | null {
  if (!isMediaMime(file.type)) return 'Chỉ hỗ trợ ảnh JPEG, PNG, GIF, WebP và video MP4, WebM';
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
    const mime = file.type as MediaRef['mime'];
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
      kind: MEDIA_TYPES[mime],
      mime,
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
    // Kiểu MIME đã qua allowlist khi parse nội dung.
    return new Blob([plain], { type: ref.mime });
  }
}
