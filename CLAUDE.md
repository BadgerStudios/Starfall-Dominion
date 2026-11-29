# Starfall: Dominion

Free-to-play space fleet strategy game for browser, PC and Android. Design target: Infinite Lagrange's base-and-fleet structure with EVE Online's player-run economy. Owner: Lucid (Badger Studios).

This file is the handoff between sessions. Versions 0.1 to 0.9 were built in chat; 0.10 was built in a Linux cloud session. Read it before changing anything.

## Where things stand (version 0.10)

- Offline game: complete and playable. 14-contract campaign, 500 side activities, 9 hulls in 6 rarities, wrecks, blueprint research, gathering drones, repair dock.
- Crafting chain (new in 0.10): gather raw stock, refine it at the Refinery (timed runs, one line per level), fabricate hull components at the Fabricator (timed runs, one line per level), assemble at the Shipyard. Every buildable hull needs components (Tern 1 up to Asphodel 60), new or restored. Refined materials and components are on the ledger.
- Combat (new in 0.10): three damage types, three range bands, four formations, and a doctrine for every hostile force. The player picks a formation when committing; the forecast is shown per formation.
- Server: accounts, server-run rules, SQLite storage, audit log, rate limits, admin routes. New in 0.10: `MAX_ACCOUNTS` cap for a closed alpha, optional HTTPS (`TLS_CERT`, `TLS_KEY`), and campaigns saved under 0.9 are migrated on load.
- Online play: the client signs in, sends orders, and adopts the server's state. Each player has a solo campaign on the server. No shared world yet.
- 80 tests passed at 0.10, including the Phase 1 exit test (`tests/twentyhour.test.ts`); 107 after the late-game pass below. Tested on Linux only at 0.10. **Nothing has been built or run on Android yet.**

## Version 0.11 in progress (Windows session, Main-PC)

Done and verified on Windows (88 tests pass; controls driven in headless Chrome):

- The public alpha runs on Main-PC: `host\start-public-alpha.bat` worked unchanged; the Cloudflare tunnel's public hostname must point at `http://localhost:8787` (it was set to HTTPS, which gave 502). Players' camera lag was Chrome running with hardware acceleration off, not the game.
- Free flight (schema 8): `order_move` sends a ship to any whole-unit point inside `SPACE_RADIUS`. A ship holding in open space has `node === SPACE` and `at` set, so every on-station rule refuses there without special cases. `order_travel` and `order_move` now redirect a ship under way from the point it has reached (`shipPoint`, linear and integer); an `order_move` to that same point is "all stop". The renderer interpolates linearly to match, so redirects never jump.
- Map controls: one gesture model in `SystemView.bindPointer`. Tap selects; with a ship selected, tap a location or open space to send it and its group there. Hold (450 ms) or right-click anything for the hold menu (`src/ui/context.ts`); on phones it is a bottom sheet. S stops the selection. Picking is in screen space (`resolve`), so small ships are easy to hit on touch.

Not yet seen by eye: the hold ring's fill animation (headless Chrome here renders at 2 fps, too slow for CSS animation).

Late game and balance pass (schema 9, content `0.12.0-late-game`, 107 tests pass; done on branch `work/late-game`, not yet seen in a browser):

- **Buying stock**: `buy` command at Tallow's standing order, 2.5x the sell price (`BUY_PRICE_PCT`), limited by warehouse room, both sides on the ledger under reason `purchase`. Station, Market tab has "Buy 100" beside Sell. Falls to 1.5x once the Hollows are reclaimed.
- **Shelf reclamation** (`src/content/reclamation.ts`): each derelict (hollows, needle, deepwell; quietus as the capstone, which needs the other three done and `chapter_3_complete`) is restored in three stages via the `reclaim` command. A stage needs the site surveyed and clear, an idle ship of yours on station, and credits plus refined materials plus hull components (ledger reasons `reclaim:<node>:<stage>`); it then runs as a `reclaim_done` job for 1 to 4 campaign hours. Twelve stages total 1.76 M credits, 610 components and about 9,900 refined units. Each pays standing and research; stage three grants a perk: Hollows +1 drone slot and the cheaper market, Needle +30 fleet scan on surveys and scan-gated activities plus every activity at charted sites revealed, Deepwell +1 refinery line (`refineLines`), Quietus a closing beat (`QUIETUS_CLOSE`), `shelf_reclaimed` flag and a big standing boost. State: `reclamation[node] = { stage, job }`. UI: Station, Reclamation tab; hold menu on the node when a stage can begin.
- **Incursions**: once `chapter_1_complete` is granted an `incursion` job is booked 60 to 120 minutes out (`scheduleIncursion`, seeded dice). It picks a charted belt or outpost with nobody there (never Tallow), one of five forces (`INCURSION_FORCES`), strength 200 + 40% of the fleet's engagement strength (clamped 250 to 2000) with a ±10% roll, and books an `incursion_end` 3 to 5 hours later. The force is a normal hostile with `incursion: true, until`; clearing it pays salvage as usual and drops the end job. Mining (`assign_mining`, and `mine_yield` mid-run) and activities now refuse at a hostile site. Shown as a toast, log line, the hint bar and the hold-menu subtitle.
- **Two new doctrines**: `wreckers` (kinetic, close, weak to explosive, resists kinetic) and `minelayers` (explosive, long, weak to energy, resists kinetic). Five in all, each with a distinct profile. No hostile art yet for the two new ones (falls back).
- **Level 5** for Command Core (150 k credits) and Fusion Plant (120 k credits), one hour each.
- Migration 8 to 9 adds `reclamation` and, for a save already past chapter one, books the first incursion. `hashState` covers reclamation and incursion flags. `sanitizeCommand` accepts `buy` and `reclaim` field by field.

Next: Phase 2 graphics (Blender-modelled hulls and station as glTF, lighting, effects, interface restyle), then Lucid's list of missing features.

Full plan with phases, decisions and research: https://claude.ai/artifact/MXjxQwVMfoFrRBMEVeCCng
Research report: `docs/Starfall success factors research.md`
Feature history: `README.md`

## First jobs on this PC

1. `npm install`, then `npm test` and `npm run build`. Confirm all 80 tests pass on Windows.
2. Start the alpha and beta servers: `host\start-alpha.bat` (port 8787) and `host\start-beta.bat` (port 8788). These scripts were written on Linux and have never been run. Fix them if they fail.
3. Open http://localhost:8787, choose Play online, create an account, send an order, reload. Confirm it stays signed in.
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
