import { MockCryptoProvider } from './mockProvider';
import { SignalCryptoProvider, type SignalDeps } from './signalProvider';
import type { CryptoProvider } from './types';

export type { CryptoProvider, PeerRef, EncryptedMessage, SafetyInfo, PublishResult } from './types';
export { DecryptError, IdentityChangedError } from './types';

/**
 * Chọn theo VITE_E2EE. Mặc định 'signal'; 'mock' (KHÔNG mã hóa) chỉ dùng khi đặt rõ ràng, và giao diện
 * hiện cảnh báo đỏ.
 */
export function createCryptoProvider(
  deps: SignalDeps,
  kind: string | undefined = import.meta.env.VITE_E2EE,
): CryptoProvider {
  return kind === 'mock' ? new MockCryptoProvider() : new SignalCryptoProvider(deps);
}
