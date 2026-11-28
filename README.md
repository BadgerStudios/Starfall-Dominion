# Starfall: Dominion

Fleet-command strategy game for **web browser, PC and Android**. Build 0.6 is the first complete campaign with the rebuilt renderer and interface: three chapters on **The Vantor Shelf**, with dialogue, decisions, three endings and 500 repeatable side activities. See `PLAN.md` for what is done and what is next.

## Run it

```
npm install
npm run dev            # play at http://localhost:5173
npm test               # 34 simulation, story and campaign tests
npm run build          # typecheck, then emit dist/ (index.html is self-contained)
npm run android:sync   # rebuild and copy into the Android project
npm run android:open   # open android/ in Android Studio
```

Node 22 or newer. `dist/index.html` runs on its own; served over HTTPS with the rest of `dist/` it installs as an app and works offline.

- **PC:** open the hosted build in Chrome or Edge and choose Install. For a packaged executable, `desktop/main.cjs` is an Electron entry point (install `electron` first; this path has not been run).
- **Android:** `android/` is a Capacitor project, app id `net.badgerstudios.starfalldominion` (change it in `capacitor.config.ts`). It has not been compiled in the build environment.

## What is in the game

- **One system, twelve locations**, nine of them hidden at the start.
- **Six hulls** across three manufacturers, **24 components** in eight slot types, **six station facilities** on a shared power budget.
- **Fourteen contracts** in three chapters, each with dialogue scenes. Five decisions carry forward; the last one has three endings, and one of them has to be earned.
- **500 side activities**: 20 kinds of work, 25 named variants each, discovered through play and repeatable on a cooldown.
- Point-and-click fleet orders with a course preview before anything is committed. Shift-click or "Select all here" to order several ships at once.
- Engagements are fought in rounds with a forecast beforehand and a round-by-round report afterwards. Damage done to a hostile force persists between sorties, and other ships on station lend half their strength.
- Pause, 1×, 5× and 20×. No idle timers: time does not pass while the game is closed or a dialogue is open.
- Rendering: procedural sky, gas giant and ring shaders, HDR bloom and filmic tone mapping, textured hull and station models. Three quality settings; Ultra renders a 3840-pixel-wide frame.
- Interface: brass-and-vellum design with Marcellus and Barlow typefaces (bundled), icon navigation, rendered ship plates, cinematic dialogue and a title screen.
- Portraits, emblems, icons, textures, models and sound are all generated in code. The only bundled assets are the two typefaces.

## Architecture

```
src/sim/       Pure rules. No DOM, no renderer, no clock, no global RNG.
src/content/   Immutable definitions: hulls, components, world, contracts, story, activities.
src/assets/    Portraits, emblems and app icon, generated as SVG.
src/audio/     Sound effects and ambience, synthesised with Web Audio.
src/render/    three.js system map: shaders, post-processing, models. Reads state, never writes it.
src/ui/        DOM panels. Reads snapshots, sends intents.
src/main.ts    Composition root: owns state, the display clock and the frame loop.
tests/         Vitest. Runs in Node with no browser.
```

The rules that hold the simulation together:

- **Integer-only canonical state.** No float is ever stored. Percentages round down explicitly.
- **Deterministic.** State is a function of (seed, command stream). The RNG is a cursor in state, not a hidden generator. One large time step produces the same state hash as many small ones.
- **Commands in, events out.** The only ways to change state are `dispatch(state, command)` and `advance(state, time)`. The renderer interpolates from events; it never decides an outcome.
- **Ledger conservation.** Every change to credits or station stock is a signed ledger entry. For each account, the sum of entries equals the balance, and the tests assert it. Warehouse overflow is written as an explicit loss rather than silently capped.
- **No softlocks.** Objectives resolve in order but reconcile against durable world facts, so a site surveyed "too early" still counts. Extraction plus Tallow's standing order always provides a way back from an empty treasury.

`sim/` and `content/` have no browser dependencies, which is what keeps a later port to a C++ rules library straightforward.

## Tests

`npm test` covers ledger conservation, non-negative balances, integer-only state, determinism across step sizes and seeds, content integrity (every speaker, scene and decision is wired), the 500-activity catalogue, and playthroughs of all three chapters using public commands only. The playthroughs prove every contract and ending is reachable; they use simulated time and say nothing about pacing.

## Honest status

Verified here: the test suite; the web build in desktop and phone-width Chrome, including dialogue, a decision, an ending, activities, save and reload, and install/offline registration.

A bot plays a brand-new campaign to the best ending with public commands and nothing granted (`tests/autoplay.test.ts`); it takes about 3.7 campaign hours at 1× speed. That proves the economy and the contract chain hold from a fresh start. It does not tell you whether the pacing feels right.

Not verified here: the Android build, the Electron wrapper, and a start-to-finish playthrough by a person.

Still procedural, not production art: every model, texture, portrait and sound. Ultra quality was rendered at 3840 × 2160 in a software renderer for a still frame; its frame rate on real graphics hardware has not been measured. Combat is a single seeded odds roll with a result message.


## 0.7 — rarity, wrecks and the pause menu

- **Pause menu.** Space, P, Escape (with nothing selected) or the pause button opens it: Resume, Settings, Save now, About, Title screen, New campaign. Campaign time is stopped while it is open.
- **Hull rarity.** Common (grey), uncommon (green), rare (blue), epic (purple), legendary (gold), ultra (red). Nine hulls: the Glaive (epic), Asphodel (legendary) and Ember Crown (ultra) are new.
- **Ultra hulls are store only.** They cannot be built or found. The store itself arrives with the online release, so the Ember Crown is shown but cannot be obtained yet.
- **Wrecks.** Seven derelicts are scattered across the Shelf. Surveying a site (or visiting one that cannot be surveyed) reveals its wreck. Any idle ship can tow one home; the shipyard restores it for 20%, 45% or 75% of a new build depending on condition. Wrecks are the only source of the Glaive and the Asphodel.
- Saves from 0.6 are not carried over (the save format changed).
- 38 tests, including the full find, tow, restore chain and the store-only rule.

Not in this build yet: blueprint research, the wider base and crafting chain, gathering drones, repair dock, deeper combat, and everything online.

## 0.8 — Phase 1 complete, online foundation started

**Game (offline build)**

- **Blueprint research.** Surveys, won engagements and restored wrecks earn research points. Pick a yard in the Shipyard and spend 60 points: each run yields a blueprint you do not hold. Legendary hulls have no blueprint and are wreck-only.
- **Hull components.** Crafted at Tallow from bulk stock (40 alloy, 20 silicate, 10 volatile each). Epic and legendary hulls need them, new or restored.
- **Gathering drones.** Build the Drone Bay (1, 2, then 4 drones). A drone works one surveyed site on its own and delivers straight to the warehouse. It comes home if the site empties or hostiles arrive.
- **Repair Dock.** Repairs happen only at Tallow; each dock level above the first cuts the cost by 20%.
- **Combat roles.** Damage is shared: the lead takes 60%, ships standing with it split the rest. Escorts on station screen 15% of incoming fire each (30% cap), tenders patch the lead 3% a round (6% cap), a line hull leading hits 10% harder.
- Saves from 0.7 are not carried over.

**Server (`server/`)**

- `npm run server` builds the client and the server and starts it on port 8787. It serves the game page and the API from one process.
- Accounts with scrypt-hashed passwords and one active session per account.
- The server runs the same rules as the offline game. A client sends an order; the server rebuilds it from a whitelist, advances the campaign by real elapsed time (capped at 7 days away), applies it and stores the result in SQLite.
- Limits: 20 orders in a burst then 4 a second, 5 new accounts an hour per address, 4 KB request bodies.
- Every order, refusal and forged request is written to an audit table.
- Admin routes, on only when `ADMIN_TOKEN` is set: `/admin/players`, `/admin/economy` (currency created and destroyed by cause), `/admin/audit`, `/admin/ban`, `/admin/unban`.
- Put a reverse proxy with TLS in front of it; it speaks plain HTTP.

**Not done yet in Phase 2:** the art style frame; a wall-clock soak (the 200-player test runs 72 hours of simulated time in about nine seconds).

54 tests.


## 0.9 — online play

- When the page is served by the game server, the title screen offers **Play online**: create an account or sign in. Opened as a plain file, the game stays offline exactly as before.
- Online, the server owns the campaign. The client runs the same rules locally so an order shows its result at once, sends the order to the server, and replaces its copy with the server's state when the reply arrives. It also refreshes every 10 seconds.
- The online campaign is separate from the offline one on the device. Signing out returns to the offline campaign untouched.
- Online, time runs at one speed and does not stop for menus; the pause menu becomes a system menu with Sign out.
- The session is remembered on the device, so a reload continues online.

Run it: `npm install`, then `npm run server`, then open http://localhost:8787.


## 0.10 — crafting chain, deeper combat, Phase 1 exit test

**Crafting chain.** Gather, refine, fabricate, assemble.

- The Refinery turns 4 units of a raw resource into 1 of its refined material: alloy to plating, silicate to ceramic, volatile to reagent. A run takes 6, 4 or 3 seconds a batch by Refinery level, and the Refinery runs one line per level.
- The Fabricator is a new facility. It turns 10 plating, 5 ceramic and 3 reagent into one hull component, at 20, 14 or 10 seconds each by level, one line per level.
- Every buildable hull now needs hull components, from 1 for a Tern to 60 for an Asphodel, new or restored.
- Hull components are no longer made straight from raw stock. Refined materials and components are ledger accounts, so every unit made and used is recorded.

**Combat.** Damage types, ranges and formations.

- Every hull has a battery: a damage type (kinetic, energy, explosive) and the range it is built for (long, medium, close). A fitted weapon component replaces it. Two new fabricable weapons give explosive options.
- Guns lose a quarter of their effect for each range band away from their own.
- Every hostile force has a doctrine: what it fires, the range it wants, one damage type it is weak to (25% more) and one it resists (25% less).
- Four formations, chosen when you commit: Line (medium range, no modifiers), Screen (medium; escorts stop more and the lead takes less, 10% less damage dealt), Standoff (long; 15% less damage dealt), Wedge (close; 15% more damage both ways). The ship panel shows the forecast for each and marks the best.
- Armour components blunt kinetic fire and shield components blunt energy fire. Escorts screen explosive ordnance half as well again.

**Tests.** 80 pass.

- `tests/twentyhour.test.ts` is the Phase 1 exit test: a goal-driven bot plays 20 campaign hours from a fresh start. It finishes the story, clears every hostile force, restores every wreck, finds every blueprint, builds one of every hull and maxes every facility, with the ledger checked every five minutes of campaign time.
- `tests/combat.test.ts` covers the new combat rules, including that each of the four formations is the best choice in some fight.

**Server.**

- `MAX_ACCOUNTS` caps total accounts for a closed alpha. `TLS_CERT` and `TLS_KEY` make the server speak HTTPS itself.
- `npm run loadtest` runs a real-clock load test over HTTP.
- Saves and server campaigns from 0.8 and 0.9 are migrated, not discarded.
- `TRUST_PROXY=1` makes the per-address sign-up limit work behind a tunnel or reverse proxy. `host/DEPLOY.md` has the steps for starfall.badgerstudios.net; `host/start-public-alpha.bat` is the start script for it.

**Fixed.** A delivery contract could not be finished once every deposit had been mined out. Stock earned on side activities now counts as delivered.
