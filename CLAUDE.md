# Starfall: Dominion

Free-to-play space fleet strategy game for browser, PC and Android. Design target: Infinite Lagrange's base-and-fleet structure with EVE Online's player-run economy. Owner: Lucid (Badger Studios).

This file is the handoff between sessions. Versions 0.1 to 0.9 were built in chat; 0.10 was built in a Linux cloud session. Read it before changing anything.

## Where things stand (version 0.10)

- Offline game: complete and playable. 14-contract campaign, 500 side activities, 9 hulls in 6 rarities, wrecks, blueprint research, gathering drones, repair dock.
- Crafting chain (new in 0.10): gather raw stock, refine it at the Refinery (timed runs, one line per level), fabricate hull components at the Fabricator (timed runs, one line per level), assemble at the Shipyard. Every buildable hull needs components (Tern 1 up to Asphodel 60), new or restored. Refined materials and components are on the ledger.
- Combat (new in 0.10): three damage types, three range bands, four formations, and a doctrine for every hostile force. The player picks a formation when committing; the forecast is shown per formation.
- Server: accounts, server-run rules, SQLite storage, audit log, rate limits, admin routes. New in 0.10: `MAX_ACCOUNTS` cap for a closed alpha, optional HTTPS (`TLS_CERT`, `TLS_KEY`), and campaigns saved under 0.9 are migrated on load.
- Online play: the client signs in, sends orders, and adopts the server's state. Each player has a solo campaign on the server. No shared world yet.
- 80 tests passed at 0.10, including the Phase 1 exit test (`tests/twentyhour.test.ts`); 120 at 0.11 on Windows. **Nothing has been built or run on Android yet.**

## Version 0.11 (28 November 2026, Windows session on Main-PC): live

Everything below is merged on `main`, built, and running on the public alpha at https://starfall.badgerstudios.net. 120 tests pass on Windows (`npm test`, ~40 s).

- **Hosting.** `host\start-public-alpha.bat` runs the alpha from `%USERPROFILE%\starfall\starfall-dominion-main` (a copy; the git working copy is `%USERPROFILE%\starfall-dominion`). The Cloudflare tunnel's public hostname must be **HTTP** `localhost:8787` (HTTPS gave 502). The server does not start itself after a reboot until the logon task below exists. **Deploy procedure:** build in the working copy (`npm run build && npm run server:build`), stop the node process on 8787, copy `data\alpha.db*`, `dist\index.html` and `server\dist\server.mjs` to `backups\<timestamp>\`, robocopy `dist\` over, copy `server.mjs`, start the bat again, check `/health` locally and publicly. The server reads `dist/` from disk per request (ETag, Brotli), so art and models need no restart; code does.
- **Free flight and controls** (schema 8): `order_move` to any point inside `SPACE_RADIUS`; ships under way can be redirected or stopped (`shipPoint`). One gesture model (`SystemView.bindPointer`): tap selects or sends, hold / right-click opens the hold menu (`src/ui/context.ts`), S is all stop, screen-space picking.
- **Interface.** The six drawers are full screens (`src/ui/drawers.ts`: `SCREENS`, `TABS`, header stats, master/detail, art cards) with shortcuts C A T Y R L. Cinematic title and dialogue with painted portraits. **Scale** (`src/ui/scale.ts`): panels are laid out for 1920x1080 and zoomed as a whole with `--ui-zoom` (2x at 4K/100%, 1.33x at 1440p, ~0.9x on small laptops; Settings offers Smaller/Auto/Larger); the 3D view is never zoomed; map labels, hold ring and hold menu follow the factor in map space. Landscape phones get a thin bar and the rail on the left.
- **Art.** `art/ART-BIBLE.md` is the style guide. 38 pictures (title, 7 portraits, 12 locations, 9 facilities, 3 hostiles, 2 backdrops, 3 endings) made with the local image studio (FLUX.2 Klein) plus 10 Blender renders live in `public/art/<group>/<id>.webp` (4K) and `<id>-1080.webp`; `art/manifest.json` holds every prompt and seed. Masters (PNG) are outside git at `%USERPROFILE%\starfall-art\masters`. `scripts/art-index.mjs` (run by `npm run build`) writes `public/art/index.json` and `public/models/index.json`; the client only asks for what is listed (`src/ui/art.ts`, `src/render/models.ts`) and falls back to procedural art otherwise. Large files go through Git LFS.
- **Models.** 22 glTF files from `art/blender/*.py` (README there has axes, scale and node names): 9 hulls, 3 hostile craft, station core and one piece per module. `SystemView` swaps each in when loaded; `rigHull` attaches the throttle plumes. The two new doctrines (wreckers, minelayers) have no model or picture yet.
- **Server.** `POST /api/commands` takes up to eight orders per round trip (client batches its queue). `public/` is served with path checks, ETags and Brotli. Service worker 0.11 never caches `/api`.
- **Late game** (schema 9, see the section below): `buy`, `reclaim`, incursions, two new doctrines, level 5 for Command Core and Fusion Plant.
- **Shared world, server side only** (`server/social.ts`, design in `docs/shared-world.md`): `transfer_in/out` through a `transfer` contra account that clients can never send; chat (`shelf`, `alliance:<id>`), player directory, alliances with roles, invites and a treasury, market with escrow, partial buys, 5% fee sink and 72 h expiry; `/admin/conservation` proves credits and goods are conserved across all campaigns. **Client:** the Shelf screen (rail, shortcut H; `src/ui/shelf.ts`, `src/ui/social.ts`) with Chat, Players, Alliance and Market tabs; the social client polls chat every 5 s while open (30 s closed, for the unread badge), the other tabs every 15 s, and re-reads after each action. Known rough edges: `/api/social` answers 403 for muted, not-an-officer and suspended alike (client signs out only on 401 or a 403 mentioning "suspended"); names are stored lowercase; the market list caps at 200 listings and the client filters by kind locally.
- **Profiles, friends, presence** (`server/profiles.ts`, content `src/content/profiles.ts`): `/api/social/profile[/:name]` (bio, 12 emblems, earned titles, public stats, friend state), `/api/social/friends` with request/accept/decline/cancel/remove/block/unblock and limits, `/api/social/presence` (every player seen in the last 3 min, fleets by node or 4-unit-snapped point, cached 10 s) so other players' fleets can be drawn with `name [tag]`. Chat reads return `{messages, next}`; use `next` as the cursor. 127 tests. No client UI yet.
- **World scale** (`src/render/systemView.ts`): the picture multiplies every sim position by `WORLD = 60` (through `toVec`/`nodeVec` only; `resolve()` divides back) and draws stations and site scenery at `SITE_SCALE = 10`; hulls keep their size. Camera 60 to 45,600 units, closer start on the home cluster, `focusOn` / `focusShip` set a focus-aware closest zoom (160 for a site, 18 for a hull), hull meshes hide beyond `MODEL_LOD`. `window.starfall.view()` dumps camera, target, station and labels for debugging. Rules untouched.
- **Android** (first build 29 November): `android/local.properties` holds `sdk.dir` (ignored by git; SDK at `%LOCALAPPDATA%\Android\Sdk`, platform 36, build-tools 36.0.0, JDK 21 at `C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot`). Steps: `npm run build`, `npx cap sync android`, delete the 4K copies from `android/app/src/main/assets/public/art` (`find ... -name '*.webp' ! -name '*-1080.webp' -delete`; the shell forces the 1080 copies anyway), then in `android/`: `gradlew.bat assembleDebug --no-daemon` with `JAVA_HOME` and `ANDROID_HOME` set (~2 min, one gradle at a time). Output `android/app/build/outputs/apk/debug/app-debug.apk` (20 MB), copy kept in `release/`. In the shell the client calls `https://starfall.badgerstudios.net/` for the API (`API_BASE` in `src/main.ts`). Not yet run on a device or emulator; no release signing yet.
- **Fleets** (schema 10, content `0.12.1-fleets`): `state.fleets[id] = { name, flagship, ships, formation }`, commands `fleet_create/rename/assign/remove/flagship/formation/disband` and fleet orders `fleet_move/move_point/stop/engage/recall` that fan out per member in id order (group spread lives in the rules as `spreadPoint`, shared with the client); `pruneFleets` after every dispatch. `fleet_engage` commits one lead per site with the rest as its screen. UI: the left panel is the Fleet panel (`src/ui/fleets.ts`), Fleet screen on the rail (F) with strength per formation and composition, hold-menu "Add to fleet…"/"Move <fleet> here", fleet name shown once per cluster beyond `FLEET_LABEL_LOD`. Fleet names need not be unique. 143 tests.
- **Chrome** (29 November): account chip and dropdown at the top right (`renderAccount` in panels.ts: profile, friends, chat, settings, help, save, about, title, sign in/out); chat panel docked bottom-left over the feed (`/` opens it); every screen and dialog has minimise (parks as a chip in `#dock`, state kept) and close, the hold menu has a close, both side panels fold to a chip; Esc closes in a fixed order (hold menu, account menu, dialog, chat, screen, selection, then pause); Help page on `?` (`openHelp`). Friends/profile/presence client merged: Friends tab, profile cards and editor (`src/ui/emblems.ts`), own `[TAG]` on labels, ghost fleets from the presence feed (`setPresence` in systemView.ts).
- **Interface study** (`docs/ui-study.md`, 29 November): about 40 games studied, 12 shared habits, 18 ranked gaps in three waves. Built so far:
  - Wave 1 (`src/ui/overview.ts`): needs-you pills (`#needs`, `needs()`), Overview screen O (Now / Statistics from the ledger / searchable Codex), while-you-were-away dialog (`starfall.seen.*` in localStorage), objective tracker (`#tracker`, list button on the hint bar), rising gains off the top bar, `.` next idle ship, Ctrl+1–9 / 1–9 control groups, speed on + and −, first-visit tips (`starfall.tips`).
  - Chat: direct messages on `dm:<lowId>:<highId>` channels (blocks both ways), `GET /api/social/dms`, `GET /api/social/dm/<name>`, `POST /api/social/report` (audit type `report`); client unread per channel, @mentions, New divider (`starfall.chatread`), online dots, Message/Report on profile cards, Link in chat (`[[nodeId]]`) on a place's hold menu.
  - Map overlays: Yields, Danger, Routes, Players (`Lenses` in systemView.ts, `starfall.lenses`), bar in `#dock`.
  - Standing orders: mining runs (`set_run` / `clear_run`, `ShipInstance.run`, schema 11, content 0.13.0-runs, `tests/runs.test.ts`).
  - Queued courses: Shift-tap a place or point (or Add to course) appends a waypoint (`queue_travel`, `queue_move`, `clear_queue`, `ShipInstance.queue`, max 8, schema 12, `tests/queue.test.ts`); the map draws the whole course.
  - Market buy orders and price history: `orders` and `trades` tables, routes `market/orders|prices|order|fill|order-cancel`, credits escrowed, 5% fee on fills, sweep refunds, conservation covers order escrow; client price strip (best ask, best bid, last, 14-day sparkline), Sell now to a buy order, Mine lists both.
  - Battle reports: `GameState.reports` (last 40, schema 13), Overview → Reports, unread pill per campaign (`<seenKey>.reports`), battles in the away summary; first lost engagement is mended free once (`first_loss_mended` flag).
  - Handbook: `src/ui/goals.ts`, 13 goals with Go, Overview → Goals, next goal on the hint bar when no contract step waits, `starfall.goals`.
  - Alliances: `Join an alliance` pill for online players outside one; weekly shared goal (fixed Bronze 5k / Silver 20k / Gold 60k units delivered, baselines in `alliance_week`, resets Monday 00:00 UTC, no rewards minted).
  - Not built yet: movable HUD panels, one-tap alliance help, map search and bookmarks, compare-with-current in shipyard/refit.
- **Server control panel** (29 November): the live server now runs under `tools/control` (Electron; desktop shortcut "Starfall Server Control", or `npm run control`). It starts the server detached with `ADMIN_PORT=8788` (loopback-only admin, no token), logs to `<live>\logs\server-<date>.log`, keeps `data\server.pid`, has a watchdog and auto-start, and Deploy (backup, copy working-copy build, restart). Never stop a process the panel did not start; port 8790 on this PC belongs to `C:\deckplate\Tools\opsccounts_server.py`. The old `host\start-public-alpha.bat` still works but its window must stay open.
- **Store** (29 November): rules and server done (`src/content/store.ts`, `server/store.ts`, schema 14); prices set by Claude at the owner's request (packs $0.99 to $49.99 at 100 scrip a dollar plus up to 30%, offers $4.99 and $9.99, token 120 scrip, labels 150, frames 200, 28-day calendar). Payments are off until `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (a Starfall endpoint in the Stripe account) and `PUBLIC_URL` are in the server's environment; never write them to a file. The client store screen is built (see Store screen below).
- **Store design**: `docs/store.md` (scrip ledger account, catalogue, Stripe checkout and webhook, Play Billing on Android, age gate for crates, login rewards, events).
- **Sovereign interface** (29 November, Build 0.14): the brass-and-glass theme lives in `src/ui/sovereign.css`, loaded after `screens.css` and overriding it (later rules win, so append rather than edit old ones). Command arc at the bottom (`src/ui/command.ts`), radar top right with map tools beside it (`radar.ts`), rail on the left with a Chat button, chat panel mid-left. Every panel and menu has a brass close (`closeButton` in `icons.ts`) and Esc. `tests/ui-acts.test.ts` fails if a `data-act` has no handler or one name is handled twice (wreck Restore was dead for that reason).
- **No dead ends**: contract steps get a one-tap order from `objectivePlan` (`src/ui/objective.ts`, plaque and contract screen; `tests/objective-plan.test.ts` checks every step of a full bot campaign is accepted by the rules). Greyed buttons say what is short and link to the fix (`shortLine` in `format.ts`, `data-act="goto" data-v="screen:tab"`); wrecks offer Tow / Send ship (towing heads home), remote activities offer Send <ship>, Refit offers Fabricate a module and Return to Tallow, Drones links to Facilities.
- **Store screen** (`src/ui/store.ts`, key K, Menu and account menu): packs and offers through `/api/store/checkout` (buttons off with a note while payments are off; blocked inside the Android shell until Play Billing), tokens and cosmetics (Buy / Wear / Take off), calendar. Finish now (token) beside facility, production and shipyard timers. Worn label colours own ship names (`--own-label`), worn frame colours the emblem rim (`--own-frame`).
- **Staff page**: `server/admin.ts`, served at `/admin/` on the admin port (`http://127.0.0.1:8788/admin/` on the live box) or with the bearer token; overview, players (mute, ban, grant), chat, reports (resolve), alliances, payments, audit, announce. The admin port only trusts loopback Host with no cross-site Origin. Needs a server restart (panel Deploy) to go live.

### Rules for working on this PC (learned the hard way)

The PC crashed on 28 November under: the image engine (15 GB RAM when its text encoder spills from the 10 GB GPU), Blender on 8 threads, two helpers running `npm test`, and headless Chrome rasterising 4K screenshots in software, all at once.

- Never rasterise above 1440p in headless Chrome; emulate 4K layouts with `deviceScaleFactor: 0.5`. One browser at a time, and none while the image engine is generating.
- Image generation: one job at a time, Klein or Z-Image only (Chroma took free RAM to 0.27 GB), free the engine between jobs (`/api/engine?action=free` on the studio), require >= 8 GB free RAM before a submit.
- Blender: CPU only, `-t 6`, one process, check free RAM before every export or render.
- At most two helpers at once; one `npm test` at a time anywhere on the machine (the load test is CPU-heavy).
- Keep a guard running that acts, not just warns: under 2.5 GB free kill headless Chrome, under 1.5 GB free the engine, under 1 GB stop Blender.

### Still open

- Lucid runs these two (the session's permission checks refuse them): `git -C %USERPROFILE%\starfall-dominion push origin main`, and the logon task `schtasks /Create /TN "Starfall alpha server" /SC ONLOGON /RL LIMITED /F /TR "cmd.exe /c start \"Starfall alpha\" /D \"%USERPROFILE%\starfall\starfall-dominion-main\" \"%USERPROFILE%\starfall\starfall-dominion-main\host\start-public-alpha.bat\""`.
- Blender polish pass (Ember red, gunline detail, Glaive/Sable silhouettes) was running at the time of writing; redeploy `public/models` and `public/art/ships` when it lands.
- Fleet names can collide with a selected ship's label at the same spot when zoomed out; store slice 1 (`docs/store.md`); Android: install the debug APK on a phone and play through sign-in (never run on a device); release signing and Play Billing later; desktop (Electron not in package.json); art and models for wreckers and minelayers; the hold ring's fill animation has still not been seen on a real screen.
- Known: online, a predicted dice roll can differ from the server's until the next sync. Refined materials and components have no storage ceiling (design call).

Full plan with phases, decisions and research: https://claude.ai/artifact/MXjxQwVMfoFrRBMEVeCCng
Research report: `docs/Starfall success factors research.md`
Feature history: `README.md`

## First jobs on this PC

1. Done: `npm install`, `npm test` (120 pass) and `npm run build` on Windows.
2. Done: `host\start-public-alpha.bat` and `host\start-beta.bat` both run unchanged on Windows (`start-alpha.bat` is the same script on 8787 and cannot run beside the public one).
3. Done by the alpha's first player: Play online, create an account, send an order, reload.
4. Android: `npm run android:sync`, then build the APK in `android/`. Never built.
5. Desktop: `npm run desktop` (Electron wrapper in `desktop/main.cjs`). Never run; Electron is not in package.json yet.

## Commands

| Command | Does |
| --- | --- |
| `npm run dev` | Vite dev server for the client |
| `npm test` | Vitest, all suites (the 200-player load test takes about 10 s) |
| `npm run typecheck` | Strict TypeScript, no emit |
| `npm run build` | Typecheck, then single-file client at `dist/index.html` |
| `npm run server:build` | Bundles the server to `server/dist/server.mjs` |
| `npm run server` | Builds both and starts the server on port 8787 |
| `npm run loadtest -- --players 200 --seconds 120` | Starts the built server on a throwaway database and drives it over HTTP on the real clock |

Server environment: `PORT`, `DATA_FILE` (SQLite path), `ADMIN_TOKEN` (admin routes are off when unset), `CLIENT_DIR`, `MAX_ACCOUNTS` (total account cap, 0 for none), `SIGNUPS_PER_HOUR` (per address, default 5; raise only for load tests), `TLS_CERT` and `TLS_KEY` (file paths; with both set the server speaks HTTPS), `TRUST_PROXY=1` (read the visitor's address from proxy headers; only behind a tunnel or reverse proxy). Needs Node 22.5 or newer for `node:sqlite`.

## Layout

- `src/sim/` — the rules. Pure, deterministic, integer-only. `dispatch(state, cmd)` and `advance(state, toTime)` are the only ways state changes.
- `src/content/` — immutable definitions: hulls, modules, world, missions, story, activities, wrecks.
- `src/render/` — three.js scene, procedural ships and sky.
- `src/ui/` — HTML-string panels patched with `morph()`. Panels read state through `Host` and never mutate it.
- `src/main.ts` — boot, save/load, frame loop, online sync.
- `server/world.ts` — accounts, command whitelist, time, admin. No network or disk code; `Store` and `Clock` are injected.
- `server/main.ts` — HTTP and SQLite.
- `tests/` — conservation, campaign, expansion, autoplay bot, wrecks, phase1, combat, lategame (buy, reclamation, incursions, level 5, schema 9, whitelist), twentyhour, server. `tests/bot.ts` is the goal-driven bot the 20-hour test uses; it also buys stock when the chain is starved, answers incursions and reclaims sites once Tallow is built out.
- `scripts/loadtest.mjs` — real-clock HTTP load test.
- `host/` — Windows start scripts and hosting notes.

## Rules that must not be broken

- **Integers only** in canonical state. No floats, no wall clock, no `Math.random` inside `src/sim/`. Randomness comes from `rollInt`/`rollChance` with the state's seed and cursor.
- **Every credit and resource change goes through the ledger** (`post`, `spend`). The sum of ledger deltas must equal the balance. Tests enforce this.
- **The server never trusts the client.** New commands must be added to `sanitizeCommand` in `server/world.ts` field by field, or the server refuses them.
- **Changing `GameState` shape:** bump `SCHEMA` in `src/sim/engine.ts`, add a step to `migrate()` there (the client and the server both load through it, so old saves carry forward), bump `CONTENT_VERSION`, and add new fields to `src/sim/hash.ts`. A new ledger account also goes in `LEDGER_ACCOUNTS` in `src/sim/ledger.ts`.
- **The story must never dead-end.** `tests/autoplay.test.ts` plays the campaign from a fresh start; keep it passing.

## Owner decisions already made

- Ultra ships are store only, with a reddish rarity colour. Never buildable, never a wreck, never in a random draw, bound to the buyer's account.
- Paid currency is bound to the buyer. One tradable single-use service token bridges payers and free players.
- Blueprint research replaced the ship gacha. Skin gacha and grid crates stay, for verified adults, account-bound, with odds shown.
- Login rewards are cumulative. No streak resets.
- Phase order: browser alpha and server rebuild come before the full art pass.

Still open: whether an ultra is stronger than a legendary or a specialist (code currently makes it a specialist); solo campaign as offline mode or tutorial; first soft-launch markets; who makes the 3D ships; budget and team.

## What is not done

Phase 1: the code is finished and its bot exit test passes. What remains is putting the alpha on starfall.badgerstudios.net (Lucid has the domain; steps are in `host/DEPLOY.md`, not yet run) and the second half of the exit test: outside players finishing the first restore unaided.

Phase 2 gaps: art style frame; a long real-clock soak (`npm run loadtest` passed 200 players for 3 minutes on Linux; the 72-hour figure is still simulated time only).

Phases 3 to 8 are not started: art pass, shared world, alliances, chat, auction house, live operations, store, real money, adaptive AI, soft launch.

What the 20-hour bot found, after the late-game pass (seed 20261128; the earlier figures are in brackets):

- Finite goals now outlast the run. Story 5.2 h (6.7), every wreck restored 5.3 h (5.4), every facility maxed 11.3 h (8.9, now with the level 5 Command Core and Fusion Plant), first reclamation stage 12.3 h, and only 6 of the 12 reclamation stages are done at 20 h. At the bot's pace the Shelf is fully reclaimed somewhere past 30 hours.
- Credits have a late sink. The bot ended 20 hours with about 47 k credits (1.0 M), having put the rest into reclamation, level 5 facilities and 15 stock purchases.
- The chain is worked hard: 133 refinery runs and 21 fabricator runs in 20 hours (33 and 9). Reagent is the pinch: Vantor Low Orbit runs dry and the bot buys volatile to keep the fabricator fed. The story-only bot takes 4.7 hours.
- Fourteen engagements (3): the three story forces plus 11 incursions, every one broken, so all five doctrines and the formations get real use.
- Earlier finding, still fixed: a delivery contract could not be finished once every deposit was mined out; stock earned on side activities counts as delivered.
- Not measured yet: how a human (slower than the bot) experiences the reclamation bills, and whether incursion strength (40% of fleet strength) is right for a fleet without a Glaive.

Known rough edges: the ultra hull renders dark grey with red trim, not properly red; all art and audio is generated by code; online, a locally predicted result can differ from the server's by one dice roll until the next sync; refined materials and hull components have no storage ceiling; `host\start-alpha.bat` and `start-beta.bat` still have never been run; the Reclamation tab, Buy buttons, incursion hint and the two new hostile doctrines have not been seen in a browser (tests only) and the new doctrines have no `art/hostiles` pictures or models.

## How Lucid wants work done

- When a build fails, read the log for the actual cause and fix that before re-running. No blind retries.
- When running heavy jobs on this PC (builds, packaging), watch CPU and RAM.
- Be candid about what is and is not verified.
