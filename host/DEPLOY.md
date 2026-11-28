# Putting the alpha on starfall.badgerstudios.net

The alpha is one Node process. It serves the game page and the API on one port and keeps players in one SQLite file. It needs Node 22.5 or newer, a machine that stays on, and HTTPS in front of it.

Nothing in this file has been run against the real domain. The server settings it relies on (`MAX_ACCOUNTS`, `TRUST_PROXY`, `TLS_CERT`) were tested on Linux only.

## Route A: your PC and a Cloudflare Tunnel

Use this if badgerstudios.net's DNS is on Cloudflare. No port forwarding, no certificate to manage, no hosting bill. The alpha is up only while the PC and both windows are running.

Shortcut: get the project (`git clone https://github.com/BadgerStudios/starfall-dominion`, or unzip a release), right-click `host\setup-alpha.bat` and choose Run as administrator. It does steps 1 to 3 below except the dashboard hostname, asking for the tunnel token, then starts the server. It has never been run on Windows; the manual steps follow in case it fails.

1. Install Node.js 22.5 or newer and `cloudflared`.
2. Double-click `host\start-public-alpha.bat`. It listens on port 8787, caps the alpha at 100 accounts and reads visitor addresses from the tunnel's headers.
3. Lucid has created a tunnel in the Cloudflare dashboard (Zero Trust, Networks, Tunnels). Install its connector as a Windows service, once, from a terminal opened as Administrator. The token is on the tunnel's page in the dashboard; it is a secret, so it is not written in this repository:

```bash
cloudflared.exe service install <tunnel token>
```

   Then, on the same tunnel's page, add a public hostname: subdomain `starfall`, domain `badgerstudios.net`, service type HTTP, URL `localhost:8787`. The service starts with Windows, so only the game server window needs opening after a reboot.

4. Open https://starfall.badgerstudios.net, choose Play online, create an account, send an order, reload.

## Route B: a small Linux server

Use this if the site is on a VPS or you want the alpha up when the PC is off. Any 1 GB machine is enough: the load test ran 200 players at about 200 requests a second with a median reply of 2 ms.

1. Point an A record for `starfall` at the server.
2. Install Node 22.5 or newer and Caddy. Copy the project folder to `/opt/starfall` (it needs `dist/` and `server/dist/server.mjs`; no `npm install`).
3. `/etc/systemd/system/starfall.service`:

```ini
[Unit]
Description=Starfall Dominion alpha
After=network.target

[Service]
WorkingDirectory=/opt/starfall
Environment=PORT=8787 DATA_FILE=/var/lib/starfall/alpha.db CLIENT_DIR=dist MAX_ACCOUNTS=100 TRUST_PROXY=1
ExecStart=/usr/bin/node --no-warnings server/dist/server.mjs
Restart=on-failure
User=starfall
StateDirectory=starfall

[Install]
WantedBy=multi-user.target
```

4. `/etc/caddy/Caddyfile` (Caddy fetches and renews the certificate itself):

```
starfall.badgerstudios.net {
    reverse_proxy 127.0.0.1:8787
}
```

5. Start both:

```bash
sudo useradd --system starfall
```

```bash
sudo systemctl enable --now starfall caddy
```

## Either route

- `TRUST_PROXY=1` is only safe when every visitor comes through the tunnel or proxy. Keep port 8787 closed to the outside.
- Raise or lower the cap with `MAX_ACCOUNTS`. At the cap, new sign-ups are refused and existing players carry on.
- Admin pages: set `ADMIN_TOKEN` (Route A: one line in `data\admin-token.txt`). `/admin/players` shows every account and whether its ledger balances.
- Back up the SQLite file while the server is stopped.
- A static host on its own (file upload only, no Node) can serve `dist/index.html`, but that gives visitors the offline game with no accounts.
