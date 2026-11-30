/**
 * The parts of the interface that answer "what needs me, what is happening,
 * and what happened while I was gone". Built from the interface study
 * (docs/ui-study.md): Civilization's next-action button and RimWorld's alert
 * list, OGame's overview with countdowns, idle-game return summaries,
 * Factorio and Anno statistics, the Civilopedia, and first-visit tips.
 * Everything here reads state; nothing sends a command.
 */
import { peoplesTab } from './peoples';
import {
  ACTIVITIES,
  ACTIVITY_BY_ID,
  DOCTRINES,
  FACTIONS,
  HULLS,
  HULL_BY_ID,
  MISSIONS,
  MISSION_BY_ID,
  MODULES,
  NODES,

  RESOURCE_PRICES,
  STATION_MODULES,
  STATION_MODULE_BY_KEY,
  WRECK_BY_ID,
} from '../content';
import { storageCap, stationPower } from '../sim/ledger';
import {
  FORMATION_DEFS,
  SPACE,
  activeIncursions,
  holdUsed,
  objectiveTarget,
  shipStats,
  stationUpgradeBlockers,
} from '../sim/rules';
import type { GameState, LedgerEntry, ShipInstance } from '../sim/types';
import { REFINED, RESOURCES } from '../sim/types';
import { RESOURCE_NAME, clock, duration, esc, num } from './format';
import { icon } from './icons';
import { renderGoals } from './goals';
import { currentObjective, nodeName, shipStatus } from './panels';
import type { Host, UiState } from './state';

/* ------------------------------------------------------------- needs you */

export type NeedTone = 'red' | 'amber' | 'go' | 'info';

export interface Need {
  /** Stable id, used for snoozing. */
  id: string;
  tone: NeedTone;
  icon: string;
  /** Short label for the pill. */
  label: string;
  count: number;
  /** One or two sentences: why this is here and what the tap does. */
  why: string;
  act: string;
  v: string;
  /** Changes when the situation changes, which brings a snoozed need back. */
  sig: string;
}

const TONE_RANK: Record<NeedTone, number> = { red: 0, amber: 1, go: 2, info: 3 };

/** Ships with no orders, docked ones last. */
export function idleShips(state: GameState): ShipInstance[] {
  return state.ships
    .filter((s) => s.job.kind === 'idle')
    .sort((a, b) => (a.node === state.station.node ? 1 : 0) - (b.node === state.station.node ? 1 : 0) || a.id - b.id);
}

/** Everything that wants the player's attention now, most urgent first. `reportsRead` adds a pill for unread battle reports. */
export function needs(state: GameState, reportsRead = Number.POSITIVE_INFINITY): Need[] {
  const out: Need[] = [];
  const unread = state.reports.filter((r) => r.id > reportsRead);
  if (unread.length) {
    const lost = unread.filter((r) => !r.won).length;
    out.push({
      id: 'reports',
      tone: lost ? 'amber' : 'info',
      icon: 'firepower',
      label: unread.length === 1 ? 'Battle report' : 'Battle reports',
      count: unread.length,
      why: `${unread.length} new: ${unread.length - lost} won, ${lost} broken off. Tap to read them.`,
      act: 'open-tab',
      v: 'overview:reports',
      sig: String(unread.at(-1)?.id ?? 0),
    });
  }

  for (const inc of activeIncursions(state)) {
    out.push({
      id: `incursion:${inc.node}`,
      tone: 'red',
      icon: 'firepower',
      label: `Incursion at ${nodeName(inc.node)}`,
      count: 1,
      why: `${inc.force.name}, strength ${inc.force.strength}, holds ${nodeName(inc.node)}. The site is closed until they are driven off or leave in ${duration((inc.force.until ?? state.time) - state.time)}. Tap to show it.`,
      act: 'focus-node',
      v: inc.node,
      sig: `${inc.node}`,
    });
  }

  const power = stationPower(state);
  if (power.net < 0) {
    out.push({
      id: 'power',
      tone: 'red',
      icon: 'power',
      label: 'Power short',
      count: 1,
      why: `The station draws ${power.draw} but supplies ${power.supply}. Upgrade the reactor or stand down a facility. Tap to open Facilities.`,
      act: 'open-tab',
      v: 'station:facilities',
      sig: `${power.draw}/${power.supply}`,
    });
  }

  const hurt = state.ships.filter((s) => s.hp < shipStats(s).maxHp / 2 && s.job.kind !== 'engaged');
  if (hurt.length) {
    const worst = hurt.reduce((a, b) => (a.hp / shipStats(a).maxHp < b.hp / shipStats(b).maxHp ? a : b));
    out.push({
      id: 'hurt',
      tone: hurt.some((s) => s.hp < shipStats(s).maxHp / 4) ? 'red' : 'amber',
      icon: 'hull',
      label: hurt.length === 1 ? `${worst.name} damaged` : 'Ships damaged',
      count: hurt.length,
      why: `${hurt.map((s) => `${s.name} ${Math.round((s.hp / shipStats(s).maxHp) * 100)}%`).join(', ')}. Damaged ships fight and haul worse; repair them at Tallow. Tap to select the worst.`,
      act: 'need-ship',
      v: String(worst.id),
      sig: hurt.map((s) => s.id).join(','),
    });
  }

  for (const m of MISSIONS) {
    const live = state.missions[m.id];
    if (live?.phase === 'objectives_complete') {
      out.push({
        id: `settle:${m.id}`,
        tone: 'go',
        icon: 'contracts',
        label: `Settle ${m.name}`,
        count: 1,
        why: `Every objective of ${m.name} is done. Settle it at Contracts for the reward.`,
        act: 'open-mission',
        v: m.id,
        sig: m.id,
      });
    } else if (live?.phase === 'active') {
      const obj = m.objectives[currentObjective(state, m)];
      if (obj?.kind === 'decide') {
        out.push({
          id: `decide:${m.id}`,
          tone: 'go',
          icon: 'help',
          label: 'Decision waiting',
          count: 1,
          why: `${m.name} needs your decision before it can go on.`,
          act: 'decide',
          v: obj.choiceId,
          sig: obj.choiceId,
        });
      }
    }
  }

  const idle = idleShips(state);
  if (idle.length) {
    out.push({
      id: 'idle',
      tone: 'amber',
      icon: 'fleet',
      label: idle.length === 1 ? `${idle[0]?.name ?? 'Ship'} idle` : 'Ships idle',
      count: idle.length,
      why: `${idle.map((s) => s.name).join(', ')} ${idle.length === 1 ? 'has' : 'have'} no orders. Tap (or press .) to select each in turn.`,
      act: 'next-idle',
      v: '',
      sig: idle.map((s) => s.id).join(','),
    });
  }

  const carrying = state.ships.filter(
    (s) => s.job.kind === 'idle' && s.node !== state.station.node && holdUsed(s) > 0,
  );
  if (carrying.length) {
    out.push({
      id: 'cargo',
      tone: 'amber',
      icon: 'cargo',
      label: 'Cargo not delivered',
      count: carrying.length,
      why: `${carrying.map((s) => `${s.name} (${holdUsed(s)} units)`).join(', ')} ${carrying.length === 1 ? 'is' : 'are'} sitting with a loaded hold away from Tallow. Ore only counts once it is unloaded there.`,
      act: 'need-ship',
      v: String(carrying[0]?.id ?? ''),
      sig: carrying.map((s) => s.id).join(','),
    });
  }

  const cap = storageCap(state);
  const full = RESOURCES.filter((r) => state.stock[r] >= cap);
  if (full.length) {
    out.push({
      id: 'storage',
      tone: 'amber',
      icon: 'cargo',
      label: 'Storage full',
      count: full.length,
      why: `${full.map((r) => RESOURCE_NAME[r]).join(', ')} at the warehouse limit of ${num(cap)}. Anything more unloaded is lost. Sell, refine or build the warehouse up. Tap to open the market.`,
      act: 'open-tab',
      v: 'station:market',
      sig: full.join(','),
    });
  }

  const upgrading = Object.values(state.station.modules).some((m) => m.upgradingJob !== null);
  if (!upgrading) {
    const ready = STATION_MODULES.filter((d) => {
      const level = state.station.modules[d.key]?.level ?? 0;
      return level > 0 && level < d.maxLevel && stationUpgradeBlockers(state, d.key).length === 0;
    });
    if (ready.length) {
      out.push({
        id: 'upgrade',
        tone: 'info',
        icon: 'station',
        label: 'Station can upgrade',
        count: ready.length,
        why: `Nothing is being built at Tallow and you can afford: ${ready.map((d) => d.name).join(', ')}.`,
        act: 'open-tab',
        v: 'station:facilities',
        sig: ready.map((d) => d.key).join(','),
      });
    }
  }

  const offered = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'available');
  if (offered.length) {
    out.push({
      id: 'offered',
      tone: 'info',
      icon: 'contracts',
      label: offered.length === 1 ? 'New contract' : 'New contracts',
      count: offered.length,
      why: `${offered.map((m) => m.name).join(', ')} waiting at Tallow.`,
      act: 'open-mission',
      v: offered[0]?.id ?? '',
      sig: offered.map((m) => m.id).join(','),
    });
  }

  const ready = Object.entries(state.activities).filter(([id, a]) => a.readyAt <= state.time && ACTIVITY_BY_ID[id]);
  if (ready.length && idle.length) {
    out.push({
      id: 'activities',
      tone: 'info',
      icon: 'activities',
      label: 'Work available',
      count: ready.length,
      why: `${ready.length} side ${ready.length === 1 ? 'activity is' : 'activities are'} ready and you have idle ships. Tap to open Activities.`,
      act: 'drawer',
      v: 'activities',
      sig: String(ready.length),
    });
  }

  return out.sort((a, b) => TONE_RANK[a.tone] - TONE_RANK[b.tone]);
}

/** The row of pills under the top bar. Snoozed needs stay hidden until they change. */
export function renderNeeds(host: Host, ui: UiState): string {
  if (ui.title) return '';
  const all = needs(host.state(), ui.reportsRead);
  // Online, a player outside any alliance is pointed at one early: playing
  // with a small group is what keeps people coming back.
  const social = host.social;
  if (host.online().signedIn && social.allianceKnown && !social.alliance) {
    all.push({
      id: 'alliance',
      tone: 'info',
      icon: 'shelf',
      label: social.invites.length ? 'Alliance invitation' : 'Join an alliance',
      count: social.invites.length,
      why: social.invites.length
        ? `${social.invites.map((i) => `[${i.tag}] ${i.name}`).join(', ')} invited you. Tap to answer.`
        : 'Alliances share a chat, a treasury and a weekly goal. Join one or start your own with a few friends. Tap to open the Alliance tab.',
      act: 'open-tab',
      v: 'shelf:alliance',
      sig: `alliance:${social.invites.length}`,
    });
  }
  const wanted = social.helpWanted();
  if (wanted) {
    all.unshift({
      id: 'help',
      tone: 'go',
      icon: 'shelf',
      label: 'Help allies',
      count: wanted,
      why: `${wanted} ${wanted === 1 ? 'ally is' : 'allies are'} waiting on a timer. One tap helps them all; each help takes a minute or more off.`,
      act: 'help-all',
      v: '',
      sig: String(wanted),
    });
  }
  const list = all.filter((n) => ui.snoozed[n.id] !== n.sig);
  if (!list.length) return '';
  const shown = list.slice(0, 6);
  const more = list.length - shown.length;
  return `${shown
    .map(
      (n) => `<div class="need ${n.tone}" title="${esc(n.why)}">
        <button class="need-go" data-act="${n.act}" data-v="${esc(n.v)}" title="${esc(n.label)}">${icon(n.icon, 16)}<span>${esc(n.label)}</span>${n.count > 1 ? `<b>${n.count}</b>` : ''}</button>
        <button class="need-x" data-act="snooze" data-v="${esc(n.id)}" data-sig="${esc(n.sig)}" aria-label="Dismiss until it changes" title="Dismiss until it changes">${icon('close', 12)}</button>
      </div>`,
    )
    .join('')}${more > 0 ? `<button class="need more" data-act="open-tab" data-v="overview:now">+${more} more</button>` : ''}`;
}

/* ---------------------------------------------------------- the overview */

interface Row {
  at: number;
  /** Set for timers an alliance may help with. */
  helpJob?: number;
  icon: string;
  what: string;
  where: string;
  act?: string;
  v?: string;
  verb?: string;
}

/** Every job in flight with its countdown, soonest first. */
function happening(state: GameState): Row[] {
  const rows: Row[] = [];
  const ship = (id?: number): ShipInstance | undefined => state.ships.find((s) => s.id === id);
  for (const job of state.jobs) {
    const s = ship(job.shipId);
    switch (job.kind) {
      case 'station_upgrade': {
        const def = STATION_MODULE_BY_KEY[job.moduleKey ?? ''];
        rows.push({ at: job.dueAt, icon: 'station', what: `${def?.name ?? 'Facility'} to level ${(state.station.modules[job.moduleKey ?? '']?.level ?? 0) + 1}`, where: 'Tallow Station', act: 'open-tab', v: 'station:facilities', verb: 'Open', helpJob: job.id });
        break;
      }
      case 'ship_built':
        rows.push({ at: job.dueAt, icon: 'shipyard', what: `${HULL_BY_ID[job.hullId ?? '']?.name ?? 'Hull'} on the slip`, where: 'Shipyard', act: 'drawer', v: 'shipyard', verb: 'Open', helpJob: job.id });
        break;
      case 'wreck_restored':
        rows.push({ at: job.dueAt, icon: 'shipyard', what: `Restoring ${WRECK_BY_ID[job.wreckId ?? '']?.name ?? 'a wreck'}`, where: 'Shipyard', act: 'open-tab', v: 'shipyard:wrecks', verb: 'Open', helpJob: job.id });
        break;
      case 'refine_done':
        rows.push({ at: job.dueAt, icon: 'refit', what: `Refining ${job.count ?? ''} ${job.refined ?? ''}`.trim(), where: 'Refinery', act: 'open-tab', v: 'station:production', verb: 'Open', helpJob: job.id });
        break;
      case 'parts_done':
        rows.push({ at: job.dueAt, icon: 'refit', what: `Fabricating ${job.count ?? ''} hull components`, where: 'Fabricator', act: 'open-tab', v: 'station:production', verb: 'Open', helpJob: job.id });
        break;
      case 'reclaim_done':
        rows.push({ at: job.dueAt, icon: 'station', what: `Reclaiming ${nodeName(job.node ?? '')}`, where: nodeName(job.node ?? ''), act: 'focus-node', v: job.node, verb: 'Show' });
        break;
      case 'arrive':
        if (s && s.job.kind === 'travelling') rows.push({ at: job.dueAt, icon: 'speed', what: `${s.name} arriving`, where: s.job.to === SPACE ? 'open space' : nodeName(s.job.to), act: 'need-ship', v: String(s.id), verb: 'Select' });
        break;
      case 'survey_done':
        if (s) rows.push({ at: job.dueAt, icon: 'scan', what: `${s.name} surveying`, where: nodeName(job.node ?? s.node), act: 'need-ship', v: String(s.id), verb: 'Select' });
        break;
      case 'activity_done':
        if (s) rows.push({ at: job.dueAt, icon: 'activities', what: `${s.name}: ${ACTIVITY_BY_ID[job.activityId ?? '']?.name ?? 'activity'}`, where: nodeName(s.node), act: 'need-ship', v: String(s.id), verb: 'Select' });
        break;
      case 'engagement_round':
      case 'engagement_done':
        if (s) rows.push({ at: job.dueAt, icon: 'firepower', what: `${s.name} engaged`, where: nodeName(job.node ?? s.node), act: 'need-ship', v: String(s.id), verb: 'Select' });
        break;
      default:
        break;
    }
  }
  // One row per ship: several jobs can stand for one engagement.
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      const k = `${r.what}|${r.where}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.at - b.at);
}

function nowTab(host: Host, ui: UiState): string {
  const state = host.state();
  const list = needs(state);
  const needRows = list.length
    ? list
        .map(
          (n) => `<li class="need-row ${n.tone}">${icon(n.icon, 18)}<div><b>${esc(n.label)}${n.count > 1 ? ` (${n.count})` : ''}</b><p>${esc(n.why)}</p></div>
            <button data-act="${n.act}" data-v="${esc(n.v)}">Go</button>
            ${ui.snoozed[n.id] === n.sig ? `<button class="quiet" data-act="unsnooze" data-v="${esc(n.id)}">Show on the bar</button>` : ''}</li>`,
        )
        .join('')
    : '<li class="empty">Nothing needs you. Every ship has orders and nothing is waiting.</li>';

  const jobs = happening(state);
  const inAlliance = host.online().signedIn && host.social.alliance !== null;
  const jobRows = jobs.length
    ? jobs
        .map(
          (r) => `<tr><td>${icon(r.icon, 16)}</td><td>${esc(r.what)}</td><td class="dim">${esc(r.where)}</td><td class="num">${duration(Math.max(0, r.at - state.time))}</td>
            <td>${inAlliance && r.helpJob && r.at - state.time > 120 ? `<button class="small quiet" data-act="help-ask" data-v="${r.helpJob}" title="Allies can each take a minute or more off this">Ask alliance</button>` : ''}${r.act ? `<button class="small" data-act="${r.act}" data-v="${esc(r.v ?? '')}">${r.verb ?? 'Go'}</button>` : ''}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="5" class="none">Nothing under way: no builds, refining, travel or work in progress.</td></tr>';

  const shipRows = state.ships
    .map((s) => {
      const st = shipStatus(state, s);
      const hp = Math.round((s.hp / Math.max(1, shipStats(s).maxHp)) * 100);
      return `<tr class="${st.tone}"><td><span class="dot ${st.tone}"></span></td><td><b>${esc(s.name)}</b></td><td class="dim">${esc(st.text)}</td><td class="num${hp < 50 ? ' bad' : ''}">${hp}%</td>
        <td><button class="small" data-act="need-ship" data-v="${s.id}">Select</button></td></tr>`;
    })
    .join('');

  return `<div class="ov-grid">
    <section class="ov-needs"><h2>Needs you</h2><ul class="need-list">${needRows}</ul></section>
    <section class="ov-jobs"><h2>Under way <small>${jobs.length}</small></h2><table class="ov-table">${jobRows}</table></section>
    <section class="ov-ships"><h2>Every ship <small>${state.ships.length}</small></h2><table class="ov-table">${shipRows}</table></section>
  </div>`;
}

/* ------------------------------------------------------------ statistics */

const REASON_LABEL: Record<string, string> = {
  licence_grant: 'Licence grant',
  station: 'Station building',
  mission: 'Contracts',
  unload: 'Mined and unloaded',
  refine: 'Fed to the refinery',
  refined: 'Refined',
  sale: 'Sales at Tallow',
  purchase: 'Bought at Tallow',
  fabricate_parts: 'Hull components',
  fabricated: 'Fabricated',
  fabricate: 'Module fabrication',
  restore: 'Wreck restoration',
  activity: 'Activities',
  build: 'Ship building',
  salvage: 'Combat salvage',
  repair: 'Repairs',
  reclaim: 'Reclamation',
  research: 'Research',
  drone: 'Drones',
  overflow_lost: 'Lost to full storage',
  transfer: 'The Shelf (market, alliance)',
  migration: 'Save upgrade',
};

function reasonGroup(reason: string): string {
  const head = reason.split(':')[0] ?? reason;
  return head.startsWith('transfer') ? 'transfer' : head;
}

export const STAT_WINDOWS: readonly { id: string; label: string; seconds: number }[] = [
  { id: '1h', label: 'Last hour', seconds: 3600 },
  { id: '24h', label: 'Last day', seconds: 86400 },
  { id: 'all', label: 'All time', seconds: Number.POSITIVE_INFINITY },
];

/** Income and spending per account, grouped by what caused them, over a window. */
export function flows(state: GameState, seconds: number): Map<string, Map<string, number>> {
  const from = state.time - seconds;
  const out = new Map<string, Map<string, number>>();
  for (const e of state.ledger) {
    if (e.at < from) continue;
    const acct = out.get(e.account) ?? new Map<string, number>();
    const g = reasonGroup(e.reason);
    acct.set(g, (acct.get(g) ?? 0) + e.delta);
    out.set(e.account, acct);
  }
  return out;
}

function flowTable(label: string, groups: Map<string, number> | undefined): string {
  if (!groups || groups.size === 0) return '';
  const rows = [...groups].filter(([, v]) => v !== 0).sort((a, b) => b[1] - a[1]);
  const inSum = rows.filter(([, v]) => v > 0).reduce((s, [, v]) => s + v, 0);
  const outSum = rows.filter(([, v]) => v < 0).reduce((s, [, v]) => s + v, 0);
  const peak = Math.max(1, ...rows.map(([, v]) => Math.abs(v)));
  return `<section class="flow"><h3>${esc(label)} <small class="${inSum + outSum >= 0 ? 'good' : 'bad'}">net ${inSum + outSum >= 0 ? '+' : '−'}${num(Math.abs(inSum + outSum))}</small></h3>
    <table class="ov-table">${rows
      .map(
        ([g, v]) => `<tr><td>${esc(REASON_LABEL[g] ?? g)}</td><td class="barcell"><i class="${v >= 0 ? 'in' : 'out'}" style="width:${Math.max(2, Math.round((Math.abs(v) / peak) * 100))}%"></i></td><td class="num ${v >= 0 ? 'good' : 'bad'}">${v >= 0 ? '+' : '−'}${num(Math.abs(v))}</td></tr>`,
      )
      .join('')}
    <tr class="sum"><td>In</td><td></td><td class="num good">+${num(inSum)}</td></tr>
    <tr class="sum"><td>Out</td><td></td><td class="num bad">−${num(Math.abs(outSum))}</td></tr></table></section>`;
}

function statsTab(host: Host, ui: UiState): string {
  const state = host.state();
  const win = STAT_WINDOWS.find((w) => w.id === ui.statWindow) ?? STAT_WINDOWS[0]!;
  const f = flows(state, win.seconds);
  const pick = STAT_WINDOWS.map((w) => `<button class="${w.id === win.id ? 'on' : ''}" data-act="stat-window" data-v="${w.id}">${esc(w.label)}</button>`).join('');
  const span = Math.min(state.time, win.seconds);
  const credits = f.get('credits');
  const net = credits ? [...credits.values()].reduce((s, v) => s + v, 0) : 0;
  // The opening grant is not earnings: leave it out of the hourly rate, and
  // say nothing about a rate until there is enough time to mean something.
  const earned = net - (credits?.get('licence_grant') ?? 0);
  const perHour = span >= 900 ? Math.round((earned * 3600) / span) : null;
  const tables = [
    flowTable('Credits', f.get('credits')),
    ...RESOURCES.map((r) => flowTable(RESOURCE_NAME[r], f.get(r))),
    ...REFINED.map((r) => flowTable(r[0]!.toUpperCase() + r.slice(1), f.get(r))),
    flowTable('Hull components', f.get('parts')),
  ].join('');
  return `<div class="stat-head"><div class="seg">${pick}</div>
    <p>Credits ${net >= 0 ? 'gained' : 'lost'} over ${duration(span)}: <b class="${net >= 0 ? 'good' : 'bad'}">${net >= 0 ? '+' : '−'}${num(Math.abs(net))}</b>${perHour === null ? '. An hourly rate shows after fifteen minutes of play.' : `, about <b>${perHour >= 0 ? '+' : '−'}${num(Math.abs(perHour))}</b> an hour of campaign time, not counting the licence grant.`}</p></div>
    <div class="flows">${tables || '<p class="dim">Nothing has moved in this window.</p>'}</div>`;
}

/** A short line for a top-bar gauge's tooltip: the last hour in and out. */
export function lastHour(state: GameState, account: string): string {
  const groups = flows(state, 3600).get(account);
  if (!groups) return 'Nothing in or out in the last hour.';
  let inSum = 0;
  let outSum = 0;
  for (const v of groups.values()) v > 0 ? (inSum += v) : (outSum += v);
  const top = [...groups].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0];
  return `Last hour: +${num(inSum)} in, −${num(Math.abs(outSum))} out${top ? `; most from ${REASON_LABEL[top[0]] ?? top[0]}` : ''}. Statistics in Overview (O).`;
}

/* ----------------------------------------------------------------- codex */

interface CodexEntry {
  kind: string;
  id: string;
  name: string;
  text: string;
  facts: string[];
  act?: string;
  v?: string;
}

const TERMS: readonly { name: string; text: string }[] = [
  { name: 'Standing', text: 'How each faction regards you, from hostile to trusted. Contracts and choices move it; better standing opens contracts, prices and help.' },
  { name: 'Formation', text: 'How a group arranges itself in a fight: line, wedge, screen and so on. Each trades damage dealt against damage taken. The engage card shows the projection for each.' },
  { name: 'Range band', text: 'Close, middle or long. Guns built for one band lose a quarter of their effect for each band away from it.' },
  { name: 'Damage type', text: 'Kinetic, thermal or explosive. Each hostile doctrine is weak to one type and resists another.' },
  { name: 'Doctrine', text: 'How a hostile force fights: its damage type, preferred range, weakness and resistance. Shown when you inspect a site they hold.' },
  { name: 'Hold', text: 'A ship\'s cargo space. Mining fills it; ore only enters your stock when the ship unloads at Tallow.' },
  { name: 'Warehouse limit', text: 'The most of each raw good the station can keep. Anything unloaded beyond it is lost and recorded in the ledger.' },
  { name: 'Refining', text: 'Four units of a raw good make one refined material: alloy to plating, silicate to ceramic, volatile to reagent.' },
  { name: 'Hull components', text: 'Made at the fabricator from refined materials. Needed to build larger hulls and restore wrecks.' },
  { name: 'Reclamation', text: 'After the story, each derelict can be rebuilt in three stages into a working outpost that pays you.' },
  { name: 'Incursion', text: 'A hostile force that seizes a site for a few hours. It closes the site until you drive it off or it leaves.' },
  { name: 'Idle', text: 'A ship with no orders. The idle pill under the top bar counts them; press . to select each in turn.' },
  { name: 'Fleet', text: 'A named group of ships with a flagship and a formation. One order moves or engages the whole fleet.' },
  { name: 'The Shelf online', text: 'The persistent world on the server: chat, alliances, the market and other players. Separate from the offline campaign; nothing carries across.' },
];

export function codexEntries(state: GameState): CodexEntry[] {
  const out: CodexEntry[] = [];
  for (const r of RESOURCES) {
    const refinedTo = { alloy: 'plating', silicate: 'ceramic', volatile: 'reagent' }[r];
    const where = NODES.filter((n) => n.deposit?.[r] && state.nodes[n.id]?.discovered).map((n) => n.name);
    out.push({
      kind: 'Good',
      id: r,
      name: RESOURCE_NAME[r],
      text: `A raw good mined at belts and orbits and unloaded at Tallow.`,
      facts: [
        `Sells for ${RESOURCE_PRICES[r] ?? '?'} credits a unit at Tallow`,
        `Refines into ${refinedTo}`,
        where.length ? `Found at ${where.join(', ')}` : 'No known source yet',
        `You hold ${num(state.stock[r])}`,
      ],
    });
  }
  for (const r of REFINED) {
    out.push({ kind: 'Refined', id: r, name: r[0]!.toUpperCase() + r.slice(1), text: 'Turned out by the refinery from four units of raw stock. Used for hull components and module fabrication.', facts: [`You hold ${num(state.refined[r])}`] });
  }
  for (const h of HULLS) {
    if (h.storeOnly) continue;
    out.push({
      kind: 'Hull',
      id: h.id,
      name: h.className,
      text: h.blurb,
      facts: [`${h.manufacturer}`, `Role: ${h.role}`, `Shipyard level ${h.shipyardLevel}`, `Build ${duration(h.buildSeconds)}`, `Slots: ${h.slots.join(', ')}`],
      act: 'drawer',
      v: 'shipyard',
    });
  }
  for (const m of MODULES) {
    out.push({
      kind: 'Module',
      id: m.id,
      name: m.name,
      text: m.blurb,
      facts: [`Slot: ${m.slot}`, `+${m.bonusPct}% ${m.stat === 'maxHp' ? 'hull' : m.stat}`, `Power ${m.powerDraw}`, m.source === 'fabricate' ? `Fabricated (refinery ${m.refineryLevel})` : 'Earned, not made', `In store: ${state.inventory[m.id] ?? 0}`],
      act: 'drawer',
      v: 'refit',
    });
  }
  for (const d of STATION_MODULES) {
    out.push({ kind: 'Facility', id: d.key, name: d.name, text: d.blurb, facts: [d.effect, `Level ${state.station.modules[d.key]?.level ?? 0} of ${d.maxLevel}`], act: 'open-tab', v: 'station:facilities' });
  }
  for (const n of NODES) {
    if (!state.nodes[n.id]?.discovered) continue;
    out.push({ kind: 'Place', id: n.id, name: n.name, text: n.blurb, facts: [n.kind, ...(n.deposit ? [`Deposits: ${Object.keys(n.deposit).map((k) => RESOURCE_NAME[k as keyof typeof RESOURCE_NAME] ?? k).join(', ')}`] : [])], act: 'focus-node', v: n.id });
  }
  for (const f of FACTIONS) out.push({ kind: 'Faction', id: f.id, name: f.name, text: f.blurb, facts: [`Standing ${state.reputation[f.id] ?? 0}`] });
  for (const d of DOCTRINES) out.push({ kind: 'Doctrine', id: d.id, name: d.name, text: d.blurb, facts: [`Deals ${d.damage}`, `Prefers ${d.range} range`, `Weak to ${d.weak}`, `Resists ${d.resist}`] });
  for (const a of ACTIVITIES) {
    if (!state.activities[a.id]) continue;
    out.push({ kind: 'Activity', id: a.id, name: a.name, text: (a as { blurb?: string }).blurb ?? '', facts: [nodeName(a.node)], act: 'drawer', v: 'activities' });
  }
  for (const t of TERMS) out.push({ kind: 'Term', id: t.name, name: t.name, text: t.text, facts: [] });
  return out;
}

const PLURAL: Record<string, string> = { Refined: 'Refined', Facility: 'Facilities', Activity: 'Activities' };

function codexTab(host: Host, ui: UiState): string {
  const q = ui.codexQuery.trim().toLowerCase();
  const all = codexEntries(host.state());
  const kinds = [...new Set(all.map((e) => e.kind))];
  // Names that match come first, then entries that mention the words.
  const score = (e: CodexEntry): number => (!q ? 1 : e.name.toLowerCase().includes(q) ? 2 : `${e.text} ${e.facts.join(' ')}`.toLowerCase().includes(q) ? 1 : 0);
  const list = all
    .filter((e) => (!ui.codexKind || e.kind === ui.codexKind) && score(e) > 0)
    .sort((a, b) => score(b) - score(a));
  const chips = [`<button class="${ui.codexKind ? '' : 'on'}" data-act="codex-kind" data-v="">All</button>`, ...kinds.map((k) => `<button class="${ui.codexKind === k ? 'on' : ''}" data-act="codex-kind" data-v="${esc(k)}">${esc(PLURAL[k] ?? `${k}s`)}</button>`)].join('');
  return `<div class="codex-head">
      <input type="search" data-field="codexQuery" placeholder="Search goods, hulls, modules, places, terms" value="${esc(ui.codexQuery)}" aria-label="Search the codex" />
      <div class="chips">${chips}</div>
    </div>
    <div class="codex-list">${
      list.length
        ? list
            .map(
              (e) => `<article class="codex-entry"><header><small>${esc(e.kind)}</small><h3>${esc(e.name)}</h3></header>
              <p>${esc(e.text)}</p>${e.facts.length ? `<ul>${e.facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
              ${e.act ? `<button class="small" data-act="${e.act}" data-v="${esc(e.v ?? '')}">${e.act === 'focus-node' ? 'Show on map' : 'Open'}</button>` : ''}</article>`,
            )
            .join('')
        : `<p class="dim">Nothing matches “${esc(ui.codexQuery)}”.</p>`
    }</div>`;
}

/* ------------------------------------------------------- battle reports */

function reportsTab(host: Host, ui: UiState): string {
  const state = host.state();
  const list = [...state.reports].reverse();
  if (!list.length) {
    return '<div class="empty-state"><h3>No battles yet</h3><p>Every engagement your ships finish is written up here: rounds, damage each way, hull left, what the enemy had before and after, and salvage.</p></div>';
  }
  const wins = list.filter((r) => r.won).length;
  return `<p class="lede">${list.length} report${list.length === 1 ? '' : 's'} kept (the last 40): ${wins} won, ${list.length - wins} broken off.</p>
    <div class="report-list">${list
      .map((r) => {
        const fresh = r.id > ui.reportsRead;
        const hullPct = Math.round((r.hullLeft / Math.max(1, r.hullMax)) * 100);
        const doctrine = r.doctrine ? DOCTRINES.find((d) => d.id === r.doctrine)?.name : undefined;
        const alive = state.ships.some((s) => s.id === r.shipId);
        const cell = (label: string, value: string, cls = ''): string => `<div class="${cls}"><span>${label}</span><b>${value}</b></div>`;
        return `<article class="report ${r.won ? 'won' : 'lost'}${fresh ? ' fresh' : ''}">
          <header><b>${r.won ? 'Victory' : 'Broke off'} at ${esc(nodeName(r.node))}</b>${fresh ? '<i class="new">New</i>' : ''}<time>${esc(clock(r.at))}</time></header>
          <p>${esc(r.ship)} in ${esc((FORMATION_DEFS[r.formation]?.name ?? r.formation).toLowerCase())} formation against the ${esc(r.enemy.toLowerCase())}${doctrine ? ` (${esc(doctrine)})` : ''}.</p>
          <div class="report-stats">
            ${cell('Rounds', String(r.rounds))}
            ${cell('Damage dealt', num(r.dealt), 'good')}
            ${cell('Damage taken', num(r.taken), 'bad')}
            ${cell('Hull left', `${hullPct}%`, hullPct < 40 ? 'bad' : '')}
            ${cell('Enemy strength', `${num(r.enemyStart)} → ${num(r.enemyLeft)}`)}
            ${cell('Salvage', r.salvage ? `${num(r.salvage)} cr` : '—', r.salvage ? 'good' : '')}
          </div>
          ${r.won ? '' : `<p class="fine">The damage done stays done: the next sortie starts against ${num(r.enemyLeft)}. Repair at Tallow, try another formation, or bring more ships to stand with the lead.</p>`}
          <div class="row-acts"><button class="small" data-act="focus-node" data-v="${esc(r.node)}">Show the place</button>${alive ? `<button class="small" data-act="need-ship" data-v="${r.shipId}">Select ${esc(r.ship)}</button>` : ''}</div>
        </article>`;
      })
      .join('')}</div>`;
}

export function renderOverview(host: Host, ui: UiState, tab: string): string {
  switch (tab) {
    case 'reports':
      return reportsTab(host, ui);
    case 'goals':
      return renderGoals(host, ui);
    case 'stats':
      return statsTab(host, ui);
    case 'codex':
      return codexTab(host, ui);
    case 'peoples':
      return peoplesTab(host, ui.people);
    default:
      return nowTab(host, ui);
  }
}

export function overviewHead(host: Host): string {
  const state = host.state();
  const n = needs(state);
  return `<span><b>${n.length}</b> need${n.length === 1 ? 's' : ''} you</span><span><b>${idleShips(state).length}</b> idle</span><span><b>${state.jobs.length}</b> under way</span>`;
}

/* ------------------------------------------------------- while you were away */

/** A summary of everything between `since` and now, or null if nothing worth showing. */
export function awaySummary(state: GameState, since: number): string | null {
  const gone = state.time - since;
  if (gone < 600) return null;
  const entries = state.ledger.filter((e: LedgerEntry) => e.at > since);
  const by = new Map<string, number>();
  for (const e of entries) by.set(e.account, (by.get(e.account) ?? 0) + e.delta);
  const credits = by.get('credits') ?? 0;
  const mined = new Map<string, number>();
  for (const e of entries) if (e.reason.startsWith('unload')) mined.set(e.account, (mined.get(e.account) ?? 0) + e.delta);
  const missions = new Set(entries.filter((e) => e.reason.startsWith('mission:')).map((e) => e.reason.slice(8)));
  const acts = new Set(entries.filter((e) => e.reason.startsWith('activity:')).map((e) => e.reason.slice(9)));
  const built = entries.filter((e) => e.reason.startsWith('build:') && e.account === 'credits').length;
  const notes = state.log.filter((l) => l.at > since && (l.tone === 'bad' || l.tone === 'warn')).slice(0, 4);
  const tiles: string[] = [];
  tiles.push(`<div class="away-tile"><small>Credits</small><b class="${credits >= 0 ? 'good' : 'bad'}">${credits >= 0 ? '+' : '−'}${num(Math.abs(credits))}</b></div>`);
  for (const r of RESOURCES) {
    const v = mined.get(r) ?? 0;
    if (v) tiles.push(`<div class="away-tile"><small>${esc(RESOURCE_NAME[r])} delivered</small><b class="good">+${num(v)}</b></div>`);
  }
  if (missions.size) tiles.push(`<div class="away-tile"><small>Contracts settled</small><b>${missions.size}</b></div>`);
  if (acts.size) tiles.push(`<div class="away-tile"><small>Activities finished</small><b>${acts.size}</b></div>`);
  if (built) tiles.push(`<div class="away-tile"><small>Ships built</small><b>${built}</b></div>`);
  const fights = state.reports.filter((r) => r.at > since);
  if (fights.length) {
    const won = fights.filter((r) => r.won).length;
    tiles.push(`<div class="away-tile"><small>Battles (Overview, Reports)</small><b>${won} won${fights.length - won ? `, ${fights.length - won} lost` : ''}</b></div>`);
  }
  if (entries.length === 0 && notes.length === 0) return null;
  const names = [...missions].map((id) => MISSION_BY_ID[id]?.name).filter(Boolean) as string[];
  return `<p class="away-lead">${duration(gone)} of campaign time passed.</p>
    <div class="away-tiles">${tiles.join('')}</div>
    ${names.length ? `<p>Settled: ${names.map((n) => `<b>${esc(n)}</b>`).join(', ')}.</p>` : ''}
    ${notes.length ? `<h3>Worth a look</h3><ul class="away-notes">${notes.map((l) => `<li class="${l.tone}">${esc(l.text)}</li>`).join('')}</ul>` : ''}`;
}

/* ------------------------------------------------------- first-visit tips */

const TIPS: Record<string, string> = {
  overview: 'Everything in one place: what needs you, everything under way with its countdown, and every ship. Goals walks you through each part of the game with a Go button; Reports keeps every battle; Statistics shows where credits and goods come from; the Codex explains every good, hull, module, place and term.',
  fleet: 'Your ships and fleets. Make a fleet to move and fight several ships with one order; the flagship leads and the formation sets how they fight.',
  contracts: 'The story and side work. Accept a contract, follow its objectives (the bar at the bottom of the map always shows the next one), then settle it here for the reward.',
  activities: 'Side work at known sites: salvage, towing, archives, bounties. Each needs an idle ship at the site and pays credits or goods.',
  'station:facilities': 'Tallow Station\'s facilities. Each upgrade unlocks something: bigger hulls, the refinery, more storage. One upgrade runs at a time.',
  'station:production': 'Turn raw goods into refined materials, and refined materials into hull components for larger ships and wreck restoration.',
  'station:market': 'Sell raw goods to Tallow\'s standing order, or buy them at two and a half times the price when you are short.',
  'station:drones': 'Drones mine a site on their own, a little at a time, without tying up a ship.',
  'station:reclamation': 'After the story, rebuild each derelict into a working outpost in three stages.',
  'shipyard:blueprints': 'Build new hulls. Bigger hulls need a bigger shipyard and hull components from the fabricator.',
  'shipyard:wrecks': 'Wrecks found on the Shelf can be towed home and restored into working ships.',
  'shipyard:research': 'Research manufacturers\' blueprints with points earned from surveys and archives.',
  'refit:fit': 'Fit modules into a ship\'s slots. Each module draws power; the bar shows what the hull can supply.',
  'refit:fabricate': 'Make modules from refined materials. Better modules need a higher refinery level.',
  ledger: 'Every credit and unit that has ever moved, and your standing with each faction.',
  shelf: 'The online world: chat and direct messages, other players, alliances, and the market, where you can buy, sell, or post buy orders. Tap any name for their profile. Offline players sign in from the avatar menu at the top right.',
};

export function tipKey(drawer: string, tab: string): string {
  return TIPS[`${drawer}:${tab}`] ? `${drawer}:${tab}` : drawer;
}

export function renderTip(drawer: string, tab: string, seen: readonly string[]): string {
  const key = tipKey(drawer, tab);
  const text = TIPS[key];
  if (!text || seen.includes(key)) return '';
  return `<aside class="first-tip">${icon('help', 18)}<p>${esc(text)}</p><button class="small" data-act="tip-seen" data-v="${esc(key)}">Got it</button></aside>`;
}

/* ------------------------------------------------------ objective tracker */

/** Every active contract with each objective's progress, for the tracker over the hint bar. */
export function renderTracker(host: Host): string {
  const state = host.state();
  const active = MISSIONS.filter((m) => state.missions[m.id]?.phase === 'active' || state.missions[m.id]?.phase === 'objectives_complete');
  if (!active.length) return '<p class="dim">No contracts under way. New ones are offered at Contracts (C).</p>';
  return active
    .map((m) => {
      const live = state.missions[m.id]!;
      const cur = currentObjective(state, m);
      const objs = m.objectives
        .map((o, i) => {
          const target = objectiveTarget(m, i);
          const done = (live.progress[i] ?? 0) >= target;
          const counter = target > 1 ? ` <small>${num(Math.min(target, live.progress[i] ?? 0))}/${num(target)}</small>` : '';
          const where = 'node' in o && typeof o.node === 'string' && state.nodes[o.node]?.discovered ? o.node : '';
          return `<li class="${done ? 'done' : i === cur ? 'now' : 'later'}"><span>${done ? '✓' : i === cur ? '›' : '·'}</span>${esc(o.text)}${counter}${where && i === cur ? `<button class="link" data-act="focus-node" data-v="${where}">Show</button>` : ''}</li>`;
        })
        .join('');
      return `<section class="track ${m.type}"><header><b>${esc(m.name)}</b>${live.phase === 'objectives_complete' ? '<button class="small" data-act="open-mission" data-v="' + m.id + '">Settle</button>' : ''}</header><ol>${objs}</ol></section>`;
    })
    .join('');
}


