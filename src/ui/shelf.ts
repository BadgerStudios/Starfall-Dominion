/**
 * The Shelf screen: the shared world's chat, player directory, alliance,
 * market and friends, rendered from the `SocialClient` snapshot the way every
 * other screen renders from `GameState`. Actions are `data-act` buttons
 * handled in app.ts. The profile card and the profile editor rendered here are
 * dialog bodies (`ModalSpec.dynamic`), redrawn from the snapshot every pass.
 */
import { emblem } from '../assets/portraits';
import { FACTIONS, MODULE_BY_ID, RARITY_NAMES, RESOURCE_PRICES, TITLES, TITLE_BY_ID, NODE_BY_ID } from '../content';
import { storageCap } from '../sim/ledger';
import type { GameState, RefinedId, ResourceId } from '../sim/types';
import { REFINED, RESOURCES } from '../sim/types';
import { artLayer } from './art';
import { esc, num } from './format';
import { EMBLEM_NAMES, emblemGlyph, emblemName } from './emblems';
import { icon } from './icons';
import {
  ALLIANCE_NAME_RE,
  ALLIANCE_TAG_RE,
  BIO_MAX_CHARS,
  CHAT_MAX_CHARS,
  GOOD_KINDS,
  MARKET_FEE_PCT,
  cleanChat,
  type AllianceView,
  type ChatMessage,
  type FriendEntry,
  type FriendState,
  type GoodKind,
  type LastSeenBand,
  type ListingView,
  type PlayerView,
  type ProfileView,
  type Role, mentions } from './social';
import { EMBLEMS } from '../content/profiles';
import type { Host, ShelfState, UiState } from './state';

export const SHELF_TABS: readonly { id: string; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'players', label: 'Players' },
  { id: 'alliance', label: 'Alliance' },
  { id: 'market', label: 'Market' },
  { id: 'friends', label: 'Friends' },
];

export const DEFAULT_SHELF: ShelfState = {
  channel: 'shelf',
  draft: '',
  playerSort: 'seen',
  playerDesc: false,
  playerSearch: '',
  market: 'buy',
  marketKind: '',
  buyListing: null,
  buyAmount: '',
  sellKind: 'alloy',
  sellItem: '',
  sellAmount: '',
  sellPrice: '',
  orderAmount: '',
  orderPrice: '',
  donate: '',
  payoutTo: '',
  payoutAmount: '',
  invitee: '',
  createName: '',
  createTag: '',
  createErrors: { name: '', tag: '' },
  friendName: '',
  editEmblem: '',
  editTitle: '',
  editBio: '',
};

/** Minutes a player may be quiet and still count as on the Shelf. The client syncs every ten seconds. */
const ONLINE_MINUTES = 5;

const KIND_LABEL: Record<GoodKind, string> = {
  alloy: 'Alloy',
  silicate: 'Silicate',
  volatile: 'Volatile',
  plating: 'Plating',
  ceramic: 'Ceramic',
  reagent: 'Reagent',
  parts: 'Hull components',
  module: 'Modules',
  token: 'Service tokens',
};

const ROLE_LABEL: Record<Role, string> = { founder: 'Founder', officer: 'Officer', member: 'Member' };

const stat = (label: string, value: string, tone = ''): string => `<div class="head-stat ${tone}"><span>${esc(label)}</span><b>${value}</b></div>`;

const empty = (title: string, text: string, extra = ''): string => `<div class="empty-state"><h3>${esc(title)}</h3><p>${esc(text)}</p>${extra}</div>`;

/** What a listing holds, by name. */
export function goodName(kind: GoodKind, itemId: string): string {
  if (kind === 'module') return MODULE_BY_ID[itemId]?.name ?? itemId;
  return KIND_LABEL[kind];
}

function goodIcon(kind: GoodKind, size = 18): string {
  if (RESOURCES.includes(kind as ResourceId)) return icon(kind, size);
  return icon(kind === 'parts' || kind === 'module' ? 'refit' : kind === 'token' ? 'credits' : 'cargo', size);
}

/** Units of a good the campaign holds right now. */
export function held(state: GameState, kind: GoodKind, itemId: string): number {
  if (kind === 'module') return state.inventory[itemId] ?? 0;
  if (kind === 'parts') return state.parts;
  if (kind === 'token') return state.tokens;
  if (REFINED.includes(kind as RefinedId)) return state.refined[kind as RefinedId];
  return state.stock[kind as ResourceId];
}

const toInt = (raw: string): number => {
  const n = Number(raw.trim());
  return Number.isInteger(n) && n > 0 ? n : 0;
};

function ago(minutes: number): string {
  if (minutes < 2) return 'now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}

function timeOfDay(at: number): string {
  const d = new Date(at);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Time until a listing lapses, or '' once it has. */
function timeLeft(expiresAt: number, now: number): string {
  const s = Math.floor((expiresAt - now) / 1000);
  if (s <= 0) return '';
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min left`;
  const h = Math.floor(s / 3600);
  return `${h} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min left`;
}

/* ----------------------------------------------------------------- chat */

/** One channel's lines, newest last, as the chat log markup. */
/** Which channel the chat is showing: a conversation, the alliance, or the Shelf. */
export function chatChannel(host: Host, ui: UiState): string {
  const ch = ui.shelf.channel;
  if (ch.startsWith('dm:')) return ch;
  const alliance = host.social.allianceChannel();
  return ch === 'alliance' && alliance ? alliance : 'shelf';
}

/**
 * A chat line's text: @names become profile links (and highlight when they
 * name the reader), [[place]] becomes a chip that shows the place on the map.
 */
function chatText(text: string, me: string): string {
  return esc(text)
    .replace(/\[\[([a-z0-9_-]{1,30})\]\]/gi, (whole, id: string) => {
      const node = NODE_BY_ID[id];
      return node ? `<button class="chat-link" data-act="focus-node" data-v="${esc(id)}">${esc(node.name)}</button>` : whole;
    })
    .replace(/(^|[^a-z0-9_])@([a-z0-9_]{2,20})/gi, (_w, pre: string, name: string) =>
      `${pre}<button class="chat-at${name.toLowerCase() === me.toLowerCase() ? ' me' : ''}" data-act="profile" data-v="${esc(name.toLowerCase())}">@${esc(name)}</button>`,
    );
}

export function chatLog(lines: readonly ChatMessage[], me: string, emptyText: string, opts: { divider?: number; online?: ReadonlySet<string> } = {}): string {
  if (!lines.length) return `<p class="chat-quiet">${esc(emptyText)}</p>`;
  let dividerShown = false;
  return lines
    .map((m) => {
      const divide = !dividerShown && opts.divider !== undefined && opts.divider > 0 && m.id > opts.divider && m.from !== me;
      if (divide) dividerShown = true;
      const dot = opts.online?.has(m.from) ? '<i class="presence on" title="Online"></i>' : '';
      return `${divide ? '<div class="chat-divider"><span>New</span></div>' : ''}<div class="chat-line${m.from === me ? ' own' : ''}${mentions(m.text, me) ? ' mention' : ''}" data-id="${m.id}">${dot}<button class="chat-name" data-act="profile" data-v="${esc(m.from)}">${esc(m.from)}</button><time>${timeOfDay(m.at)}</time><span>${chatText(m.text, me)}</span></div>`;
    })
    .join('');
}

/** The channel pills: Shelf, the alliance, then conversations with unread first. */
function channelPills(host: Host, channel: string, long: boolean): string {
  const social = host.social;
  const alliance = social.allianceChannel();
  const pill = (v: string, label: string, on: boolean, count = 0, cls = ''): string =>
    `<button class="pill${on ? ' on' : ''}${cls}" data-act="shelf-channel" data-v="${esc(v)}">${label}${count ? `<i class="pill-count">${count > 99 ? '99+' : count}</i>` : ''}</button>`;
  const out = [pill('shelf', 'Shelf', channel === 'shelf', social.unreadBy.get('shelf') ?? 0)];
  if (alliance) out.push(pill('alliance', long ? `[${esc(social.alliance?.tag ?? '')}] ${esc(social.alliance?.name ?? 'Alliance')}` : `[${esc(social.alliance?.tag ?? '')}]`, channel === alliance, social.unreadBy.get(alliance) ?? 0));
  const threads = [...(social.threads ?? [])];
  if (channel.startsWith('dm:') && !threads.some((t) => t.channel === channel)) {
    threads.unshift({ channel, with: social.dmNames.get(channel) ?? 'conversation', online: false, lastId: 0, at: 0, from: '', text: '' });
  }
  const sorted = threads.sort((a, b) => (social.unreadBy.get(b.channel) ?? 0) - (social.unreadBy.get(a.channel) ?? 0) || b.lastId - a.lastId).slice(0, long ? 12 : 5);
  for (const t of sorted) {
    out.push(pill(t.channel, `${t.online ? '<i class="presence on"></i>' : ''}${esc(t.with)}`, channel === t.channel, social.unreadBy.get(t.channel) ?? 0, ' dm'));
  }
  return out.join('');
}

function placeholderFor(host: Host, channel: string): string {
  if (channel.startsWith('dm:')) return `Message ${host.social.dmNames.get(channel) ?? 'them'}`;
  return channel === 'shelf' ? 'Say something to the Shelf · @name to call someone' : 'Say something to your alliance';
}

function onlineNames(host: Host): ReadonlySet<string> {
  return new Set((host.social.players ?? []).filter((p) => p.online).map((p) => p.name));
}

/**
 * The slide-out chat beside the map: the same channels, log and compose box
 * as the Shelf screen's Chat tab, in a narrow panel with a tab on the screen
 * edge. Hidden while the Shelf screen itself is open, so there is only ever
 * one chat input on the page.
 */
export function renderChatBar(host: Host, ui: UiState): string {
  const social = host.social;
  const on = host.online();
  const unread = social.unread;
  const urgent = social.unreadDms() + social.mentions;
  const tab = `<button class="chat-tab${ui.chatbar ? ' on' : ''}" data-act="chatbar" aria-expanded="${ui.chatbar}" title="Chat (/)">
      ${icon('shelf', 18)}<span>Chat</span>${unread && !ui.chatbar ? `<i class="badge${urgent ? ' urgent' : ''}" title="${urgent ? `${urgent} for you` : `${unread} unread`}">${urgent ? `@${urgent}` : unread > 99 ? '99+' : unread}</i>` : ''}</button>`;
  if (!ui.chatbar) return tab;
  if (!on.signedIn) {
    return `${tab}<div class="chat-panel"><header><b>Chat</b><button class="link" data-act="chatbar">Close</button></header>
      <p class="chat-quiet">Chat is part of the Shelf online. ${on.available ? '<button class="link" data-act="online-open">Sign in</button> to talk.' : 'Open the alpha at starfall.badgerstudios.net.'}</p></div>`;
  }
  const channel = chatChannel(host, ui);
  const lines = social.messages.get(channel) ?? [];
  const draft = cleanChat(ui.shelf.draft);
  const empty = channel.startsWith('dm:') ? 'No messages yet. Only the two of you read this.' : channel === 'shelf' ? 'Nobody has said anything yet.' : 'Your alliance channel.';
  return `${tab}<div class="chat-panel">
    <header><b>Chat</b><div class="pills">${channelPills(host, channel, false)}</div><button class="link" data-act="chatbar">Close</button></header>
    <div class="chat-log" id="chat-log" data-key="bar-${esc(channel)}">${chatLog(lines, on.name, empty, { divider: social.dividerAt.get(channel), online: onlineNames(host) })}</div>
    ${social.chatError ? `<p class="fine reason chat-reason">${esc(social.chatError)}</p>` : ''}
    <div class="chat-compose">
      <input id="chat-input" type="text" data-field="draft" data-enter="chat-send" maxlength="${CHAT_MAX_CHARS}" autocomplete="off" placeholder="${esc(placeholderFor(host, channel))}" value="${esc(ui.shelf.draft)}" aria-label="Chat line" />
      <button class="primary" data-act="chat-send" data-v="${esc(channel)}" ${draft ? '' : 'disabled'}>Send</button>
    </div>
  </div>`;
}

function renderChat(host: Host, ui: UiState): string {
  const social = host.social;
  const me = host.online().name;
  const shelf = ui.shelf;
  const channel = chatChannel(host, ui);
  const lines = social.messages.get(channel) ?? [];
  const draft = cleanChat(shelf.draft);
  const isDm = channel.startsWith('dm:');
  const log = chatLog(
    lines,
    me,
    isDm ? 'No messages yet. Only the two of you read this.' : channel === 'shelf' ? 'Nobody has said anything yet. The whole Shelf reads this channel.' : 'Your alliance channel. Only members read it.',
    { divider: social.dividerAt.get(channel), online: onlineNames(host) },
  );

  return `<div class="chat">
    <aside class="chat-side">
      <div class="pills">${channelPills(host, channel, true)}</div>
      <p class="fine">${isDm ? `A private conversation with ${esc(social.dmNames.get(channel) ?? 'them')}. Blocking them ends it.` : channel === 'shelf' ? 'Everyone on the Shelf, every alliance. Be civil: the station master mutes.' : 'Members only. Plan here.'}</p>
      <p class="fine">Message anyone from their profile (tap a name). Write @name to call someone; hold a place on the map and choose Link in chat to drop it in.</p>
      <p class="fine">Lines are ${CHAT_MAX_CHARS} characters at most, one every two seconds. The last 500 are kept.</p>
    </aside>
    <section class="chat-main">
      <div class="chat-log" id="chat-log" data-key="log-${esc(channel)}">${log}</div>
      ${social.chatError ? `<p class="fine reason chat-reason">${esc(social.chatError)}</p>` : ''}
      <div class="chat-compose">
        <input id="chat-input" type="text" data-field="draft" data-enter="chat-send" maxlength="${CHAT_MAX_CHARS}" autocomplete="off" placeholder="${esc(placeholderFor(host, channel))}" value="${esc(shelf.draft)}" aria-label="Chat line" />
        <button class="primary" data-act="chat-send" data-v="${esc(channel)}" ${draft ? '' : 'disabled'}>Send</button>
      </div>
      <p class="fine chat-count">${draft.length} / ${CHAT_MAX_CHARS} · Enter sends</p>
    </section>
  </div>`;
}

/* -------------------------------------------------------------- players */

function bandPill(faction: string, band: string): string {
  return `<span class="band band-${esc(band)}" title="${esc(FACTIONS.find((f) => f.id === faction)?.name ?? faction)}: ${esc(band)}">${emblem(faction, 13)}${esc(band)}</span>`;
}

function renderPlayers(host: Host, ui: UiState): string {
  const social = host.social;
  const shelf = ui.shelf;
  const me = host.online().name;
  const myRole = social.alliance?.role;
  const canInvite = myRole === 'founder' || myRole === 'officer';
  const all = social.players;
  if (all === null) return empty('Reading the directory', 'The list of commanders on the Shelf is on its way.');

  const q = shelf.playerSearch.trim().toLowerCase();
  const list = all.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.tag ?? '').toLowerCase().includes(q));
  const dir = shelf.playerDesc ? -1 : 1;
  list.sort((a, b) => {
    switch (shelf.playerSort) {
      case 'name':
        return dir * a.name.localeCompare(b.name);
      case 'tag':
        return dir * ((a.tag ?? '~').localeCompare(b.tag ?? '~') || a.name.localeCompare(b.name));
      case 'ships':
        return dir * (b.ships - a.ships || a.name.localeCompare(b.name));
      default:
        return dir * (a.minutesAgo - b.minutesAgo || a.name.localeCompare(b.name));
    }
  });
  const online = all.filter((p) => p.minutesAgo <= ONLINE_MINUTES).length;
  const th = (id: ShelfState['playerSort'], label: string): string =>
    `<th><button class="sort${shelf.playerSort === id ? ' on' : ''}" data-act="players-sort" data-v="${id}" aria-sort="${shelf.playerSort === id ? (shelf.playerDesc ? 'descending' : 'ascending') : 'none'}">${esc(label)}<i>${shelf.playerSort === id ? (shelf.playerDesc ? '▼' : '▲') : ''}</i></button></th>`;

  const rows = list
    .map((p: PlayerView) => {
      const invitable = canInvite && p.name !== me && p.tag === null;
      return `<tr class="${p.minutesAgo <= ONLINE_MINUTES ? 'online' : ''}${p.name === me ? ' me' : ''}">
        <td><i class="presence"></i><span class="emblem-sm" title="${esc(emblemName(p.emblem))}">${emblemGlyph(p.emblem, 15)}</span>${esc(p.name)}${p.name === me ? ' <small>(you)</small>' : ''}</td>
        <td>${p.tag ? `<span class="tag">[${esc(p.tag)}]</span>` : '<span class="faint">—</span>'}</td>
        <td class="n">${num(p.ships)}</td>
        <td class="bands">${FACTIONS.map((f) => bandPill(f.id, p.standing[f.id] ?? 'neutral')).join('')}</td>
        <td>${esc(ago(p.minutesAgo))}</td>
        <td class="act"><button class="small" data-act="profile" data-v="${esc(p.name)}">Profile</button>${invitable ? `<button class="small" data-act="alliance-invite" data-v="${esc(p.name)}">Invite</button>` : ''}</td>
      </tr>`;
    })
    .join('');

  return `<div class="players-bar">
      <label class="search">${icon('scan', 16)}<input type="search" data-field="playerSearch" placeholder="Search by name or tag" value="${esc(shelf.playerSearch)}" aria-label="Search players" /></label>
      <span class="fine">${num(all.length)} commander${all.length === 1 ? '' : 's'} hold a licence · ${online} on the Shelf now${canInvite ? ' · you can invite' : ''}</span>
    </div>
    ${
      list.length
        ? `<div class="table-wrap"><table class="players">
      <thead><tr>${th('name', 'Commander')}${th('tag', 'Alliance')}${th('ships', 'Ships')}<th>Standing</th>${th('seen', 'Last seen')}<th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
        : empty('Nobody by that name', 'Clear the search to see every commander on the Shelf.')
    }`;
}

/* ------------------------------------------------------------- alliance */

function memberActions(view: AllianceView, name: string, role: Role, me: string): string {
  if (name === me) return '<span class="fine">you</span>';
  const b = (act: string, label: string, v = name, extra = ''): string => `<button class="small" data-act="${act}" data-v="${esc(v)}" ${extra}>${esc(label)}</button>`;
  const profile = b('profile', 'Profile');
  if (view.role === 'founder') {
    return [
      profile,
      role === 'member' ? b('alliance-role', 'Make officer', name, 'data-r="officer"') : b('alliance-role', 'Make member', name, 'data-r="member"'),
      b('alliance-ask-handover', 'Hand over'),
      b('alliance-ask-kick', 'Remove'),
    ].join('');
  }
  if (view.role === 'officer' && role === 'member') return profile + b('alliance-ask-kick', 'Remove');
  return profile;
}

function renderMember(host: Host, ui: UiState, view: AllianceView): string {
  const state = host.state();
  const shelf = ui.shelf;
  const me = host.online().name;
  const officer = view.role !== 'member';
  const others = view.members.filter((m) => m.name !== me);
  const founderStuck = view.role === 'founder' && others.length > 0;
  const donate = toInt(shelf.donate);
  const payout = toInt(shelf.payoutAmount);
  const payoutTo = view.members.some((m) => m.name === shelf.payoutTo) ? shelf.payoutTo : (view.members[0]?.name ?? '');

  const members = view.members
    .map(
      (m) => `<div class="member-row role-${m.role}">
        <i class="rank">${m.role === 'founder' ? '★' : m.role === 'officer' ? '◆' : '•'}</i>
        <div><b>${esc(m.name)}</b><span>${ROLE_LABEL[m.role]} · joined ${new Date(m.joinedAt).toLocaleDateString()}</span></div>
        <div class="row-acts">${memberActions(view, m.name, m.role, me)}</div>
      </div>`,
    )
    .join('');

  const week = view.week;
  const top = week.tiers[week.tiers.length - 1]?.units ?? 1;
  const reached = [...week.tiers].reverse().find((t) => week.total >= t.units);
  const nextTier = week.tiers.find((t) => week.total < t.units);
  const days = Math.floor(week.endsIn / 86_400_000);
  const hours = Math.floor((week.endsIn % 86_400_000) / 3_600_000);
  const weekPanel = `<section class="panel week-goal">
      <header class="panel-head"><h3>This week together</h3><span>resets in ${days}d ${hours}h (Monday 00:00 UTC)</span></header>
      <p class="fine">Ore every member delivers to Tallow counts toward the alliance's tiers. Nobody loses anything for a quiet week; whoever plays adds to it.</p>
      <div class="week-bar"><i style="width:${Math.min(100, (week.total / top) * 100).toFixed(1)}%"></i>${week.tiers
        .map((t) => `<em class="${week.total >= t.units ? 'got' : ''}" style="left:${((t.units / top) * 100).toFixed(1)}%" title="${esc(t.name)}: ${num(t.units)}"><b>${esc(t.name)}</b></em>`)
        .join('')}</div>
      <p><b>${num(week.total)}</b> units delivered${reached ? ` · <span class="good">${esc(reached.name)} reached</span>` : ''}${nextTier ? ` · ${num(nextTier.units - week.total)} to ${esc(nextTier.name)}` : ' · every tier reached'}</p>
      <ol class="week-list">${week.contributions
        .map((c) => `<li><span>${esc(c.name)}${c.name === me ? ' (you)' : ''}</span><b>${num(c.units)}</b></li>`)
        .join('')}</ol>
    </section>`;

  const helpRows = view.help.length
    ? view.help
        .map(
          (h) => `<li class="help-row${h.mine ? ' mine' : ''}"><div><b>${esc(h.from)}${h.mine ? ' (you)' : ''}</b><span>${esc(h.what)}</span></div>
            <i class="help-count" title="${h.helps} of ${h.max} helps">${h.helps}/${h.max}</i>
            ${h.mine ? '<span class="fine">waiting</span>' : h.helped ? '<span class="chip good">Helped</span>' : `<button class="primary small" data-act="help-give" data-v="${h.id}">Help</button>`}</li>`,
        )
        .join('')
    : '<li class="fine">No one is waiting. Ask for help on any build or refining timer from Overview, Now: each ally can take a minute or more off it.</li>';
  const canHelp = view.help.filter((h) => !h.mine && !h.helped).length;
  const helpPanel = `<section class="panel help-panel">
      <header class="panel-head"><h3>Help each other</h3>${canHelp ? `<button class="primary" data-act="help-all">Help all ${canHelp}</button>` : ''}</header>
      <ul class="help-list">${helpRows}</ul>
    </section>`;

  return `${helpPanel}${weekPanel}<div class="ally">
    <div class="place-banner ally-head">${artLayer('locations', 'countinghouse', 'hero-art')}<div class="hero-shade"></div>
      <div class="hero-text"><p class="kicker">Alliance · ${view.members.length} member${view.members.length === 1 ? '' : 's'}</p>
        <h2>${esc(view.name)} <span class="tag big">[${esc(view.tag)}]</span></h2>
        <p>You are ${ROLE_LABEL[view.role].toLowerCase()}${view.role === 'founder' ? ': you set roles, hand the seat on, and the alliance is yours to dissolve.' : view.role === 'officer' ? ': you can invite, remove members and pay from the treasury.' : '. The founder and officers run the roster and the treasury.'}</p></div>
    </div>
    <div class="two-col">
      <section class="panel">
        <header class="panel-head"><h3>Members</h3><span>${view.members.length} of 50</span></header>
        <div class="members">${members}</div>
        ${
          officer
            ? `${view.pending.length ? `<h4>Invited, not yet answered</h4><div class="chips">${view.pending.map((n) => `<span class="chip quiet">${esc(n)}</span>`).join('')}</div>` : ''}
          <h4>Invite a commander</h4>
          <div class="row-form"><input type="text" data-field="invitee" data-enter="alliance-invite-form" maxlength="20" placeholder="Commander name" value="${esc(shelf.invitee)}" aria-label="Commander to invite" />
            <button data-act="alliance-invite-form" ${shelf.invitee.trim() ? '' : 'disabled'}>Invite</button></div>
          <p class="fine">Or use the Invite buttons on the Players tab.</p>`
            : ''
        }
      </section>
      <section class="panel">
        <header class="panel-head"><h3>Treasury</h3><span>credits held by the alliance</span></header>
        <div class="big-num"><b>${num(view.treasury)}</b><span>credits</span></div>
        <h4>Donate</h4>
        <div class="row-form"><input type="number" inputmode="numeric" min="1" step="1" data-field="donate" data-enter="alliance-donate" placeholder="Credits" value="${esc(shelf.donate)}" aria-label="Credits to donate" />
          <button class="primary" data-act="alliance-donate" ${donate > 0 && donate <= state.credits ? '' : 'disabled'}>Donate${donate ? ` ${num(donate)} cr` : ''}</button></div>
        <p class="fine">${donate > state.credits ? `You hold ${num(state.credits)} credits.` : `From your campaign's ${num(state.credits)} credits. Donations are final.`}</p>
        ${
          officer
            ? `<h4>Pay out</h4>
          <div class="row-form three"><select data-field="payoutTo" aria-label="Member to pay">${view.members.map((m) => `<option value="${esc(m.name)}" ${m.name === payoutTo ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select>
            <input type="number" inputmode="numeric" min="1" step="1" data-field="payoutAmount" data-enter="alliance-payout" placeholder="Credits" value="${esc(shelf.payoutAmount)}" aria-label="Credits to pay out" />
            <button data-act="alliance-payout" data-v="${esc(payoutTo)}" ${payout > 0 && payout <= view.treasury ? '' : 'disabled'}>Pay out</button></div>
          <p class="fine">${payout > view.treasury ? `The treasury holds ${num(view.treasury)} credits.` : 'Credits land in that member\'s campaign at once.'}</p>`
            : ''
        }
        <h4>Leave</h4>
        <button class="danger" data-act="alliance-ask-leave" ${founderStuck ? 'disabled' : ''}>Leave ${esc(view.name)}</button>
        <p class="fine">${founderStuck ? 'Hand the alliance to another member before leaving.' : others.length === 0 ? `You are the last member: leaving dissolves ${esc(view.name)}${view.treasury ? ` and returns its ${num(view.treasury)} credits to you` : ''}.` : 'Your donations stay with the treasury.'}</p>
      </section>
    </div>
  </div>`;
}

function renderNonMember(host: Host, ui: UiState): string {
  const social = host.social;
  const shelf = ui.shelf;
  const nameOk = ALLIANCE_NAME_RE.test(shelf.createName);
  const tagOk = ALLIANCE_TAG_RE.test(shelf.createTag);
  const invites = social.invites.length
    ? social.invites
        .map(
          (i) => `<div class="member-row invite">
          <div><b>${esc(i.name)} <span class="tag">[${esc(i.tag)}]</span></b><span>Invited by ${esc(i.from)} · ${i.members} member${i.members === 1 ? '' : 's'}</span></div>
          <div class="row-acts"><button class="primary small" data-act="alliance-accept" data-v="${i.allianceId}">Accept</button><button class="small" data-act="alliance-decline" data-v="${i.allianceId}">Decline</button></div>
        </div>`,
        )
        .join('')
    : '<p class="fine">No invitations waiting. Alliance founders and officers invite from the Players tab.</p>';

  return `<div class="two-col">
    <section class="panel">
      <header class="panel-head"><h3>Invitations</h3><span>${social.invites.length ? `${social.invites.length} waiting` : ''}</span></header>
      ${invites}
      <h4>What an alliance gives</h4>
      <p class="fine">A tag beside your name, a members-only chat channel, and a treasury that members donate to and officers pay from. Up to 50 members.</p>
    </section>
    <section class="panel">
      <header class="panel-head"><h3>Found an alliance</h3><span>you become its founder</span></header>
      <div class="form">
        <label for="al-name">Name, 3 to 24 letters, digits, spaces, hyphens or apostrophes</label>
        <input id="al-name" type="text" data-field="createName" data-validate="name" maxlength="24" autocomplete="off" value="${esc(shelf.createName)}" aria-invalid="${shelf.createErrors.name ? 'true' : 'false'}" />
        ${shelf.createErrors.name ? `<p class="fine reason">${esc(shelf.createErrors.name)}</p>` : ''}
        <label for="al-tag">Tag, 2 to 5 capital letters</label>
        <input id="al-tag" type="text" data-field="createTag" data-validate="tag" data-enter="alliance-create" maxlength="5" autocomplete="off" class="tag-input" value="${esc(shelf.createTag)}" aria-invalid="${shelf.createErrors.tag ? 'true' : 'false'}" />
        ${shelf.createErrors.tag ? `<p class="fine reason">${esc(shelf.createErrors.tag)}</p>` : ''}
      </div>
      <button class="primary" data-act="alliance-create" ${nameOk && tagOk ? '' : 'disabled'}>Found ${nameOk ? esc(shelf.createName) : 'the alliance'}${tagOk ? ` [${esc(shelf.createTag)}]` : ''}</button>
    </section>
  </div>`;
}

function renderAlliance(host: Host, ui: UiState): string {
  const social = host.social;
  if (social.alliance) return renderMember(host, ui, social.alliance);
  return renderNonMember(host, ui);
}

/* --------------------------------------------------------------- market */

function listingItem(l: ListingView, on: boolean, now: number): string {
  const left = timeLeft(l.expiresAt, now);
  return `<button class="list-item listing${on ? ' on' : ''}${l.mine ? ' mine' : ''}" data-act="shelf-listing" data-v="${l.id}">
    <span class="good-ico">${goodIcon(l.kind, 20)}</span>
    <span class="item-text"><b>${esc(goodName(l.kind, l.itemId))}</b>
      <span>${num(l.remaining)} × ${num(l.price)} cr · ${l.mine ? 'yours' : esc(l.seller)} · ${left || 'lapsed'}</span></span>
  </button>`;
}


/** Best ask, best bid, last trade and a two-week line of daily average prices. */
function priceStrip(host: Host, kind: GoodKind, itemId: string): string {
  const p = host.social.pricesFor(kind, itemId);
  if (!p) return '<div class="price-strip quiet"><span class="fine">Reading prices…</span></div>';
  const cell = (label: string, v: number | null, cls = ''): string => `<div class="${cls}"><span>${label}</span><b>${v === null ? '—' : `${num(v)} cr`}</b></div>`;
  let spark = '<span class="fine">No trades in the last two weeks.</span>';
  if (p.days.length) {
    const w = 180;
    const h = 40;
    const lo = Math.min(...p.days.map((d) => d.low));
    const hi = Math.max(...p.days.map((d) => d.high));
    const span = Math.max(1, hi - lo);
    const x = (i: number): number => (p.days.length === 1 ? w / 2 : (i / (p.days.length - 1)) * (w - 8) + 4);
    const y = (v: number): number => h - 4 - ((v - lo) / span) * (h - 8);
    const bars = p.days.map((d, i) => `<line x1="${x(i)}" x2="${x(i)}" y1="${y(d.high)}" y2="${y(d.low)}" class="range"/>`).join('');
    const line = p.days.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.avg).toFixed(1)}`).join('');
    const dots = p.days.map((d, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(d.avg).toFixed(1)}" r="2.6"/>`).join('');
    const vol = p.days.reduce((t, d) => t + d.volume, 0);
    spark = `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Daily average price over ${p.days.length} days">${bars}<path d="${line}"/>${dots}</svg><span class="fine">${p.days.length} day${p.days.length === 1 ? '' : 's'} · ${num(vol)} traded · range ${num(lo)}–${num(hi)} cr</span>`;
  }
  return `<div class="price-strip">${cell('Cheapest offer', p.bestAsk)}${cell('Best bid', p.bestBid)}${cell('Last trade', p.last)}<div class="spark-cell">${spark}</div></div>`;
}

/** Buy orders for one good that the player could sell into. */
function bidsFor(host: Host, kind: GoodKind, itemId: string, have: number): string {
  const bids = host.social.bids.filter((o) => o.kind === kind && o.itemId === itemId && !o.mine);
  if (!bids.length) return '<p class="fine">Nobody is bidding for this right now. List it below and buyers come to you.</p>';
  return `<div class="table-wrap"><table class="listings bids">
    <thead><tr><th>Buyer</th><th>Wants</th><th>Pays each</th><th></th></tr></thead>
    <tbody>${bids
      .slice(0, 6)
      .map((o) => {
        const n = Math.min(have, o.remaining);
        return `<tr><td>${esc(o.buyer)}</td><td class="n">${num(o.remaining)}</td><td class="n">${num(o.price)} cr</td>
          <td class="act"><button class="primary small" data-act="market-fill" data-v="${o.id}" data-n="${n}" ${n > 0 ? '' : 'disabled'}>Sell ${num(n)}</button></td></tr>`;
      })
      .join('')}</tbody></table></div>`;
}

/** Post a standing buy order for a good. */
function orderForm(host: Host, ui: UiState, kind: GoodKind, itemId: string): string {
  const state = host.state();
  const shelf = ui.shelf;
  const amount = toInt(shelf.orderAmount);
  const price = toInt(shelf.orderPrice);
  const total = amount * price;
  const reasons: string[] = [];
  if (amount <= 0) reasons.push('Order a positive whole number of units.');
  if (price <= 0) reasons.push('Offer a positive whole number of credits per unit.');
  if (total > state.credits) reasons.push(`Holds ${num(total)} credits; you have ${num(state.credits)}.`);
  return `<h4>Or post a buy order</h4>
    <div class="row-form three">
      <label for="order-amount">Units</label>
      <input id="order-amount" type="number" inputmode="numeric" min="1" step="1" data-field="orderAmount" value="${esc(shelf.orderAmount)}" />
      <span></span>
    </div>
    <div class="row-form three">
      <label for="order-price">Pay each</label>
      <input id="order-price" type="number" inputmode="numeric" min="1" step="1" data-field="orderPrice" data-enter="market-order" value="${esc(shelf.orderPrice)}" />
      <span class="fine">Sellers fill it when they like your price.</span>
    </div>
    ${amount > 0 && price > 0 ? reasons.map((r) => `<p class="fine reason">${esc(r)}</p>`).join('') : ''}
    <div class="detail-cta"><button data-act="market-order" data-v="${kind}" data-m="${esc(itemId)}" data-n="${amount}" data-p="${price}" ${reasons.length ? 'disabled' : ''}>Post order: ${num(amount)} at ${num(price)} cr (${num(total)} held)</button></div>
    <p class="fine">The credits leave your campaign into escrow now and the goods arrive as sellers fill it. Orders run 72 hours; what is unfilled comes back. Up to 10 at once.</p>`;
}

function renderBuy(host: Host, ui: UiState, now: number): string {
  const social = host.social;
  const state = host.state();
  const shelf = ui.shelf;
  const kinds = `<div class="pills kinds">
    <button class="pill${shelf.marketKind === '' ? ' on' : ''}" data-act="shelf-kind" data-v="">All goods</button>
    ${GOOD_KINDS.map((k) => `<button class="pill${shelf.marketKind === k ? ' on' : ''}" data-act="shelf-kind" data-v="${k}">${KIND_LABEL[k]}</button>`).join('')}
  </div>`;
  const listings = social.listings.filter((l) => !shelf.marketKind || l.kind === shelf.marketKind);
  if (!listings.length) {
    const k = shelf.marketKind && shelf.marketKind !== 'module' ? shelf.marketKind : '';
    return (
      kinds +
      empty('Nothing on offer', shelf.marketKind ? `No open listings for ${KIND_LABEL[shelf.marketKind].toLowerCase()} right now. Post a buy order and sellers come to you; Tallow still sells raw stock at 2.5x on the Station screen.` : 'No open listings right now. Pick a good above to post a buy order, or list from the Sell tab.') +
      (k ? `<article class="panel buy-card">${priceStrip(host, k, '')}${orderForm(host, ui, k, '')}</article>` : '')
    );
  }
  const picked = listings.find((l) => l.id === shelf.buyListing) ?? listings[0];
  if (!picked) return kinds;
  const amount = shelf.buyAmount === '' ? picked.remaining : toInt(shelf.buyAmount);
  const total = amount * picked.price;
  const fee = Math.floor((total * MARKET_FEE_PCT) / 100);
  const have = held(state, picked.kind, picked.itemId);
  const room = RESOURCES.includes(picked.kind as ResourceId) ? storageCap(state) - state.stock[picked.kind as ResourceId] : Infinity;
  const reasons: string[] = [];
  if (picked.mine) reasons.push('This is your own listing. Cancel it under My listings instead.');
  if (amount <= 0) reasons.push('Buy a positive whole number of units.');
  else if (amount > picked.remaining) reasons.push(`Only ${num(picked.remaining)} left.`);
  if (total > state.credits) reasons.push(`Costs ${num(total)} credits; you hold ${num(state.credits)}.`);
  if (amount > room) reasons.push(`The warehouse has room for ${num(Math.max(0, room))} more ${KIND_LABEL[picked.kind].toLowerCase()}.`);
  const module = picked.kind === 'module' ? MODULE_BY_ID[picked.itemId] : undefined;

  return `${kinds}<div class="split">
    <nav class="split-list" aria-label="Listings">${listings.map((l) => listingItem(l, l.id === picked.id, now)).join('')}</nav>
    <div class="split-detail">
      <article class="panel buy-card" data-key="buy-${picked.id}">
        <header class="panel-head"><h3>${goodIcon(picked.kind, 22)} ${esc(goodName(picked.kind, picked.itemId))}</h3><span>${timeLeft(picked.expiresAt, now) || 'lapsed'}</span></header>
        ${priceStrip(host, picked.kind, picked.itemId)}
        ${module ? `<p class="fine">${RARITY_NAMES[module.rarity]} ${esc(module.slot)} module · +${module.bonusPct}% ${esc(module.stat)}</p>` : ''}
        <div class="stat-grid four">
          <div><span>Per unit</span><b>${num(picked.price)} cr</b></div>
          <div><span>On offer</span><b>${num(picked.remaining)}</b></div>
          <div><span>Seller</span><b>${picked.mine ? 'You' : esc(picked.seller)}</b></div>
          <div><span>You hold</span><b>${num(have)}${room !== Infinity ? ` <small>/ ${num(storageCap(state))}</small>` : ''}</b></div>
        </div>
        <h4>Buy</h4>
        <div class="row-form three">
          <label for="buy-amount">Units</label>
          <input id="buy-amount" type="number" inputmode="numeric" min="1" max="${picked.remaining}" step="1" data-field="buyAmount" data-enter="market-buy" value="${esc(shelf.buyAmount === '' ? String(picked.remaining) : shelf.buyAmount)}" />
          <button class="small" data-act="shelf-buy-all" data-v="${picked.remaining}">Whole lot</button>
        </div>
        <div class="chips"><span class="chip">${num(total)} cr total</span><span class="chip quiet">${num(fee)} cr of that is Tallow's fee, paid by the seller</span></div>
        ${reasons.map((r) => `<p class="fine reason">${esc(r)}</p>`).join('')}
        <div class="detail-cta"><button class="primary big" data-act="market-buy" data-v="${picked.id}" data-n="${amount}" ${reasons.length ? 'disabled' : ''}>Buy ${num(amount)} for ${num(total)} cr</button></div>
        <p class="fine">Credits leave your campaign and the goods arrive in the warehouse as soon as the server confirms. Partial lots are fine: the rest stays listed.</p>
        ${orderForm(host, ui, picked.kind, picked.itemId)}
      </article>
    </div>
  </div>`;
}

/** The eight kinds of goods a campaign can list, with every module held as its own line. */
function sellable(state: GameState): { kind: GoodKind; itemId: string; count: number; floor: number }[] {
  const rows: { kind: GoodKind; itemId: string; count: number; floor: number }[] = [];
  for (const r of RESOURCES) rows.push({ kind: r, itemId: '', count: state.stock[r], floor: RESOURCE_PRICES[r] ?? 0 });
  for (const r of REFINED) rows.push({ kind: r, itemId: '', count: state.refined[r], floor: 0 });
  rows.push({ kind: 'parts', itemId: '', count: state.parts, floor: 0 });
  rows.push({ kind: 'token', itemId: '', count: state.tokens, floor: 0 });
  for (const [id, count] of Object.entries(state.inventory)) {
    if (count > 0 && MODULE_BY_ID[id]) rows.push({ kind: 'module', itemId: id, count, floor: 0 });
  }
  return rows;
}

function renderSell(host: Host, ui: UiState): string {
  const state = host.state();
  const shelf = ui.shelf;
  const rows = sellable(state);
  const picked = rows.find((r) => r.kind === shelf.sellKind && r.itemId === shelf.sellItem) ?? rows[0];
  if (!picked) return empty('Nothing to sell', 'Gather stock, refine it and fabricate components first.');
  const amount = toInt(shelf.sellAmount);
  const price = toInt(shelf.sellPrice);
  const gross = amount * price;
  const fee = Math.floor((gross * MARKET_FEE_PCT) / 100);
  const reasons: string[] = [];
  if (picked.count <= 0) reasons.push(`You hold no ${goodName(picked.kind, picked.itemId).toLowerCase()}.`);
  else if (amount <= 0) reasons.push('List a positive whole number of units.');
  else if (amount > picked.count) reasons.push(`You hold ${num(picked.count)}.`);
  if (price <= 0) reasons.push('Price is a positive whole number of credits per unit.');
  const module = picked.kind === 'module' ? MODULE_BY_ID[picked.itemId] : undefined;
  const name = goodName(picked.kind, picked.itemId);

  const list = rows
    .map(
      (r) => `<button class="list-item${r === picked ? ' on' : ''}${r.count === 0 ? ' none' : ''}" data-act="shelf-sell" data-v="${r.kind}" data-m="${esc(r.itemId)}">
      <span class="good-ico">${goodIcon(r.kind, 20)}</span>
      <span class="item-text"><b>${esc(goodName(r.kind, r.itemId))}</b><span>${num(r.count)} held${r.floor ? ` · Tallow pays ${r.floor} cr` : ''}</span></span>
    </button>`,
    )
    .join('');

  return `<div class="split">
    <nav class="split-list" aria-label="Your goods"><h3 class="list-head">Warehouse</h3>${list}</nav>
    <div class="split-detail">
      <article class="panel sell-card" data-key="sell-${picked.kind}-${esc(picked.itemId)}">
        <header class="panel-head"><h3>${goodIcon(picked.kind, 22)} List ${esc(name)}</h3><span>${num(picked.count)} held</span></header>
        ${module ? `<p class="fine">${RARITY_NAMES[module.rarity]} ${esc(module.slot)} module · +${module.bonusPct}% ${esc(module.stat)}</p>` : ''}
        ${priceStrip(host, picked.kind, picked.itemId)}
        <h4>Sell now to a buy order</h4>
        ${bidsFor(host, picked.kind, picked.itemId, picked.count)}
        <h4>Or list it</h4>
        <div class="row-form three">
          <label for="sell-amount">Units</label>
          <input id="sell-amount" type="number" inputmode="numeric" min="1" max="${picked.count}" step="1" data-field="sellAmount" placeholder="${num(picked.count)}" value="${esc(shelf.sellAmount)}" />
          <button class="small" data-act="shelf-sell-all" data-v="${picked.count}" ${picked.count ? '' : 'disabled'}>All ${num(picked.count)}</button>
        </div>
        <div class="row-form three">
          <label for="sell-price">Per unit</label>
          <input id="sell-price" type="number" inputmode="numeric" min="1" step="1" data-field="sellPrice" data-enter="market-create" placeholder="${picked.floor ? `Tallow pays ${picked.floor}` : 'credits'}" value="${esc(shelf.sellPrice)}" />
          <span class="fine">${picked.floor ? `Tallow buys at ${picked.floor} and sells at ${Math.round(picked.floor * 2.5)} cr, so trades settle between.` : 'No standing order at Tallow for this: the price is yours.'}</span>
        </div>
        <div class="chips">
          <span class="chip">${num(gross)} cr gross</span>
          <span class="chip quiet">${num(fee)} cr fee (${MARKET_FEE_PCT}%)</span>
          <span class="chip good">${num(gross - fee)} cr to you</span>
        </div>
        ${reasons.map((r) => `<p class="fine reason">${esc(r)}</p>`).join('')}
        <div class="detail-cta"><button class="primary big" data-act="market-create" data-v="${picked.kind}" data-m="${esc(picked.itemId)}" data-n="${amount}" data-p="${price}" ${reasons.length ? 'disabled' : ''}>List ${num(amount)} at ${num(price)} cr</button></div>
        <p class="fine">The goods leave the warehouse into escrow now. Listings run 72 hours; what has not sold comes back. Up to 20 listings at once. Credits, hulls and paid currency are never listed.</p>
      </article>
    </div>
  </div>`;
}

function renderMine(host: Host, now: number): string {
  return renderMyListings(host, now) + renderMyOrders(host, now);
}

function renderMyOrders(host: Host, now: number): string {
  const mine = host.social.myBids;
  if (!mine.length) return '<h3 class="list-head">Your buy orders</h3><p class="fine">None up. Post one from the Buy tab: pick a good, set units and a price.</p>';
  const rows = mine
    .map(
      (o) => `<tr><td>${goodIcon(o.kind, 16)} ${esc(goodName(o.kind, o.itemId))}</td><td class="n">${num(o.remaining)}</td><td class="n">${num(o.price)} cr</td>
        <td class="n">${num(o.remaining * o.price)} cr</td><td>${timeLeft(o.expiresAt, now) || 'lapsed'}</td>
        <td class="act"><button class="small" data-act="market-order-cancel" data-v="${o.id}">Withdraw</button></td></tr>`,
    )
    .join('');
  return `<h3 class="list-head">Your buy orders</h3><div class="table-wrap"><table class="listings">
    <thead><tr><th>Good</th><th>Still wanted</th><th>Pays each</th><th>Held</th><th>Expires</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

function renderMyListings(host: Host, now: number): string {
  const mine = host.social.mine;
  if (!mine.length) return empty('No listings of yours', 'List goods from the Sell tab. They stay up for 72 hours.');
  const rows = mine
    .map((l) => {
      const left = timeLeft(l.expiresAt, now);
      return `<tr class="${left ? '' : 'lapsed'}">
        <td>${goodIcon(l.kind, 16)} ${esc(goodName(l.kind, l.itemId))}</td>
        <td class="n">${num(l.remaining)}</td>
        <td class="n">${num(l.price)} cr</td>
        <td class="n">${num(l.remaining * l.price)} cr</td>
        <td>${left || '<span class="warn">Lapsed, waiting for warehouse room</span>'}</td>
        <td class="act">${left ? `<button class="small" data-act="market-cancel" data-v="${l.id}">Cancel</button>` : `<button class="primary small" data-act="market-cancel" data-v="${l.id}">Collect</button>`}</td>
      </tr>`;
    })
    .join('');
  return `<p class="lede">What you have up. Cancelling returns what is left to the warehouse. A lapsed listing could not return on its own, usually because the warehouse was full: make room and Collect.</p>
    <div class="table-wrap"><table class="listings">
      <thead><tr><th>Good</th><th>Left</th><th>Per unit</th><th>Asking</th><th>Expires</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

function renderMarket(host: Host, ui: UiState): string {
  const now = Date.now();
  const sub = ui.shelf.market;
  const seg = (id: 'buy' | 'sell' | 'mine', label: string, badge = 0): string =>
    `<button class="${sub === id ? 'on' : ''}" data-act="shelf-market" data-v="${id}" aria-pressed="${sub === id}">${esc(label)}${badge ? `<i>${badge}</i>` : ''}</button>`;
  const body = sub === 'sell' ? renderSell(host, ui) : sub === 'mine' ? renderMine(host, now) : renderBuy(host, ui, now);
  return `<div class="seg-tabs" role="tablist">${seg('buy', 'Buy')}${seg('sell', 'Sell')}${seg('mine', 'Mine', host.social.mine.length + host.social.myBids.length)}</div>${body}`;
}


/* -------------------------------------------------------------- friends */

const LAST_SEEN: Record<LastSeenBand, string> = {
  now: 'On the Shelf now',
  hour: 'Seen within the hour',
  day: 'Seen today',
  week: 'Seen this week',
  month: 'Seen this month',
  longer: 'Not seen for a month or more',
};

export function titleName(id: string): string {
  return TITLE_BY_ID[id]?.name ?? id;
}

/** `name [TAG]`, escaped, the way it reads on the map. */
function nameTag(name: string, tag: string | null): string {
  return `${esc(name)}${tag ? ` <span class="tag">[${esc(tag)}]</span>` : ''}`;
}

function friendRow(e: FriendEntry, acts: string): string {
  return `<div class="member-row friend${e.online ? ' online' : ''}">
    <i class="presence" title="${e.online ? 'On the Shelf now' : esc(ago(e.minutesAgo))}"></i>
    <span class="emblem-sm" title="${esc(emblemName(e.emblem))}">${emblemGlyph(e.emblem, 18)}</span>
    <div><b>${nameTag(e.name, e.tag)}</b><span>${esc(titleName(e.title))} · ${e.online ? 'online' : esc(ago(e.minutesAgo))}</span></div>
    <div class="row-acts">${acts}</div>
  </div>`;
}

const act = (verb: string, label: string, name: string, cls = 'small'): string => `<button class="${cls}" data-act="${verb}" data-v="${esc(name)}">${esc(label)}</button>`;

/** The player's own card at the top of the Friends tab. */
function renderMyCard(me: ProfileView | null, name: string): string {
  if (!me) {
    return `<section class="panel me-card"><div class="profile-head"><span class="emblem-big faint">${emblemGlyph('anchor', 40)}</span>
      <div class="profile-id"><h3>${esc(name)}</h3><span class="fine">Reading your profile…</span></div></div></section>`;
  }
  return `<section class="panel me-card" data-key="me-card">
    <div class="profile-head">
      <span class="emblem-big" title="${esc(emblemName(me.emblem))}">${emblemGlyph(me.emblem, 40)}</span>
      <div class="profile-id">
        <h3>${nameTag(me.name, me.tag)}</h3>
        <span class="fine">${esc(titleName(me.title))}${me.alliance ? ` · ${esc(me.alliance)}` : ''} · member since ${new Date(me.memberSince).toLocaleDateString()}</span>
      </div>
      <button data-act="profile-edit">Edit profile</button>
    </div>
    <p class="bio${me.bio ? '' : ' faint'}">${me.bio ? esc(me.bio) : 'No bio yet. Say who you are on the Shelf: other commanders read it on your profile.'}</p>
  </section>`;
}

function renderFriends(host: Host, ui: UiState): string {
  const social = host.social;
  const shelf = ui.shelf;
  const me = host.online().name;
  const view = social.friends;
  const top = renderMyCard(social.me, me);
  if (view === null) return top + empty('Reading your friends', 'The list is on its way.');

  const online = view.friends.filter((f) => f.online).length;
  const friends = view.friends.length
    ? view.friends.map((f) => friendRow(f, act('profile', 'Profile', f.name) + act('friend-ask-remove', 'Remove', f.name) + act('friend-ask-block', 'Block', f.name))).join('')
    : '<p class="fine">No friends yet. Ask by name below, or from any profile card: tap a name in chat or a row on the Players tab.</p>';
  const incoming = view.incoming.length
    ? view.incoming.map((f) => friendRow(f, act('profile', 'Profile', f.name) + act('friend-accept', 'Accept', f.name, 'primary small') + act('friend-decline', 'Decline', f.name))).join('')
    : '<p class="fine">Nobody is waiting on you.</p>';
  const outgoing = view.outgoing.length
    ? view.outgoing.map((f) => friendRow(f, act('profile', 'Profile', f.name) + act('friend-cancel', 'Cancel', f.name))).join('')
    : '<p class="fine">No requests of yours are waiting.</p>';
  const blocked = view.blocked.length
    ? `<div class="chips">${view.blocked.map((n) => `<span class="chip quiet blocked">${esc(n)} <button class="link" data-act="friend-unblock" data-v="${esc(n)}">Unblock</button></span>`).join('')}</div>`
    : '<p class="fine">Nobody blocked. A blocked player cannot ask to be friends, their chat lines are hidden from you, and your fleets leave their map.</p>';
  const wanted = shelf.friendName.trim();

  return `${top}<div class="two-col friends">
    <section class="panel">
      <header class="panel-head"><h3>Friends</h3><span>${view.friends.length} of 200${online ? ` · ${online} online` : ''}</span></header>
      <div class="members">${friends}</div>
      <h4>Add a friend by name</h4>
      <div class="row-form"><input type="text" data-field="friendName" data-enter="friend-request-form" maxlength="20" autocomplete="off" placeholder="Commander name" value="${esc(shelf.friendName)}" aria-label="Commander to add" />
        <button class="primary" data-act="friend-request-form" ${wanted && wanted.toLowerCase() !== me.toLowerCase() ? '' : 'disabled'}>Send request</button></div>
      <p class="fine">They see the request on their Friends tab. If they have already asked you, you become friends at once. Friends are drawn in green on your map.</p>
    </section>
    <section class="panel">
      <header class="panel-head"><h3>Requests</h3><span>${view.incoming.length ? `${view.incoming.length} waiting on you` : ''}</span></header>
      <h4>Incoming</h4>
      <div class="members">${incoming}</div>
      <h4>Sent</h4>
      <div class="members">${outgoing}</div>
      <h4>Blocked</h4>
      ${blocked}
    </section>
  </div>`;
}

/* ------------------------------------------------------------- profiles */

/** The right friend buttons for how the viewer stands with this player. */
function friendActions(name: string, state: FriendState): string {
  switch (state) {
    case 'self':
      return `<button class="primary" data-act="profile-edit">Edit profile</button>`;
    case 'none':
      return `<button class="primary" data-act="friend-request" data-v="${esc(name)}">Add friend</button><button data-act="friend-ask-block" data-v="${esc(name)}">Block</button>`;
    case 'requested':
      return `<span class="chip quiet">Requested</span><button data-act="friend-cancel" data-v="${esc(name)}">Cancel request</button>`;
    case 'incoming':
      return `<span class="chip">Wants to be friends</span><button class="primary" data-act="friend-accept" data-v="${esc(name)}">Accept</button><button data-act="friend-decline" data-v="${esc(name)}">Decline</button>`;
    case 'friends':
      return `<span class="chip good">Friends</span><button data-act="friend-ask-remove" data-v="${esc(name)}">Remove</button><button data-act="friend-ask-block" data-v="${esc(name)}">Block</button>`;
    case 'blocked':
      return `<span class="chip quiet">Blocked</span><button data-act="friend-unblock" data-v="${esc(name)}">Unblock</button>`;
  }
}

/** Body of the profile card dialog. The name is the dialog's title, so it is not repeated. */
export function renderProfileCard(host: Host, name: string): string {
  const p = host.social.profileOf(name);
  if (!p) return `<p class="fine">Reading the profile…</p>`;
  const cell = (label: string, value: number): string => `<div><span>${esc(label)}</span><b>${num(value)}</b></div>`;
  return `<div class="profile-card${p.friend === 'friends' ? ' is-friend' : ''}" data-key="profile-${esc(p.name)}">
    <div class="profile-head">
      <span class="emblem-big" title="${esc(emblemName(p.emblem))}">${emblemGlyph(p.emblem, 48)}</span>
      <div class="profile-id">
        <h3>${esc(titleName(p.title))}${p.tag ? ` <span class="tag">[${esc(p.tag)}]</span>` : ''}</h3>
        <span class="fine">${p.alliance ? `${esc(p.alliance)} · ` : ''}member since ${new Date(p.memberSince).toLocaleDateString()}</span>
        <span class="fine seen${p.online ? ' online' : ''}"><i class="presence"></i>${esc(LAST_SEEN[p.lastSeen] ?? p.lastSeen)}</span>
      </div>
    </div>
    <p class="bio${p.bio ? '' : ' faint'}">${p.bio ? esc(p.bio) : 'No bio.'}</p>
    <div class="stat-grid five">
      ${cell('Ships', p.ships)}${cell('Surveys', p.surveys)}${cell('Contracts settled', p.contractsSettled)}${cell('Activities', p.activitiesDone)}${cell('Reclamation stages', p.reclamationStages)}
    </div>
    <div class="bands">${FACTIONS.map((f) => bandPill(f.id, p.standing[f.id] ?? 'neutral')).join('')}</div>
    <div class="profile-acts">${friendActions(p.name, p.friend)}${p.name !== host.online().name ? `<button data-act="dm-open" data-v="${esc(p.name)}">Message</button><button class="quiet" data-act="report-open" data-v="${esc(p.name)}">Report</button>` : ''}</div>
  </div>`;
}

/** Whether the editor's drafts differ from the saved profile. */
export function profileDirty(me: ProfileView, shelf: ShelfState): boolean {
  return shelf.editEmblem !== me.emblem || shelf.editTitle !== me.title || cleanChat(shelf.editBio) !== me.bio;
}

/** Body of the "My profile" editor dialog: emblem grid, earned titles, bio. */
export function renderProfileEditor(host: Host, ui: UiState): string {
  const social = host.social;
  const me = social.me;
  const shelf = ui.shelf;
  if (!me) return `<p class="fine">Reading your profile…</p>`;
  const emblems = EMBLEMS.map(
    (id) =>
      `<button class="emblem-pick${shelf.editEmblem === id ? ' on' : ''}" data-act="edit-emblem" data-v="${id}" aria-pressed="${shelf.editEmblem === id}" title="${EMBLEM_NAMES[id]}">${emblemGlyph(id, 26)}<span>${EMBLEM_NAMES[id]}</span></button>`,
  ).join('');
  const titles = TITLES.map((t) => {
    const earned = me.titles.includes(t.id);
    const on = shelf.editTitle === t.id;
    return `<button class="pill${on ? ' on' : ''}${earned ? '' : ' locked'}" data-act="edit-title" data-v="${t.id}" ${earned ? '' : 'disabled'} aria-pressed="${on}" title="${esc(t.blurb)}">${esc(t.name)}</button>`;
  }).join('');
  const chosen = TITLE_BY_ID[shelf.editTitle];
  const bio = cleanChat(shelf.editBio);
  const dirty = profileDirty(me, shelf);
  return `<div class="profile-edit" data-key="profile-edit">
    <h4>Emblem</h4>
    <div class="emblem-grid">${emblems}</div>
    <h4>Title</h4>
    <div class="pills titles">${titles}</div>
    <p class="fine">${chosen ? esc(chosen.blurb) : ''} Greyed titles are not earned yet; hover one to see how.</p>
    <h4><label for="edit-bio">Bio</label></h4>
    <textarea id="edit-bio" data-field="editBio" maxlength="${BIO_MAX_CHARS}" rows="4" placeholder="Who you are on the Shelf, in a few lines." aria-label="Bio">${esc(shelf.editBio)}</textarea>
    <p class="fine chat-count">${bio.length} / ${BIO_MAX_CHARS}</p>
    ${social.profileError ? `<p class="fine reason">${esc(social.profileError)}</p>` : ''}
    <div class="detail-cta"><button class="primary big" data-act="profile-save" ${dirty ? '' : 'disabled'}>Save profile</button></div>
  </div>`;
}

/* ----------------------------------------------------------------- shell */

function offline(available: boolean): string {
  return empty(
    'The Shelf is online only',
    'Chat, the player directory, alliances and the market live on the server, alongside every other commander. Your offline campaign stays on this device.',
    available
      ? '<div class="detail-cta"><button class="primary big" data-act="online-open">Play online</button></div>'
      : '<p class="fine">This copy is not served by a game server, so there is nobody out there to meet.</p>',
  );
}

export function renderShelf(host: Host, ui: UiState, tab: string): string {
  const on = host.online();
  if (!on.signedIn) return offline(on.available);
  switch (tab) {
    case 'players':
      return renderPlayers(host, ui);
    case 'alliance':
      return renderAlliance(host, ui);
    case 'market':
      return renderMarket(host, ui);
    case 'friends':
      return renderFriends(host, ui);
    default:
      return renderChat(host, ui);
  }
}

export function shelfHead(host: Host): string {
  const on = host.online();
  if (!on.signedIn) return stat('Signed in', 'No') + stat('Server', on.available ? 'Reachable' : 'None');
  const social = host.social;
  const online = social.players?.filter((p) => p.minutesAgo <= ONLINE_MINUTES).length;
  const friendsOnline = social.friends?.friends.filter((f) => f.online).length;
  return (
    stat('On the Shelf', online === undefined ? '…' : String(online), online ? 'good' : '') +
    stat('Friends online', friendsOnline === undefined ? '…' : String(friendsOnline), friendsOnline ? 'good' : '') +
    stat('Alliance', social.alliance ? `[${esc(social.alliance.tag)}]` : 'None') +
    stat('Treasury', social.alliance ? num(social.alliance.treasury) : '—', social.alliance ? 'credits' : '') +
    stat('My listings', String(social.mine.length), social.mine.some((l) => l.expiresAt <= Date.now()) ? 'warn' : '')
  );
}
