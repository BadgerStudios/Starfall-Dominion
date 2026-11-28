# Starfall: Dominion

Free-to-play space fleet strategy game for browser, PC and Android. Design target: Infinite Lagrange's base-and-fleet structure with EVE Online's player-run economy. Owner: Lucid (Badger Studios).

This file is the handoff from the chat session that built versions 0.1 to 0.9. Read it before changing anything.

## Where things stand (version 0.9)

- Offline game: complete and playable. 14-contract campaign, 500 side activities, 9 hulls in 6 rarities, wrecks, blueprint research, hull components, gathering drones, repair dock, role-based combat.
- Server: accounts, server-run rules, SQLite storage, audit log, rate limits, admin routes.
- Online play: the client signs in, sends orders, and adopts the server's state. Each player has a solo campaign on the server. No shared world yet.
- 54 tests pass. Tested on Linux only. **Nothing has been built or run on Windows or Android yet.**

Full plan with phases, decisions and research: https://claude.ai/artifact/MXjxQwVMfoFrRBMEVeCCng
Research report: `docs/Starfall success factors research.md`
Feature history: `README.md`

## First jobs on this PC

1. `npm install`, then `npm test` and `npm run build`. Confirm all 54 tests pass on Windows.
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

Server environment: `PORT`, `DATA_FILE` (SQLite path), `ADMIN_TOKEN` (admin routes are off when unset), `CLIENT_DIR`. Needs Node 22.5 or newer for `node:sqlite`.

## Layout

- `src/sim/` — the rules. Pure, deterministic, integer-only. `dispatch(state, cmd)` and `advance(state, toTime)` are the only ways state changes.
- `src/content/` — immutable definitions: hulls, modules, world, missions, story, activities, wrecks.
- `src/render/` — three.js scene, procedural ships and sky.
- `src/ui/` — HTML-string panels patched with `morph()`. Panels read state through `Host` and never mutate it.
- `src/main.ts` — boot, save/load, frame loop, online sync.
- `server/world.ts` — accounts, command whitelist, time, admin. No network or disk code; `Store` and `Clock` are injected.
- `server/main.ts` — HTTP and SQLite.
- `tests/` — conservation, campaign, expansion, autoplay bot, wrecks, phase1, server.
- `host/` — Windows start scripts and hosting notes.

## Rules that must not be broken

- **Integers only** in canonical state. No floats, no wall clock, no `Math.random` inside `src/sim/`. Randomness comes from `rollInt`/`rollChance` with the state's seed and cursor.
- **Every credit and resource change goes through the ledger** (`post`, `spend`). The sum of ledger deltas must equal the balance. Tests enforce this.
- **The server never trusts the client.** New commands must be added to `sanitizeCommand` in `server/world.ts` field by field, or the server refuses them.
- **Changing `GameState` shape:** bump `SCHEMA` in both `src/sim/engine.ts` and `src/main.ts`, bump `SAVE_KEY`, bump `CONTENT_VERSION`, and add new fields to `src/sim/hash.ts`.
- **The story must never dead-end.** `tests/autoplay.test.ts` plays the campaign from a fresh start; keep it passing.

## Owner decisions already made

- Ultra ships are store only, with a reddish rarity colour. Never buildable, never a wreck, never in a random draw, bound to the buyer's account.
- Paid currency is bound to the buyer. One tradable single-use service token bridges payers and free players.
- Blueprint research replaced the ship gacha. Skin gacha and grid crates stay, for verified adults, account-bound, with odds shown.
- Login rewards are cumulative. No streak resets.
- Phase order: browser alpha and server rebuild come before the full art pass.

Still open: whether an ultra is stronger than a legendary or a specialist (code currently makes it a specialist); solo campaign as offline mode or tutorial; first soft-launch markets; who makes the 3D ships; budget and team.

## What is not done

Phase 1 gaps: full multi-step crafting chain (one component type exists); damage types, ranges and formations; a goal-driven 20-hour bot (a random-order soak exists); public browser alpha.

Phase 2 gaps: art style frame; real-clock load test (the 200-player test uses simulated time); HTTPS (the server speaks plain HTTP and needs a proxy or tunnel in front before outside players connect).

Phases 3 to 8 are not started: art pass, shared world, alliances, chat, auction house, live operations, store, real money, adaptive AI, soft launch.

Known rough edges: the ultra hull renders dark grey with red trim, not properly red; all art and audio is generated by code; online, a locally predicted result can differ from the server's by one dice roll until the next sync.

## How Lucid wants work done

- When a build fails, read the log for the actual cause and fix that before re-running. No blind retries.
- When running heavy jobs on this PC (builds, packaging), watch CPU and RAM.
- Be candid about what is and is not verified.
