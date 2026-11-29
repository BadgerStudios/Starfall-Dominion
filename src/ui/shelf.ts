/**
 * The Shelf screen: the shared world's chat, player directory, alliance and
 * market, rendered from the `SocialClient` snapshot the way every other screen
 * renders from `GameState`. Actions are `data-act` buttons handled in app.ts.
 */
import { emblem } from '../assets/portraits';
import { FACTIONS, MODULE_BY_ID, RARITY_NAMES, RESOURCE_PRICES } from '../content';
import { storageCap } from '../sim/ledger';
import type { GameState, RefinedId, ResourceId } from '../sim/types';
import { REFINED, RESOURCES } from '../sim/types';
import { artLayer } from './art';
import { esc, num } from './format';
import { icon } from './icons';
import { ALLIANCE_NAME_RE, ALLIANCE_TAG_RE, CHAT_MAX_CHARS, GOOD_KINDS, MARKET_FEE_PCT, cleanChat, type AllianceView, type ChatMessage, type GoodKind, type ListingView, type PlayerView, type Role } from './social';
import type { Host, ShelfState, UiState } from './state';

export const SHELF_TABS: readonly { id: string; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'players', label: 'Players' },
  { id: 'alliance', label: 'Alliance' },
  { id: 'market', label: 'Market' },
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
  donate: '',
  payoutTo: '',
  payoutAmount: '',
  invitee: '',
  createName: '',
  createTag: '',
  createErrors: { name: '', tag: '' },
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
  return icon(kind === 'parts' || kind === 'module' ? 'refit' : 'cargo', size);
}

/** Units of a good the campaign holds right now. */
export function held(state: GameState, kind: GoodKind, itemId: string): number {
  if (kind === 'module') return state.inventory[itemId] ?? 0;
  if (kind === 'parts') return state.parts;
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
export function chatLog(lines: readonly ChatMessage[], me: string, emptyText: string): string {
  return lines.length
    ? lines
        .map(
          (m) =>
            `<div class="chat-line${m.from === me ? ' own' : ''}" data-id="${m.id}"><b>${esc(m.from)}</b><time>${timeOfDay(m.at)}</time><span>${esc(m.text)}</span></div>`,
        )
        .join('')
    : `<p class="chat-quiet">${esc(emptyText)}</p>`;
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
  const tab = `<button class="chat-tab${ui.chatbar ? ' on' : ''}" data-act="chatbar" aria-expanded="${ui.chatbar}" title="Chat (/)">
      ${icon('shelf', 18)}<span>Chat</span>${unread && !ui.chatbar ? `<i class="badge">${unread > 99 ? '99+' : unread}</i>` : ''}</button>`;
  if (!ui.chatbar) return tab;
  if (!on.signedIn) {
    return `${tab}<div class="chat-panel"><header><b>Chat</b><button class="link" data-act="chatbar">Close</button></header>
      <p class="chat-quiet">Chat is part of the Shelf online. ${on.available ? '<button class="link" data-act="online-open">Sign in</button> to talk.' : 'Open the alpha at starfall.badgerstudios.net.'}</p></div>`;
  }
  const allianceChannel = social.allianceChannel();
  const channel = ui.shelf.channel === 'alliance' && allianceChannel ? allianceChannel : 'shelf';
  const lines = social.messages.get(channel) ?? [];
  const draft = cleanChat(ui.shelf.draft);
  const pill = (id: 'shelf' | 'alliance', label: string): string =>
    `<button class="pill${(id === 'alliance') === (channel !== 'shelf') ? ' on' : ''}" data-act="shelf-channel" data-v="${id}">${esc(label)}</button>`;
  return `${tab}<div class="chat-panel">
    <header><b>Chat</b><div class="pills">${pill('shelf', 'Shelf')}${allianceChannel ? pill('alliance', `[${esc(social.alliance?.tag ?? '')}]`) : ''}</div><button class="link" data-act="chatbar">Close</button></header>
    <div class="chat-log" id="chat-log" data-key="bar-${esc(channel)}">${chatLog(lines, on.name, channel === 'shelf' ? 'Nobody has said anything yet.' : 'Your alliance channel.')}</div>
    ${social.chatError ? `<p class="fine reason chat-reason">${esc(social.chatError)}</p>` : ''}
    <div class="chat-compose">
      <input id="chat-input" type="text" data-field="draft" data-enter="chat-send" maxlength="${CHAT_MAX_CHARS}" autocomplete="off" placeholder="${channel === 'shelf' ? 'Say something to the Shelf' : 'Say something to your alliance'}" value="${esc(ui.shelf.draft)}" aria-label="Chat line" />
      <button class="primary" data-act="chat-send" data-v="${esc(channel)}" ${draft ? '' : 'disabled'}>Send</button>
    </div>
  </div>`;
}

function renderChat(host: Host, ui: UiState): string {
  const social = host.social;
  const me = host.online().name;
  const shelf = ui.shelf;
  const allianceChannel = social.allianceChannel();
  const channel = shelf.channel === 'alliance' && allianceChannel ? allianceChannel : 'shelf';
  const lines = social.messages.get(channel) ?? [];
  const draft = cleanChat(shelf.draft);
  const pill = (id: 'shelf' | 'alliance', label: string): string =>
    `<button class="pill${(id === 'alliance') === (channel !== 'shelf') ? ' on' : ''}" data-act="shelf-channel" data-v="${id}">${esc(label)}</button>`;

  const log = chatLog(lines, me, channel === 'shelf' ? 'Nobody has said anything yet. The whole Shelf reads this channel.' : 'Your alliance channel. Only members read it.');

  return `<div class="chat">
    <aside class="chat-side">
      <div class="pills">${pill('shelf', 'Shelf')}${allianceChannel ? pill('alliance', `[${social.alliance?.tag ?? ''}] ${social.alliance?.name ?? 'Alliance'}`) : ''}</div>
      <p class="fine">${channel === 'shelf' ? 'Everyone on the Shelf, every alliance. Be civil: the station master mutes.' : 'Members only. Plan here.'}</p>
      <p class="fine">Lines are ${CHAT_MAX_CHARS} characters at most, one every two seconds. The last 500 are kept.</p>
    </aside>
    <section class="chat-main">
      <div class="chat-log" id="chat-log" data-key="log-${esc(channel)}">${log}</div>
      ${social.chatError ? `<p class="fine reason chat-reason">${esc(social.chatError)}</p>` : ''}
      <div class="chat-compose">
        <input id="chat-input" type="text" data-field="draft" data-enter="chat-send" maxlength="${CHAT_MAX_CHARS}" autocomplete="off" placeholder="${channel === 'shelf' ? 'Say something to the Shelf' : 'Say something to your alliance'}" value="${esc(shelf.draft)}" aria-label="Chat line" />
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
        <td><i class="presence"></i>${esc(p.name)}${p.name === me ? ' <small>(you)</small>' : ''}</td>
        <td>${p.tag ? `<span class="tag">[${esc(p.tag)}]</span>` : '<span class="faint">—</span>'}</td>
        <td class="n">${num(p.ships)}</td>
        <td class="bands">${FACTIONS.map((f) => bandPill(f.id, p.standing[f.id] ?? 'neutral')).join('')}</td>
        <td>${esc(ago(p.minutesAgo))}</td>
        ${canInvite ? `<td class="act">${invitable ? `<button class="small" data-act="alliance-invite" data-v="${esc(p.name)}">Invite</button>` : ''}</td>` : ''}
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
      <thead><tr>${th('name', 'Commander')}${th('tag', 'Alliance')}${th('ships', 'Ships')}<th>Standing</th>${th('seen', 'Last seen')}${canInvite ? '<th></th>' : ''}</tr></thead>
      <tbody>${rows}</tbody></table></div>`
        : empty('Nobody by that name', 'Clear the search to see every commander on the Shelf.')
    }`;
}

/* ------------------------------------------------------------- alliance */

function memberActions(view: AllianceView, name: string, role: Role, me: string): string {
  if (name === me) return '<span class="fine">you</span>';
  const b = (act: string, label: string, v = name, extra = ''): string => `<button class="small" data-act="${act}" data-v="${esc(v)}" ${extra}>${esc(label)}</button>`;
  if (view.role === 'founder') {
    return [
      role === 'member' ? b('alliance-role', 'Make officer', name, 'data-r="officer"') : b('alliance-role', 'Make member', name, 'data-r="member"'),
      b('alliance-ask-handover', 'Hand over'),
      b('alliance-ask-kick', 'Remove'),
    ].join('');
  }
  if (view.role === 'officer' && role === 'member') return b('alliance-ask-kick', 'Remove');
  return '';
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

  return `<div class="ally">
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
    return kinds + empty('Nothing on offer', shelf.marketKind ? `No open listings for ${KIND_LABEL[shelf.marketKind].toLowerCase()} right now. Tallow still sells raw stock at 2.5x on the Station screen.` : 'No open listings right now. Be the first: list from the Sell tab.');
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
  return `<div class="seg-tabs" role="tablist">${seg('buy', 'Buy')}${seg('sell', 'Sell')}${seg('mine', 'My listings', host.social.mine.length)}</div>${body}`;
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
    default:
      return renderChat(host, ui);
  }
}

export function shelfHead(host: Host): string {
  const on = host.online();
  if (!on.signedIn) return stat('Signed in', 'No') + stat('Server', on.available ? 'Reachable' : 'None');
  const social = host.social;
  const online = social.players?.filter((p) => p.minutesAgo <= ONLINE_MINUTES).length;
  return (
    stat('On the Shelf', online === undefined ? '…' : String(online), online ? 'good' : '') +
    stat('Alliance', social.alliance ? `[${esc(social.alliance.tag)}]` : 'None') +
    stat('Treasury', social.alliance ? num(social.alliance.treasury) : '—', social.alliance ? 'credits' : '') +
    stat('My listings', String(social.mine.length), social.mine.some((l) => l.expiresAt <= Date.now()) ? 'warn' : '')
  );
}
