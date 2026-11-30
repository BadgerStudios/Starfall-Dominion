/**
 * The staff page and the routes it added: the loopback trust check, report
 * resolution in server/social.ts, and the real HTTP server (bundled from
 * server/main.ts the way `npm run server:build` does) to prove /admin/ is
 * refused on the public listener without the token.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_HTML, ADMIN_PAGE_HEADERS, loopbackAdminOk } from '../server/admin';
import { Social } from '../server/social';
import { MemoryStore, World } from '../server/world';

describe('loopback control port trust', () => {
  it('trusts tools without an Origin and the page itself', () => {
    expect(loopbackAdminOk('127.0.0.1:8788', '', '')).toBe(true);
    expect(loopbackAdminOk('localhost:8788', '', '')).toBe(true);
    expect(loopbackAdminOk('[::1]:8788', '', '')).toBe(true);
    expect(loopbackAdminOk('127.0.0.1:8788', 'http://127.0.0.1:8788', 'same-origin')).toBe(true);
    expect(loopbackAdminOk('127.0.0.1:8788', '', 'none')).toBe(true);
  });

  it('refuses other pages in the same browser and rebound host names', () => {
    // Cross-site POST (CSRF) from any web page.
    expect(loopbackAdminOk('127.0.0.1:8788', 'https://evil.example', 'cross-site')).toBe(false);
    // The game on the public port is a different origin too.
    expect(loopbackAdminOk('127.0.0.1:8788', 'http://127.0.0.1:8787', 'same-site')).toBe(false);
    expect(loopbackAdminOk('127.0.0.1:8788', 'null', '')).toBe(false);
    // DNS rebinding: the browser sends the attacker's host name.
    expect(loopbackAdminOk('evil.example:8788', 'http://evil.example:8788', 'same-origin')).toBe(false);
    expect(loopbackAdminOk('', '', '')).toBe(false);
  });

  it('ships a page whose only script is allowed by hash', () => {
    expect(ADMIN_HTML.startsWith('<!doctype html>')).toBe(true);
    expect(ADMIN_PAGE_HEADERS['content-security-policy']).toMatch(/script-src 'sha256-[A-Za-z0-9+/=]+'/);
    expect(ADMIN_PAGE_HEADERS['content-security-policy']).toContain("connect-src 'self'");
    expect(ADMIN_HTML).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/);
  });
});

describe('report resolution', () => {
  function setup() {
    const clock = { now: 1_800_000_000_000 };
    const store = new MemoryStore();
    const world = new World(store, () => clock.now, { signupsPerHour: 1000 });
    const social = new Social(store, world, () => clock.now);
    const token = (name: string): string => {
      const r = world.register(name, 'correct horse battery', '10.0.0.1');
      if (!r.ok) throw new Error(r.error);
      return r.value.token;
    };
    return { clock, store, world, social, token };
  }

  it('lists reports with context, resolves each once, and refuses unknown ones', () => {
    const { clock, store, social, token } = setup();
    const a = token('wren');
    const b = token('quill');
    expect(social.post(b, 'shelf', 'buy gold at scam dot example').ok).toBe(true);
    clock.now += 1000;
    expect(social.report(a, 'quill', 'Spam or flooding').ok).toBe(true);
    const reportAt = clock.now;
    const wren = store.accountByName('wren');
    const quill = store.accountByName('quill');
    if (!wren || !quill) throw new Error('accounts missing');

    const open = social.reportsAdmin();
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ at: reportAt, byId: wren.id, by: 'wren', targetId: quill.id, target: 'quill', reason: 'Spam or flooding', resolved: null });
    expect(open[0]?.context.map((c) => c.text)).toEqual(['buy gold at scam dot example']);

    expect(social.resolveReport(wren.id, reportAt + 1, 'dismissed')).toMatchObject({ ok: false, status: 404 });
    expect(social.resolveReport(wren.id, reportAt, 'deleted')).toMatchObject({ ok: false, status: 400 });
    expect(social.resolveReport('1', reportAt, 'dismissed')).toMatchObject({ ok: false, status: 400 });

    clock.now += 5000;
    expect(social.resolveReport(wren.id, reportAt, 'muted')).toEqual({ ok: true, value: { resolved: 'muted' } });
    expect(social.resolveReport(wren.id, reportAt, 'dismissed')).toMatchObject({ ok: false, status: 409 });
    const after = social.reportsAdmin();
    expect(after[0]).toMatchObject({ resolved: 'muted', resolvedAt: clock.now });
    expect(store.auditTail(50).some((r) => r.type === 'report_resolved' && r.detail === `${reportAt}:muted`)).toBe(true);
  });

  it('defaults to dismissed', () => {
    const { clock, store, social, token } = setup();
    const a = token('wren');
    token('quill');
    expect(social.report(a, 'quill', 'Cheating or exploits').ok).toBe(true);
    const id = store.accountByName('wren')?.id ?? 0;
    expect(social.resolveReport(id, clock.now, undefined)).toEqual({ ok: true, value: { resolved: 'dismissed' } });
  });
});

/* ------------------------------------------------------ real HTTP server */

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

describe('admin gate over HTTP', () => {
  const dir = mkdtempSync(join(tmpdir(), 'starfall-admin-'));
  // A throwaway secret for this run only; never written anywhere.
  const secret = randomBytes(24).toString('hex');
  let child: ChildProcess | undefined;
  let pub = '';
  let adm = '';

  beforeAll(async () => {
    const out = join(dir, 'server.mjs');
    await build({ entryPoints: ['server/main.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: out, logLevel: 'silent' });
    const [port, adminPort] = [await freePort(), await freePort()];
    pub = `http://127.0.0.1:${port}`;
    adm = `http://127.0.0.1:${adminPort}`;
    child = spawn(process.execPath, [out], {
      cwd: dir,
      env: { ...process.env, PORT: String(port), ADMIN_PORT: String(adminPort), ADMIN_TOKEN: secret, DATA_FILE: join(dir, 'test.db'), CLIENT_DIR: join(dir, 'no-client'), TRUST_PROXY: '' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise<void>((resolve, reject) => {
      let seen = '';
      const timer = setTimeout(() => reject(new Error(`server did not start: ${seen}`)), 20_000);
      const look = (chunk: Buffer): void => {
        seen += chunk.toString();
        if (seen.includes('[start] Starfall server') && seen.includes('control panel port')) {
          clearTimeout(timer);
          resolve();
        }
      };
      child?.stdout?.on('data', look);
      child?.stderr?.on('data', look);
      child?.once('exit', (code) => reject(new Error(`server exited ${code}: ${seen}`)));
    });
  }, 40_000);

  afterAll(async () => {
    if (child && child.exitCode === null) {
      const gone = new Promise((resolve) => child?.once('exit', resolve));
      child.kill();
      await gone;
    }
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows can hold the database briefly after exit; the OS temp folder is cleaned anyway.
    }
  });

  it('refuses the page on the public listener without the token', async () => {
    for (const path of ['/admin/', '/admin/ui', '/admin']) {
      const r = await fetch(pub + path, { redirect: 'manual' });
      expect(r.status, path).toBe(404);
      expect(await r.text()).not.toContain('<!doctype html>');
    }
    const wrong = await fetch(`${pub}/admin/`, { headers: { authorization: 'Bearer not-the-token' } });
    expect(wrong.status).toBe(404);
    // A query token is not a way in either.
    expect((await fetch(`${pub}/admin/?token=${secret}`)).status).toBe(404);
  });

  it('serves the page on the public listener only with the bearer token', async () => {
    const r = await fetch(`${pub}/admin/`, { headers: { authorization: `Bearer ${secret}` } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(await r.text()).toBe(ADMIN_HTML);
  });

  it('serves the page on the loopback control port without a token, with its security headers', async () => {
    const r = await fetch(`${adm}/admin/`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-security-policy')).toBe(ADMIN_PAGE_HEADERS['content-security-policy']);
    expect(r.headers.get('x-frame-options')).toBe('DENY');
    expect(await r.text()).toBe(ADMIN_HTML);
    expect((await fetch(`${adm}/admin/ui`)).status).toBe(200);
    const bare = await fetch(`${adm}/admin`, { redirect: 'manual' });
    expect(bare.status).toBe(308);
    expect(bare.headers.get('location')).toBe('/admin/');
    expect((await fetch(`${adm}/admin/stats`)).status).toBe(200);
  });

  it('refuses cross-site requests on the control port', async () => {
    const csrf = await fetch(`${adm}/admin/announce`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
      body: JSON.stringify({ text: 'pwned' }),
    });
    expect(csrf.status).toBe(404);
    const chat = (await (await fetch(`${adm}/admin/chat?channel=shelf`)).json()) as { text: string }[];
    expect(chat.some((m) => m.text === 'pwned')).toBe(false);
  });

  it('resolves a player report over HTTP', async () => {
    const reg = async (name: string): Promise<string> => {
      const r = await fetch(`${pub}/api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, password: 'correct horse battery' }) });
      const body = (await r.json()) as { token?: string; error?: string };
      if (!body.token) throw new Error(body.error ?? 'no token');
      return body.token;
    };
    const a = await reg('wren');
    await reg('quill');
    const rep = await fetch(`${pub}/api/social/report`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a}` }, body: JSON.stringify({ name: 'quill', reason: 'Abuse or harassment' }) });
    expect(rep.status).toBe(200);

    // The public listener refuses the new route without the token.
    expect((await fetch(`${pub}/admin/reports/resolve`, { method: 'POST', body: '{}' })).status).toBe(404);

    const list = (await (await fetch(`${adm}/admin/reports`)).json()) as { at: number; byId: number; target: string; resolved: string | null }[];
    expect(list).toHaveLength(1);
    const report = list[0];
    if (!report) throw new Error('no report');
    expect(report).toMatchObject({ target: 'quill', resolved: null });

    const post = (body: unknown): Promise<Response> => fetch(`${adm}/admin/reports/resolve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const done = await post({ reporterId: report.byId, at: report.at, action: 'dismissed' });
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ resolved: 'dismissed' });
    expect((await post({ reporterId: report.byId, at: report.at, action: 'dismissed' })).status).toBe(409);
    const again = (await (await fetch(`${adm}/admin/reports`)).json()) as { resolved: string | null }[];
    expect(again[0]?.resolved).toBe('dismissed');

    const players = (await (await fetch(`${adm}/admin/players`)).json()) as { name: string; mutedUntil: number; lastSeen: number }[];
    expect(players.map((p) => p.name).sort()).toEqual(['quill', 'wren']);
    expect(players.every((p) => p.mutedUntil === 0 && p.lastSeen > 0)).toBe(true);
  });
});
