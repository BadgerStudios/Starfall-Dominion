/**
 * The Store screen: scrip packs and one-time offers (real money, through the
 * server's Stripe checkout), what scrip buys (service tokens, label colours,
 * emblem frames), and the login calendar. Every scrip price shows its
 * real-money value beside it (docs/store.md). The store belongs to the Shelf
 * online: the offline campaign shows it but cannot buy.
 */
import { LOGIN_CALENDAR, OFFERS, SCRIP_PACKS, SCRIP_PER_USD, STORE_ITEMS, type StoreItem } from '../content/store';
import { HELPABLE_JOBS } from '../sim/engine';
import type { GameState, Job } from '../sim/types';
import { esc, num } from './format';
import { icon } from './icons';
import type { Host } from './state';

export const STORE_TABS: readonly { id: string; label: string }[] = [
  { id: 'scrip', label: 'Scrip' },
  { id: 'spend', label: 'Spend scrip' },
  { id: 'calendar', label: 'Calendar' },
];

const usd = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const scripValue = (scrip: number): string => usd(Math.round((scrip / SCRIP_PER_USD) * 100));

const stat = (label: string, value: string, tone = ''): string => `<div class="head-stat ${tone}"><span>${esc(label)}</span><b>${value}</b></div>`;

export function storeHead(state: GameState): string {
  return stat('Scrip', num(state.scrip), 'credits') + stat('Service tokens', num(state.tokens)) + stat('Calendar', `Day ${state.login.days % LOGIN_CALENDAR.length || (state.login.days ? LOGIN_CALENDAR.length : 0)}`);
}

/** Whether a token can finish this job now: the button beside a timer. */
export function tokenButton(state: GameState, job: Job | undefined, signedIn: boolean): string {
  if (!job || !signedIn || state.tokens < 1 || !HELPABLE_JOBS.has(job.kind) || job.dueAt <= state.time) return '';
  return `<button class="small token-use" data-act="use-token" data-v="${job.id}" title="Spend 1 service token to finish this now (you hold ${state.tokens})">${icon('fast', 14)}Finish now</button>`;
}

function offlineCallout(host: Host): string {
  if (host.online().signedIn) return '';
  return `<div class="callout"><b>The store is part of the Shelf online</b><p>Scrip, tokens and cosmetics live on your online commander, not on this device's campaign.</p>
    <button class="primary small" data-act="online-open">Sign in to the Shelf</button></div>`;
}

function scripTab(host: Host, payments: boolean | null): string {
  const state = host.state();
  const on = host.online().signedIn;
  const canPay = on && payments === true;
  const note =
    payments === false
      ? '<div class="callout warn"><b>Payments are not connected yet</b><p>Badger Studios is still setting up the payment account. Nothing can be charged, and the buttons stay off until it is ready.</p></div>'
      : '';
  const packs = SCRIP_PACKS.map(
    (p) => `<article class="store-card pack">
      <div class="store-coin">${icon('credits', 26)}</div>
      ${p.bonusPct ? `<span class="store-badge">+${p.bonusPct}%</span>` : ''}
      <h3>${esc(p.name)}</h3>
      <p class="store-amount"><b>${num(p.scrip)}</b> scrip</p>
      <button class="primary" data-act="store-checkout" data-v="${p.id}" ${canPay ? '' : 'disabled'}>Buy · ${usd(p.cents)}</button>
    </article>`,
  ).join('');
  const offers = OFFERS.map((o) => {
    const owned = state.offers.includes(o.id);
    return `<article class="store-card offer${owned ? ' owned' : ''}">
      <h3>${esc(o.name)}</h3>
      <p class="blurb">${esc(o.blurb)}</p>
      <p class="fine">Worth ${scripValue(o.scrip)} in scrip alone.</p>
      ${owned ? '<span class="pill good">Bought</span>' : `<button class="primary" data-act="store-checkout" data-v="${o.id}" ${canPay ? '' : 'disabled'}>Buy once · ${usd(o.cents)}</button>`}
    </article>`;
  }).join('');
  return `${offlineCallout(host)}${note}
    <p class="lede">Scrip buys service tokens and cosmetics. Nothing in the store builds a ship or wins a fight: every hull is built or recovered in play. ${SCRIP_PER_USD} scrip is about $1.</p>
    <h4>Scrip</h4><div class="store-grid">${packs}</div>
    <h4>One-time offers</h4><div class="store-grid offers">${offers}</div>`;
}

function itemCard(state: GameState, item: StoreItem, on: boolean): string {
  const owned = item.kind !== 'token' && state.cosmetics.includes(item.id);
  const worn = item.kind !== 'token' && state.equipped[item.kind] === item.id;
  const afford = state.scrip >= item.scrip;
  const swatch =
    item.kind === 'token'
      ? `<div class="store-swatch token">${icon('fast', 24)}</div>`
      : item.kind === 'frame'
        ? `<div class="store-swatch frame" style="--sw:${esc(item.colour ?? '#ecca86')}"><i></i></div>`
        : `<div class="store-swatch label" style="--sw:${esc(item.colour ?? '#ecca86')}"><span>Quiet Account</span></div>`;
  let act: string;
  if (item.kind === 'token') {
    act = `<button class="primary" data-act="store-buy" data-v="${item.id}" ${on && afford ? '' : 'disabled'}>Buy · ${item.scrip} scrip</button>`;
  } else if (worn) {
    act = `<button data-act="store-equip" data-v="" data-slot="${item.kind}" ${on ? '' : 'disabled'}>Take off</button>`;
  } else if (owned) {
    act = `<button class="primary" data-act="store-equip" data-v="${item.id}" data-slot="${item.kind}" ${on ? '' : 'disabled'}>Wear</button>`;
  } else {
    act = `<button class="primary" data-act="store-buy" data-v="${item.id}" ${on && afford ? '' : 'disabled'}>Buy · ${item.scrip} scrip</button>`;
  }
  const why = on && !owned && !afford ? `<p class="fine reason">Short of ${num(item.scrip - state.scrip)} scrip. <button class="link" data-act="tab" data-v="scrip">Get scrip</button></p>` : '';
  return `<article class="store-card item${worn ? ' worn' : owned ? ' owned' : ''}">
    ${swatch}
    <h3>${esc(item.name)}</h3>
    <p class="blurb">${esc(item.blurb)}</p>
    <p class="fine">${item.scrip} scrip · about ${scripValue(item.scrip)}${worn ? ' · <b>Wearing</b>' : owned ? ' · Owned' : ''}</p>
    ${why}${act}
  </article>`;
}

function spendTab(host: Host): string {
  const state = host.state();
  const on = host.online().signedIn;
  const group = (kind: StoreItem['kind']): string =>
    STORE_ITEMS.filter((i) => i.kind === kind)
      .map((i) => itemCard(state, i, on))
      .join('');
  return `${offlineCallout(host)}
    <h4>Service tokens · you hold ${num(state.tokens)}</h4>
    <p class="fine">Use one from any build, refining, fabrication, restoration or facility timer: press <b>Finish now</b> beside it. Tokens can also be sold on the Shelf market.</p>
    <div class="store-grid">${group('token')}</div>
    <h4>Label colours</h4><p class="fine">Your own ship names on the map wear this colour.</p><div class="store-grid">${group('label')}</div>
    <h4>Emblem frames</h4><p class="fine">A ring around your emblem at the top right and on your profile.</p><div class="store-grid">${group('frame')}</div>`;
}

function calendarTab(host: Host): string {
  const state = host.state();
  const today = new Date().toISOString().slice(0, 10);
  const claimedToday = state.login.last === today;
  const len = LOGIN_CALENDAR.length;
  const done = state.login.days % len;
  // After a full lap the grid shows the finished lap until the next claim starts a new one.
  const shownDone = done === 0 && state.login.days > 0 && claimedToday ? len : done;
  const cells = LOGIN_CALENDAR.map((d, i) => {
    const claimed = i < shownDone;
    const next = i === shownDone && !claimedToday;
    const bits = [`${num(d.credits)} cr`, d.alloy ? `${d.alloy} alloy` : '', d.silicate ? `${d.silicate} silicate` : '', d.volatile ? `${d.volatile} volatile` : '', d.tokens ? `${d.tokens} token` : ''].filter(Boolean);
    return `<div class="cal-day${claimed ? ' claimed' : ''}${next ? ' next' : ''}${d.tokens ? ' big' : ''}"><span>Day ${d.day}</span><b>${bits.join('<br>')}</b>${claimed ? `<i>${icon('flag', 12)}</i>` : ''}</div>`;
  }).join('');
  const line = !host.online().signedIn
    ? 'Sign in to the Shelf to collect the calendar.'
    : claimedToday
      ? "Today's reward is collected. The next one arrives with your first visit after midnight UTC."
      : 'Your next visit collects the highlighted day.';
  return `${offlineCallout(host)}<p class="lede">One reward for each day you visit, in order. A missed day costs nothing: the next visit just collects the next day. ${esc(line)}</p>
    <div class="cal-grid">${cells}</div>`;
}

export function renderStore(host: Host, tab: string, payments: boolean | null): string {
  if (tab === 'spend') return spendTab(host);
  if (tab === 'calendar') return calendarTab(host);
  return scripTab(host, payments);
}
