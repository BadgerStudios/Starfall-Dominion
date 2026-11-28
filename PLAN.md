# Starfall: Dominion — plan

Targets: **web browser, PC and Android**, from one codebase.

Status key: done · partial · not started

## 1. Foundation — done
- Deterministic, integer-only simulation with a balanced ledger (`src/sim`)
- Immutable content definitions (`src/content`)
- three.js system map and DOM interface (`src/render`, `src/ui`)
- Automated tests, including full playthroughs by public commands only

## 2. Campaign — done (first complete arc)
- Three chapters, 14 contracts (9 main, 5 side), 12 locations
- Dialogue scenes for every contract: briefing, mid-contract beats, debrief
- Five decisions that carry forward, a trust track with the custodian, three endings
- Not done: hand-played pacing pass of chapters two and three; second system; further chapters

## 3. Side activities — done (system and catalogue)
- 500 repeatable activities: 20 kinds of work × 25 named variants over five tiers
- Hidden until discovered by arriving, surveying, finishing other work, settling contracts
- Ship requirement, duration, cooldown, pay, standing, hull risk, component finds
- Not done: activities with bespoke mechanics of their own (all 500 share one resolution model); balance pass on pay rates

## 4. Graphics and interface — partial
- Done: shader sky, planet and rings; HDR bloom and tone mapping; Performance, High and Ultra (4K) settings; textured hulls, station and scenery; full interface redesign with title screen, navigation rail, rendered ship plates and cinematic dialogue
- Not done: frame-rate measurement on real hardware and phones; painted portraits; sculpted ship models; battle effects beyond a flash

## 4b. Other assets — partial
- Done, generated in code: seven character portraits, six emblems, app icon set, Android launcher icons, scenery for all 12 locations, six hull models, sound effects and ambient music
- All of it is procedural/vector. None is painted or modelled production art
- Not started: illustrated portraits, detailed ship and station models, voice

## 5. Platforms — partial
- Web: done. `npm run build` → `dist/`, installable as an app, works offline once visited
- PC: the installed web app runs in its own window (Chrome/Edge → Install). A packaged .exe via `desktop/main.cjs` (Electron) is written but **has not been run**
- Android: Capacitor project in `android/` with icons, synced with the current build. **Not compiled here** (no Android SDK in the build environment): open in Android Studio, build, test on a device
- Not started: store listings, signing, touch-specific tuning beyond the responsive layout, controller input

## 6. Next, in order
1. Play all three chapters by hand; tune transit times, engagement strengths, costs and activity pay (a bot now completes a fresh campaign in about 3.7 campaign hours, so reachability is proven; feel is not)
2. Build and run the Android project on a real device; fix what touch reveals
3. Done in 0.6: group orders, multi-round engagements with forecast, report and battle visuals. Still to do: several ships fighting as full participants rather than one lead with support
4. Replace placeholder art, starting with portraits and the six hulls
5. Activities with their own mechanics (multi-stage chains, rare one-off finds)
6. A second system and chapter four

## Deferred from the original specification
Unreal client, Go backend, PostgreSQL, accounts, persistent online play and commerce. The rules core stays free of browser dependencies so a server or native port remains possible.
