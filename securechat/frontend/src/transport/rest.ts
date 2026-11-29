/** REST client — khớp backend/api/openapi.yaml. */
import { TokenManager, type TokenStore, MemoryTokenStore } from './tokenManager';
import type {
  Accepted,
  AttachmentDownload,
  ClaimedBundle,
  KeyStatus,
  AttachmentUpload,
  ApiMessage,
  Conversation,
  Credentials,
  PublicKeyBundle,
  SendRequest,
  SyncRequest,
  SyncResponse,
  Tokens,
  RecoveryRequest,
  UserRef,
} from './types';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** Toàn bộ body JSON lỗi (vd. attemptsBeforeLock, retryAfterSeconds). */
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  baseUrl?: string;
  tokenStore?: TokenStore;
  fetchFn?: FetchFn;
  now?: () => number;
}

interface ReqOpts {
  auth?: boolean;
  /** true = đã retry sau refresh, không retry nữa */
  retried?: boolean;
}

export class ApiClient {
  readonly tokens: TokenManager;
  private readonly base: string;
  private readonly fetchFn: FetchFn;

  constructor(opts: ApiClientOptions = {}) {
    this.base = (opts.baseUrl ?? '').replace(/\/$/, '');
    this.fetchFn = opts.fetchFn ?? ((i, init) => fetch(i, init));
    this.tokens = new TokenManager({
      store: opts.tokenStore ?? new MemoryTokenStore(),
      now: opts.now,
      refreshRequest: (refreshToken) =>
        this.request<Tokens>('POST', '/v1/auth/refresh', { refreshToken }, { auth: false }),
    });
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    opts: ReqOpts = {},
  ): Promise<T> {
    const auth = opts.auth ?? true;
    const headers: Record<string, string> = {};
    let token: string | null = null;
    if (auth) {
      token = await this.tokens.getAccessToken();
      if (!token) throw new ApiError(401, 'chưa đăng nhập', 'not_authenticated');
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    const res = await this.fetchFn(this.base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    if (res.status === 401 && auth && !opts.retried) {
      await this.tokens.refresh(token ?? undefined); // ném AuthExpiredError nếu phiên chết
      return this.request<T>(method, path, body, { ...opts, retried: true });
    }
    if (!res.ok) {
      let code: string | undefined;
      let message = `HTTP ${res.status}`;
      let data: Record<string, unknown> = {};
      try {
        const j = (await res.json()) as { error?: string; message?: string; code?: string };
        if (j && typeof j === 'object') data = j as Record<string, unknown>;
        code = j.code ?? j.error;
        message = j.message ?? j.error ?? message;
      } catch {
        /* body không phải JSON */
      }
      throw new ApiError(res.status, message, code, data);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  // ---- auth
  async register(c: Credentials): Promise<Tokens> {
    const t = await this.request<Tokens>(
      'POST',
      '/v1/auth/register',
      { deviceId: 1, ...c },
      { auth: false },
    );
    // Mã khôi phục chỉ trả về cho người gọi, không bao giờ ghi vào kho token.
    const { recoveryCode: _code, ...stored } = t;
    this.tokens.set(stored);
    return t;
  }
  async login(c: Credentials): Promise<Tokens> {
    const t = await this.request<Tokens>(
      'POST',
      '/v1/auth/login',
      { deviceId: 1, ...c },
      { auth: false },
    );
    this.tokens.set(t);
    return t;
  }
  async logout(): Promise<void> {
    try {
      await this.request<void>('POST', '/v1/auth/logout');
    } finally {
      this.tokens.clear();
    }
  }

  /** Đổi mật khẩu; sai mật khẩu hiện tại => ApiError 403 'wrong_password' (không phải 401). */
  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.request('POST', '/v1/auth/password', { currentPassword, newPassword });
  }
  /** Tạo mã khôi phục mới (mã cũ hết hiệu lực). */
  async newRecoveryCode(currentPassword: string): Promise<string> {
    return (
      await this.request<{ recoveryCode: string }>('POST', '/v1/auth/recovery-code', {
        currentPassword,
      })
    ).recoveryCode;
  }
  /** Quên mật khẩu: đặt lại bằng mã khôi phục; trả về mã khôi phục MỚI. Không đăng nhập. */
  async recover(r: RecoveryRequest): Promise<string> {
    return (
      await this.request<{ recoveryCode: string }>('POST', '/v1/auth/recover', r, { auth: false })
    ).recoveryCode;
  }

  // ---- người dùng
  /** Tìm người theo tên đăng nhập (khớp chính xác, phân biệt hoa thường); không có => 404. */
  lookupUser(username: string): Promise<UserRef> {
    return this.request('GET', `/v1/users/lookup?username=${encodeURIComponent(username)}`);
  }

  // ---- hội thoại / tin nhắn
  async listConversations(): Promise<Conversation[]> {
    return (
      (await this.request<{ conversations: Conversation[] }>('GET', '/v1/conversations'))
        .conversations ?? []
    );
  }
  openConversation(peerUserId: string): Promise<Conversation> {
    return this.request('POST', '/v1/conversations', { peerUserId });
  }
  history(conversationId: string, p: { beforeSeq?: number; limit?: number } = {}) {
    const q = new URLSearchParams();
    if (p.beforeSeq !== undefined) q.set('before_seq', String(p.beforeSeq));
    if (p.limit !== undefined) q.set('limit', String(p.limit));
    const qs = q.size ? `?${q}` : '';
    return this.request<{ messages: ApiMessage[]; nextBeforeSeq: number | null }>(
      'GET',
      `/v1/conversations/${conversationId}/messages${qs}`,
    );
  }
  /** Gửi qua REST (dự phòng khi WS không mở). Idempotent theo clientMessageId. */
  send(conversationId: string, req: SendRequest): Promise<Accepted> {
    return this.request('POST', `/v1/conversations/${conversationId}/messages`, req);
  }
  receipt(messageId: string, state: 'delivered' | 'read'): Promise<void> {
    return this.request('POST', `/v1/messages/${messageId}/receipts`, { state });
  }
  sync(req: SyncRequest): Promise<SyncResponse> {
    return this.request('POST', '/v1/sync', req);
  }

  // ---- file đính kèm (chỉ bản mã; khóa nằm trong tin E2EE)
  createAttachment(conversationId: string, sizeBytes: number): Promise<AttachmentUpload> {
    return this.request('POST', `/v1/conversations/${conversationId}/attachments`, { sizeBytes });
  }
  completeAttachment(attachmentId: string): Promise<void> {
    return this.request('POST', `/v1/attachments/${attachmentId}/complete`);
  }
  getAttachment(attachmentId: string): Promise<AttachmentDownload> {
    return this.request('GET', `/v1/attachments/${attachmentId}`);
  }

  // ---- khóa công khai (SC2)
  putKeyBundle(b: PublicKeyBundle): Promise<void> {
    return this.request('PUT', '/v1/keys/bundle', b);
  }
  getKeyStatus(): Promise<KeyStatus> {
    return this.request('GET', '/v1/keys/status');
  }
  /** Chỉ đọc identity key, không tiêu thụ prekey. */
  async getPeerIdentity(userId: string, deviceId: number): Promise<string> {
    return (
      await this.request<{ identityKey: string }>(
        'GET',
        `/v1/users/${userId}/devices/${deviceId}/identity`,
      )
    ).identityKey;
  }
  getPeerBundle(userId: string, deviceId: number): Promise<ClaimedBundle> {
    return this.request('GET', `/v1/users/${userId}/devices/${deviceId}/bundle`);
  }
}
