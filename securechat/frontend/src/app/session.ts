/**
 * Session: gom mọi dịch vụ gắn với MỘT người dùng đã đăng nhập (storage, crypto, ws, chat, analyzer).
 * Đăng xuất => stop() và xóa dữ liệu cục bộ.
 */
import type { ControllableAnalyzer } from '../ai';
import { createCryptoProvider, type CryptoProvider, type PublishResult } from '../crypto';
import { MediaService } from '../features/media/mediaService';
import { ChatService } from '../features/messages/chatService';
import { forgetUsername } from '../features/auth/account';
import { detachNicknames, syncNicknames, useNicknames } from '../features/contacts/nicknames';
import { setAvatarApi } from '../features/contacts/avatars';
import { useFriends } from '../features/contacts/friends';
import {
  forgetKeyChanges,
  keyChangedWithin,
  recordKeyChange,
} from '../features/contacts/keyChange';
import { KEY_CHANGE_DAYS } from '../ai/context/context';
import { openStorage, type ChatStorage } from '../storage';
import type { ApiClient } from '../transport/rest';
import { defaultTransportConfig } from '../transport/config';
import { AuthExpiredError } from '../transport/tokenManager';
import type { Tokens } from '../transport/types';
import { WsClient } from '../transport/ws';
import { BackupService, hasLocalKeys, restoreBackup } from '../features/backup/backupService';
import { BackupError } from '../features/backup/backupCrypto';

export type KeyState = 'unpublished' | PublishResult;

export interface Session {
  user: { userId: string; deviceId: number };
  chat: ChatService;
  media: MediaService;
  ws: WsClient;
  crypto: CryptoProvider;
  storage: ChatStorage;
  persistentStorage: boolean;
  analyzer: ControllableAnalyzer;
  /** Sao lưu mã hóa đầu-cuối khóa + lịch sử; null khi không dùng Signal thật. */
  backup: BackupService | null;
  /** true khi phiên này vừa khôi phục từ bản sao lưu. */
  restored: boolean;
  /** 'replaced' = thiết bị khác đã thay khóa của tài khoản này. */
  keyState(): KeyState;
  onKeyState(listener: (s: KeyState) => void): () => void;
  /** Khi 'replaced': đăng ký lại khóa của máy này lên server (giữ lịch sử trên máy). Lỗi thì ném. */
  reclaimKeys(): Promise<void>;
  stop(): void;
  /** Xóa toàn bộ dữ liệu cục bộ (dùng khi đăng xuất). */
  wipe(): Promise<void>;
}

/** Thông tin để hỏi người dùng có khôi phục bản sao lưu không. */
export interface RestorePrompt {
  /** Lần trước nhập sai, hoặc lỗi khi khôi phục. */
  error?: string;
}

export interface StartSessionDeps {
  api: ApiClient;
  analyzer: ControllableAnalyzer;
  /**
   * Trình duyệt chưa có khóa nhưng server có bản sao lưu: trả cụm mật khẩu để khôi phục, hoặc null để
   * bỏ qua (tạo khóa mới; lịch sử cũ không đọc được ở đây). Không truyền = không hỏi.
   */
  askRestore?(p: RestorePrompt): Promise<string | null>;
}

export async function startSession(
  tokens: Tokens,
  { api, analyzer, askRestore }: StartSessionDeps,
): Promise<Session> {
  const user = { userId: tokens.userId, deviceId: tokens.deviceId };
  useNicknames.getState().load(user.userId);
  // Nạp model AI ở nền ngay khi đăng nhập (khoảng 2 MB, có thể mất vài giây trên máy yếu), để lần gửi tin
  // đầu tiên không phải chờ. Lỗi nạp được ghi vào trạng thái analyzer và hiện ở AiStatus và ModePill.
  void analyzer.init();
  const { storage, persistent } = await openStorage(user.userId);
  const crypto = createCryptoProvider({
    fetchBundle: (p) => api.getPeerBundle(p.userId, p.deviceId),
    fetchIdentity: (p) => api.getPeerIdentity(p.userId, p.deviceId),
  });
  // Trình duyệt/địa chỉ mới hoặc dữ liệu đã bị xóa: khôi phục khóa + lịch sử từ bản sao lưu (nếu có)
  // TRƯỚC khi mô-đun mã hóa tự sinh bộ khóa mới.
  let restored = false;
  if (crypto.isRealE2EE && askRestore && !(await hasLocalKeys(user.userId))) {
    const remote = await api.getBackup().catch(() => null);
    let error: string | undefined;
    while (remote) {
      const passphrase = await askRestore({ error });
      if (passphrase === null) break;
      try {
        await restoreBackup({ userId: user.userId, passphrase, remote, chatStorage: storage });
        restored = true;
        break;
      } catch (e) {
        error =
          e instanceof BackupError ? e.message : `Không khôi phục được: ${(e as Error).message}`;
      }
    }
  }

  // Không tạo/nạp được khóa thì không thể chat an toàn: để lỗi chặn đăng nhập.
  const bundle = await crypto.init(user);

  // Công bố khóa công khai (SC2). Lỗi mạng không chặn đăng nhập: thử lại mỗi lần kết nối.
  const keys: { state: KeyState } = { state: 'unpublished' };
  const keyListeners = new Set<(s: KeyState) => void>();
  const publishOnce = async (reclaim = false) => {
    let next: KeyState = 'ok';
    if (crypto.publishKeys) next = await crypto.publishKeys(api, { reclaim });
    else await api.putKeyBundle(bundle);
    keys.state = next;
    for (const l of keyListeners) l(next);
  };
  // Gộp các lần công bố chồng nhau, và (maxAgeMs > 0) bỏ qua nếu vừa công bố xong: lúc khởi động
  // `await publish()` và sự kiện ws "open" đến sát nhau, mỗi lần là một yêu cầu /v1/keys/status.
  let publishing: Promise<void> | null = null;
  let publishedAt = 0;
  const publish = (maxAgeMs = 0): Promise<void> => {
    if (publishing) return publishing;
    if (maxAgeMs > 0 && Date.now() - publishedAt < maxAgeMs) return Promise.resolve();
    publishing = (async () => {
      try {
        await publishOnce();
        publishedAt = Date.now();
      } catch (e) {
        console.warn('[session] không công bố được khóa:', (e as Error).message);
      } finally {
        publishing = null;
      }
    })();
    return publishing;
  };
  await publish();

  const cfg = defaultTransportConfig();
  const ws = new WsClient({
    url: cfg.wsUrl,
    getToken: () => api.tokens.getAccessToken(),
    onAuthRejected: async () => {
      try {
        await api.tokens.refresh();
        return true;
      } catch (e) {
        if (e instanceof AuthExpiredError) return false;
        return true; // lỗi tạm thời: cứ thử kết nối lại theo backoff
      }
    },
  });
  const chat = new ChatService({
    me: user,
    api,
    ws,
    crypto,
    storage,
    analyzer,
    // Ngữ cảnh người gửi cho tầng cảnh báo. Danh sách bạn chưa tải xong => không đoán quan hệ (relation: undefined).
    senderContext: (senderId) => {
      const f = useFriends.getState();
      return {
        relation: f.loaded ? (f.relation(senderId) === 'friend' ? 'friend' : 'unknown') : undefined,
        keyChanged: keyChangedWithin(user.userId, senderId, KEY_CHANGE_DAYS),
      };
    },
    onPeerKeyAccepted: (peerId) => recordKeyChange(user.userId, peerId),
  });
  const offOpen = ws.on('open', () => {
    crypto.recheckIdentities?.();
    void publish(10_000); // bổ sung prekey đã bị người khác dùng (vừa công bố xong thì bỏ qua)
  });
  const refill = setInterval(() => void publish(), 10 * 60_000);
  await chat.start();
  setAvatarApi(api);
  void syncNicknames(user.userId, api).catch((e: Error) =>
    console.warn('[session] không đồng bộ được tên gợi nhớ:', e.message),
  );

  const backup = crypto.isRealE2EE
    ? new BackupService({ userId: user.userId, api, chatStorage: storage })
    : null;
  let offBackup = () => {};
  if (backup) {
    await backup.start();
    const offChanged = chat.on('changed', () => backup.schedule());
    const offConvs = chat.on('conversations', () => backup.schedule());
    const offNames = useNicknames.subscribe(() => backup.schedule());
    offBackup = () => {
      offChanged();
      offConvs();
      offNames();
      backup.stop();
    };
  }

  const stop = () => {
    detachNicknames();
    setAvatarApi(null);
    offOpen();
    offBackup();
    clearInterval(refill);
    chat.stop();
  };

  return {
    user,
    chat,
    media: new MediaService(api),
    ws,
    crypto,
    storage,
    persistentStorage: persistent,
    analyzer,
    backup,
    restored,
    keyState: () => keys.state,
    onKeyState: (listener) => {
      keyListeners.add(listener);
      return () => keyListeners.delete(listener);
    },
    reclaimKeys: async () => {
      await publishOnce(true);
      crypto.recheckIdentities?.();
    },
    stop,
    wipe: async () => {
      stop();
      await storage.clear();
      await crypto.wipe();
      await backup?.forgetLocal();
      useNicknames.getState().clear(user.userId);
      forgetUsername(user.userId);
      forgetKeyChanges(user.userId);
    },
  };
}
