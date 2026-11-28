#!/usr/bin/env node
/**
 * Real-clock load test. Starts the built server on a throwaway database, signs
 * up a crowd of players, and has each one send orders over HTTP for a fixed
 * stretch of wall-clock time. Unlike tests/server.test.ts this goes through
 * the real network stack, real SQLite and the real clock.
 *
 *   node scripts/loadtest.mjs [--players 200] [--seconds 120] [--rate 1] [--port 8799] [--url http://host:port]
 *
 * With --url it tests a server that is already running instead of starting
 * one (that server needs SIGNUPS_PER_HOUR raised, or the sign-ups are refused).
 * Exits 1 if any campaign's ledger is out of balance, any forged order is
 * accepted, or any request fails with a server error.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const PLAYERS = Number(arg('players', 200));
const SECONDS = Number(arg('seconds', 120));
const RATE = Number(arg('rate', 1));
const PORT = Number(arg('port', 8799));
const EXTERNAL = arg('url', '');
const BASE = EXTERNAL || `http://127.0.0.1:${PORT}`;

const NODES = ['tallow', 'gap', 'vlow', 'ladder', 'cinder', 'hollows', 'needle', 'quietus', 'breakers', 'lantern', 'countinghouse', 'deepwell'];
const RESOURCES = ['alloy', 'silicate', 'volatile'];
const FORMATIONS = ['line', 'screen', 'standoff', 'wedge'];
const FACILITIES = ['command', 'reactor', 'shipyard', 'refinery', 'fabricator', 'warehouse', 'surveylab', 'repairdock', 'dronebay'];
const HULLS = ['HULL-TERN', 'HULL-MATTOCK', 'HULL-DRAY', 'HULL-HALBERD', 'HULL-CORVID', 'HULL-SABLE'];
const ACCOUNTS = ['credits', 'alloy', 'silicate', 'volatile', 'plating', 'ceramic', 'reagent', 'parts'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const latencies = [];
const counts = { sent: 0, accepted: 0, refused: 0, forgedSent: 0, forgedAccepted: 0, rateLimited: 0, serverErrors: 0, networkErrors: 0 };

async function call(path, token, body) {
  const started = performance.now();
  try {
    const res = await fetch(BASE + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    latencies.push(performance.now() - started);
    if (res.status >= 500) counts.serverErrors += 1;
    return { status: res.status, json };
  } catch {
    counts.networkErrors += 1;
    return { status: 0, json: {} };
  }
}

function order(state) {
  const ship = pick(state?.ships ?? [{ id: 1, node: 'tallow' }]);
  return pick([
    { type: 'order_travel', shipId: ship.id, to: pick(NODES) },
    { type: 'order_travel', shipId: ship.id, to: 'tallow' },
    { type: 'order_survey', shipId: ship.id },
    { type: 'assign_mining', shipId: ship.id, node: ship.node },
    { type: 'unload', shipId: ship.id },
    { type: 'repair_ship', shipId: ship.id },
    { type: 'order_engage', shipId: ship.id, formation: pick(FORMATIONS) },
    { type: 'upgrade_station', moduleKey: pick(FACILITIES) },
    { type: 'build_ship', hullId: pick(HULLS) },
    { type: 'refine', resource: pick(RESOURCES), batches: 1 + Math.floor(Math.random() * 10) },
    { type: 'craft_parts', count: 1 },
    { type: 'sell', resource: pick(RESOURCES), amount: 1 + Math.floor(Math.random() * 20) },
    { type: 'accept_mission', missionId: 'M-01' },
    { type: 'assign_drone', node: pick(NODES) },
  ]);
}

const FORGED = [
  { type: 'grant', credits: 1_000_000 },
  { type: 'sell', resource: 'alloy', amount: -500 },
  { type: 'sell', resource: 'credits', amount: 5 },
  { type: 'refine', resource: 'parts', batches: 5 },
  { type: 'order_engage', shipId: 1, formation: 'instant_win' },
  { type: 'build_ship', hullId: 'HULL-EMBER', free: true },
  { type: 'craft_parts', count: '9' },
  'not an object',
];

function balanced(state) {
  const sums = Object.fromEntries(ACCOUNTS.map((a) => [a, 0]));
  for (const e of state.ledger) sums[e.account] = (sums[e.account] ?? 0) + e.delta;
  const held = { credits: state.credits, ...state.stock, ...state.refined, parts: state.parts };
  return ACCOUNTS.every((a) => sums[a] === held[a] && held[a] >= 0 && Number.isInteger(held[a]));
}

/** Resolves once every player has signed up, so order latency is measured apart from sign-up. */
let signedUp = 0;
let release = () => {};
const ready = new Promise((r) => (release = r));

async function player(index, until) {
  const done = () => {
    signedUp += 1;
    if (signedUp === PLAYERS) release();
  };
  let called = false;
  const once = () => {
    if (!called) done();
    called = true;
  };
  try {
    return await play(index, until, once);
  } finally {
    once();
  }
}

async function play(index, until, done) {
  const name = `load ${Date.now() % 100000} ${index}`;
  const reg = await call('/api/register', '', { name, password: 'load-test-password' });
  if (reg.status !== 200) return { name, ok: false, reason: `sign-up ${reg.status}` };
  const token = reg.json.token;
  let state = (await call('/api/state', token)).json.state;
  done();
  await ready;
  await sleep(Math.random() * 1000);
  while (Date.now() < until()) {
    const forged = Math.random() < 0.05;
    const command = forged ? pick(FORGED) : order(state);
    const res = await call('/api/command', token, { command });
    counts.sent += 1;
    if (forged) {
      // A forged order must either be refused outright or, where the whitelist
      // strips it down to a legal order, be refused by the rules.
      counts.forgedSent += 1;
      if (res.status === 200 && !(res.json.events ?? []).some((e) => e.type === 'rejected')) counts.forgedAccepted += 1;
    } else if (res.status === 429) counts.rateLimited += 1;
    else if (res.status === 200) {
      state = res.json.state ?? state;
      if ((res.json.events ?? []).some((e) => e.type === 'rejected')) counts.refused += 1;
      else counts.accepted += 1;
    }
    await sleep((1000 / RATE) * (0.5 + Math.random()));
  }
  const final = await call('/api/state', token);
  if (final.status !== 200) return { name, ok: false, reason: `final state ${final.status}` };
  return { name, ok: balanced(final.json.state), reason: 'ledger out of balance', time: final.json.state.time };
}

let child = null;
let dir = '';
if (!EXTERNAL) {
  dir = mkdtempSync(join(tmpdir(), 'starfall-load-'));
  child = spawn(process.execPath, ['server/dist/server.mjs'], {
    env: { ...process.env, PORT: String(PORT), DATA_FILE: join(dir, 'load.db'), SIGNUPS_PER_HOUR: '1000000', ADMIN_TOKEN: '' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let i = 0; i < 50; i += 1) {
    await sleep(100);
    if ((await call('/health')).status === 200) break;
  }
  latencies.length = 0;
  counts.networkErrors = 0;
}

console.log(`load test: ${PLAYERS} players for ${SECONDS}s at about ${RATE} order/s each against ${BASE}`);
let startedAt = Date.now();
let signupLatencies = [];
void ready.then(() => {
  console.log(`sign-up: ${PLAYERS} accounts in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);
  signupLatencies = latencies.splice(0);
  startedAt = Date.now();
});
const results = await Promise.all(Array.from({ length: PLAYERS }, (_, i) => player(i, () => startedAt + SECONDS * 1000)));
const elapsed = (Date.now() - startedAt) / 1000;

if (child) {
  child.kill();
  await sleep(300);
  rmSync(dir, { recursive: true, force: true });
}

latencies.sort((a, b) => a - b);
const pct = (p) => (latencies[Math.min(latencies.length - 1, Math.floor((latencies.length * p) / 100))] ?? 0).toFixed(1);
const bad = results.filter((r) => !r.ok);
console.log(
  `orders: ${counts.sent} sent, ${counts.accepted} accepted, ${counts.refused} refused by the rules, ${counts.rateLimited} rate limited, ` +
    `${counts.forgedSent} forged (${counts.forgedAccepted} accepted)`,
);
console.log(`requests: ${latencies.length} in ${elapsed.toFixed(0)}s (${(latencies.length / elapsed).toFixed(0)}/s), latency ms p50 ${pct(50)}, p95 ${pct(95)}, p99 ${pct(99)}, max ${pct(100)}`);
console.log(`errors: ${counts.serverErrors} server, ${counts.networkErrors} network`);
console.log(`campaigns: ${results.length - bad.length} of ${results.length} balanced${bad.length ? `; failed: ${bad.slice(0, 5).map((b) => `${b.name} (${b.reason})`).join(', ')}` : ''}`);
const failed = bad.length > 0 || counts.forgedAccepted > 0 || counts.serverErrors > 0 || counts.networkErrors > 0;
console.log(failed ? 'FAILED' : 'PASSED');
process.exit(failed ? 1 : 0);
