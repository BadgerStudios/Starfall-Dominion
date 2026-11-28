# Starfall: Dominion

Free-to-play space fleet strategy game for browser, PC and Android. Design target: Infinite Lagrange's base-and-fleet structure with EVE Online's player-run economy. Owner: Lucid (Badger Studios).

This file is the handoff between sessions. Versions 0.1 to 0.9 were built in chat; 0.10 was built in a Linux cloud session. Read it before changing anything.

## Where things stand (version 0.10)

- Offline game: complete and playable. 14-contract campaign, 500 side activities, 9 hulls in 6 rarities, wrecks, blueprint research, gathering drones, repair dock.
- Crafting chain (new in 0.10): gather raw stock, refine it at the Refinery (timed runs, one line per level), fabricate hull components at the Fabricator (timed runs, one line per level), assemble at the Shipyard. Refined materials and components are on the ledger.
- Combat (new in 0.10): three damage types, three range bands, four formations, and a doctrine for every hostile force. The player picks a formation when committing; the forecast is shown per formation.
- Server: accounts, server-run rules, SQLite storage, audit log, rate limits, admin routes. New in 0.10: `MAX_ACCOUNTS` cap for a closed alpha, optional HTTPS (`TLS_CERT`, `TLS_KEY`), and campaigns saved under 0.9 are migrated on load.
- Online play: the client signs in, sends orders, and adopts the server's state. Each player has a solo campaign on the server. No shared world yet.
- 79 tests pass, including the Phase 1 exit test (`tests/twentyhour.test.ts`). Tested on Linux only. **Nothing has been built or run on Windows or Android yet.**

Full plan with phases, decisions and research: https://claude.ai/artifact/MXjxQwVMfoFrRBMEVeCCng
Research report: `docs/Starfall success factors research.md`
Feature history: `README.md`

## First jobs on this PC

1. `npm install`, then `npm test` and `npm run build`. Confirm all 79 tests pass on Windows.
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

Server environment: `PORT`, `DATA_FILE` (SQLite path), `ADMIN_TOKEN` (admin routes are off when unset), `CLIENT_DIR`, `MAX_ACCOUNTS` (total account cap, 0 for none), `SIGNUPS_PER_HOUR` (per address, default 5; raise only for load tests), `TLS_CERT` and `TLS_KEY` (file paths; with both set the server speaks HTTPS). Needs Node 22.5 or newer for `node:sqlite`.

## Layout

- `src/sim/` — the rules. Pure, deterministic, integer-only. `dispatch(state, cmd)` and `advance(state, toTime)` are the only ways state changes.
- `src/content/` — immutable definitions: hulls, modules, world, missions, story, activities, wrecks.
- `src/render/` — three.js scene, procedural ships and sky.
- `src/ui/` — HTML-string panels patched with `morph()`. Panels read state through `Host` and never mutate it.
- `src/main.ts` — boot, save/load, frame loop, online sync.
- `server/world.ts` — accounts, command whitelist, time, admin. No network or disk code; `Store` and `Clock` are injected.
- `server/main.ts` — HTTP and SQLite.
- `tests/` — conservation, campaign, expansion, autoplay bot, wrecks, phase1, combat, twentyhour, server. `tests/bot.ts` is the goal-driven bot the 20-hour test uses.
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

Phase 1: the code is finished and its bot exit test passes. What remains is the public browser alpha, which needs Lucid's site, and the second half of the exit test: outside players finishing the first restore unaided.

Phase 2 gaps: art style frame; a long real-clock soak (`npm run loadtest` passed 200 players for 3 minutes on Linux; the 72-hour figure is still simulated time only).

Phases 3 to 8 are not started: art pass, shared world, alliances, chat, auction house, live operations, store, real money, adaptive AI, soft launch.

What the 20-hour bot found, for the next balance pass:

- The game runs out of finite goals at about 7.6 campaign hours (story at 5.0 h, every wreck restored at 5.1 h, every facility maxed at 7.6 h). After that only side activities remain.
- Credits have no late sink. The bot ended 20 hours holding about 1.1 million credits.
- The chain is only pulled by epic and legendary hulls: 4 fabricator runs in 20 hours. Common to rare hulls still cost raw stock only. The plan's "thousands of units for a common hull" volumes are not in yet.
- Only three hostile forces exist in the campaign, so formations get three outings.

Known rough edges: the ultra hull renders dark grey with red trim, not properly red; all art and audio is generated by code; online, a locally predicted result can differ from the server's by one dice roll until the next sync; refined materials and hull components have no storage ceiling; `host\start-alpha.bat` and `start-beta.bat` still have never been run.

## How Lucid wants work done

- When a build fails, read the log for the actual cause and fix that before re-running. No blind retries.
- When running heavy jobs on this PC (builds, packaging), watch CPU and RAM.
- Be candid about what is and is not verified.
