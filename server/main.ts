/**
 * Starfall: Dominion game server.
 *
 *   node server/dist/server.mjs
 *
 * Environment:
 *   PORT         port to listen on (default 8787)
 *   DATA_FILE    SQLite database path (default ./starfall.db)
 *   ADMIN_TOKEN  secret for the /admin routes. Admin routes are off when unset.
 *   CLIENT_DIR   folder holding the built client (default ./dist)
 *
 * Put a reverse proxy with TLS in front of this in production; it speaks plain HTTP.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { extname, join, resolve, sep } from 'node:path';
import { brotliCompressSync, constants as zlib, gzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import type { GameState } from '../src/sim/types';
import { World } from './world';
import type { Account, AuditRow, Result, Store } from './world';

const PORT = Number(process.env['PORT'] ?? 8787);
const DATA_FILE = process.env['DATA_FILE'] ?? './starfall.db';
const ADMIN_TOKEN = process.env['ADMIN_TOKEN'] ?? '';
const CLIENT_DIR = process.env['CLIENT_DIR'] ?? './dist';
/** Cap on total accounts, for a closed alpha. 0 means no cap. */
const MAX_ACCOUNTS = Math.max(0, Math.floor(Number(process.env['MAX_ACCOUNTS'] ?? 0)) || 0);
/** New accounts per address per hour. Raise it only for load tests. */
const SIGNUPS = Math.floor(Number(process.env['SIGNUPS_PER_HOUR'] ?? 0)) || undefined;
/** Paths to a certificate and key. With both set the server speaks HTTPS itself. */
/**
 * Set to 1 when a tunnel or reverse proxy on this machine sits in front of the
 * server. The per-address sign-up limit then reads the visitor's address from
 * the proxy's headers; without it every visitor would share the proxy's address.
 * Leave unset when players connect directly, or the header could be forged.
 */
const TRUST_PROXY = process.env['TRUST_PROXY'] === '1';
const TLS_CERT = process.env['TLS_CERT'] ?? '';
const TLS_KEY = process.env['TLS_KEY'] ?? '';
const MAX_BODY = 4096;

/* ------------------------------------------------------------ sqlite store */

class SqliteStore implements Store {
  private readonly db: DatabaseSync;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        pass_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        token_hash TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL,
        banned INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS accounts_token ON accounts(token_hash);
      CREATE TABLE IF NOT EXISTS states (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at INTEGER NOT NULL,
        account_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        accepted INTEGER NOT NULL,
        detail TEXT NOT NULL
      );
    `);
  }

  private row(r: Record<string, unknown> | undefined): Account | undefined {
    if (!r) return undefined;
    return {
      id: Number(r['id']),
      name: String(r['name']),
      passHash: String(r['pass_hash']),
      salt: String(r['salt']),
      tokenHash: String(r['token_hash']),
      createdAt: Number(r['created_at']),
      lastSeen: Number(r['last_seen']),
      banned: Number(r['banned']) === 1,
    };
  }

  accountByName(name: string): Account | undefined {
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE name = ?').get(name) as Record<string, unknown> | undefined);
  }
  accountByTokenHash(hash: string): Account | undefined {
    if (!hash) return undefined;
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE token_hash = ?').get(hash) as Record<string, unknown> | undefined);
  }
  accountById(id: number): Account | undefined {
    return this.row(this.db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as Record<string, unknown> | undefined);
  }
  insertAccount(a: Omit<Account, 'id'>): Account {
    const info = this.db
      .prepare('INSERT INTO accounts (name, pass_hash, salt, token_hash, created_at, last_seen, banned) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(a.name, a.passHash, a.salt, a.tokenHash, a.createdAt, a.lastSeen, a.banned ? 1 : 0);
    return { ...a, id: Number(info.lastInsertRowid) };
  }
  updateAccount(a: Account): void {
    this.db
      .prepare('UPDATE accounts SET token_hash = ?, last_seen = ?, banned = ? WHERE id = ?')
      .run(a.tokenHash, a.lastSeen, a.banned ? 1 : 0, a.id);
  }
  loadState(accountId: number): GameState | undefined {
    const r = this.db.prepare('SELECT json FROM states WHERE account_id = ?').get(accountId) as { json: string } | undefined;
    return r ? (JSON.parse(r.json) as GameState) : undefined;
  }
  saveState(accountId: number, state: GameState): void {
    this.db
      .prepare('INSERT INTO states (account_id, json) VALUES (?, ?) ON CONFLICT(account_id) DO UPDATE SET json = excluded.json')
      .run(accountId, JSON.stringify(state));
  }
  audit(row: AuditRow): void {
    this.db
      .prepare('INSERT INTO audit (at, account_id, type, accepted, detail) VALUES (?, ?, ?, ?, ?)')
      .run(row.at, row.accountId, row.type, row.accepted ? 1 : 0, row.detail);
  }
  allAccounts(): Account[] {
    return (this.db.prepare('SELECT * FROM accounts ORDER BY id').all() as Record<string, unknown>[])
      .map((r) => this.row(r))
      .filter((a): a is Account => a !== undefined);
  }
  auditTail(limit: number): AuditRow[] {
    return (this.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT ?').all(limit) as Record<string, unknown>[]).map((r) => ({
      at: Number(r['at']),
      accountId: Number(r['account_id']),
      type: String(r['type']),
      accepted: Number(r['accepted']) === 1,
      detail: String(r['detail']),
    }));
  }
}

/* ------------------------------------------------------------------ http */

const world = new World(new SqliteStore(DATA_FILE), () => Date.now(), {
  maxAccounts: MAX_ACCOUNTS,
  ...(SIGNUPS ? { signupsPerHour: SIGNUPS } : {}),
});

function send(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

function reply<T>(res: ServerResponse, result: Result<T>): void {
  if (result.ok) send(res, 200, result.value);
  else send(res, result.status, { error: result.error });
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        resolve(typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null);
      } catch {
        resolve(null);
      }
    });
    req.on('error', () => resolve(null));
  });
}

function bearer(req: IncomingMessage): string {
  const header = req.headers['authorization'] ?? '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

function isAdmin(req: IncomingMessage): boolean {
  if (!ADMIN_TOKEN) return false;
  const given = Buffer.from(bearer(req));
  const want = Buffer.from(ADMIN_TOKEN);
  return given.length === want.length && timingSafeEqual(given, want);
}

function header(req: IncomingMessage, name: string): string {
  const value = req.headers[name];
  return (Array.isArray(value) ? value[value.length - 1] : value) ?? '';
}

/** The visitor's address: the socket's, or behind a trusted proxy the one the proxy reports. */
function clientAddress(req: IncomingMessage): string {
  const direct = req.socket.remoteAddress ?? 'unknown';
  if (!TRUST_PROXY) return direct;
  // The right-most forwarded entry is the one our own proxy added.
  const forwarded = header(req, 'x-forwarded-for').split(',').pop()?.trim() ?? '';
  return (header(req, 'cf-connecting-ip').trim() || forwarded || direct).slice(0, 64);
}

let clientHtml = '';
try {
  clientHtml = readFileSync(join(CLIENT_DIR, 'index.html'), 'utf8');
} catch {
  clientHtml = '';
}

/* ------------------------------------------------------------- static files */

const CLIENT_ROOT = resolve(CLIENT_DIR);

/** The only file types the client folder serves. Anything else is a 404. */
const TYPES: Record<string, { type: string; text: boolean }> = {
  '.html': { type: 'text/html; charset=utf-8', text: true },
  '.js': { type: 'text/javascript; charset=utf-8', text: true },
  '.css': { type: 'text/css; charset=utf-8', text: true },
  '.json': { type: 'application/json; charset=utf-8', text: true },
  '.webmanifest': { type: 'application/manifest+json; charset=utf-8', text: true },
  '.svg': { type: 'image/svg+xml', text: true },
  '.png': { type: 'image/png', text: false },
  '.jpg': { type: 'image/jpeg', text: false },
  '.webp': { type: 'image/webp', text: false },
  '.avif': { type: 'image/avif', text: false },
  '.glb': { type: 'model/gltf-binary', text: false },
  '.woff2': { type: 'font/woff2', text: false },
};

/** Compressed copies of text files, keyed by path, encoding and modification time. */
const packed = new Map<string, Buffer>();

function encodingFor(req: IncomingMessage): 'br' | 'gzip' | '' {
  const accept = String(req.headers['accept-encoding'] ?? '');
  return /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : '';
}

/**
 * Serve a file from the built client. Paths are resolved inside CLIENT_ROOT
 * and refused if they climb out of it or name a hidden file. Text is sent
 * compressed; everything carries an ETag so repeat visits cost a 304.
 */
function serveStatic(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  let rel: string;
  try {
    rel = decodeURIComponent(path === '/' ? '/index.html' : path);
  } catch {
    return false;
  }
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').some((part) => part.startsWith('.'))) return false;
  const file = resolve(CLIENT_ROOT, '.' + rel);
  if (!file.startsWith(CLIENT_ROOT + sep)) return false;
  const kind = TYPES[extname(file).toLowerCase()];
  if (!kind) return false;
  let info;
  try {
    info = statSync(file);
  } catch {
    return false;
  }
  if (!info.isFile()) return false;

  const tag = `"${createHash('sha1').update(`${file}:${info.size}:${info.mtimeMs}`).digest('base64url').slice(0, 16)}"`;
  const page = kind.type.startsWith('text/html') || rel === '/sw.js';
  const headers: Record<string, string> = {
    'content-type': kind.type,
    etag: tag,
    // The page and worker must pick up a new release at once; art can be cached a day.
    'cache-control': page ? 'no-cache' : 'public, max-age=86400',
    'x-content-type-options': 'nosniff',
    vary: 'accept-encoding',
  };
  if (req.headers['if-none-match'] === tag) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }

  const encoding = kind.text ? encodingFor(req) : '';
  if (encoding) {
    const key = `${file}:${encoding}:${info.mtimeMs}`;
    let body = packed.get(key);
    if (!body) {
      const raw = readFileSync(file);
      body =
        encoding === 'br'
          ? brotliCompressSync(raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 9, [zlib.BROTLI_PARAM_SIZE_HINT]: raw.length } })
          : gzipSync(raw, { level: 9 });
      packed.set(key, body);
    }
    headers['content-encoding'] = encoding;
    headers['content-length'] = String(body.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
    return true;
  }

  headers['content-length'] = String(info.size);
  res.writeHead(200, headers);
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
  return true;
}

const handler: RequestListener = (req, res) => {
  void (async () => {
    const url = new URL(req.url ?? '/', 'http://local');
    const path = url.pathname;
    const address = clientAddress(req);

    if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true });

    if (req.method === 'POST' && (path === '/api/register' || path === '/api/login')) {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, path === '/api/register' ? world.register(body['name'], body['password'], address) : world.login(body['name'], body['password']));
    }
    if (req.method === 'GET' && path === '/api/state') return reply(res, world.state(bearer(req)));
    if (req.method === 'POST' && path === '/api/command') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, world.command(bearer(req), body['command']));
    }
    if (req.method === 'POST' && path === '/api/commands') {
      const body = await readJson(req);
      if (!body) return send(res, 400, { error: 'Bad request.' });
      return reply(res, world.commands(bearer(req), body['commands']));
    }

    if (path.startsWith('/admin/')) {
      if (!isAdmin(req)) return send(res, 404, { error: 'Not found.' });
      if (req.method === 'GET' && path === '/admin/players') return send(res, 200, world.players());
      if (req.method === 'GET' && path === '/admin/economy') return send(res, 200, world.economy());
      if (req.method === 'GET' && path === '/admin/audit') return send(res, 200, world.auditTail(Number(url.searchParams.get('limit') ?? 100)));
      if (req.method === 'POST' && (path === '/admin/ban' || path === '/admin/unban')) {
        const body = await readJson(req);
        const id = Number(body?.['accountId']);
        return send(res, world.setBanned(id, path === '/admin/ban') ? 200 : 404, { ok: true });
      }
      return send(res, 404, { error: 'Not found.' });
    }

    if ((req.method === 'GET' || req.method === 'HEAD') && !path.startsWith('/api/') && serveStatic(req, res, path)) return;
    return send(res, 404, { error: 'Not found.' });
  })().catch(() => send(res, 500, { error: 'Server error.' }));
};

const tls = TLS_CERT !== '' && TLS_KEY !== '';
const server = tls
  ? createTlsServer({ cert: readFileSync(TLS_CERT), key: readFileSync(TLS_KEY) }, handler)
  : createServer(handler);

server.listen(PORT, () => {
  console.log(
    `Starfall server on :${PORT} (${tls ? 'HTTPS' : 'plain HTTP'}), data ${DATA_FILE}, admin ${ADMIN_TOKEN ? 'on' : 'off'}, ` +
      `client ${clientHtml ? 'served' : 'not found'}, accounts ${MAX_ACCOUNTS > 0 ? `capped at ${MAX_ACCOUNTS}` : 'uncapped'}, proxy headers ${TRUST_PROXY ? 'trusted' : 'ignored'}`,
  );
});
