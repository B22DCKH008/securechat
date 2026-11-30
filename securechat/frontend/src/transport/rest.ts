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
  FriendLists,
  GroupMember,
  JoinApproval,
  JoinRequest,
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
  /** Tìm người có tên CHỨA từ khóa (không phân biệt hoa thường), tên bắt đầu bằng từ khóa xếp trước. */
  async searchUsers(q: string, limit = 10): Promise<{ users: UserRef[]; hasMore: boolean }> {
    const qs = new URLSearchParams({ q, limit: String(limit) });
    const r = await this.request<{ users: UserRef[] | null; hasMore: boolean }>(
      'GET',
      `/v1/users/search?${qs}`,
    );
    return { users: r.users ?? [], hasMore: r.hasMore };
  }

  // ---- bạn bè
  friends(): Promise<FriendLists> {
    return this.request('GET', '/v1/friends');
  }
  /** 'pending' = đã gửi lời mời; 'accepted' = người kia cũng đã mời => thành bạn ngay. */
  async requestFriend(userId: string): Promise<'pending' | 'accepted'> {
    return (await this.request<{ status: 'pending' | 'accepted' }>('POST', `/v1/friends/${userId}`))
      .status;
  }
  acceptFriend(userId: string): Promise<void> {
    return this.request('POST', `/v1/friends/${userId}/accept`);
  }
  /** Hủy kết bạn, hủy lời mời đã gửi, hoặc từ chối lời mời nhận được. */
  removeFriend(userId: string): Promise<void> {
    return this.request('DELETE', `/v1/friends/${userId}`);
  }

  // ---- tên gợi nhớ (theo tài khoản, đồng bộ mọi thiết bị)
  async nicknames(): Promise<Record<string, string>> {
    return (
      (await this.request<{ nicknames: Record<string, string> | null }>('GET', '/v1/nicknames'))
        .nicknames ?? {}
    );
  }
  setNickname(userId: string, nickname: string): Promise<void> {
    return this.request('PUT', `/v1/nicknames/${userId}`, { nickname });
  }

  lookupUser(username: string): Promise<UserRef> {
    return this.request('GET', `/v1/users/lookup?username=${encodeURIComponent(username)}`);
  }

  // ---- hội thoại / tin nhắn
  async listConversations(): Promise<Conversation[]> {
    return (
      (await this.request<{ conversations: Conversation[] }>('GET', '/v1/conversations'))
        .conversations ?? []
    ).map(withUsernames);
  }
  // ---- sao lưu khóa + lịch sử (đã mã hóa ở client; server chỉ giữ bản mã)
  /** null khi chưa có bản sao lưu. */
  async getBackup(): Promise<{ version: number; data: Uint8Array } | null> {
    const res = await this.raw('GET', '/v1/backup');
    if (res.status === 204 || res.status === 404) return null; // chưa có bản sao lưu
    await this.ensureOk(res);
    return {
      version: Number(res.headers.get('X-Backup-Version') ?? 0),
      data: new Uint8Array(await res.arrayBuffer()),
    };
  }
  /** `version` phải lớn hơn bản đang lưu, nếu không server trả 409 backup_stale. */
  async putBackup(version: number, data: Uint8Array): Promise<void> {
    await this.ensureOk(
      await this.raw('PUT', '/v1/backup', data, {
        'Content-Type': 'application/octet-stream',
        'X-Backup-Version': String(version),
      }),
    );
  }
  async deleteBackup(): Promise<void> {
    await this.ensureOk(await this.raw('DELETE', '/v1/backup'));
  }

  // ---- ảnh đại diện (dữ liệu hồ sơ công khai, KHÔNG mã hóa đầu-cuối)
  /**
   * 'none' = người này chưa có ảnh; 'same' = ảnh không đổi so với `etag` đã có (HTTP 304).
   */
  async getAvatar(
    userId: string,
    etag?: string,
  ): Promise<'none' | 'same' | { blob: Blob; etag: string | null }> {
    const res = await this.raw(
      'GET',
      userId.startsWith('g:')
        ? `/v1/conversations/${userId.slice(2)}/avatar` // ảnh nhóm (khóa 'g:<id>')
        : `/v1/users/${userId}/avatar`,
      undefined,
      etag ? { 'If-None-Match': etag } : {},
    );
    if (res.status === 204) return 'none';
    if (res.status === 304) return 'same';
    await this.ensureOk(res);
    return { blob: await res.blob(), etag: res.headers.get('ETag') };
  }
  async putAvatar(image: Blob): Promise<void> {
    const body = new Uint8Array(await image.arrayBuffer());
    await this.ensureOk(
      await this.raw('PUT', '/v1/me/avatar', body, { 'Content-Type': image.type || 'image/jpeg' }),
    );
  }
  async deleteAvatar(): Promise<void> {
    await this.ensureOk(await this.raw('DELETE', '/v1/me/avatar'));
  }
  /** Ảnh nhóm: chỉ chủ nhóm đổi được (server kiểm tra). */
  async putGroupAvatar(conversationId: string, image: Blob): Promise<void> {
    const body = new Uint8Array(await image.arrayBuffer());
    await this.ensureOk(
      await this.raw('PUT', `/v1/conversations/${conversationId}/avatar`, body, {
        'Content-Type': image.type || 'image/jpeg',
      }),
    );
  }
  async deleteGroupAvatar(conversationId: string): Promise<void> {
    await this.ensureOk(await this.raw('DELETE', `/v1/conversations/${conversationId}/avatar`));
  }

  private async raw(
    method: string,
    path: string,
    body?: Uint8Array,
    extra: Record<string, string> = {},
    retried = false,
  ): Promise<Response> {
    const token = await this.tokens.getAccessToken();
    if (!token) throw new ApiError(401, 'chưa đăng nhập', 'not_authenticated');
    const res = await this.fetchFn(this.base + path, {
      method,
      headers: { ...extra, Authorization: `Bearer ${token}` },
      body: body as BodyInit | undefined,
    });
    if (res.status === 401 && !retried) {
      await this.tokens.refresh(token);
      return this.raw(method, path, body, extra, true);
    }
    return res;
  }

  private async ensureOk(res: Response): Promise<void> {
    if (res.ok) return;
    let code: string | undefined;
    try {
      code = ((await res.json()) as { error?: string }).error;
    } catch {
      /* không phải JSON */
    }
    throw new ApiError(res.status, code ?? `HTTP ${res.status}`, code);
  }

  // ---- nhóm (pairwise fan-out; xem docs/be2-handoff.md)
  async createGroup(title: string, memberUserIds: string[]): Promise<Conversation> {
    return withUsernames(
      await this.request<Conversation>('POST', '/v1/conversations/group', { title, memberUserIds }),
    );
  }
  async listMembers(conversationId: string): Promise<GroupMember[]> {
    return (
      (
        await this.request<{ members: GroupMember[] | null }>(
          'GET',
          `/v1/conversations/${conversationId}/members`,
        )
      ).members ?? []
    );
  }
  /**
   * Thành viên nào cũng thêm được. Nhóm 'manual' + mình không phải chủ nhóm: người được thêm chưa vào
   * nhóm mà thành yêu cầu chờ duyệt (`pendingUserIds`).
   */
  async addMembers(
    conversationId: string,
    userIds: string[],
  ): Promise<{ members: GroupMember[]; pendingUserIds: string[] }> {
    const r = await this.request<{
      members: GroupMember[] | null;
      pendingUserIds?: string[] | null;
    }>('POST', `/v1/conversations/${conversationId}/members`, { userIds });
    return { members: r.members ?? [], pendingUserIds: r.pendingUserIds ?? [] };
  }
  async listJoinRequests(conversationId: string): Promise<JoinRequest[]> {
    return (
      (
        await this.request<{ requests: JoinRequest[] | null }>(
          'GET',
          `/v1/conversations/${conversationId}/join-requests`,
        )
      ).requests ?? []
    );
  }
  /** Chủ nhóm duyệt: người đó vào nhóm. */
  approveJoinRequest(conversationId: string, userId: string): Promise<void> {
    return this.request(
      'POST',
      `/v1/conversations/${conversationId}/join-requests/${userId}/approve`,
    );
  }
  /** Chủ nhóm từ chối yêu cầu. */
  declineJoinRequest(conversationId: string, userId: string): Promise<void> {
    return this.request('DELETE', `/v1/conversations/${conversationId}/join-requests/${userId}`);
  }
  /** Chủ nhóm đổi chế độ duyệt thành viên mới. */
  setJoinApproval(conversationId: string, joinApproval: JoinApproval): Promise<void> {
    return this.request('PUT', `/v1/conversations/${conversationId}/join-approval`, {
      joinApproval,
    });
  }
  /** Chủ nhóm xóa người khác; truyền id của chính mình để rời nhóm. */
  removeMember(conversationId: string, userId: string): Promise<void> {
    return this.request('DELETE', `/v1/conversations/${conversationId}/members/${userId}`);
  }
  renameGroup(conversationId: string, title: string): Promise<void> {
    return this.request('PATCH', `/v1/conversations/${conversationId}`, { title });
  }

  /** Id các thành viên KHÁC mình đang kết nối (tức thời, theo Redis presence của server). */
  async presence(conversationId: string): Promise<string[]> {
    return (
      (
        await this.request<{ online: string[] | null }>(
          'GET',
          `/v1/conversations/${conversationId}/presence`,
        )
      ).online ?? []
    );
  }
  async openConversation(peerUserId: string): Promise<Conversation> {
    return withUsernames(
      await this.request<Conversation>('POST', '/v1/conversations', { peerUserId }),
    );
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

/** Backend trả `participants: [{userId, username}]`; UI dùng bảng tra id -> tên. */
function withUsernames(c: Conversation): Conversation {
  if (!c.participants?.length) return c;
  const memberUsernames: Record<string, string> = { ...c.memberUsernames };
  for (const p of c.participants) if (p.username) memberUsernames[p.userId] = p.username;
  return { ...c, memberUsernames };
}
