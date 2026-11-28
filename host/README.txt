Hosting Starfall: Dominion on this PC
=====================================

Needs: Node.js 22.5 or newer (https://nodejs.org). Nothing else to install;
the game page and the server are already built in this folder.

Start
  Double-click host\start-alpha.bat   -> http://localhost:8787
  Double-click host\start-beta.bat    -> http://localhost:8788
  Each keeps its own players in data\alpha.db and data\beta.db.
  Close the window to stop a server. Player data stays in the data folder.

Admin pages (optional)
  Put a long random secret on one line in data\admin-token.txt, restart, then
  request /admin/players, /admin/economy or /admin/audit with the header
    Authorization: Bearer <your secret>
  Without that file the admin pages are switched off.

Other people reaching it
  Same network: they open http://<this PC's address>:8787. Windows will ask once
  whether to allow Node.js through the firewall.
  Internet: put it behind a tunnel or reverse proxy that adds HTTPS. Do not
  forward the port directly: the server speaks plain HTTP, so passwords would
  travel unencrypted.

Capping the alpha
  Set MAX_ACCOUNTS in the start script (for example  set MAX_ACCOUNTS=100).
  Once that many accounts exist, new sign-ups are refused and existing players
  carry on. 0 means no cap.

HTTPS without a proxy
  Set TLS_CERT and TLS_KEY to the paths of a certificate and its key and the
  server speaks HTTPS itself. A tunnel or reverse proxy still works as before.

Updating to a new build
  Stop the servers, replace everything except the data folder, start again.
  Campaigns saved by 0.8 or 0.9 are carried forward when a player next signs in.

Back up
  Copy the data folder while the servers are stopped.
