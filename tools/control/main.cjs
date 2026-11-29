/**
 * Starfall Server Control: a window that runs the game server, shows its
 * console live, keeps it alive, and gives the owner and staff on this machine
 * the admin tools (players, reports, chat, economy, payments, audit).
 *
 * The server is started as its own detached process writing to a log file,
 * so closing this window never takes the game down; reopening reattaches.
 * Admin calls go to a second listener the server opens on 127.0.0.1 only
 * (ADMIN_PORT), so no admin token or key exists anywhere.
 */
const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const HOME = os.homedir();
const DEFAULTS = {
  liveDir: path.join(HOME, 'starfall', 'starfall-dominion-main'),
  sourceDir: path.join(HOME, 'starfall-dominion'),
  port: 8787,
  adminPort: 8788,
  publicUrl: 'https://starfall.badgerstudios.net/',
  maxAccounts: 100,
  watchdog: true,
  /** Start the server when the panel opens, if it is not already running. */
  autoStart: true,
};

let win = null;
let config = { ...DEFAULTS };
let tail = { file: '', pos: 0 };
/** True while the owner has asked the server to be down, so the watchdog leaves it. */
let wantedDown = false;
let failures = 0;
let lastPublic = { ok: null, at: 0 };

/* ----------------------------------------------------------------- config */

function configFile() {
  return path.join(app.getPath('userData'), 'control.json');
}

function loadConfig() {
  try {
    config = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configFile(), 'utf8')) };
  } catch {
    config = { ...DEFAULTS };
  }
}

function saveConfig() {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(config, null, 2));
}

const pidFile = () => path.join(config.liveDir, 'data', 'server.pid');
const logDir = () => path.join(config.liveDir, 'logs');
const logFile = () => path.join(logDir(), `server-${new Date().toISOString().slice(0, 10)}.log`);

/* ---------------------------------------------------------------- helpers */

function note(text, tag = 'panel') {
  const line = `${new Date().toISOString()} [${tag}] ${text}`;
  try {
    fs.mkdirSync(logDir(), { recursive: true });
    fs.appendFileSync(logFile(), line + os.EOL);
  } catch {
    win?.webContents.send('log', [line]);
  }
}

function readPid() {
  try {
    const n = Number(fs.readFileSync(pidFile(), 'utf8').trim());
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The process listening on a port, from netstat, or 0. */
function listener(port) {
  return new Promise((resolve) => {
    execFile('netstat', ['-ano', '-p', 'tcp'], { windowsHide: true }, (err, out) => {
      if (err) return resolve(0);
      for (const line of out.split(/\r?\n/)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length >= 5 && cols[3] === 'LISTENING' && cols[1].endsWith(`:${port}`)) return resolve(Number(cols[4]) || 0);
      }
      resolve(0);
    });
  });
}

/** A process's command line, or '' if it is gone. */
function commandLine(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve('');
    execFile(
      'powershell',
      ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`],
      { windowsHide: true },
      (err, out) => resolve(err ? '' : String(out).trim()),
    );
  });
}

/** True only for a node process running the Starfall server build. */
async function isStarfall(pid) {
  const cmd = (await commandLine(pid)).toLowerCase();
  return cmd.includes('node') && /server[\\/]dist[\\/]server\.mjs/.test(cmd);
}

/** The game answers /health with exactly {"ok":true}; anything else on the port is not the game. */
async function healthy(timeoutMs = 3000) {
  const h = await getJson(`http://127.0.0.1:${config.port}/health`, {}, timeoutMs);
  return h.status === 200 && h.json && h.json.ok === true;
}

async function getJson(url, init, timeoutMs = 6000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: r.status, json };
  } catch (e) {
    return { status: 0, json: { error: String(e && e.message ? e.message : e) } };
  } finally {
    clearTimeout(t);
  }
}

/* ---------------------------------------------------------------- control */

async function status() {
  const pid = readPid();
  const port = await listener(config.port);
  const owned = alive(pid) && port === pid;
  const running = await healthy();
  const stats = owned ? await getJson(`http://127.0.0.1:${config.adminPort}/admin/stats`, {}, 3000) : { status: 0, json: null };
  // A Starfall server started some other way (the old start script) can be taken over; anything else is left alone.
  const foreignStarfall = !owned && port > 0 && running && (await isStarfall(port));
  return {
    running,
    pid: owned ? pid : port,
    owned,
    foreign: !owned && port > 0,
    foreignStarfall,
    blocked: port > 0 && !running,
    stats: stats.status === 200 ? stats.json : null,
    publicOk: lastPublic.ok,
    publicAt: lastPublic.at,
    watchdog: config.watchdog,
    wantedDown,
    config,
  };
}

function start() {
  return new Promise((resolve) => {
    (async () => {
      const busy = await listener(config.port);
      if (busy) {
        note(`port ${config.port} is already in use by process ${busy}; not starting a second server`, 'panel');
        return resolve(false);
      }
      const entry = path.join(config.liveDir, 'server', 'dist', 'server.mjs');
      if (!fs.existsSync(entry)) {
        note(`no server build at ${entry}`, 'error');
        return resolve(false);
      }
      fs.mkdirSync(logDir(), { recursive: true });
      fs.mkdirSync(path.join(config.liveDir, 'data'), { recursive: true });
      const fd = fs.openSync(logFile(), 'a');
      const env = {
        ...process.env,
        PORT: String(config.port),
        ADMIN_PORT: String(config.adminPort),
        DATA_FILE: path.join('data', 'alpha.db'),
        CLIENT_DIR: 'dist',
        TRUST_PROXY: '1',
        MAX_ACCOUNTS: String(config.maxAccounts),
      };
      delete env.ELECTRON_RUN_AS_NODE;
      const child = spawn('node', ['--no-warnings', path.join('server', 'dist', 'server.mjs')], {
        cwd: config.liveDir,
        env,
        detached: true,
        windowsHide: true,
        stdio: ['ignore', fd, fd],
      });
      child.unref();
      fs.closeSync(fd);
      fs.writeFileSync(pidFile(), String(child.pid));
      wantedDown = false;
      failures = 0;
      note(`started server, process ${child.pid}`);
      // Give it a moment to listen.
      for (let i = 0; i < 20; i += 1) {
        await new Promise((r) => setTimeout(r, 500));
        const h = await getJson(`http://127.0.0.1:${config.port}/health`, {}, 1500);
        if (h.status === 200) return resolve(true);
      }
      note('server did not answer within ten seconds; see the lines above', 'error');
      resolve(false);
    })();
  });
}

async function stop(reason = 'stopped from the panel', takeOver = false) {
  wantedDown = true;
  const port = await listener(config.port);
  let pid = readPid();
  // Only ever end the process this panel started, and only if it is still the Starfall server.
  if (!(alive(pid) && pid === port && (await isStarfall(pid)))) pid = 0;
  if (!pid && takeOver && port && (await isStarfall(port))) pid = port;
  if (!pid) {
    if (port && !(await isStarfall(port))) note(`port ${config.port} is held by another program (process ${port}); the panel leaves it alone`, 'error');
    else if (port) note(`a Starfall server not started by this panel is running (process ${port}); use Take over to restart it under the panel`);
    else note('server was not running');
    return !port;
  }
  try {
    process.kill(pid);
  } catch {
    await new Promise((r) => execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => r()));
  }
  for (let i = 0; i < 20; i += 1) {
    await new Promise((r) => setTimeout(r, 250));
    if (!(await listener(config.port))) break;
  }
  try {
    fs.unlinkSync(pidFile());
  } catch {
    /* already gone */
  }
  note(`server ${reason} (process ${pid})`);
  return true;
}

async function restart(takeOver = false) {
  const stopped = await stop('stopped for a restart', takeOver);
  if (!stopped && (await listener(config.port))) return false;
  return start();
}

function backup() {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const dir = path.join(config.liveDir, 'backups', stamp);
  fs.mkdirSync(dir, { recursive: true });
  const data = path.join(config.liveDir, 'data');
  let n = 0;
  for (const f of fs.readdirSync(data)) {
    if (f.startsWith('alpha.db')) {
      fs.copyFileSync(path.join(data, f), path.join(dir, f));
      n += 1;
    }
  }
  note(`backup of ${n} database file(s) to backups\\${stamp}`);
  return dir;
}

/** Copy the newest build from the working copy, after a backup, and restart. */
async function deploy() {
  const src = config.sourceDir;
  const dist = path.join(src, 'dist');
  const server = path.join(src, 'server', 'dist', 'server.mjs');
  if (!fs.existsSync(path.join(dist, 'index.html')) || !fs.existsSync(server)) {
    note(`no build found in ${src}; run npm run build and npm run server:build there first`, 'error');
    return false;
  }
  backup();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const keep = path.join(config.liveDir, 'backups', stamp);
  fs.mkdirSync(keep, { recursive: true });
  try {
    fs.copyFileSync(path.join(config.liveDir, 'dist', 'index.html'), path.join(keep, 'index.html'));
    fs.copyFileSync(path.join(config.liveDir, 'server', 'dist', 'server.mjs'), path.join(keep, 'server.mjs'));
  } catch {
    /* first deploy */
  }
  await stop('stopped for a deploy');
  fs.cpSync(dist, path.join(config.liveDir, 'dist'), { recursive: true });
  fs.mkdirSync(path.join(config.liveDir, 'server', 'dist'), { recursive: true });
  fs.copyFileSync(server, path.join(config.liveDir, 'server', 'dist', 'server.mjs'));
  note('deployed the newest build from the working copy');
  return start();
}

/* ------------------------------------------------------------------ tail */

function pumpTail() {
  const file = logFile();
  if (file !== tail.file) {
    tail = { file, pos: 0 };
    try {
      // Show the last 64 KB of today's log on attach.
      tail.pos = Math.max(0, fs.statSync(file).size - 65536);
    } catch {
      tail.pos = 0;
    }
  }
  try {
    const size = fs.statSync(file).size;
    if (size < tail.pos) tail.pos = 0;
    if (size === tail.pos) return;
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size - tail.pos);
    fs.readSync(fd, buf, 0, buf.length, tail.pos);
    fs.closeSync(fd);
    tail.pos = size;
    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    if (lines.length) win?.webContents.send('log', lines);
  } catch {
    /* no log yet */
  }
}

/* -------------------------------------------------------------- watchdog */

let warnedBlocked = false;
async function watch() {
  if (await healthy(4000)) {
    failures = 0;
    warnedBlocked = false;
    return;
  }
  if (!config.watchdog || wantedDown) return;
  const port = await listener(config.port);
  if (port && !(await isStarfall(port))) {
    if (!warnedBlocked) note(`port ${config.port} is held by another program (process ${port}); the watchdog will not touch it`, 'error');
    warnedBlocked = true;
    return;
  }
  failures += 1;
  if (failures === 1) note('server is not answering; the watchdog checks again in ten seconds', 'watchdog');
  if (failures >= 3) {
    failures = 0;
    note('server down for thirty seconds: restarting it', 'watchdog');
    await restart();
  }
}

async function watchPublic() {
  const r = await getJson(`${config.publicUrl.replace(/\/$/, '')}/health`, {}, 8000);
  const ok = r.status === 200;
  if (lastPublic.ok !== null && ok !== lastPublic.ok) note(ok ? 'public address answering again' : `public address not answering (${r.status || 'no reply'}): check the tunnel`, ok ? 'public' : 'error');
  lastPublic = { ok, at: Date.now() };
}

/* ------------------------------------------------------------------- app */

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'Starfall Server Control',
    backgroundColor: '#04060a',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('close', (e) => {
    if (app.quitting) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Close the panel, keep the server running', 'Stop the server and close', 'Cancel'],
      defaultId: 0,
      cancelId: 2,
      title: 'Close Starfall Server Control',
      message: 'The game server keeps running when this window closes, unless you stop it.',
    });
    if (choice === 2) return;
    (async () => {
      if (choice === 1) await stop('stopped when the panel closed');
      app.quitting = true;
      app.quit();
    })();
  });
}

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  note('control panel opened');
  if (config.autoStart) {
    setTimeout(async () => {
      if (!(await healthy()) && !(await listener(config.port))) {
        note('auto-start: the server was not running, starting it');
        await start();
      }
    }, 1500);
  }
  setInterval(pumpTail, 500);
  setInterval(() => void watch(), 10_000);
  setInterval(() => void watchPublic(), 30_000);
  void watchPublic();

  ipcMain.handle('status', () => status());
  ipcMain.handle('start', () => start());
  ipcMain.handle('stop', () => stop());
  ipcMain.handle('restart', () => restart());
  ipcMain.handle('takeover', () => restart(true));
  ipcMain.handle('backup', () => backup());
  ipcMain.handle('deploy', () => deploy());
  ipcMain.handle('autostart', (_e, on) => {
    config.autoStart = Boolean(on);
    saveConfig();
    note(`auto-start ${config.autoStart ? 'on' : 'off'}`);
    return config.autoStart;
  });
  ipcMain.handle('watchdog', (_e, on) => {
    config.watchdog = Boolean(on);
    saveConfig();
    note(`watchdog ${config.watchdog ? 'on' : 'off'}`);
    return config.watchdog;
  });
  ipcMain.handle('config', (_e, next) => {
    const allowed = ['liveDir', 'sourceDir', 'port', 'adminPort', 'publicUrl', 'maxAccounts'];
    for (const k of allowed) if (next && next[k] !== undefined) config[k] = typeof DEFAULTS[k] === 'number' ? Number(next[k]) : String(next[k]);
    saveConfig();
    note('settings saved; restart the server for port or account-cap changes');
    return config;
  });
  ipcMain.handle('admin', async (_e, method, route, body) => {
    if (typeof route !== 'string' || !route.startsWith('/admin/')) return { status: 400, json: { error: 'Admin routes only.' } };
    return getJson(`http://127.0.0.1:${config.adminPort}${route}`, {
      method: method === 'POST' ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json' },
      ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
    });
  });
  ipcMain.handle('open', (_e, what) => {
    if (what === 'game') return shell.openExternal(config.publicUrl);
    if (what === 'local') return shell.openExternal(`http://localhost:${config.port}/`);
    if (what === 'logs') return shell.openPath(logDir());
    if (what === 'backups') return shell.openPath(path.join(config.liveDir, 'backups'));
    if (what === 'data') return shell.openPath(path.join(config.liveDir, 'data'));
    return null;
  });
});

app.on('window-all-closed', () => app.quit());
