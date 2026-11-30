/**
 * The staff page: one self-contained HTML document (inline CSS and script, no
 * network dependencies) served at GET /admin/ and /admin/ui behind the same
 * gate as every other /admin route. It is embedded here as a string so the
 * bundled server (server/dist/server.mjs) needs no file beside it.
 *
 * Who can open it:
 *   - The loopback control port (ADMIN_PORT, 127.0.0.1 only) is trusted
 *     without a token, so http://127.0.0.1:<ADMIN_PORT>/admin/ just works.
 *   - On the public port the page, like every /admin route, answers 404 unless
 *     the request carries `Authorization: Bearer <ADMIN_TOKEN>`. A browser
 *     navigation cannot send that header, so in practice the page is used on
 *     the loopback port. A `?token=` query is deliberately not accepted: it
 *     would land in proxy and tunnel logs.
 *   - If the page is loaded but its API calls are refused (for example it was
 *     fetched with a bearer header by some tool), it asks for the token once,
 *     keeps it in sessionStorage for the tab, and sends it as a bearer header.
 *
 * `loopbackAdminOk` guards the trusted port against other web pages in the
 * same browser: a page on any site could otherwise POST to 127.0.0.1 (CSRF)
 * or read from it after a DNS rebind. The trusted port therefore requires a
 * loopback Host and, when a browser names an Origin, that it is this page's.
 */
import { createHash } from 'node:crypto';

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/i;

/**
 * May a request that arrived on the loopback control port be trusted without
 * a token? Non-browser clients (the control panel, curl) send no Origin and
 * pass. Browsers always send Origin on cross-origin and POST requests, and
 * Sec-Fetch-Site on modern versions; a request from another page fails.
 */
export function loopbackAdminOk(host: string, origin: string, fetchSite: string): boolean {
  if (!LOOPBACK_HOST.test(host)) return false;
  if (origin !== '' && origin.toLowerCase() !== `http://${host.toLowerCase()}`) return false;
  if (fetchSite !== '' && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  return true;
}

const STYLE = String.raw`
:root {
  --display: 'Cinzel', 'Marcellus', Georgia, 'Times New Roman', serif;
  --num: 'Chakra Petch', 'Barlow Semi Condensed', 'Segoe UI', system-ui, sans-serif;
  --body: 'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif;
  --gold-1: #fbe5ae;
  --gold-2: #d6a955;
  --gold-3: #9b7130;
  --gold-text: #f3d48f;
  --gold-dim: #a07a38;
  --cyan: #73e0f0;
  --ember: #ff8a5c;
  --green: #8fd3a8;
  --ink: #0a0d11;
  --ink-2: #11161b;
  --text: #e9e2d0;
  --muted: #9c9584;
  --line: rgba(212, 173, 98, 0.22);
  --line-hi: rgba(212, 173, 98, 0.45);
  --panel: linear-gradient(180deg, rgba(18, 22, 26, 0.92), rgba(8, 10, 13, 0.96));
  --brass-edge: inset 0 0 0 1px rgba(212, 173, 98, 0.3), inset 0 1px 0 rgba(255, 236, 190, 0.1);
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body {
  min-height: 100vh;
  background: radial-gradient(1200px 600px at 70% -10%, rgba(155, 113, 48, 0.16), transparent 60%), #06080b;
  color: var(--text);
  font: 14px/1.45 var(--body);
}
h1, h2, h3 { font-family: var(--display); letter-spacing: 0.08em; color: var(--gold-text); font-weight: 600; margin: 0; }
h1 { font-size: 20px; }
h2 { font-size: 15px; text-transform: uppercase; margin-bottom: 12px; }
h3 { font-size: 13px; text-transform: uppercase; color: var(--gold-2); margin-bottom: 8px; }
.n, td.n, .stat b { font-family: var(--num); font-variant-numeric: tabular-nums; }
header.top {
  display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 12px 16px; border-bottom: 1px solid var(--line);
  background: linear-gradient(180deg, rgba(30, 24, 14, 0.85), rgba(10, 10, 10, 0.9));
  position: sticky; top: 0; z-index: 5;
}
header.top .sub { color: var(--muted); font-size: 12px; }
header.top .grow { flex: 1; }
nav.tabs { display: flex; gap: 4px; flex-wrap: wrap; padding: 8px 16px; border-bottom: 1px solid var(--line); }
nav.tabs button { text-transform: uppercase; font-family: var(--display); letter-spacing: 0.08em; font-size: 12px; }
nav.tabs button[aria-selected="true"] { color: #1a1206; background: linear-gradient(180deg, var(--gold-1), var(--gold-2)); border-color: var(--gold-2); }
main { padding: 16px; max-width: 1400px; margin: 0 auto; }
button, select, input, textarea {
  font: inherit; color: var(--text);
  border: 1px solid rgba(212, 173, 98, 0.32); border-radius: 2px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.05), rgba(255, 255, 255, 0.01));
  padding: 5px 10px; min-height: 30px;
}
select, input, textarea { background: #0c1014; }
textarea { width: 100%; resize: vertical; }
button { cursor: pointer; color: var(--gold-text); }
button:hover { border-color: var(--gold-2); background: rgba(214, 169, 85, 0.12); }
button:disabled { opacity: 0.45; cursor: default; }
button.danger { color: var(--ember); border-color: rgba(255, 138, 92, 0.45); }
button.danger:hover { background: rgba(255, 138, 92, 0.12); }
button.primary { color: #1a1206; background: linear-gradient(180deg, var(--gold-1), var(--gold-2)); border-color: var(--gold-2); font-weight: 600; }
button.small { padding: 2px 8px; min-height: 26px; font-size: 12px; }
:focus-visible { outline: 2px solid var(--gold-1); outline-offset: 2px; }
label { color: var(--muted); font-size: 12px; display: inline-flex; flex-direction: column; gap: 3px; }
.panel { background: var(--panel); box-shadow: var(--brass-edge); padding: 14px; margin-bottom: 16px; border-radius: 2px; }
.bar { display: flex; gap: 10px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 12px; }
.bar .grow { flex: 1; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 10px; }
.stat { background: rgba(255, 255, 255, 0.02); border: 1px solid var(--line); padding: 10px 12px; }
.stat span { display: block; color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; }
.stat b { font-size: 20px; color: var(--gold-1); font-weight: 500; }
.scroll { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid rgba(212, 173, 98, 0.12); vertical-align: top; }
th { color: var(--gold-dim); font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; }
td.n, th.n { text-align: right; }
td.actions { white-space: nowrap; text-align: right; }
td.actions button { margin-left: 4px; }
tr:hover td { background: rgba(214, 169, 85, 0.04); }
.badge { display: inline-block; padding: 0 6px; border: 1px solid var(--line); border-radius: 2px; font-size: 11px; margin-right: 4px; color: var(--muted); }
.badge.good { color: var(--green); border-color: rgba(143, 211, 168, 0.45); }
.badge.bad { color: var(--ember); border-color: rgba(255, 138, 92, 0.5); }
.badge.cyan { color: var(--cyan); border-color: rgba(115, 224, 240, 0.4); }
.muted { color: var(--muted); }
.mono { font-family: ui-monospace, Consolas, 'Cascadia Mono', monospace; font-size: 12px; word-break: break-all; }
.msg { border-bottom: 1px solid rgba(212, 173, 98, 0.12); padding: 8px 0; display: flex; gap: 12px; align-items: flex-start; }
.msg .body { flex: 1; min-width: 0; }
.msg .who { color: var(--gold-text); font-weight: 600; }
.msg .text { white-space: pre-wrap; word-wrap: break-word; }
.msg .when { color: var(--muted); font-size: 12px; }
.report { border: 1px solid var(--line); padding: 12px; margin-bottom: 10px; background: rgba(255, 255, 255, 0.015); }
.report.done { opacity: 0.6; }
.report .head { display: flex; gap: 10px; flex-wrap: wrap; align-items: baseline; margin-bottom: 6px; }
.report .quote { border-left: 2px solid var(--gold-3); padding: 4px 10px; margin: 6px 0; color: var(--text); white-space: pre-wrap; word-wrap: break-word; }
.report .acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
#flash { margin: 0 16px; }
.flash { padding: 10px 14px; margin-top: 12px; border: 1px solid; display: flex; gap: 10px; align-items: flex-start; }
.flash.err { border-color: rgba(255, 138, 92, 0.6); background: rgba(255, 138, 92, 0.08); color: #ffc7b0; }
.flash.ok { border-color: rgba(143, 211, 168, 0.5); background: rgba(143, 211, 168, 0.07); color: #cdeed9; }
.flash .grow { flex: 1; white-space: pre-wrap; }
.empty { color: var(--muted); padding: 18px 0; text-align: center; }
dialog { background: #0d1115; color: var(--text); border: 1px solid var(--gold-3); box-shadow: var(--brass-edge), 0 20px 60px rgba(0, 0, 0, 0.6); padding: 18px; width: min(460px, calc(100vw - 32px)); }
dialog::backdrop { background: rgba(0, 0, 0, 0.65); }
dialog .fields { display: flex; flex-direction: column; gap: 10px; margin: 12px 0; }
dialog .fields label { width: 100%; }
dialog .fields input, dialog .fields select { width: 100%; }
dialog .row { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
.gate { max-width: 420px; margin: 60px auto; }
.gate input { width: 100%; margin: 8px 0 12px; }
.counter { color: var(--muted); font-size: 12px; text-align: right; }
@media (max-width: 700px) {
  main { padding: 10px; }
  td.actions { white-space: normal; }
}
`;

const SCRIPT = String.raw`
(function () {
  'use strict';
  var TOKEN_KEY = 'starfall.adminToken';
  var MUTES = [[15, '15 minutes'], [60, '1 hour'], [360, '6 hours'], [1440, '24 hours'], [10080, '7 days'], [43200, '30 days'], [525600, '1 year']];
  var TABS = ['overview', 'players', 'chat', 'reports', 'alliances', 'payments', 'audit', 'announce'];
  var S = {
    tab: 'overview', players: [], byId: {}, products: null, alliances: [],
    pq: '', pfilter: 'all', channel: 'shelf', author: '', ropen: true, alimit: 100, atype: '', timer: 0
  };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(n) { return Number(n || 0).toLocaleString(); }
  function when(ms) { return ms ? new Date(ms).toLocaleString() : ''; }
  function ago(ms) {
    if (!ms) return 'never';
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return s + ' s ago';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }
  function span(sec) {
    var d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    return (d ? d + 'd ' : '') + h + 'h ' + m + 'm';
  }
  function mins(m) {
    for (var i = 0; i < MUTES.length; i++) if (MUTES[i][0] === m) return MUTES[i][1];
    return m + ' minutes';
  }
  function token() { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* private mode */ } }

  /* ---------------------------------------------------------------- api */

  function api(method, path, body) {
    var headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    var t = token();
    if (t) headers.authorization = 'Bearer ' + t;
    return fetch(path, { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store' })
      .then(function (res) {
        return res.text().then(function (text) {
          var data = null;
          try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
          if (!res.ok) {
            var msg = (data && data.error) ? data.error : (text || res.statusText || 'Request failed.');
            var err = new Error('HTTP ' + res.status + ': ' + msg);
            err.status = res.status;
            throw err;
          }
          return data;
        });
      }, function (e) {
        var err = new Error('Could not reach the server (' + (e && e.message ? e.message : 'network error') + ').');
        err.status = 0;
        throw err;
      });
  }

  /* -------------------------------------------------------------- flash */

  function flash(kind, text) {
    var box = $('#flash');
    var el = document.createElement('div');
    el.className = 'flash ' + kind;
    el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
    el.innerHTML = '<div class="grow"></div><button class="small" type="button">Dismiss</button>';
    el.firstChild.textContent = text;
    el.lastChild.addEventListener('click', function () { el.remove(); });
    box.prepend(el);
    while (box.children.length > 4) box.lastChild.remove();
    if (kind === 'ok') setTimeout(function () { el.remove(); }, 6000);
  }
  function fail(what) { return function (e) { flash('err', what + ' failed. ' + (e && e.message ? e.message : String(e))); }; }

  /* ------------------------------------------------------------- dialog */

  function ask(opts) {
    return new Promise(function (resolve) {
      var dlg = $('#ask');
      $('#ask-title').textContent = opts.title;
      $('#ask-body').textContent = opts.body || '';
      $('#ask-fields').innerHTML = opts.fields || '';
      var go = $('#ask-go');
      go.textContent = opts.verb;
      go.className = opts.danger ? 'danger' : 'primary';
      function done(ok) {
        go.removeEventListener('click', onGo);
        $('#ask-cancel').removeEventListener('click', onCancel);
        dlg.removeEventListener('cancel', onCancel);
        var values = {};
        if (ok) Array.prototype.forEach.call(dlg.querySelectorAll('[name]'), function (f) { values[f.name] = f.value; });
        dlg.close();
        resolve(ok ? values : null);
      }
      function onGo(e) { e.preventDefault(); done(true); }
      function onCancel(e) { e.preventDefault(); done(false); }
      go.addEventListener('click', onGo);
      $('#ask-cancel').addEventListener('click', onCancel);
      dlg.addEventListener('cancel', onCancel);
      dlg.showModal();
      var first = dlg.querySelector('[name]');
      (first || $('#ask-cancel')).focus();
    });
  }

  function who(id, name) {
    var p = S.byId[id];
    var n = name || (p ? p.name : '');
    return n ? n + ' (#' + id + ')' : '#' + id;
  }

  function muteOptions() {
    return '<label>Duration<select name="minutes">' + MUTES.map(function (m) {
      return '<option value="' + m[0] + '"' + (m[0] === 1440 ? ' selected' : '') + '>' + esc(m[1]) + '</option>';
    }).join('') + '</select></label>';
  }

  /* ------------------------------------------------------------ actions */

  function doBan(id, name) {
    return ask({ title: 'Ban ' + who(id, name) + '?', body: 'Ban ' + who(id, name) + '. They are signed out at once and cannot sign in until unbanned.', verb: 'Ban ' + (name || '#' + id), danger: true })
      .then(function (v) {
        if (!v) return false;
        return api('POST', '/admin/ban', { accountId: id }).then(function () { flash('ok', 'Banned ' + who(id, name) + '.'); return true; });
      });
  }
  function doUnban(id, name) {
    return ask({ title: 'Unban ' + who(id, name) + '?', body: 'Unban ' + who(id, name) + '. They can sign in again.', verb: 'Unban ' + (name || '#' + id) })
      .then(function (v) {
        if (!v) return false;
        return api('POST', '/admin/unban', { accountId: id }).then(function () { flash('ok', 'Unbanned ' + who(id, name) + '.'); return true; });
      });
  }
  function doMute(id, name) {
    return ask({ title: 'Mute ' + who(id, name) + '?', body: 'Mute ' + who(id, name) + ' in every chat channel for the chosen time.', fields: muteOptions(), verb: 'Mute ' + (name || '#' + id), danger: true })
      .then(function (v) {
        if (!v) return false;
        var m = Number(v.minutes);
        return api('POST', '/admin/mute', { accountId: id, minutes: m }).then(function () { flash('ok', 'Muted ' + who(id, name) + ' for ' + mins(m) + '.'); return true; });
      });
  }
  function doUnmute(id, name) {
    return ask({ title: 'Lift the mute on ' + who(id, name) + '?', body: 'Lift the mute on ' + who(id, name) + '. They can chat again at once.', verb: 'Unmute ' + (name || '#' + id) })
      .then(function (v) {
        if (!v) return false;
        return api('POST', '/admin/mute', { accountId: id, minutes: 0 }).then(function () { flash('ok', 'Lifted the mute on ' + who(id, name) + '.'); return true; });
      });
  }
  function doGrant(id, name) {
    return products().then(function (list) {
      if (!list.length) throw new Error('The store lists no products.');
      var fields = '<label>Product<select name="productId">' + list.map(function (p) {
        return '<option value="' + esc(p.id) + '">' + esc(p.name + ' (' + p.id + ', ' + p.scrip + ' scrip)') + '</option>';
      }).join('') + '</select></label><label>Note (kept with the grant, 40 characters)<input name="note" maxlength="40" value="staff page"></label>';
      return ask({ title: 'Grant a product to ' + who(id, name) + '?', body: 'Grant the chosen product to ' + who(id, name) + ' as if they had paid for it. It is recorded as a paid admin payment.', fields: fields, verb: 'Grant to ' + (name || '#' + id), danger: true });
    }).then(function (v) {
      if (!v) return false;
      return api('POST', '/admin/grant', { accountId: id, productId: v.productId, note: v.note || 'staff page' })
        .then(function (r) { flash('ok', 'Granted ' + v.productId + ' to ' + who(id, name) + (r && r.ref ? ' (ref ' + r.ref + ').' : '.')); return true; });
    });
  }
  function products() {
    if (S.products) return Promise.resolve(S.products);
    return api('GET', '/api/store').then(function (c) {
      S.products = [].concat(c && c.packs ? c.packs : [], c && c.offers ? c.offers : []);
      return S.products;
    });
  }
  function loadPlayers() {
    return api('GET', '/admin/players').then(function (list) {
      S.players = list || [];
      S.byId = {};
      S.players.forEach(function (p) { S.byId[p.id] = p; });
      return S.players;
    });
  }

  /* --------------------------------------------------------------- tabs */

  var views = {};

  views.overview = function () {
    return Promise.all([
      api('GET', '/admin/stats'),
      api('GET', '/admin/conservation').catch(function (e) { return { error: e.message }; }),
      api('GET', '/admin/economy').catch(function (e) { return { error: e.message }; })
    ]).then(function (r) {
      var s = r[0], c = r[1], e = r[2];
      var html = '<section class="panel"><h2>Server</h2><div class="grid">' +
        stat('Uptime', span(s.uptime)) + stat('Memory', s.rssMb + ' MB rss, ' + s.heapMb + ' MB heap') +
        stat('Accounts', num(s.accounts) + (s.cap ? ' / ' + num(s.cap) : '')) + stat('Online now', num(s.online.length)) +
        stat('Banned', num(s.banned)) + stat('Payments', s.payments ? 'Connected' : 'Off') + stat('Node', s.node) +
        '</div><p class="muted">Online: ' + (s.online.length ? s.online.map(esc).join(', ') : 'nobody') + '</p></section>';
      html += '<section class="panel"><h2>Conservation check</h2>';
      if (c.error) html += '<p class="flash err">' + esc(c.error) + '</p>';
      else {
        html += '<p>' + (c.ok ? '<span class="badge good">Balanced</span> Credits and goods sent out of campaigns match what the shared world holds.' : '<span class="badge bad">Mismatch</span> Something was created or lost in the shared world. Check the lines marked below.') + '</p>';
        html += '<div class="scroll"><table><thead><tr><th>Kind</th><th class="n">Out of campaigns</th><th class="n">Held by world</th><th class="n">Difference</th></tr></thead><tbody>' +
          (c.lines || []).map(function (l) {
            var d = l.campaigns - l.held;
            return '<tr><td>' + esc(l.kind) + '</td><td class="n">' + num(l.campaigns) + '</td><td class="n">' + num(l.held) + '</td><td class="n">' + (d === 0 ? '0' : '<span class="badge bad">' + num(d) + '</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      html += '</section><section class="panel"><h2>Economy, all campaigns</h2>';
      if (e.error) html += '<p class="flash err">' + esc(e.error) + '</p>';
      else if (!e.length) html += '<p class="empty">No ledger entries yet.</p>';
      else {
        html += '<div class="scroll"><table><thead><tr><th>Account</th><th>Reason</th><th class="n">Created</th><th class="n">Destroyed</th><th class="n">Net</th></tr></thead><tbody>' +
          e.map(function (l) {
            return '<tr><td>' + esc(l.account) + '</td><td>' + esc(l.reason) + '</td><td class="n">' + num(l.created) + '</td><td class="n">' + num(l.destroyed) + '</td><td class="n">' + num(l.created - l.destroyed) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      return html + '</section>';
    });
  };
  function stat(label, value) { return '<div class="stat"><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>'; }

  function online(p) { return p.lastSeen && Date.now() - p.lastSeen < 180000; }
  function muted(p) { return p.mutedUntil && p.mutedUntil > Date.now(); }

  views.players = function () {
    return loadPlayers().then(function () {
      var q = S.pq.trim().toLowerCase();
      var list = S.players.filter(function (p) {
        if (q && p.name.toLowerCase().indexOf(q) < 0 && String(p.id) !== q.replace('#', '')) return false;
        if (S.pfilter === 'online') return online(p);
        if (S.pfilter === 'banned') return p.banned;
        if (S.pfilter === 'muted') return muted(p);
        if (S.pfilter === 'unbalanced') return !p.balanced;
        return true;
      }).sort(function (a, b) { return (b.lastSeen || 0) - (a.lastSeen || 0); });
      var html = '<section class="panel"><div class="bar">' +
        '<label class="grow">Search name or id<input id="pq" type="search" value="' + esc(S.pq) + '" autocomplete="off"></label>' +
        '<label>Show<select id="pfilter">' + [['all', 'Everyone'], ['online', 'Online now'], ['banned', 'Banned'], ['muted', 'Muted'], ['unbalanced', 'Ledger unbalanced']].map(function (o) {
          return '<option value="' + o[0] + '"' + (S.pfilter === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
        }).join('') + '</select></label><span class="muted">' + list.length + ' of ' + S.players.length + '</span></div>';
      if (!list.length) return html + '<p class="empty">No players match. Clear the search or choose Everyone.</p></section>';
      html += '<div class="scroll"><table><thead><tr><th class="n">Id</th><th>Name</th><th class="n">Credits</th><th class="n">Ships</th><th>Last seen</th><th>Status</th><th class="n">Actions</th></tr></thead><tbody>';
      html += list.map(function (p) {
        var badges = (online(p) ? '<span class="badge cyan">online</span>' : '') + (p.banned ? '<span class="badge bad">banned</span>' : '') +
          (muted(p) ? '<span class="badge bad" title="until ' + esc(when(p.mutedUntil)) + '">muted</span>' : '') + (p.balanced ? '' : '<span class="badge bad">ledger</span>');
        var d = ' data-id="' + p.id + '" data-name="' + esc(p.name) + '"';
        return '<tr><td class="n">' + p.id + '</td><td>' + esc(p.name) + '</td><td class="n">' + num(p.credits) + '</td><td class="n">' + num(p.ships) + '</td><td title="' + esc(when(p.lastSeen)) + '">' + esc(ago(p.lastSeen)) + '</td><td>' + badges + '</td><td class="actions">' +
          (muted(p) ? '<button class="small" data-act="unmute"' + d + '>Unmute</button>' : '<button class="small danger" data-act="mute"' + d + '>Mute</button>') +
          (p.banned ? '<button class="small" data-act="unban"' + d + '>Unban</button>' : '<button class="small danger" data-act="ban"' + d + '>Ban</button>') +
          '<button class="small" data-act="grant"' + d + '>Grant</button></td></tr>';
      }).join('');
      return html + '</tbody></table></div></section>';
    });
  };

  views.chat = function () {
    var path = '/admin/chat?channel=' + encodeURIComponent(S.channel || 'shelf');
    return Promise.all([api('GET', path), api('GET', '/admin/alliances').catch(function () { return []; }), S.players.length ? null : loadPlayers().catch(function () { return null; })]).then(function (r) {
      var rows = (r[0] || []).slice().reverse();
      S.alliances = r[1] || [];
      var a = S.author.trim().toLowerCase();
      if (a) rows = rows.filter(function (m) { return m.name.toLowerCase().indexOf(a) >= 0; });
      var html = '<section class="panel"><div class="bar">' +
        '<label>Channel<input id="channel" list="channels" value="' + esc(S.channel) + '" autocomplete="off"></label>' +
        '<datalist id="channels"><option value="shelf">Shelf (public)</option>' + S.alliances.map(function (x) {
          return '<option value="alliance:' + x.id + '">' + esc('[' + x.tag + '] ' + x.name) + '</option>';
        }).join('') + '</datalist>' +
        '<button id="load-chat" type="button">Show channel</button>' +
        '<label class="grow">Filter by author<input id="author" type="search" value="' + esc(S.author) + '" autocomplete="off"></label>' +
        '<span class="muted">Newest first. Direct messages are dm:&lt;low id&gt;:&lt;high id&gt;.</span></div>';
      if (!rows.length) return html + '<p class="empty">No messages on ' + esc(S.channel) + (a ? ' from that author' : '') + '.</p></section>';
      html += rows.map(function (m) {
        var d = ' data-id="' + m.accountId + '" data-name="' + esc(m.name) + '"';
        var p = S.byId[m.accountId];
        var badges = p ? (p.banned ? '<span class="badge bad">banned</span>' : '') + (muted(p) ? '<span class="badge bad">muted</span>' : '') : '';
        return '<div class="msg"><div class="body"><div><span class="who">' + esc(m.name) + '</span> <span class="muted">#' + m.accountId + '</span> ' + badges + ' <span class="when">' + esc(when(m.at)) + '</span></div><div class="text">' + esc(m.text) + '</div></div>' +
          (m.accountId > 0 ? '<div><button class="small danger" data-act="mute"' + d + '>Mute author</button> <button class="small danger" data-act="ban"' + d + '>Ban author</button></div>' : '<span class="badge">staff</span>') + '</div>';
      }).join('');
      return html + '</section>';
    });
  };

  views.reports = function () {
    return api('GET', '/admin/reports').then(function (list) {
      list = list || [];
      var open = list.filter(function (r) { return !r.resolved; });
      var shown = S.ropen ? open : list;
      var html = '<section class="panel"><div class="bar"><label>Show<select id="ropen"><option value="1"' + (S.ropen ? ' selected' : '') + '>Open reports</option><option value="0"' + (S.ropen ? '' : ' selected') + '>All reports</option></select></label>' +
        '<span class="muted grow">' + open.length + ' open, ' + (list.length - open.length) + ' resolved (from the last 500 audit rows).</span></div>';
      if (!shown.length) return html + '<p class="empty">' + (S.ropen ? 'No open reports. Nothing needs you here.' : 'No reports yet.') + '</p></section>';
      html += shown.map(function (r) {
        var d = ' data-id="' + r.targetId + '" data-name="' + esc(r.target) + '" data-by="' + r.byId + '" data-at="' + r.at + '"';
        var ctx = (r.context || []).length ? r.context.map(function (c) {
          return '<div class="quote"><span class="muted">' + esc(c.channel) + ', ' + esc(when(c.at)) + '</span><br>' + esc(c.text) + '</div>';
        }).join('') : '<p class="muted">No recent messages from ' + esc(r.target) + ' on Shelf, their alliance channel or direct messages with the reporter.</p>';
        return '<div class="report' + (r.resolved ? ' done' : '') + '"><div class="head"><b>' + esc(r.target) + '</b><span class="muted">#' + r.targetId + '</span><span>reported by ' + esc(r.by) + '</span><span class="muted">' + esc(when(r.at)) + '</span>' +
          (r.resolved ? '<span class="badge good">' + esc(r.resolved) + ' ' + esc(ago(r.resolvedAt)) + '</span>' : '<span class="badge bad">open</span>') + '</div>' +
          '<div>Reason: <b>' + esc(r.reason || '(none given)') + '</b></div><h3 style="margin-top:8px">Their last messages before the report</h3>' + ctx +
          (r.resolved ? '' : '<div class="acts"><button class="danger" data-act="r-mute"' + d + '>Mute ' + esc(r.target) + '</button><button class="danger" data-act="r-ban"' + d + '>Ban ' + esc(r.target) + '</button><button data-act="r-dismiss"' + d + '>Dismiss report</button></div>') + '</div>';
      }).join('');
      return html + '</section>';
    });
  };

  views.alliances = function () {
    return api('GET', '/admin/alliances').then(function (list) {
      list = list || [];
      if (!list.length) return '<section class="panel"><p class="empty">No alliances founded yet.</p></section>';
      return '<section class="panel"><div class="scroll"><table><thead><tr><th class="n">Id</th><th>Tag</th><th>Name</th><th>Founder</th><th class="n">Members</th><th class="n">Treasury</th><th>Founded</th><th></th></tr></thead><tbody>' +
        list.map(function (a) {
          return '<tr><td class="n">' + a.id + '</td><td>[' + esc(a.tag) + ']</td><td>' + esc(a.name) + '</td><td>' + esc(a.founderName) + ' <span class="muted">#' + a.founder + '</span></td><td class="n">' + num(a.members) + '</td><td class="n">' + num(a.treasury) + '</td><td>' + esc(when(a.createdAt)) + '</td>' +
            '<td class="actions"><button class="small" data-act="see-channel" data-channel="alliance:' + a.id + '">Read channel</button></td></tr>';
        }).join('') + '</tbody></table></div></section>';
    });
  };

  views.payments = function () {
    return Promise.all([api('GET', '/admin/payments?limit=200'), api('GET', '/admin/stats'), S.players.length ? null : loadPlayers().catch(function () { return null; })]).then(function (r) {
      var list = r[0] || [];
      var html = '<section class="panel"><p>' + (r[1].payments ? '<span class="badge good">Connected</span> Stripe checkout is live.' : '<span class="badge">Off</span> Payments are not connected; only staff grants appear here.') + '</p>';
      if (!list.length) return html + '<p class="empty">No payments or grants yet.</p></section>';
      return html + '<div class="scroll"><table><thead><tr><th>When</th><th>Player</th><th>Product</th><th>Status</th><th>Reference</th></tr></thead><tbody>' +
        list.map(function (p) {
          return '<tr><td>' + esc(when(p.at)) + '</td><td>' + esc(who(p.accountId)) + '</td><td>' + esc(p.product) + '</td><td>' + (p.status === 'paid' ? '<span class="badge good">paid</span>' : '<span class="badge bad">' + esc(p.status) + '</span>') + '</td><td class="mono">' + esc(p.ref) + (p.intent ? '<br>' + esc(p.intent) : '') + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';
    });
  };

  views.audit = function () {
    return Promise.all([api('GET', '/admin/audit?limit=' + S.alimit), S.players.length ? null : loadPlayers().catch(function () { return null; })]).then(function (r) {
      var list = (r[0] || []).slice().sort(function (a, b) { return b.at - a.at; });
      var t = S.atype.trim().toLowerCase();
      if (t) list = list.filter(function (x) { return x.type.toLowerCase().indexOf(t) >= 0 || x.detail.toLowerCase().indexOf(t) >= 0; });
      var html = '<section class="panel"><div class="bar"><label>Rows<select id="alimit">' + [100, 300, 500].map(function (n) {
        return '<option' + (S.alimit === n ? ' selected' : '') + '>' + n + '</option>';
      }).join('') + '</select></label><label class="grow">Filter type or detail<input id="atype" type="search" value="' + esc(S.atype) + '" autocomplete="off"></label></div>';
      if (!list.length) return html + '<p class="empty">No audit rows match.</p></section>';
      return html + '<div class="scroll"><table><thead><tr><th>When</th><th>Account</th><th>Type</th><th>Accepted</th><th>Detail</th></tr></thead><tbody>' +
        list.map(function (x) {
          return '<tr><td>' + esc(when(x.at)) + '</td><td>' + esc(who(x.accountId)) + '</td><td>' + esc(x.type) + '</td><td>' + (x.accepted ? 'yes' : '<span class="badge bad">no</span>') + '</td><td class="mono">' + esc(x.detail) + '</td></tr>';
        }).join('') + '</tbody></table></div></section>';
    });
  };

  views.announce = function () {
    return Promise.resolve('<section class="panel"><h2>Announce on Shelf</h2><p class="muted">Posts to the public Shelf channel as <b>tallow control</b>. Every player sees it. Up to 240 characters.</p>' +
      '<label style="display:flex">Announcement<textarea id="ann" rows="4" maxlength="240"></textarea></label><div class="counter" id="ann-count">0 / 240</div>' +
      '<div class="bar"><span class="grow"></span><button class="primary" id="ann-go" type="button">Post announcement</button></div></section>');
  };

  /* -------------------------------------------------------------- render */

  var seq = 0;
  function render() {
    var tab = S.tab;
    var mine = ++seq;
    Array.prototype.forEach.call(document.querySelectorAll('nav.tabs button'), function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
    var view = $('#view');
    if (!view.innerHTML) view.innerHTML = '<p class="empty">Loading.</p>';
    $('#stamp').textContent = 'Loading';
    return views[tab]().then(function (html) {
      if (mine !== seq) return;
      var focus = document.activeElement && document.activeElement.id;
      var caret = focus && document.activeElement.selectionStart;
      view.innerHTML = html;
      if (focus && $('#' + focus)) {
        var el = $('#' + focus);
        el.focus();
        if (typeof caret === 'number' && el.setSelectionRange) try { el.setSelectionRange(caret, caret); } catch (e) { /* not a text input */ }
      }
      $('#stamp').textContent = 'Updated ' + new Date().toLocaleTimeString();
    }, function (e) {
      if (mine !== seq) return;
      $('#stamp').textContent = '';
      if (e.status === 404 || e.status === 401) {
        return api('GET', '/admin/stats').then(function () { show(e); }, function () { gate(token() ? 'The server refused that token.' : ''); });
      }
      show(e);
    });
    function show(e) {
      view.innerHTML = '<section class="panel"><p class="flash err"></p><button type="button" data-act="retry">Try again</button></section>';
      view.querySelector('.flash').textContent = 'Could not load this tab. ' + e.message;
    }
  }

  function go(tab) {
    if (TABS.indexOf(tab) < 0) tab = 'overview';
    S.tab = tab;
    try { history.replaceState(null, '', '#' + tab); } catch (e) { /* ignore */ }
    $('#view').innerHTML = '';
    render();
  }

  /* -------------------------------------------------------------- gate */

  function gate(message) {
    setToken('');
    $('#app').hidden = true;
    var g = $('#gate');
    g.hidden = false;
    $('#gate-msg').textContent = message || '';
    $('#gate-token').value = '';
    $('#gate-token').focus();
  }
  function ungate() {
    $('#gate').hidden = true;
    $('#app').hidden = false;
  }

  /* ------------------------------------------------------------- events */

  var typing = 0;
  function later(fn) { clearTimeout(typing); typing = setTimeout(fn, 250); }

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.id === 'pq') { S.pq = t.value; later(render); }
    else if (t.id === 'author') { S.author = t.value; later(render); }
    else if (t.id === 'atype') { S.atype = t.value; later(render); }
    else if (t.id === 'ann') { $('#ann-count').textContent = t.value.length + ' / 240'; }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.id === 'pfilter') { S.pfilter = t.value; render(); }
    else if (t.id === 'ropen') { S.ropen = t.value === '1'; render(); }
    else if (t.id === 'alimit') { S.alimit = Number(t.value); render(); }
    else if (t.id === 'auto') { setAuto(t.checked); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'channel') { S.channel = e.target.value.trim() || 'shelf'; render(); }
  });

  function after(p, button) {
    if (button) button.disabled = true;
    return Promise.resolve(p).then(function (changed) {
      if (button) button.disabled = false;
      if (changed) render();
      return changed;
    }, function (e) {
      if (button) button.disabled = false;
      throw e;
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    if (b.dataset.tab) return go(b.dataset.tab);
    var act = b.dataset.act;
    var id = Number(b.dataset.id);
    var name = b.dataset.name;
    if (b.id === 'refresh' || act === 'retry') return render();
    if (b.id === 'load-chat') { S.channel = $('#channel').value.trim() || 'shelf'; return render(); }
    if (b.id === 'signout') { setToken(''); return location.reload(); }
    if (b.id === 'ann-go') return announce(b);
    if (act === 'see-channel') { S.channel = b.dataset.channel; S.author = ''; return go('chat'); }
    if (act === 'ban') return after(doBan(id, name), b).catch(fail('Ban ' + name));
    if (act === 'unban') return after(doUnban(id, name), b).catch(fail('Unban ' + name));
    if (act === 'mute') return after(doMute(id, name), b).catch(fail('Mute ' + name));
    if (act === 'unmute') return after(doUnmute(id, name), b).catch(fail('Unmute ' + name));
    if (act === 'grant') return after(doGrant(id, name), b).catch(fail('Grant to ' + name));
    if (act === 'r-mute' || act === 'r-ban' || act === 'r-dismiss') return resolveReport(act, b, id, name);
  });

  function resolveReport(act, b, id, name) {
    var key = { reporterId: Number(b.dataset.by), at: Number(b.dataset.at) };
    var step = act === 'r-dismiss' ? Promise.resolve(true) : (act === 'r-mute' ? doMute(id, name) : doBan(id, name));
    var verb = act === 'r-dismiss' ? 'dismissed' : (act === 'r-mute' ? 'muted' : 'banned');
    b.disabled = true;
    step.then(function (ok) {
      if (!ok) return false;
      return api('POST', '/admin/reports/resolve', { reporterId: key.reporterId, at: key.at, action: verb }).then(function () {
        if (verb === 'dismissed') flash('ok', 'Dismissed the report on ' + name + '.');
        return true;
      }).catch(function (e) { fail('Marking the report ' + verb)(e); return true; });
    }).then(function (changed) { b.disabled = false; if (changed) render(); }, function (e) { b.disabled = false; fail((verb === 'muted' ? 'Mute ' : 'Ban ') + name)(e); });
  }

  function announce(b) {
    var text = $('#ann').value.trim();
    if (!text) return flash('err', 'Write the announcement first.');
    ask({ title: 'Post this announcement to every player?', body: text, verb: 'Post announcement' }).then(function (v) {
      if (!v) return;
      b.disabled = true;
      return api('POST', '/admin/announce', { text: text }).then(function (r) {
        b.disabled = false;
        $('#ann').value = '';
        $('#ann-count').textContent = '0 / 240';
        flash('ok', 'Posted to Shelf (message ' + (r && r.id) + ').');
      }, function (e) { b.disabled = false; throw e; });
    }).catch(fail('Announcement'));
  }

  function setAuto(on) {
    clearInterval(S.timer);
    S.timer = 0;
    if (on) S.timer = setInterval(function () {
      if (document.hidden || $('#ask').open) return;
      if (S.tab === 'announce') return;
      var a = document.activeElement;
      if (a && (a.tagName === 'SELECT')) return;
      render();
    }, 15000);
  }

  $('#gate-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('#gate-token').value.trim();
    if (!t) return;
    setToken(t);
    api('GET', '/admin/stats').then(function () { ungate(); go(S.tab); }, function (err) {
      gate(err.status === 404 || err.status === 401 ? 'The server refused that token.' : err.message);
    });
  });

  /* --------------------------------------------------------------- boot */

  S.tab = TABS.indexOf(location.hash.slice(1)) >= 0 ? location.hash.slice(1) : 'overview';
  api('GET', '/admin/stats').then(function () {
    ungate();
    $('#mode').textContent = token() ? 'Signed in with the admin token' : 'Trusted control port';
    $('#signout').hidden = !token();
    go(S.tab);
  }, function (e) {
    if (e.status === 404 || e.status === 401) gate('');
    else { ungate(); flash('err', e.message); go(S.tab); }
  });
})();
`;

const BODY = String.raw`
<div id="gate" class="gate panel" hidden>
  <h1>Starfall staff</h1>
  <p>This page needs the admin token. It is kept for this tab only (sessionStorage) and sent as a bearer header, never in the address.</p>
  <form id="gate-form" autocomplete="off">
    <label style="display:flex">Admin token<input id="gate-token" type="password" autocomplete="off" spellcheck="false"></label>
    <p id="gate-msg" class="muted" role="alert"></p>
    <button class="primary" type="submit">Sign in</button>
  </form>
  <p class="muted">On the server PC, open the trusted control port instead: http://127.0.0.1:8788/admin/ needs no token.</p>
</div>
<div id="app" hidden>
  <header class="top">
    <h1>Starfall Dominion &middot; Staff</h1>
    <span class="sub" id="mode"></span>
    <span class="grow"></span>
    <span class="sub" id="stamp" aria-live="polite"></span>
    <label style="flex-direction:row;align-items:center;gap:6px"><input type="checkbox" id="auto" style="min-height:0"> Refresh every 15 s</label>
    <button id="refresh" type="button">Refresh</button>
    <button id="signout" type="button" hidden>Forget token</button>
  </header>
  <nav class="tabs" role="tablist" aria-label="Sections">
    <button type="button" role="tab" data-tab="overview">Overview</button>
    <button type="button" role="tab" data-tab="players">Players</button>
    <button type="button" role="tab" data-tab="chat">Chat</button>
    <button type="button" role="tab" data-tab="reports">Reports</button>
    <button type="button" role="tab" data-tab="alliances">Alliances</button>
    <button type="button" role="tab" data-tab="payments">Payments</button>
    <button type="button" role="tab" data-tab="audit">Audit log</button>
    <button type="button" role="tab" data-tab="announce">Announce</button>
  </nav>
  <div id="flash" aria-live="assertive"></div>
  <main id="view" role="tabpanel"></main>
</div>
<dialog id="ask" aria-labelledby="ask-title">
  <h2 id="ask-title"></h2>
  <p id="ask-body" style="white-space:pre-wrap"></p>
  <div id="ask-fields" class="fields"></div>
  <div class="row"><button type="button" id="ask-cancel">Cancel</button><button type="button" id="ask-go"></button></div>
</dialog>
`;

const hash = (text: string): string => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

/** The whole page. */
export const ADMIN_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer"><title>Starfall Staff</title>' +
  `<style>${STYLE}</style></head><body>${BODY}<script>${SCRIPT}</script></body></html>`;

/**
 * Headers for the page. The script is allowed by hash, so nothing
 * injected into the page (a player name, a chat line) could run even if the
 * escaping missed it; the page can only talk to its own origin.
 */
export const ADMIN_PAGE_HEADERS: Record<string, string> = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'content-security-policy':
    `default-src 'none'; script-src ${hash(SCRIPT)}; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; ` +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
