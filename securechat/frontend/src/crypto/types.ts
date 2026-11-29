/**
 * Giao diện mã hóa đầu-cuối. UI/ChatService chỉ biết giao diện này; có thể thay MockProvider bằng Signal
 * mà không đụng chỗ khác.
 *
 * Quy ước với backend: server chỉ thấy `ciphertext` (base64) + `protocolMeta` (JSON ≤ 4096 B) và KHÔNG
 * bao giờ thấy plaintext. Mỗi tin chỉ có MỘT ciphertext (gửi cho thiết bị của người nhận), nên người gửi
 * phải tự giữ plaintext của tin mình gửi ở local (xem storage).
 */
import type { ClaimedBundle, KeyStatus, PublicKeyBundle } from '../transport/types';

export interface PeerRef {
  userId: string;
  deviceId: number;
}

export interface EncryptedMessage {
  ciphertext: Uint8Array;
  protocolMeta: Record<string, unknown>;
}

export class DecryptError extends Error {
  override name = 'DecryptError';
}

/**
 * Identity key của người kia khác với khóa đã ghim. Có thể do họ cài lại ứng dụng, hoặc do ai đó
 * (kể cả server) tráo khóa. Chỉ người dùng được quyết định, sau khi đối chiếu mã an toàn.
 */
export class IdentityChangedError extends Error {
  override name = 'IdentityChangedError';
  constructor(readonly peer: PeerRef) {
    super('Mã an toàn của người này đã thay đổi. Hãy đối chiếu trước khi tiếp tục.');
  }
}

/** Phần REST cần để công bố và bổ sung khóa công khai. */
export interface KeyDirectory {
  putKeyBundle(bundle: PublicKeyBundle): Promise<void>;
  getKeyStatus(): Promise<KeyStatus>;
}

/** 'replaced': một thiết bị khác của tài khoản đã thay khóa; thiết bị này không giành lại. */
export type PublishResult = 'ok' | 'replaced';

export interface SafetyInfo {
  /** Mã an toàn (60 chữ số) với khóa đang tin cậy; null khi chưa có phiên. */
  current: string | null;
  /** Mã an toàn với khóa mới đang chờ người dùng xác nhận. */
  pending: string | null;
}

export interface CryptoProvider {
  /** 'mock' = KHÔNG mã hóa thật; UI phải hiển thị cảnh báo khi isRealE2EE=false. */
  readonly kind: 'mock' | 'signal';
  readonly isRealE2EE: boolean;

  /** Tạo/nạp khóa của thiết bị này; trả bundle CÔNG KHAI để đăng ký lên server (PUT /v1/keys/bundle). */
  init(self: PeerRef): Promise<PublicKeyBundle>;

  /** Mã hóa cho `peer`. Có thể tự gọi `fetchBundle` để lấy khóa công khai khi chưa có session. */
  encrypt(peer: PeerRef, plaintext: string): Promise<EncryptedMessage>;

  /** Giải mã tin từ `peer`. Ném DecryptError nếu không giải mã được. */
  decrypt(
    peer: PeerRef,
    ciphertext: Uint8Array,
    protocolMeta: Record<string, unknown>,
  ): Promise<string>;

  /** Xóa toàn bộ khóa/session cục bộ (đăng xuất, đổi tài khoản). */
  wipe(): Promise<void>;

  // ---- tùy chọn: chỉ provider có khóa thật mới cài đặt

  /** Công bố bundle và bổ sung prekey dùng một lần. Gọi lại an toàn (đăng nhập, mỗi lần kết nối lại). */
  /**
   * `reclaim`: khóa trên server là của bản cài đặt khác ('replaced') và người dùng chọn dùng tiếp ở
   * đây → đăng ký lại khóa của máy này (server tự bỏ prekey của bộ khóa kia). Bản kia sẽ thành 'replaced'.
   */
  publishKeys?(directory: KeyDirectory, opts?: { reclaim?: boolean }): Promise<PublishResult>;
  /** Gọi SAU khi plaintext đã được lưu bền: bỏ bản dự phòng chống mất tin khi crash. */
  confirmDecrypted?(peer: PeerRef, ciphertext: Uint8Array): Promise<void>;
  safetyInfo?(peer: PeerRef): Promise<SafetyInfo>;
  /** Người dùng xác nhận khóa mới. `expected` là mã đã hiển thị, để không chấp nhận nhầm khóa khác. */
  acceptIdentity?(peer: PeerRef, expected: string): Promise<void>;
  /** Lần mã hóa kế tiếp phải hỏi lại identity của người nhận (vd. sau khi kết nối lại). */
  recheckIdentities?(): void;
}

export type BundleFetcher = (peer: PeerRef) => Promise<ClaimedBundle>;
export type IdentityFetcher = (peer: PeerRef) => Promise<string>;
