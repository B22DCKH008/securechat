/**
 * ChatService: điều phối gửi/nhận tin giữa transport (REST+WS), crypto, storage và AI.
 *
 * Bất biến quan trọng (xem docs backend):
 *  1. Giao hàng at-least-once  → khử trùng theo messageId; sắp xếp theo seq.
 *  2. seq liền mạch theo hội thoại → tin đến WS có seq > cursor+1 nghĩa là hụt → gọi /v1/sync, không tự bỏ qua.
 *  3. Gửi lại phải dùng ĐÚNG clientMessageId + ĐÚNG ciphertext đã lưu (nếu khác payload → 409 idempotency_conflict).
 *  4. Mỗi tin chỉ có một ciphertext → người gửi tự giữ plaintext ở local (LocalMessage.text).
 *  5. Mọi thay đổi dữ liệu của MỘT hội thoại đi qua hàng đợi tuần tự (giải mã Signal cần đúng thứ tự, tránh race
 *     giữa WS và sync).
 *  6. Receipt: gộp đơn điệu (delivered → read, không hạ), cursor receiptSeq tách biệt với cursor tin nhắn.
 */
import { refreshGroupAvatar } from '../contacts/avatars';
import { Emitter } from '../../lib/emitter';
import { base64ToBytes, bytesToBase64 } from '../../lib/base64';
import { KeyedSerialQueue } from '../../lib/serialQueue';
import { uuid } from '../../lib/uuid';
import type { CryptoProvider } from '../../crypto';
import type { ApiClient } from '../../transport/rest';
import type { WsClient } from '../../transport/ws';
import { WsClient as WsClientStatic } from '../../transport/ws';
import type { AcceptedPayload, SendPayload, SystemEvent } from '../../transport/protocol';
import type {
  ApiMessage,
  ApiReceipt,
  Conversation,
  GroupMember,
  JoinApproval,
  JoinRequest,
} from '../../transport/types';
import type { ChatStorage, LocalMessage } from '../../storage';
import { assessRisk, type RiskAnalyzer } from '../../ai';
import { contextFlags, type Relation } from '../../ai/context/context';
import {
  analyzableText,
  encodeMedia,
  encodeReaction,
  encodeText,
  isReaction,
  type MediaRef,
  type ReactionOp,
} from './content';
import {
  errorText,
  fromWsEvent,
  fromWsReceipt,
  isRetryable,
  peerOf,
  senderDevice,
  shouldFallbackToRest,
  toStoredRisk,
  upgradeStatus,
} from './model';

export interface ChatServiceDeps {
  me: { userId: string; deviceId: number };
  api: Pick<ApiClient, 'send' | 'receipt' | 'sync' | 'listConversations' | 'openConversation'> &
    Partial<
      Pick<
        ApiClient,
        | 'createGroup'
        | 'listMembers'
        | 'addMembers'
        | 'removeMember'
        | 'renameGroup'
        | 'listJoinRequests'
        | 'approveJoinRequest'
        | 'declineJoinRequest'
        | 'setJoinApproval'
      >
    >;
  ws: Pick<WsClient, 'send' | 'ack' | 'on' | 'start' | 'stop'>;
  crypto: CryptoProvider;
  storage: ChatStorage;
  /**
   * Ngữ cảnh người gửi cho tầng cảnh báo (chỉ hội thoại 1:1). `relation` không có (chưa tải xong danh sách bạn)
   * thì bỏ qua luật dựa trên quan hệ, tránh cảnh báo nhầm lúc mới mở ứng dụng.
   */
  senderContext?(senderId: string): { relation?: Relation; keyChanged: boolean };
  /** Gọi khi người dùng chấp nhận khóa mới của một người (để nhớ thời điểm đổi khóa). */
  onPeerKeyAccepted?(peerUserId: string): void;
  /** Không có => không phân tích tin nhận (risk không được ghi). */
  analyzer?: RiskAnalyzer;
  now?: () => Date;
  newId?: () => string;
  /** Số tin mỗi trang sync (backend tối đa 200). */
  syncLimit?: number;
}

type Events = {
  /** Dữ liệu của một hội thoại đổi (tin mới, trạng thái, risk...). */
  changed: { conversationId: string };
  conversations: undefined;
  error: { where: string; message: string };
};

/** Số đoạn chat và số tin mỗi đoạn được ghim (chỉ ở máy này). */
export const MAX_PINNED_CHATS = 5;
export const MAX_PINNED_MESSAGES = 3;
/** Đoạn chat trong thùng rác tự xóa vĩnh viễn (ở phía mình) sau chừng này ngày. */
export const TRASH_DAYS = 2;
export const TRASH_MS = TRASH_DAYS * 24 * 3600 * 1000;
/** Dùng lại danh sách hội thoại vừa tải trong chừng này ms (khởi động: đồng bộ, màn danh sách cùng hỏi). */
const CONV_REFRESH_REUSE_MS = 3000;
/** Gợi ý "resync" của server đến trong chừng này ms sau lượt đồng bộ lúc kết nối thì đã được bao phủ. */
const CONNECT_SYNC_COVERS_MS = 2000;
const TRASH_SWEEP_MS = 30 * 60 * 1000;

export class ChatService extends Emitter<Events> {
  private readonly queue = new KeyedSerialQueue();
  private readonly unsub: (() => void)[] = [];
  /** Receipt đến trước khi biết messageId của tin mình gửi (accepted chưa về). */
  private readonly orphanReceipts = new Map<string, 'delivered' | 'read'>();
  private syncing: Promise<void> | null = null;
  private convRefresh: Promise<Conversation[]> | null = null;
  private convRefreshedAt = 0;
  private connectSyncAt = 0;
  private syncAgain = false;
  private started = false;
  private convCache = new Map<string, Conversation>();
  private readonly now: () => Date;
  private readonly newId: () => string;

  constructor(private readonly d: ChatServiceDeps) {
    super();
    this.now = d.now ?? (() => new Date());
    this.newId = d.newId ?? uuid;
  }

  // ---------------------------------------------------------------- vòng đời
  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    for (const c of await this.d.storage.listConversations()) this.convCache.set(c.id, c);
    await this.initSeenFlags();
    // Dọn thùng rác: ngay khi mở và định kỳ (chỉ chạy khi ứng dụng đang mở).
    const sweep = () => void this.purgeExpiredTrash().catch((e) => this.fail('trash', e));
    sweep();
    const sweepTimer = setInterval(sweep, TRASH_SWEEP_MS);
    this.unsub.push(() => clearInterval(sweepTimer));
    this.unsub.push(
      this.d.ws.on('open', () => {
        void this.onConnected();
      }),
      this.d.ws.on('message', (ev) => {
        const m = fromWsEvent(ev);
        // Hội thoại do NGƯỜI KHÁC mở: tải lại danh sách để nó hiện ngay.
        if (!this.convCache.has(m.conversationId))
          void this.refreshConversations().catch((e) => this.fail('ws.conversation', e));
        void this.queue
          .run(m.conversationId, () => this.ingest(m.conversationId, [m], false))
          .catch((e) => this.fail('ws.message', e));
      }),
      this.d.ws.on('receipt', (r) => {
        const rc = fromWsReceipt(r);
        void this.queue
          .run(rc.conversationId, () => this.applyReceipts(rc.conversationId, [rc]))
          .catch((e) => this.fail('ws.receipt', e));
      }),
      this.d.ws.on('resync', () => {
        // Server luôn nhắn "resync" ngay sau khi kết nối; lượt đồng bộ của onConnected (bắt đầu SAU lúc
        // server gửi gợi ý đó) đã bao phủ nên bỏ qua, tránh gọi /v1/sync hai lần lúc khởi động.
        if (Date.now() - this.connectSyncAt < CONNECT_SYNC_COVERS_MS) return;
        void this.syncAll().catch((e) => this.fail('resync', e));
      }),
    );
    this.d.ws.start();
  }

  stop(): void {
    this.started = false;
    for (const u of this.unsub.splice(0)) u();
    this.d.ws.stop();
  }

  private fail(where: string, e: unknown) {
    this.emit('error', { where, message: errorText(e) });
  }

  private async onConnected(): Promise<void> {
    this.connectSyncAt = Date.now();
    try {
      await this.syncAll();
      await this.retryPending();
      // Thay cho nút "Thử giải mã lại": mỗi lần kết nối, thử lại các tin đến còn giữ bản mã
      // (lỗi tạm thời đã qua). Tin mã hóa cho khóa cũ sẽ vẫn lỗi và giữ nguyên lý do.
      for (const c of this.convCache.values()) await this.retryDecrypt(c.id);
    } catch (e) {
      this.fail('connect', e);
    }
  }

  // ---------------------------------------------------------------- hội thoại
  async listConversations(): Promise<Conversation[]> {
    return this.d.storage.listConversations();
  }

  /**
   * Tải danh sách hội thoại từ server. Các lần gọi chồng nhau được gộp thành một yêu cầu; `maxAgeMs` > 0
   * cho phép dùng lại kết quả vừa tải (lúc khởi động có ba nơi cùng hỏi). Gọi với `maxAgeMs = 0` (mặc
   * định) luôn đảm bảo dữ liệu mới hơn lúc gọi: nếu đang có lượt tải dở thì chờ xong rồi tải lại.
   */
  async refreshConversations(maxAgeMs = 0): Promise<Conversation[]> {
    if (maxAgeMs > 0) {
      if (this.convRefresh) return this.convRefresh;
      if (Date.now() - this.convRefreshedAt < maxAgeMs) return [...this.convCache.values()];
    } else if (this.convRefresh) {
      await this.convRefresh.catch(() => undefined); // lượt đang chạy có thể đã bắt đầu trước thay đổi
      if (this.convRefresh) return this.convRefresh; // người khác đã bắt đầu lượt mới sau khi ta chờ
    }
    const run = this.loadConversations()
      .then((list) => {
        this.convRefreshedAt = Date.now();
        return list;
      })
      .finally(() => {
        if (this.convRefresh === run) this.convRefresh = null;
      });
    this.convRefresh = run;
    return run;
  }

  private async loadConversations(): Promise<Conversation[]> {
    const list = await this.d.api.listConversations();
    const seen = new Set<string>();
    for (const c of list) {
      seen.add(c.id);
      // Giữ tên đã biết của người cũ (vd. đã rời nhóm) để tin hệ thống vẫn hiện đúng tên.
      const prev = this.convCache.get(c.id);
      let next: Conversation = prev?.memberUsernames
        ? { ...c, memberUsernames: { ...prev.memberUsernames, ...c.memberUsernames } }
        : c;
      // Dữ liệu chỉ có ở máy này (ghim, ẩn) không có trên server: phải giữ lại khi trộn.
      if (prev?.pinnedAt) next = { ...next, pinnedAt: prev.pinnedAt };
      if (prev?.hiddenAt) next = { ...next, hiddenAt: prev.hiddenAt };
      if (prev?.trashedAt) next = { ...next, trashedAt: prev.trashedAt };
      if (prev?.pinnedMessageIds?.length)
        next = { ...next, pinnedMessageIds: prev.pinnedMessageIds };
      this.convCache.set(c.id, next);
      await this.d.storage.putConversation(next);
    }
    // Nhóm không còn trong danh sách => mình đã rời hoặc bị xóa: giữ lịch sử, chặn gửi.
    for (const c of this.convCache.values()) {
      if (c.kind === 'group' && !seen.has(c.id) && !c.left) await this.markLeft(c.id);
    }
    this.emit('conversations', undefined);
    return list;
  }

  private async markLeft(conversationId: string): Promise<void> {
    const c = this.convCache.get(conversationId);
    if (!c || c.left) return;
    const next = { ...c, left: true };
    this.convCache.set(c.id, next);
    await this.d.storage.putConversation(next);
  }

  // ---------------------------------------------------------------- nhóm
  private groupApi() {
    const a = this.d.api;
    if (!a.createGroup || !a.listMembers || !a.addMembers || !a.removeMember || !a.renameGroup)
      throw new Error('API nhóm không khả dụng');
    return a as Required<
      Pick<ApiClient, 'createGroup' | 'listMembers' | 'addMembers' | 'removeMember' | 'renameGroup'>
    >;
  }

  /** Tạo nhóm; mình là chủ nhóm. `usernames` (nếu biết) giúp hiện tên ngay. */
  async createGroup(
    title: string,
    members: { userId: string; username?: string }[],
  ): Promise<Conversation> {
    const created = await this.groupApi().createGroup(
      title,
      members.map((m) => m.userId),
    );
    const names: Record<string, string> = { ...created.memberUsernames };
    for (const m of members) if (m.username && !names[m.userId]) names[m.userId] = m.username;
    const c: Conversation = { ...created, memberUsernames: names };
    this.convCache.set(c.id, c);
    await this.d.storage.putConversation(c);
    this.emit('conversations', undefined);
    this.syncSoon();
    return c;
  }

  /**
   * Server không đẩy tin hệ thống về cho chính người thực hiện (tạo nhóm, thêm/xóa, đổi tên), nên
   * đồng bộ ngay để tin đó hiện ra và cursor không bị hụt.
   */
  private syncSoon(): void {
    void this.syncAll().catch((e) => this.fail('group.sync', e));
  }

  /** Danh sách thành viên mới nhất từ server; đồng thời cập nhật hội thoại đã lưu. */
  async groupMembers(conversationId: string): Promise<GroupMember[]> {
    const members = await this.groupApi().listMembers(conversationId);
    await this.applyMembers(conversationId, members);
    return members;
  }

  private async applyMembers(conversationId: string, members: GroupMember[]): Promise<void> {
    const c = this.convCache.get(conversationId);
    if (!c) return;
    const names = { ...c.memberUsernames };
    for (const m of members) if (m.username) names[m.userId] = m.username;
    const next: Conversation = {
      ...c,
      members: members.map((m) => m.userId),
      memberUsernames: names,
    };
    this.convCache.set(c.id, next);
    await this.d.storage.putConversation(next);
    this.emit('conversations', undefined);
  }

  /**
   * Thêm người vào nhóm. Trả id những người CHƯA vào mà đang chờ chủ nhóm duyệt (nhóm 'manual' và
   * mình không phải chủ nhóm); rỗng nghĩa là tất cả đã vào nhóm.
   */
  async addGroupMembers(
    conversationId: string,
    users: { userId: string; username?: string }[],
  ): Promise<string[]> {
    const { members, pendingUserIds } = await this.groupApi().addMembers(
      conversationId,
      users.map((u) => u.userId),
    );
    const named = members.map((m) => ({
      ...m,
      username: m.username ?? users.find((u) => u.userId === m.userId)?.username,
    }));
    await this.applyMembers(conversationId, named);
    await this.rememberNames(conversationId, users);
    this.syncSoon();
    return pendingUserIds;
  }

  // ---------------------------------------------------------------- duyệt thành viên mới
  private joinApi() {
    const a = this.d.api;
    if (!a.listJoinRequests || !a.approveJoinRequest || !a.declineJoinRequest || !a.setJoinApproval)
      throw new Error('API duyệt thành viên không khả dụng');
    return a as Required<
      Pick<
        ApiClient,
        'listJoinRequests' | 'approveJoinRequest' | 'declineJoinRequest' | 'setJoinApproval'
      >
    >;
  }

  /** true khi mình đã rời / bị xóa khỏi hội thoại (đọc từ bộ nhớ đệm, không gọi mạng). */
  hasLeft(conversationId: string): boolean {
    return this.convCache.get(conversationId)?.left === true;
  }

  /** Yêu cầu đang chờ duyệt; ghi nhớ tên đăng nhập để tin hệ thống hiện được tên người chờ. */
  async joinRequests(conversationId: string): Promise<JoinRequest[]> {
    const reqs = await this.joinApi().listJoinRequests(conversationId);
    await this.rememberNames(conversationId, reqs);
    return reqs;
  }

  async approveJoin(conversationId: string, userId: string): Promise<void> {
    await this.joinApi().approveJoinRequest(conversationId, userId);
    await this.groupMembers(conversationId);
    this.syncSoon();
  }

  async declineJoin(conversationId: string, userId: string): Promise<void> {
    await this.joinApi().declineJoinRequest(conversationId, userId);
    this.syncSoon();
  }

  async setJoinApproval(conversationId: string, mode: JoinApproval): Promise<void> {
    await this.joinApi().setJoinApproval(conversationId, mode);
    await this.applyJoinApproval(conversationId, mode);
    this.syncSoon();
  }

  private async applyJoinApproval(conversationId: string, mode: JoinApproval): Promise<void> {
    const c = this.convCache.get(conversationId);
    if (!c || c.joinApproval === mode) return;
    const next = { ...c, joinApproval: mode };
    this.convCache.set(c.id, next);
    await this.d.storage.putConversation(next);
    this.emit('conversations', undefined);
  }

  /**
   * Thêm tên đăng nhập (kể cả người chưa là thành viên, vd. đang chờ duyệt) vào bảng tên của nhóm.
   * An toàn: danh sách thành viên lấy từ `members`, bảng tên chỉ để hiển thị.
   */
  private async rememberNames(
    conversationId: string,
    users: { userId: string; username?: string }[],
  ): Promise<void> {
    const c = this.convCache.get(conversationId);
    if (!c) return;
    const add = users.filter((u) => u.username && c.memberUsernames?.[u.userId] !== u.username);
    if (add.length === 0) return;
    const names = { ...c.memberUsernames };
    for (const u of add) names[u.userId] = u.username!;
    const next = { ...c, memberUsernames: names };
    this.convCache.set(c.id, next);
    await this.d.storage.putConversation(next);
    this.emit('conversations', undefined);
  }

  async removeGroupMember(conversationId: string, userId: string): Promise<void> {
    await this.groupApi().removeMember(conversationId, userId);
    if (userId === this.d.me.userId) {
      await this.markLeft(conversationId);
      this.emit('conversations', undefined);
      this.emit('changed', { conversationId });
    } else {
      await this.groupMembers(conversationId);
      this.syncSoon();
    }
  }

  leaveGroup(conversationId: string): Promise<void> {
    return this.removeGroupMember(conversationId, this.d.me.userId);
  }

  async renameGroup(conversationId: string, title: string): Promise<void> {
    await this.groupApi().renameGroup(conversationId, title);
    const c = this.convCache.get(conversationId);
    if (c) {
      const next = { ...c, title };
      this.convCache.set(c.id, next);
      await this.d.storage.putConversation(next);
      this.emit('conversations', undefined);
    }
    this.syncSoon();
  }

  /**
   * Mở (hoặc tạo) hội thoại 1:1 với người dùng `peerUserId` (UUID). `peerUsername` (nếu biết,
   * vd. vừa tìm theo tên) được giữ lại vì API mở hội thoại không trả tên thành viên.
   */
  async openWith(peerUserId: string, peerUsername?: string): Promise<Conversation> {
    const opened = await this.d.api.openConversation(peerUserId);
    const names = {
      ...this.convCache.get(opened.id)?.memberUsernames,
      ...opened.memberUsernames,
      ...(peerUsername ? { [peerUserId]: peerUsername } : {}),
    };
    let c: Conversation = Object.keys(names).length
      ? { ...opened, memberUsernames: names }
      : opened;
    // Giữ ghim cục bộ; mở lại đoạn chat đã xóa thì cho hiện lại (hiddenAt bị bỏ).
    const prev = this.convCache.get(c.id);
    if (prev?.pinnedAt) c = { ...c, pinnedAt: prev.pinnedAt };
    if (prev?.pinnedMessageIds?.length) c = { ...c, pinnedMessageIds: prev.pinnedMessageIds };
    this.convCache.set(c.id, c);
    await this.d.storage.putConversation(c);
    this.emit('conversations', undefined);
    return c;
  }

  private async conversation(id: string): Promise<Conversation> {
    const hit = this.convCache.get(id);
    if (hit) return hit;
    await this.refreshConversations();
    const c = this.convCache.get(id);
    if (!c) throw new Error(`không tìm thấy hội thoại ${id}`);
    return c;
  }

  /** Tin để hiển thị: không gồm tin mình đã xóa ở phía mình. */
  async messages(conversationId: string): Promise<LocalMessage[]> {
    return (await this.d.storage.listMessages(conversationId)).filter((m) => !m.deleted);
  }

  // ---------------------------------------------------------------- ghim và xóa (chỉ ở máy này)
  // Mọi thao tác dưới đây chỉ đổi dữ liệu CỤC BỘ: không gửi gì lên server, không ảnh hưởng người kia, và không
  // đụng tới khóa Signal hay mốc đồng bộ (cursor). Bản sao lưu mã hóa mang theo ghim, ẩn và dấu đã xóa.

  private async updateConversation(
    conversationId: string,
    patch: Partial<Conversation>,
  ): Promise<void> {
    const c = await this.conversation(conversationId);
    const next: Conversation = { ...c, ...patch };
    for (const k of Object.keys(next) as (keyof Conversation)[]) {
      if (next[k] === undefined) delete next[k];
    }
    this.convCache.set(next.id, next);
    await this.d.storage.putConversation(next);
    this.emit('conversations', undefined);
  }

  /** Ghim hoặc bỏ ghim đoạn chat (lên đầu danh sách). Tối đa MAX_PINNED_CHATS đoạn. */
  async pinChat(conversationId: string, pinned: boolean): Promise<void> {
    if (pinned) {
      const already = [...this.convCache.values()].filter(
        (c) => c.pinnedAt && !c.hiddenAt && !c.trashedAt,
      );
      if (!this.convCache.get(conversationId)?.pinnedAt && already.length >= MAX_PINNED_CHATS)
        throw new Error(`Chỉ ghim được tối đa ${MAX_PINNED_CHATS} đoạn chat`);
    }
    await this.updateConversation(conversationId, {
      pinnedAt: pinned ? this.now().toISOString() : undefined,
    });
  }

  /** Ghim hoặc bỏ ghim một tin trong đoạn chat. Tối đa MAX_PINNED_MESSAGES tin mỗi đoạn. */
  async pinMessage(conversationId: string, id: string, pinned: boolean): Promise<void> {
    const c = await this.conversation(conversationId);
    const cur = (c.pinnedMessageIds ?? []).filter((x) => x !== id);
    if (pinned) {
      const m = await this.d.storage.getMessage(id);
      if (!m || m.conversationId !== conversationId || m.deleted || m.system)
        throw new Error('Không ghim được tin này');
      if (cur.length >= MAX_PINNED_MESSAGES)
        throw new Error(`Chỉ ghim được tối đa ${MAX_PINNED_MESSAGES} tin mỗi đoạn chat`);
      cur.push(id);
    }
    await this.updateConversation(conversationId, {
      pinnedMessageIds: cur.length ? cur : undefined,
    });
  }

  /** Bỏ nội dung và mọi thứ nhạy cảm của một tin, chỉ giữ dấu để tin gửi lại không hiện lại. */
  private tombstone(m: LocalMessage): LocalMessage {
    return {
      id: m.id,
      clientMessageId: m.clientMessageId,
      ...(m.messageId ? { messageId: m.messageId } : {}),
      conversationId: m.conversationId,
      ...(m.seq !== undefined ? { seq: m.seq } : {}),
      senderId: m.senderId,
      direction: m.direction,
      text: null,
      status: m.status,
      createdAt: m.createdAt,
      ...(m.system ? { system: m.system } : {}),
      seen: true,
      deleted: true,
    };
  }

  /** Xóa một tin ở phía mình. Tin đang gửi dở thì chưa xóa được; tin gửi lỗi thì xóa luôn là hủy việc gửi. */
  async deleteMessage(conversationId: string, id: string): Promise<void> {
    await this.queue.run(conversationId, async () => {
      const m = await this.d.storage.getMessage(id);
      if (!m || m.conversationId !== conversationId || m.deleted) return;
      if (m.status === 'sending') throw new Error('Tin đang được gửi, hãy thử lại sau giây lát');
      await this.d.storage.putMessage(this.tombstone(m));
      const c = this.convCache.get(conversationId);
      if (c?.pinnedMessageIds?.includes(id)) {
        await this.pinMessage(conversationId, id, false);
      }
      this.emit('changed', { conversationId });
    });
  }

  /**
   * Chuyển đoạn chat vào thùng rác (ở phía mình): ẩn khỏi danh sách và bỏ ghim đoạn chat, nhưng GIỮ nguyên tin
   * nhắn để khôi phục được. Sau TRASH_DAYS ngày tự xóa vĩnh viễn (`purgeExpiredTrash`). Người kia không biết gì.
   * Nếu họ nhắn tiếp, đoạn chat tự quay lại (kèm lịch sử, tin mới là tin chưa đọc).
   */
  async trashChat(conversationId: string): Promise<void> {
    await this.updateConversation(conversationId, {
      trashedAt: this.now().toISOString(),
      pinnedAt: undefined,
    });
    this.emit('changed', { conversationId });
  }

  /** Đưa đoạn chat từ thùng rác trở lại danh sách, đủ lịch sử. */
  async restoreChat(conversationId: string): Promise<void> {
    await this.updateConversation(conversationId, { trashedAt: undefined });
    this.emit('changed', { conversationId });
  }

  /** Các đoạn chat trong thùng rác, xóa sớm nhất lên trước. */
  async trashedChats(): Promise<Conversation[]> {
    return [...this.convCache.values()]
      .filter((c) => c.trashedAt && !c.hiddenAt)
      .sort((x, y) => x.trashedAt!.localeCompare(y.trashedAt!));
  }

  /**
   * Xóa vĩnh viễn đoạn chat ở phía mình: bỏ nội dung mọi tin (chỉ giữ dấu), bỏ ghim, ẩn khỏi danh sách và thùng
   * rác. Đoạn chat vẫn còn trên server nên sẽ hiện lại (với lịch sử trống) khi có tin mới. Giữ nguyên cursor để
   * tin cũ không bị tải lại, và không đụng tới khóa Signal.
   */
  async deleteChatForever(conversationId: string): Promise<void> {
    await this.queue.run(conversationId, async () => {
      const all = await this.d.storage.listMessages(conversationId);
      if (all.some((m) => !m.deleted && m.status === 'sending'))
        throw new Error('Có tin đang được gửi, hãy thử lại sau giây lát');
      for (const m of all) {
        if (!m.deleted) await this.d.storage.putMessage(this.tombstone(m));
      }
      await this.updateConversation(conversationId, {
        hiddenAt: this.now().toISOString(),
        trashedAt: undefined,
        pinnedAt: undefined,
        pinnedMessageIds: undefined,
      });
      this.emit('changed', { conversationId });
    });
  }

  /** Xóa vĩnh viễn mọi đoạn chat trong thùng rác đã quá TRASH_DAYS ngày. Trả về số đoạn đã xóa. */
  async purgeExpiredTrash(): Promise<number> {
    const cutoff = this.now().getTime() - TRASH_MS;
    let n = 0;
    for (const c of await this.trashedChats()) {
      if (new Date(c.trashedAt!).getTime() > cutoff) continue;
      try {
        await this.deleteChatForever(c.id);
        n++;
      } catch {
        /* còn tin đang gửi dở: để lần dọn sau */
      }
    }
    return n;
  }

  /** Có tin mới trong đoạn chat đã xóa hoặc trong thùng rác: cho hiện lại trong danh sách. */
  private async unhide(conversationId: string): Promise<void> {
    const c = this.convCache.get(conversationId);
    if (!c?.hiddenAt && !c?.trashedAt) return;
    await this.updateConversation(conversationId, { hiddenAt: undefined, trashedAt: undefined });
  }

  // ---------------------------------------------------------------- gửi
  /** Mã hóa, lưu cục bộ rồi gửi. Trả về bản ghi local ngay khi đã lưu (trước khi server nhận). */
  sendText(
    conversationId: string,
    text: string,
    risk?: LocalMessage['risk'],
  ): Promise<LocalMessage> {
    return this.sendContent(conversationId, encodeText(text), risk);
  }

  /** File phải được upload trước (MediaService.upload); khóa file đi trong nội dung được mã hóa. */
  sendMedia(conversationId: string, media: MediaRef): Promise<LocalMessage> {
    return this.sendContent(conversationId, encodeMedia(media));
  }

  /** Reaction là một tin E2EE thường: đi qua đúng đường gửi, retry và đồng bộ của tin chữ. */
  sendReaction(
    conversationId: string,
    targetMessageId: string,
    emoji: string,
    op: ReactionOp = 'add',
  ): Promise<LocalMessage> {
    return this.sendContent(conversationId, encodeReaction(targetMessageId, emoji, op));
  }

  /**
   * Mã hóa cho mọi người nhận. 1:1: một bản. Nhóm: mỗi thành viên khác mình một bản qua phiên Signal 1:1
   * sẵn có (pairwise fan-out); server yêu cầu ĐÚNG một bản cho mỗi thành viên hiện tại.
   */
  private async encryptFor(
    conv: Conversation,
    text: string,
  ): Promise<NonNullable<LocalMessage['pending']>> {
    if (conv.kind !== 'group') {
      const peerId = peerOf(conv.members, this.d.me.userId);
      if (!peerId) throw new Error('hội thoại không có người nhận');
      const enc = await this.d.crypto.encrypt({ userId: peerId, deviceId: 1 }, text);
      return { ciphertext: bytesToBase64(enc.ciphertext), protocolMeta: enc.protocolMeta };
    }
    const others = conv.members.filter((u) => u !== this.d.me.userId);
    if (others.length === 0) throw new Error('nhóm chưa có thành viên nào khác');
    const ciphertexts = [];
    for (const userId of others) {
      const enc = await this.d.crypto.encrypt({ userId, deviceId: 1 }, text);
      ciphertexts.push({
        recipientId: userId,
        deviceId: 1,
        ciphertext: bytesToBase64(enc.ciphertext),
        protocolMeta: enc.protocolMeta,
      });
    }
    return { ciphertext: '', protocolMeta: {}, ciphertexts };
  }

  /** `text` là nội dung đã mã hóa định dạng (content.ts), cũng là thứ được lưu cục bộ. */
  private async sendContent(
    conversationId: string,
    text: string,
    risk?: LocalMessage['risk'],
  ): Promise<LocalMessage> {
    const conv = await this.conversation(conversationId);
    if (conv.left) throw new Error('Bạn không còn ở trong nhóm này');
    if (conv.kind !== 'group' && !peerOf(conv.members, this.d.me.userId))
      throw new Error('hội thoại không có người nhận');

    const id = this.newId();
    const msg = await this.queue.run(conversationId, async () => {
      const m: LocalMessage = {
        id,
        clientMessageId: id,
        conversationId,
        senderId: this.d.me.userId,
        direction: 'out',
        text,
        status: 'sending',
        createdAt: this.now().toISOString(),
        risk,
      };
      try {
        m.pending = await this.encryptFor(conv, text);
        WsClientStatic.validate(this.payloadOf(m)); // quá lớn => lỗi vĩnh viễn, không tốn mạng
      } catch (e) {
        m.status = 'failed';
        m.error = errorText(e);
        if (m.pending) m.pending.permanentFailure = true;
      }
      await this.d.storage.putMessage(m);
      this.emit('changed', { conversationId });
      return m;
    });
    if (msg.status === 'sending') void this.transmit(msg.id);
    return msg;
  }

  /** Thử lại một tin gửi lỗi. Dùng lại đúng ciphertext đã lưu. */
  async retry(id: string): Promise<void> {
    const m = await this.d.storage.getMessage(id);
    if (!m || m.direction !== 'out' || m.messageId) return;
    if (m.pending?.permanentFailure) return;
    if (!m.pending) {
      // lần mã hóa trước thất bại: mã hóa lại (chưa có gì gửi đi nên không vi phạm idempotency)
      const conv = await this.conversation(m.conversationId);
      if (m.text === null || conv.left) return;
      const encrypted = await this.queue.run(m.conversationId, async () => {
        try {
          m.pending = await this.encryptFor(conv, m.text!);
          m.status = 'sending';
          m.error = undefined;
        } catch (e) {
          m.error = errorText(e);
        }
        await this.d.storage.putMessage(m);
        this.emit('changed', { conversationId: m.conversationId });
        return m.pending !== undefined;
      });
      if (!encrypted) return;
    } else {
      m.status = 'sending';
      m.error = undefined;
      await this.d.storage.putMessage(m);
      this.emit('changed', { conversationId: m.conversationId });
    }
    await this.transmit(id);
  }

  // ---------------------------------------------------------------- bảo mật
  private async peerRef(conversationId: string) {
    const conv = await this.conversation(conversationId);
    const userId = peerOf(conv.members, this.d.me.userId);
    if (!userId) throw new Error('hội thoại không có người nhận');
    return { userId, deviceId: 1 };
  }

  /** Mọi người mình mã hóa cho trong hội thoại (1:1: một người; nhóm: các thành viên khác). */
  private async peerRefs(conversationId: string) {
    const conv = await this.conversation(conversationId);
    if (conv.kind !== 'group') return [await this.peerRef(conversationId)];
    return conv.members
      .filter((u) => u !== this.d.me.userId)
      .map((userId) => ({ userId, deviceId: 1 }));
  }

  /**
   * null khi mô-đun mã hóa không có khóa thật. Nhóm: trả về người đầu tiên có khóa mới đang chờ xác
   * nhận (để hiện cảnh báo), không có thì không có mã chung để so.
   */
  async safetyInfo(conversationId: string) {
    const fn = this.d.crypto.safetyInfo?.bind(this.d.crypto);
    if (!fn) return null;
    const conv = await this.conversation(conversationId);
    if (conv.kind !== 'group') return fn(await this.peerRef(conversationId));
    for (const peer of await this.peerRefs(conversationId)) {
      const info = await fn(peer);
      if (info.pending) return { ...info, userId: peer.userId };
    }
    return { current: null, pending: null };
  }

  /**
   * Người dùng đã đối chiếu và chấp nhận mã an toàn mới. Giải mã lại tin đang chờ và gửi lại tin chưa
   * mã hóa được. Tin đã gửi vào phiên cũ KHÔNG được mã hóa lại (server đã có bản đó).
   */
  async trustPeer(conversationId: string, safetyNumber: string): Promise<void> {
    const conv = await this.conversation(conversationId);
    if (conv.kind !== 'group') {
      const peer = await this.peerRef(conversationId);
      await this.d.crypto.acceptIdentity?.(peer, safetyNumber);
      this.d.onPeerKeyAccepted?.(peer.userId);
    } else {
      // Nhóm: tìm đúng thành viên có mã mới khớp với mã người dùng vừa xác nhận.
      for (const peer of await this.peerRefs(conversationId)) {
        const info = await this.d.crypto.safetyInfo?.(peer);
        if (info?.pending === safetyNumber) {
          await this.d.crypto.acceptIdentity?.(peer, safetyNumber);
          this.d.onPeerKeyAccepted?.(peer.userId);
          break;
        }
      }
    }
    await this.retryDecrypt(conversationId);
    for (const m of await this.d.storage.listMessages(conversationId)) {
      if (m.direction === 'out' && m.status === 'failed' && !m.pending) await this.retry(m.id);
    }
    this.emit('changed', { conversationId });
  }

  /** Thử giải mã lại, theo thứ tự seq, các tin đến còn giữ ciphertext. */
  retryDecrypt(conversationId: string): Promise<void> {
    return this.queue.run(conversationId, async () => {
      for (const m of await this.d.storage.listMessages(conversationId)) {
        if (m.direction !== 'in' || m.status !== 'undecryptable' || !m.sealed) continue;
        const peer = { userId: m.senderId, deviceId: senderDevice(m.sealed.protocolMeta) };
        const bytes = base64ToBytes(m.sealed.ciphertext);
        let text: string;
        try {
          text = await this.d.crypto.decrypt(peer, bytes, m.sealed.protocolMeta);
        } catch (e) {
          await this.d.storage.putMessage({ ...m, error: errorText(e) });
          continue;
        }
        const next: LocalMessage = { ...m, text, status: 'received', error: undefined };
        delete next.sealed;
        // Mặc định "chưa xét" cho tới khi AI ghi kết quả: tin chưa xét không được trông như đã quét sạch.
        if (analyzableText(text) !== null) next.risk = { level: 'unknown', pendingAt: Date.now() };
        await this.d.storage.putMessage(next);
        await this.d.crypto.confirmDecrypted?.(peer, bytes);
        if (!isReaction(text)) void this.sendReceipt(m.messageId!, 'delivered');
        const scannable = analyzableText(text);
        if (scannable !== null) void this.analyzeIncoming(next.id, conversationId, scannable);
      }
      this.emit('changed', { conversationId });
    });
  }

  /** Gửi lại mọi tin còn chờ (sau khi kết nối lại), theo thứ tự tạo. */
  async retryPending(): Promise<void> {
    for (const m of await this.d.storage.listPending()) {
      if (m.pending) await this.transmit(m.id);
    }
  }

  private payloadOf(m: LocalMessage): SendPayload {
    const p = m.pending!;
    const base = {
      clientMessageId: m.clientMessageId,
      conversationId: m.conversationId,
      protocolMeta: p.protocolMeta,
      clientCreatedAt: m.createdAt,
    };
    return p.ciphertexts
      ? { ...base, ciphertexts: p.ciphertexts }
      : { ...base, ciphertext: p.ciphertext };
  }

  private async sendOnce(payload: SendPayload): Promise<AcceptedPayload> {
    try {
      return await this.d.ws.send(payload);
    } catch (e) {
      if (!shouldFallbackToRest(e)) throw e;
      const r = await this.d.api.send(payload.conversationId, {
        clientMessageId: payload.clientMessageId,
        ...(payload.ciphertexts
          ? { ciphertexts: payload.ciphertexts }
          : { ciphertext: payload.ciphertext }),
        protocolMeta: payload.protocolMeta,
        clientCreatedAt: payload.clientCreatedAt,
      });
      return { ...r, state: 'accepted' };
    }
  }

  private async transmit(id: string): Promise<void> {
    const m = await this.d.storage.getMessage(id);
    if (!m?.pending || m.messageId) return;
    try {
      let acc: AcceptedPayload | undefined;
      for (let attempt = 0; ; attempt++) {
        const cur = await this.d.storage.getMessage(id);
        if (!cur?.pending || cur.messageId) return;
        try {
          acc = await this.sendOnce(this.payloadOf(cur));
          break;
        } catch (e) {
          // Nhóm đổi thành viên giữa chừng: server KHÔNG lưu gì, nên mã hóa lại cho danh sách mới và
          // gửi lại cùng clientMessageId là an toàn.
          if (!isMembershipChanged(e) || !cur.pending.ciphertexts || attempt >= 2) throw e;
          await this.groupMembers(cur.conversationId);
          const conv = await this.conversation(cur.conversationId);
          if (conv.left || cur.text === null) throw e;
          await this.queue.run(cur.conversationId, async () => {
            const again = await this.d.storage.getMessage(id);
            if (!again?.pending || again.messageId) return;
            again.pending = await this.encryptFor(conv, again.text!);
            await this.d.storage.putMessage(again);
          });
        }
      }
      if (!acc) return;
      const accepted = acc;
      await this.queue.run(m.conversationId, () => this.onAccepted(id, accepted));
    } catch (e) {
      await this.queue.run(m.conversationId, async () => {
        const cur = await this.d.storage.getMessage(id);
        if (!cur || cur.messageId) return; // đã được nhận bởi đường khác (echo/sync)
        cur.status = 'failed';
        cur.error = errorText(e);
        if (cur.pending && !isRetryable(e)) cur.pending.permanentFailure = true;
        await this.d.storage.putMessage(cur);
        this.emit('changed', { conversationId: cur.conversationId });
      });
    }
  }

  private async onAccepted(id: string, acc: AcceptedPayload): Promise<void> {
    const m = await this.d.storage.getMessage(id);
    if (!m) return;
    m.messageId = acc.messageId;
    m.seq = acc.seq;
    m.status = upgradeStatus(
      m.status === 'sending' || m.status === 'failed' ? 'sent' : m.status,
      'sent',
    );
    m.error = undefined;
    delete m.pending;
    const orphan = this.orphanReceipts.get(acc.messageId);
    if (orphan) {
      m.status = upgradeStatus(m.status, orphan);
      this.orphanReceipts.delete(acc.messageId);
    }
    await this.d.storage.putMessage(m);
    await this.advanceCursorIfContiguous(m.conversationId, acc.seq);
    this.emit('changed', { conversationId: m.conversationId });
  }

  private async advanceCursorIfContiguous(conversationId: string, seq: number): Promise<void> {
    const { seq: cur } = await this.d.storage.getCursor(conversationId);
    if (seq === cur + 1) await this.d.storage.setCursor(conversationId, { seq });
    else if (seq > cur + 1) void this.syncAll().catch((e) => this.fail('gap', e)); // tin người khác chen giữa
  }

  // ---------------------------------------------------------------- nhận
  /**
   * Xử lý lô tin (đã chạy trong hàng đợi của hội thoại).
   * fromSync=true: server đã trả đúng thứ tự từ cursor nên tin nào cũng xử lý được.
   * fromSync=false (WS): chỉ nhận seq == cursor+1; thấp hơn là trùng, cao hơn là hụt → sync.
   */
  private async ingest(
    conversationId: string,
    batch: ApiMessage[],
    fromSync: boolean,
  ): Promise<void> {
    const sorted = [...batch].sort((a, b) => a.seq - b.seq);
    let { seq: cursor } = await this.d.storage.getCursor(conversationId);
    let gap = false;
    for (const m of sorted) {
      if (m.seq <= cursor) {
        // đã có (trùng do at-least-once) — nhưng nếu là tin của mình mà chưa ghép messageId thì ghép
        await this.mergeOwnEcho(m);
        continue;
      }
      if (!fromSync && m.seq > cursor + 1) {
        gap = true;
        break;
      }
      await this.processOne(m);
      cursor = m.seq;
      await this.d.storage.setCursor(conversationId, { seq: cursor });
    }
    this.emit('changed', { conversationId });
    if (gap) void this.syncAll().catch((e) => this.fail('gap', e));
  }

  private async mergeOwnEcho(m: ApiMessage): Promise<void> {
    if (m.senderId !== this.d.me.userId) return;
    const local = await this.d.storage.findByClientMessageId(m.clientMessageId);
    if (local && local.direction === 'out' && !local.messageId) {
      await this.d.storage.putMessage(this.mergeSent(local, m));
    }
  }

  private mergeSent(local: LocalMessage, m: ApiMessage): LocalMessage {
    const next: LocalMessage = { ...local, messageId: m.messageId, seq: m.seq, error: undefined };
    next.status = upgradeStatus(
      local.status === 'sending' || local.status === 'failed' ? 'sent' : local.status,
      'sent',
    );
    delete next.pending;
    const orphan = this.orphanReceipts.get(m.messageId);
    if (orphan) {
      next.status = upgradeStatus(next.status, orphan);
      this.orphanReceipts.delete(m.messageId);
    }
    return next;
  }

  private async processOne(m: ApiMessage): Promise<void> {
    if (await this.d.storage.findByMessageId(m.messageId)) return; // trùng
    // Sự kiện thành viên của nhóm: ciphertext rỗng, không giải mã, không gửi ack. Lưu để hiển thị.
    if (m.kind === 'system') {
      await this.d.storage.putMessage({
        id: m.messageId,
        clientMessageId: m.clientMessageId,
        messageId: m.messageId,
        conversationId: m.conversationId,
        seq: m.seq,
        senderId: m.senderId,
        direction: m.senderId === this.d.me.userId ? 'out' : 'in',
        text: null,
        status: 'received',
        createdAt: m.createdAt,
        ...(m.system ? { system: m.system } : {}),
      });
      if (m.system) void this.onSystemEvent(m.conversationId, m.system);
      return;
    }

    if (m.senderId === this.d.me.userId) {
      const local = await this.d.storage.findByClientMessageId(m.clientMessageId);
      if (local && local.direction === 'out') {
        await this.d.storage.putMessage(this.mergeSent(local, m));
        return;
      }
      // Tin do CHÍNH MÌNH gửi từ thiết bị khác/đã mất dữ liệu local: ciphertext chỉ mở được bởi người nhận.
      await this.d.storage.putMessage({
        id: m.messageId,
        clientMessageId: m.clientMessageId,
        messageId: m.messageId,
        conversationId: m.conversationId,
        seq: m.seq,
        senderId: m.senderId,
        direction: 'out',
        text: null,
        status: 'undecryptable',
        createdAt: m.createdAt,
        error: 'Tin do bạn gửi từ thiết bị khác nên không đọc lại được ở đây',
      });
      return;
    }

    let text: string | null = null;
    let error: string | undefined;
    const sender = { userId: m.senderId, deviceId: senderDevice(m.protocolMeta) };
    try {
      text = await this.d.crypto.decrypt(sender, base64ToBytes(m.ciphertext), m.protocolMeta ?? {});
    } catch (e) {
      error = errorText(e);
    }
    const local: LocalMessage = {
      id: m.messageId,
      clientMessageId: m.clientMessageId,
      messageId: m.messageId,
      conversationId: m.conversationId,
      seq: m.seq,
      senderId: m.senderId,
      direction: 'in',
      text,
      status: text === null ? 'undecryptable' : 'received',
      createdAt: m.createdAt,
      error,
      ...(text === null
        ? { sealed: { ciphertext: m.ciphertext, protocolMeta: m.protocolMeta ?? {} } }
        : {}),
    };
    if (text !== null && analyzableText(text) !== null)
      local.risk = { level: 'unknown', pendingAt: Date.now() };
    await this.d.storage.putMessage(local);
    await this.unhide(m.conversationId);
    // Chỉ sau khi plaintext đã được lưu bền mới bỏ bản dự phòng trong mô-đun mã hóa.
    if (text !== null) await this.d.crypto.confirmDecrypted?.(sender, base64ToBytes(m.ciphertext));
    // Reaction không cần receipt (tiết kiệm một transaction mỗi người nhận) và không hiện thành tin.
    if (!isReaction(text)) void this.sendReceipt(m.messageId, 'delivered');
    const scannable = text === null ? null : analyzableText(text);
    if (scannable !== null) void this.analyzeIncoming(local.id, m.conversationId, scannable);
  }

  /** Cập nhật danh sách thành viên/tên nhóm sau một sự kiện hệ thống (ngoài hàng đợi). */
  private async onSystemEvent(conversationId: string, ev: SystemEvent): Promise<void> {
    try {
      const me = this.d.me.userId;
      if ((ev.type === 'member_removed' || ev.type === 'member_left') && ev.userIds?.includes(me)) {
        await this.markLeft(conversationId);
        this.emit('conversations', undefined);
        return;
      }
      if (ev.type === 'join_approval_changed' && ev.joinApproval) {
        await this.applyJoinApproval(conversationId, ev.joinApproval);
        return;
      }
      if (ev.type === 'join_requested' && this.d.api.listJoinRequests) {
        await this.joinRequests(conversationId); // lấy tên người được đề xuất
        return;
      }
      if (ev.type === 'join_request_declined') return;
      if (ev.type === 'avatar_changed') {
        await refreshGroupAvatar(conversationId);
        return;
      }
      if (ev.type === 'title_changed') {
        const c = this.convCache.get(conversationId);
        if (c) {
          const next = { ...c, title: ev.title ?? '' };
          this.convCache.set(c.id, next);
          await this.d.storage.putConversation(next);
          this.emit('conversations', undefined);
        }
      }
      if (
        ev.type !== 'title_changed' &&
        this.d.api.listMembers &&
        !this.convCache.get(conversationId)?.left
      )
        await this.groupMembers(conversationId);
    } catch (e) {
      this.fail('group', e);
    }
  }

  /**
   * Cờ ngữ cảnh cho tin nhận trong hội thoại 1:1 (luật ở ai/context/rules.json). Chỉ NÂNG cảnh báo.
   * Nhóm: không áp dụng (lịch sử và quan hệ được định nghĩa cho hội thoại 1:1).
   */
  private async contextFlagsFor(
    id: string,
    conversationId: string,
    text: string,
  ): Promise<string[]> {
    if (!this.d.senderContext) return [];
    const conv = await this.conversation(conversationId).catch(() => undefined);
    if (!conv || conv.kind === 'group') return [];
    const cur = await this.d.storage.getMessage(id);
    if (!cur || cur.direction !== 'in') return [];
    const sc = this.d.senderContext(cur.senderId);
    const prior = (await this.d.storage.listMessages(conversationId)).filter(
      (x) =>
        x.id !== id &&
        !x.system &&
        (cur.seq === undefined || x.seq === undefined || x.seq < cur.seq),
    ).length;
    return contextFlags(text, {
      relation: sc.relation,
      priorMessages: prior,
      keyChanged: sc.keyChanged,
    });
  }

  private async analyzeIncoming(id: string, conversationId: string, text: string): Promise<void> {
    if (!this.d.analyzer) return;
    try {
      const r = await assessRisk(this.d.analyzer, text, { outgoing: false });
      const flags = await this.contextFlagsFor(id, conversationId, text);
      await this.queue.run(conversationId, async () => {
        const cur = await this.d.storage.getMessage(id);
        if (!cur) return;
        cur.risk = toStoredRisk(r);
        if (flags.length) cur.risk = { ...cur.risk, level: 'warn', context: flags };
        await this.d.storage.putMessage(cur);
        this.emit('changed', { conversationId });
      });
    } catch (e) {
      this.fail('ai', e);
      // Phân tích lỗi: ghi rõ "chưa kiểm tra được" (bỏ mốc chờ) thay vì để trống như đã quét sạch.
      await this.queue
        .run(conversationId, async () => {
          const cur = await this.d.storage.getMessage(id);
          if (!cur || cur.risk?.pendingAt === undefined) return;
          cur.risk = { ...cur.risk, level: 'unknown', pendingAt: undefined };
          await this.d.storage.putMessage(cur);
          this.emit('changed', { conversationId });
        })
        .catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- receipt
  private async sendReceipt(messageId: string, state: 'delivered' | 'read'): Promise<void> {
    if (this.d.ws.ack(messageId, state)) return;
    try {
      await this.d.api.receipt(messageId, state);
    } catch {
      /* best effort: lần sync sau server vẫn đúng trạng thái đã nhận */
    }
  }

  /** Đánh dấu đã đọc mọi tin nhận chưa đọc trong hội thoại (gọi khi người dùng đang xem). */
  async markRead(conversationId: string, readIds: Set<string> = new Set()): Promise<void> {
    await this.markSeen(conversationId);
    const msgs = await this.d.storage.listMessages(conversationId);
    for (const m of msgs) {
      if (
        m.direction === 'in' &&
        m.messageId &&
        m.status === 'received' &&
        !m.system &&
        !isReaction(m.text) &&
        !readIds.has(m.messageId)
      ) {
        readIds.add(m.messageId);
        await this.sendReceipt(m.messageId, 'read');
      }
    }
  }

  /** Cờ "đã xem" chỉ nằm trên máy này: để đếm tin chưa đọc trong danh sách chat. */
  private markSeen(conversationId: string): Promise<void> {
    return this.queue.run(conversationId, async () => {
      let changed = false;
      for (const m of await this.d.storage.listMessages(conversationId)) {
        if (m.direction === 'in' && !m.seen) {
          await this.d.storage.putMessage({ ...m, seen: true });
          changed = true;
        }
      }
      if (changed) this.emit('changed', { conversationId });
    });
  }

  /**
   * Tin mới nhất (bỏ qua reaction) và số tin đến chưa xem của một cuộc trò chuyện, tính từ dữ liệu
   * đã giải mã trên máy: server không đọc được nội dung để làm việc này.
   */
  async summary(conversationId: string): Promise<{ last?: LocalMessage; unread: number }> {
    const msgs = await this.d.storage.listMessages(conversationId);
    let last: LocalMessage | undefined;
    let unread = 0;
    for (const m of msgs) {
      if (m.deleted || isReaction(m.text)) continue;
      last = m;
      if (m.direction === 'in' && !m.seen && !m.system) unread++;
    }
    return { last, unread };
  }

  /**
   * Lần đầu chạy phiên bản có đếm tin chưa đọc: coi mọi tin đã có là đã xem, để không hiện hàng trăm
   * "tin mới" cũ. Chỉ chạy một lần cho mỗi tài khoản trên trình duyệt này.
   */
  private async initSeenFlags(): Promise<void> {
    const key = `securechat.seenInit.${this.d.me.userId}`;
    try {
      if (globalThis.localStorage?.getItem(key)) return;
    } catch {
      return;
    }
    for (const c of this.convCache.values()) await this.markSeen(c.id);
    try {
      globalThis.localStorage?.setItem(key, '1');
    } catch {
      /* bỏ qua */
    }
  }

  private async applyReceipts(conversationId: string, receipts: ApiReceipt[]): Promise<void> {
    let maxSeq = 0;
    let changed = false;
    for (const r of receipts) {
      if (r.receiptSeq) maxSeq = Math.max(maxSeq, r.receiptSeq);
      if (r.senderId !== this.d.me.userId) continue; // receipt về tin người khác gửi
      const m = await this.d.storage.findByMessageId(r.messageId);
      if (!m) {
        const prev = this.orphanReceipts.get(r.messageId);
        if (prev !== 'read') this.orphanReceipts.set(r.messageId, r.state);
        continue;
      }
      if (m.direction !== 'out') continue;
      const next = upgradeStatus(m.status, r.state);
      if (next !== m.status) {
        m.status = next;
        await this.d.storage.putMessage(m);
        changed = true;
      }
    }
    if (maxSeq > 0) {
      const cur = await this.d.storage.getCursor(conversationId);
      if (maxSeq > cur.receiptSeq)
        await this.d.storage.setCursor(conversationId, { receiptSeq: maxSeq });
    }
    if (changed) this.emit('changed', { conversationId });
  }

  // ---------------------------------------------------------------- đồng bộ
  /** Đồng bộ mọi hội thoại. Gọi chồng sẽ gộp thành tối đa một lượt chạy thêm. */
  syncAll(): Promise<void> {
    if (this.syncing) {
      this.syncAgain = true;
      return this.syncing;
    }
    this.syncing = (async () => {
      try {
        do {
          this.syncAgain = false;
          await this.syncOnce();
        } while (this.syncAgain);
      } finally {
        this.syncing = null;
      }
    })();
    return this.syncing;
  }

  private async syncOnce(): Promise<void> {
    await this.refreshConversations(CONV_REFRESH_REUSE_MS); // phát hiện hội thoại mới do người khác mở
    const limit = this.d.syncLimit ?? 100;
    for (let round = 0; round < 1000; round++) {
      const cursors = await this.d.storage.allCursors();
      const convIds = [...this.convCache.values()].filter((c) => !c.left).map((c) => c.id);
      const body = {
        cursors: Object.fromEntries(convIds.map((id) => [id, cursors[id]?.seq ?? 0])),
        receiptCursors: Object.fromEntries(convIds.map((id) => [id, cursors[id]?.receiptSeq ?? 0])),
        limit,
      };
      if (convIds.length === 0) return;
      const res = await this.d.api.sync(body);
      for (const l of res.left ?? []) await this.markLeft(l.conversationId);
      if (res.left?.length) this.emit('conversations', undefined);
      let more = false;
      for (const sc of res.conversations ?? []) {
        const before = cursors[sc.conversationId] ?? { seq: 0, receiptSeq: 0 };
        await this.queue.run(sc.conversationId, async () => {
          await this.ingest(sc.conversationId, sc.messages ?? [], true);
          await this.applyReceipts(sc.conversationId, sc.receipts ?? []);
        });
        const after = await this.d.storage.getCursor(sc.conversationId);
        const progressed = after.seq > before.seq || after.receiptSeq > before.receiptSeq;
        // chỉ lặp tiếp nếu còn dữ liệu VÀ vừa tiến được (chống vòng lặp vô hạn khi server trả trang rỗng)
        if ((sc.hasMore || sc.hasMoreReceipts) && progressed) more = true;
      }
      if (!more) return;
    }
  }
}

function isMembershipChanged(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === 'membership_changed';
}
