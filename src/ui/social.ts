/**
 * Client for the shared world (`/api/social/...`, see `server/social.ts`).
 *
 * Holds the last answer from each route so the Shelf screen can render from a
 * snapshot like every other panel, and runs the polling: chat every five
 * seconds while the Shelf screen is open (a slow trickle while it is closed,
 * only so the rail badge can count unread lines), the directory, alliance,
 * market and friends every fifteen seconds while their tab is open, and each
 * of them again after any action that changes it. The presence feed (other
 * players' fleets, for the map) is read every fifteen seconds for as long as
 * the player is signed in, Shelf open or not.
 *
 * Nothing here touches `GameState`. Goods and credits only move on the
 * server, which pushes the campaign's new state on the next sync.
 */
import type { FleetView, FriendEntry, FriendState, FriendsView, LastSeenBand, PresenceView, ProfileView } from '../../server/profiles';
import type { AllianceView, ChatMessage, DmThread, GoodKind, InviteView, ListingView, OrderView, PlayerView, PriceView, Role } from '../../server/social';

export type { AllianceView, ChatMessage, DmThread, GoodKind, InviteView, ListingView, OrderView, PlayerView, PriceView, Role };
export type { FleetView, FriendEntry, FriendState, FriendsView, LastSeenBand, PresenceView, ProfileView };

export const BIO_MAX_CHARS = 280;

export const GOOD_KINDS: readonly GoodKind[] = ['alloy', 'silicate', 'volatile', 'plating', 'ceramic', 'reagent', 'parts', 'module', 'token'] as const;

export const CHAT_MAX_CHARS = 240;
export const MARKET_FEE_PCT = 5;

/** Control and zero-width characters the server strips, built from code points so no editor can mangle them. */
const c = (n: number): string => String.fromCharCode(n);
const CONTROL_RE = new RegExp(`[${c(0)}-${c(0x1f)}${c(0x7f)}-${c(0x9f)}${c(0x200b)}-${c(0x200f)}${c(0x2028)}${c(0x2029)}${c(0xfeff)}]`, 'g');

/** Same cleaning the server applies, so what is sent is what will be kept. */
export function cleanChat(text: string): string {
  return text.replace(CONTROL_RE, '').trim();
}

export const ALLIANCE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 '\-]{1,22}[A-Za-z0-9]$/;
export const ALLIANCE_TAG_RE = /^[A-Z]{2,5}$/;

export type SocialResult<T = unknown> = { ok: true; value: T } | { ok: false; status: number; error: string };

export type ApiCall = (path: string, body?: unknown) => Promise<{ status: number; data: Record<string, unknown> }>;

export interface SocialHooks {
  /** Whether a token is held; nothing is requested otherwise. */
  signedIn(): boolean;
  /** The server refused the session: 401 or 403 on any route. */
  signedOut(message: string): void;
  /** Something cached changed; panels should redraw. */
  changed(): void;
}

/** What the screen is showing, so polling only runs for what is on screen. */
export interface SocialFocus {
  open: boolean;
  tab: string;
  channel: string;
}

const CHAT_POLL_MS = 5_000;
const CHAT_IDLE_POLL_MS = 30_000;
const DATA_POLL_MS = 15_000;
const PRESENCE_POLL_MS = 15_000;
const BACKOFF_MS = 5_000;

export class SocialClient {
  /** Messages per channel, oldest first, capped to the server's page history. */
  readonly messages = new Map<string, ChatMessage[]>();
  /** Lines received that have not been on screen, all channels. */
  unread = 0;
  /** Unread lines per channel. */
  readonly unreadBy = new Map<string, number>();
  /** Unread lines that name the player with @name, all channels. */
  mentions = 0;
  /** The player's own name, for spotting @mentions; set by the interface. */
  self = '';
  /** Direct-message conversations, newest first; null until first read. */
  threads: DmThread[] | null = null;
  /** Channel -> the other player's name, for every conversation known. */
  readonly dmNames = new Map<string, string>();
  /** Channel -> last line id that has been on screen, kept on this device. */
  private readonly readTo = new Map<string, number>(readMarks());
  /** Channel -> the read mark when the channel was last opened, for the new-lines divider. */
  readonly dividerAt = new Map<string, number>();
  /** Why the last chat line was refused (muted, too fast), shown under the input. */
  chatError = '';
  players: PlayerView[] | null = null;
  alliance: AllianceView | null = null;
  /** The alliance has been read at least once, so a null alliance means none. */
  allianceKnown = false;
  invites: InviteView[] = [];
  listings: ListingView[] = [];
  mine: ListingView[] = [];
  /** Open buy orders from everyone, best price first, and the player's own. */
  bids: OrderView[] = [];
  myBids: OrderView[] = [];
  /** Price summaries by `kind:itemId`, with when each was read. */
  private readonly priceCache = new Map<string, { at: number; view: PriceView }>();
  /** Last filter the market was fetched with. */
  marketKind: GoodKind | '' = '';
  /** Friends, requests both ways and blocks; null until first read. */
  friends: FriendsView | null = null;
  /** Profiles read so far, by lowercase name. The player's own is also under `me`. */
  readonly profiles = new Map<string, ProfileView>();
  me: ProfileView | null = null;
  /** Why the last profile edit was refused, shown in the editor. */
  profileError = '';
  /** Other players' fleets on the Shelf; null until first read. A new array on every change. */
  presence: PresenceView[] | null = null;
  /** Requests in flight by route, so a slow reply is never doubled. */
  private readonly inflight = new Set<string>();
  private readonly fetchedAt = new Map<string, number>();
  /** Nothing is polled before this moment, after a 429 or a network failure. */
  private backoffUntil = 0;
  /** The channel on screen right now; its new lines are not unread. */
  private viewing: string | null = null;
  private lastTab = '';

  constructor(
    private readonly api: ApiCall,
    private readonly hooks: SocialHooks,
  ) {}

  /** Forget everything, on sign-in and sign-out. */
  reset(): void {
    this.messages.clear();
    this.unread = 0;
    this.unreadBy.clear();
    this.mentions = 0;
    this.threads = null;
    this.dmNames.clear();
    this.dividerAt.clear();
    this.chatError = '';
    this.players = null;
    this.alliance = null;
    this.allianceKnown = false;
    this.invites = [];
    this.listings = [];
    this.mine = [];
    this.marketKind = '';
    this.bids = [];
    this.myBids = [];
    this.priceCache.clear();
    this.friends = null;
    this.profiles.clear();
    this.me = null;
    this.profileError = '';
    this.presence = null;
    this.inflight.clear();
    this.fetchedAt.clear();
    this.viewing = null;
    this.lastTab = '';
    this.backoffUntil = 0;
  }

  /** The alliance channel name, when the player is in one. */
  allianceChannel(): string | null {
    return this.alliance ? `alliance:${this.alliance.id}` : null;
  }

  private async call<T>(path: string, body: unknown, pick: (data: Record<string, unknown>) => T): Promise<SocialResult<T>> {
    if (!this.hooks.signedIn()) return { ok: false, status: 401, error: 'Sign in first.' };
    try {
      const { status, data } = await this.api(path, body);
      const error = String(data['error'] ?? '');
      // 401 is always the session. The social routes also answer 403 for a
      // refused action (muted, not an officer), so only a suspension ends it.
      if (status === 401 || (status === 403 && /suspended/i.test(error))) {
        this.hooks.signedOut(error || 'Signed out.');
        return { ok: false, status, error: error || 'Signed out.' };
      }
      if (status === 429) this.backoffUntil = Date.now() + BACKOFF_MS;
      if (status !== 200) return { ok: false, status, error: String(data['error'] ?? 'The server refused that.') };
      return { ok: true, value: pick(data) };
    } catch {
      this.backoffUntil = Date.now() + BACKOFF_MS;
      return { ok: false, status: 0, error: 'Cannot reach the server.' };
    }
  }

  /* ---------------------------------------------------------------- chat */

  async chat(channel: string, since?: number): Promise<SocialResult<ChatMessage[]>> {
    const list = this.messages.get(channel) ?? [];
    const cursor = since ?? list[list.length - 1]?.id ?? 0;
    const key = `chat:${channel}`;
    if (this.inflight.has(key)) return { ok: true, value: [] };
    this.inflight.add(key);
    const r = await this.call(`./api/social/chat/${encodeURIComponent(channel)}?since=${cursor}`, undefined, (d) => (Array.isArray(d['messages']) ? (d['messages'] as ChatMessage[]) : []));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (!r.ok) return r;
    if (r.value.length) {
      const known = new Set(list.map((m) => m.id));
      const fresh = r.value.filter((m) => !known.has(m.id));
      const merged = [...list, ...fresh].slice(-500);
      this.messages.set(channel, merged);
      if (this.viewing !== channel) {
        // Only lines past the device's read mark count, so a reload does not
        // bring back everything as new; nor do the player's own lines.
        const mark = this.readTo.get(channel) ?? 0;
        const news = fresh.filter((m) => m.id > mark && m.from !== this.self);
        if (news.length) {
          this.unreadBy.set(channel, (this.unreadBy.get(channel) ?? 0) + news.length);
          this.mentions += news.filter((m) => mentions(m.text, this.self)).length;
          this.recount();
        }
      } else {
        this.mark(channel);
      }
      this.hooks.changed();
    }
    return r;
  }

  async post(channel: string, text: string): Promise<SocialResult<ChatMessage>> {
    const clean = cleanChat(text).slice(0, CHAT_MAX_CHARS);
    if (!clean) return { ok: false, status: 400, error: 'Say something.' };
    const r = await this.call(`./api/social/chat/${encodeURIComponent(channel)}`, { text: clean }, (d) => d['message'] as ChatMessage);
    this.chatError = r.ok ? '' : r.error;
    if (r.ok) {
      const list = this.messages.get(channel) ?? [];
      if (!list.some((m) => m.id === r.value.id)) this.messages.set(channel, [...list, r.value].slice(-500));
    }
    this.hooks.changed();
    return r;
  }

  /** Everything up to now on `channel` has been on screen. */
  markRead(channel: string | null): void {
    if (channel !== this.viewing && channel !== null) {
      // Opening a channel: remember where reading stopped, for the divider.
      this.dividerAt.set(channel, this.readTo.get(channel) ?? 0);
    }
    this.viewing = channel;
    if (channel !== null) {
      this.mark(channel);
      if (this.unreadBy.has(channel)) {
        this.unreadBy.delete(channel);
        this.mentions = 0;
        this.recount();
        this.hooks.changed();
      }
    }
  }

  private mark(channel: string): void {
    const last = this.messages.get(channel)?.at(-1)?.id ?? 0;
    if (last > (this.readTo.get(channel) ?? 0)) {
      this.readTo.set(channel, last);
      saveReadMarks(this.readTo);
    }
  }

  private recount(): void {
    let n = 0;
    for (const v of this.unreadBy.values()) n += v;
    this.unread = n;
  }

  /** Unread lines in direct messages, for the badge that matters most. */
  unreadDms(): number {
    let n = 0;
    for (const [ch, v] of this.unreadBy) if (ch.startsWith('dm:')) n += v;
    return n;
  }

  /* ------------------------------------------------------- direct messages */

  async refreshThreads(): Promise<SocialResult<DmThread[]>> {
    const key = 'dms';
    if (this.inflight.has(key)) return { ok: true, value: this.threads ?? [] };
    this.inflight.add(key);
    const r = await this.call('./api/social/dms', undefined, (d) => (Array.isArray(d) ? (d as DmThread[]) : Array.isArray(d['threads']) ? (d['threads'] as DmThread[]) : []));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (!r.ok) return r;
    this.threads = r.value;
    for (const t of r.value) {
      this.dmNames.set(t.channel, t.with);
      // A conversation with lines past the read mark is fetched, which counts them.
      if (t.lastId > (this.readTo.get(t.channel) ?? 0) && t.from !== this.self && this.viewing !== t.channel) void this.chat(t.channel);
    }
    this.hooks.changed();
    return r;
  }

  /** Find or open the conversation with a player; resolves to its channel. */
  async openDm(name: string): Promise<SocialResult<string>> {
    const known = [...this.dmNames].find(([, n]) => n === name.toLowerCase());
    if (known) return { ok: true, value: known[0] };
    const r = await this.call(`./api/social/dm/${encodeURIComponent(name)}`, undefined, (d) => ({ channel: String(d['channel'] ?? ''), with: String(d['with'] ?? name) }));
    if (!r.ok) return r;
    this.dmNames.set(r.value.channel, r.value.with);
    this.hooks.changed();
    return { ok: true, value: r.value.channel };
  }

  report(name: string, reason: string): Promise<SocialResult<{ reported: string }>> {
    return this.call('./api/social/report', { name, reason }, (d) => ({ reported: String(d['reported'] ?? name) }));
  }

  /* -------------------------------------------------------------- players */

  async refreshPlayers(): Promise<SocialResult<PlayerView[]>> {
    const key = 'players';
    if (this.inflight.has(key)) return { ok: true, value: this.players ?? [] };
    this.inflight.add(key);
    const r = await this.call('./api/social/players', undefined, (d) => (Array.isArray(d) ? (d as unknown as PlayerView[]) : []));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.players = r.value;
      this.hooks.changed();
    }
    return r;
  }

  /* ------------------------------------------------------------- alliance */

  private adoptAlliance(d: Record<string, unknown>): { alliance: AllianceView | null; invites: InviteView[] } {
    return {
      alliance: (d['alliance'] as AllianceView | null | undefined) ?? null,
      invites: Array.isArray(d['invites']) ? (d['invites'] as InviteView[]) : [],
    };
  }

  async refreshAlliance(): Promise<SocialResult<{ alliance: AllianceView | null; invites: InviteView[] }>> {
    const key = 'alliance';
    if (this.inflight.has(key)) return { ok: true, value: { alliance: this.alliance, invites: this.invites } };
    this.inflight.add(key);
    const r = await this.call('./api/social/alliance', undefined, (d) => this.adoptAlliance(d));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.allianceKnown = true;
      this.alliance = r.value.alliance;
      this.invites = r.value.invites;
      this.hooks.changed();
    }
    return r;
  }

  /** An alliance action: post, then re-read the alliance so the screen agrees with the server. */
  private async allianceAction<T>(path: string, body: unknown, pick: (d: Record<string, unknown>) => T = (d) => d as unknown as T): Promise<SocialResult<T>> {
    const r = await this.call(`./api/social/alliance/${path}`, body, pick);
    void this.refreshAlliance();
    return r;
  }

  createAlliance(name: string, tag: string): Promise<SocialResult<AllianceView>> {
    return this.allianceAction('create', { name, tag });
  }

  invite(name: string): Promise<SocialResult<{ invited: string }>> {
    return this.allianceAction('invite', { name });
  }

  accept(allianceId: number): Promise<SocialResult<AllianceView>> {
    return this.allianceAction('accept', { allianceId });
  }

  decline(allianceId: number): Promise<SocialResult<unknown>> {
    return this.allianceAction('decline', { allianceId });
  }

  leave(): Promise<SocialResult<{ dissolved: boolean }>> {
    return this.allianceAction('leave', {});
  }

  kick(name: string): Promise<SocialResult<{ kicked: string }>> {
    return this.allianceAction('kick', { name });
  }

  setRole(name: string, role: Role): Promise<SocialResult<{ name: string; role: Role }>> {
    return this.allianceAction('role', { name, role });
  }

  askHelp(jobId: number): Promise<SocialResult<{ what: string }>> {
    return this.allianceAction('help-ask', { jobId });
  }

  giveHelp(requestId: number): Promise<SocialResult<{ helped: string; what: string }>> {
    return this.allianceAction('help', { requestId });
  }

  helpAll(): Promise<SocialResult<{ count: number }>> {
    return this.allianceAction('help-all', {});
  }

  /** Requests from allies the player can still help. */
  helpWanted(): number {
    return this.alliance?.help.filter((h) => !h.mine && !h.helped).length ?? 0;
  }

  donate(amount: number): Promise<SocialResult<{ treasury: number }>> {
    return this.allianceAction('donate', { amount });
  }

  payout(name: string, amount: number): Promise<SocialResult<{ treasury: number; to: string }>> {
    return this.allianceAction('payout', { name, amount });
  }

  /* --------------------------------------------------------------- market */

  async refreshMarket(kind: GoodKind | '' = this.marketKind): Promise<SocialResult<{ listings: ListingView[]; mine: ListingView[] }>> {
    const key = 'market';
    if (this.inflight.has(key)) return { ok: true, value: { listings: this.listings, mine: this.mine } };
    this.inflight.add(key);
    const query = kind ? `?kind=${encodeURIComponent(kind)}` : '';
    const r = await this.call(`./api/social/market${query}`, undefined, (d) => ({
      listings: Array.isArray(d['listings']) ? (d['listings'] as ListingView[]) : [],
      mine: Array.isArray(d['mine']) ? (d['mine'] as ListingView[]) : [],
    }));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.marketKind = kind;
      this.listings = r.value.listings;
      this.mine = r.value.mine;
      this.hooks.changed();
    }
    return r;
  }

  async refreshOrders(): Promise<SocialResult<{ orders: OrderView[]; mine: OrderView[] }>> {
    const key = 'orders';
    if (this.inflight.has(key)) return { ok: true, value: { orders: this.bids, mine: this.myBids } };
    this.inflight.add(key);
    const r = await this.call('./api/social/market/orders', undefined, (d) => ({
      orders: Array.isArray(d['orders']) ? (d['orders'] as OrderView[]) : [],
      mine: Array.isArray(d['mine']) ? (d['mine'] as OrderView[]) : [],
    }));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.bids = r.value.orders;
      this.myBids = r.value.mine;
      this.hooks.changed();
    }
    return r;
  }

  /**
   * The price summary for one good, from cache. A missing or stale one is
   * fetched in the background and the screen redraws when it arrives.
   */
  pricesFor(kind: GoodKind, itemId: string): PriceView | null {
    const key = `${kind}:${itemId}`;
    const hit = this.priceCache.get(key);
    const inflight = `prices:${key}`;
    if ((!hit || Date.now() - hit.at > DATA_POLL_MS) && !this.inflight.has(inflight) && this.hooks.signedIn()) {
      this.inflight.add(inflight);
      const q = `?kind=${encodeURIComponent(kind)}${itemId ? `&id=${encodeURIComponent(itemId)}` : ''}`;
      void this.call(`./api/social/market/prices${q}`, undefined, (d) => d as unknown as PriceView).then((r) => {
        this.inflight.delete(inflight);
        if (r.ok) {
          this.priceCache.set(key, { at: Date.now(), view: r.value });
          this.hooks.changed();
        }
      });
    }
    return hit?.view ?? null;
  }

  private async marketAction<T>(path: string, body: unknown): Promise<SocialResult<T>> {
    const r = await this.call<T>(`./api/social/market/${path}`, body, (d) => d as unknown as T);
    this.priceCache.clear();
    void this.refreshMarket();
    void this.refreshOrders();
    return r;
  }

  createOrder(kind: GoodKind, id: string, amount: number, price: number): Promise<SocialResult<OrderView>> {
    return this.marketAction('order', kind === 'module' ? { kind, id, amount, price } : { kind, amount, price });
  }

  fill(orderId: number, amount: number): Promise<SocialResult<{ order: OrderView; earned: number; fee: number }>> {
    return this.marketAction('fill', { orderId, amount });
  }

  cancelOrder(orderId: number): Promise<SocialResult<OrderView>> {
    return this.marketAction('order-cancel', { orderId });
  }

  createListing(kind: GoodKind, id: string, amount: number, price: number): Promise<SocialResult<ListingView>> {
    return this.marketAction('create', kind === 'module' ? { kind, id, amount, price } : { kind, amount, price });
  }

  buy(listingId: number, amount: number): Promise<SocialResult<{ listing: ListingView; paid: number; fee: number }>> {
    return this.marketAction('buy', { listingId, amount });
  }

  cancel(listingId: number): Promise<SocialResult<ListingView>> {
    return this.marketAction('cancel', { listingId });
  }

  /* -------------------------------------------------------------- profiles */

  /** The cached profile of a player, if read. */
  profileOf(name: string): ProfileView | undefined {
    return this.profiles.get(name.toLowerCase());
  }

  /** Read a player's profile (the caller's own with an empty name) and keep it. */
  async profile(name = ''): Promise<SocialResult<ProfileView>> {
    const key = `profile:${name.toLowerCase()}`;
    if (this.inflight.has(key)) {
      const have = name ? this.profileOf(name) : this.me;
      return have ? { ok: true, value: have } : { ok: false, status: 0, error: 'Reading.' };
    }
    this.inflight.add(key);
    const r = await this.call(name ? `./api/social/profile/${encodeURIComponent(name)}` : './api/social/profile', undefined, (d) => d as unknown as ProfileView);
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) this.keepProfile(r.value, name === '');
    return r;
  }

  private keepProfile(view: ProfileView, mine: boolean): void {
    this.profiles.set(view.name.toLowerCase(), view);
    if (mine || view.friend === 'self') this.me = view;
    this.hooks.changed();
  }

  /** Save the caller's emblem, title or bio. Unchanged fields are left out of the request. */
  async editProfile(changes: { bio?: string; emblem?: string; title?: string }): Promise<SocialResult<ProfileView>> {
    const body: Record<string, string> = {};
    if (changes.bio !== undefined) body['bio'] = cleanChat(changes.bio).slice(0, BIO_MAX_CHARS);
    if (changes.emblem !== undefined) body['emblem'] = changes.emblem;
    if (changes.title !== undefined) body['title'] = changes.title;
    if (Object.keys(body).length === 0) return { ok: false, status: 400, error: 'Nothing to change.' };
    const r = await this.call('./api/social/profile', body, (d) => d as unknown as ProfileView);
    this.profileError = r.ok ? '' : r.error;
    if (r.ok) {
      this.keepProfile(r.value, true);
      // The directory and the feed carry the emblem and title too.
      this.fetchedAt.delete('players');
      this.fetchedAt.delete('presence');
    } else {
      this.hooks.changed();
    }
    return r;
  }

  /* --------------------------------------------------------------- friends */

  async refreshFriends(): Promise<SocialResult<FriendsView>> {
    const key = 'friends';
    if (this.inflight.has(key)) return this.friends ? { ok: true, value: this.friends } : { ok: false, status: 0, error: 'Reading.' };
    this.inflight.add(key);
    const r = await this.call('./api/social/friends', undefined, (d) => ({
      friends: Array.isArray(d['friends']) ? (d['friends'] as FriendEntry[]) : [],
      incoming: Array.isArray(d['incoming']) ? (d['incoming'] as FriendEntry[]) : [],
      outgoing: Array.isArray(d['outgoing']) ? (d['outgoing'] as FriendEntry[]) : [],
      blocked: Array.isArray(d['blocked']) ? (d['blocked'] as string[]) : [],
    }));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.friends = r.value;
      this.hooks.changed();
    }
    return r;
  }

  /**
   * A friend action: post, then re-read the friend lists, the other player's
   * profile if it is on screen (its friend state changed) and, on the next
   * pass, the presence feed (friends are drawn differently on the map).
   */
  private async friendAction<T>(path: string, name: string): Promise<SocialResult<T>> {
    const r = await this.call<T>(`./api/social/friends/${path}`, { name }, (d) => d as unknown as T);
    void this.refreshFriends();
    if (this.profiles.has(name.toLowerCase())) void this.profile(name);
    this.fetchedAt.delete('presence');
    return r;
  }

  friendRequest(name: string): Promise<SocialResult<{ state: FriendState; name: string }>> {
    return this.friendAction('request', name);
  }

  friendAccept(name: string): Promise<SocialResult<{ state: FriendState; name: string }>> {
    return this.friendAction('accept', name);
  }

  friendDecline(name: string): Promise<SocialResult<unknown>> {
    return this.friendAction('decline', name);
  }

  friendCancel(name: string): Promise<SocialResult<unknown>> {
    return this.friendAction('cancel', name);
  }

  friendRemove(name: string): Promise<SocialResult<unknown>> {
    return this.friendAction('remove', name);
  }

  block(name: string): Promise<SocialResult<unknown>> {
    return this.friendAction('block', name);
  }

  unblock(name: string): Promise<SocialResult<unknown>> {
    return this.friendAction('unblock', name);
  }

  /* -------------------------------------------------------------- presence */

  /** Other players' fleets right now. The array is replaced, never mutated, so a view can compare by identity. */
  async refreshPresence(): Promise<SocialResult<PresenceView[]>> {
    const key = 'presence';
    if (this.inflight.has(key)) return { ok: true, value: this.presence ?? [] };
    this.inflight.add(key);
    const r = await this.call('./api/social/presence', undefined, (d) => (Array.isArray(d) ? (d as unknown as PresenceView[]) : []));
    this.inflight.delete(key);
    this.fetchedAt.set(key, Date.now());
    if (r.ok) {
      this.presence = r.value;
      this.hooks.changed();
    }
    return r;
  }

  /* -------------------------------------------------------------- polling */

  /**
   * Called on every render pass. Fires whatever is due for what is on screen;
   * cheap when nothing is.
   */
  poll(focus: SocialFocus): void {
    if (!this.hooks.signedIn()) return;
    const now = Date.now();
    if (now < this.backoffUntil) return;
    const due = (key: string, every: number): boolean => now - (this.fetchedAt.get(key) ?? 0) >= every;

    // Signed in at all: other players' fleets for the map, and the alliance
    // once, so the player's own tag can be drawn before the Shelf is opened.
    if (due('presence', PRESENCE_POLL_MS)) void this.refreshPresence();
    if (!this.fetchedAt.has('alliance')) void this.refreshAlliance();
    // In an alliance, keep its help requests and weekly goal fresh even with the Shelf closed.
    else if (this.alliance && !focus.open && due('alliance', 60_000)) void this.refreshAlliance();

    if (focus.open) {
      // Switching to a tab reads it afresh; the interval then takes over.
      if (focus.tab !== this.lastTab) {
        this.lastTab = focus.tab;
        this.fetchedAt.delete(focus.tab === 'chat' ? `chat:${focus.channel}` : focus.tab);
      }
      // The alliance decides which channels exist and the head stats need all
      // three, so each is read once when the screen opens and then while shown.
      if (due('alliance', focus.tab === 'alliance' ? DATA_POLL_MS : Infinity) || !this.fetchedAt.has('alliance')) void this.refreshAlliance();
      if (due('players', focus.tab === 'players' ? DATA_POLL_MS : Infinity) || !this.fetchedAt.has('players')) void this.refreshPlayers();
      if (due('market', focus.tab === 'market' ? DATA_POLL_MS : Infinity) || !this.fetchedAt.has('market')) void this.refreshMarket();
      if (focus.tab === 'market' && (due('orders', DATA_POLL_MS) || !this.fetchedAt.has('orders'))) void this.refreshOrders();
      if (due('friends', focus.tab === 'friends' ? DATA_POLL_MS : Infinity) || !this.fetchedAt.has('friends')) void this.refreshFriends();
      // The Friends tab shows the player's own profile card at the top.
      if (focus.tab === 'friends' && !this.fetchedAt.has('profile:')) void this.profile('');
      this.markRead(focus.tab === 'chat' ? focus.channel : null);
      if (due(`chat:${focus.channel}`, CHAT_POLL_MS)) void this.chat(focus.channel);
    } else {
      this.markRead(null);
      if (due('chat:shelf', CHAT_IDLE_POLL_MS)) void this.chat('shelf');
    }
    // Direct messages are checked whatever is on screen: they are the lines
    // most likely to need an answer.
    if (due('dms', focus.open && focus.tab === 'chat' ? CHAT_POLL_MS * 2 : CHAT_IDLE_POLL_MS)) void this.refreshThreads();
  }
}

/** Whether a chat line names `self` with an @. */
export function mentions(text: string, self: string): boolean {
  if (!self) return false;
  return new RegExp(`(^|[^a-z0-9_])@${self.replace(/[^a-z0-9_]/gi, '')}(?![a-z0-9_])`, 'i').test(text);
}

function readMarks(): [string, number][] {
  try {
    const raw = JSON.parse(window.localStorage.getItem('starfall.chatread') ?? '{}') as Record<string, unknown>;
    return Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === 'number');
  } catch {
    return [];
  }
}

function saveReadMarks(marks: Map<string, number>): void {
  try {
    window.localStorage.setItem('starfall.chatread', JSON.stringify(Object.fromEntries(marks)));
  } catch {
    /* a convenience only */
  }
}
