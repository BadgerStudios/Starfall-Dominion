# Starfall: Dominion — art bible

One look for every image, model and screen. Read this before making any asset.

## The world in one paragraph

The Vantor Shelf is an industrial belt around the gas giant Vantor. A hundred years ago every station on it went quiet inside one hour (the Quietus): no wreckage, no bodies, everything intact and pressurised and empty. Salvage crews are now allowed back in. The player runs Tallow Station, a patched-up anchorage, and a small fleet of salvage, survey and mining ships. Somebody is still keeping the books: an old custodial intelligence called TALLY.

Tone: quiet, melancholy, competent, working-class. Used-future industrial (think *Alien* 1979, *The Expanse*, EVE Online's Ore and Outer Ring industrial ships, Simon Stålenhag's restraint). Never cartoonish, never neon cyberpunk, never Star Wars bright.

## Palette

| role | colour | use |
| --- | --- | --- |
| void | `#04060a` | deep space, shadows |
| ink | `#0b121a` → `#18242f` | panels, hull shadow sides |
| vellum | `#ece4d2` | painted hull plates, text, station white |
| brass | `#c9a35c` / bright `#ecca86` | station work lights, warm highlights, Covenant trim |
| signal | `#6fd6e6` | navigation lights, scanners, UI accents, the player's own markers |
| rust | `#e3714e` | danger, hostile lights, Syndic trim |
| verdigris | `#86c9a2` | Ministry Verdance |

Light: one warm white-gold star, key light from upper right. Cool blue-grey bounce from Vantor, which is cream, tan and grey banded with broad pale rings. Space is dark but not pure black: faint violet-blue dust lanes and dense small stars. Materials: worn painted metal plates in off-white and dark gunmetal, panel lines, scorch and grime, exposed truss, amber work lights, small cyan nav lights. Engines glow pale blue-white.

## Factions

- **Covenant of Scales** — the old charter corporation. Ivory and black hulls with gold trim, ceremonial and clean, amber lights. Formal dress, high collars.
- **Drift Syndics** — independent salvage crews. Mismatched rust-brown and dark grey plates, welded patches, red-orange lights. Practical leathers and work gear.
- **Ministry Verdance** — a colonial survey authority. Dark green and pale grey, tidy, government issue. Neat uniforms.
- **Tallow** (the player) — salvaged, repainted vellum-white with brass-coloured work lights and cyan nav lights.

## Characters (painted portrait, chest-up, three-quarter view, dark neutral background, soft rim light in the faction colour)

- **Hesper Quill** — Dockmaster, Tallow Station. Woman in her late fifties, warm brown skin, silver hair in a tight bun, reading lenses pushed up, grey work jacket with cream trim. Tired, kind, sharp.
- **Wren Adeyemi** — pilot of the player's survey boat. Young Black woman, close-cropped black hair, flight headset around her neck, teal flight suit with cyan piping. Quick grin.
- **Imre Solvang** — Delegate, Ministry Verdance. Man in his forties, fair skin, light brown side-parted hair, dark green civil-service uniform with pale green trim. Polite, careful.
- **Ysolde Marrin** — Senior Auditor, Covenant of Scales. Woman in her thirties, pale skin, sleek black bob, black high-collared coat with gold piping. Unreadable.
- **Oda "Brine" Brannick** — Captain, Drift Syndics. Woman in her forties, tanned skin, red-copper undercut, scar through one eyebrow, rust-brown leather flight jacket. Grinning, dangerous.
- **Dessa Karr** — Shift Foreman, Berth 00001, a century-old sleeper. Woman in her sixties, brown skin, dark hair with frost on it, faded grey-blue work coverall with white trim, frost crystals on her shoulders. Dazed, dignified.
- **TALLY** — Custodian of Record. Not a person: an abstract machine presence. A ring of pale brass light and slowly turning ledger glyphs in darkness. No face.

## Locations (one vista each, 16:9)

Tallow Station (patched anchorage beside the giant), Shepherd's Gap (waypoint between two shepherd moonlets), Vantor Low Orbit (skimming the cloud tops), Ladder Belt and Cinderfall (asteroid belts; Cinderfall is dark, glowing ore and dust), The Hollows, Needle Array and Deepwell (derelicts: dark empty stations, emergency lights still on), Quietus Marker (the eerie monolithic beacon where it happened), Brine's Breakers (Syndic scrapyard outpost), Verdance Lantern (Ministry relay outpost, green lights), The Counting House (Covenant's ringed ledger station). Full blurbs are in `src/content/world.ts`.

## Rules for every image

- No text, letters, numbers, logos, UI or watermarks in the picture.
- Photoreal cinematic concept art, matte-painting finish. Consistent lighting direction (key light upper right).
- Ships are small against vast scale: show size through tiny work lights and distance haze.
- 4K masters (3840×2160 for 16:9, 2048×2048 for portraits). Web copies are WebP.

## Where files go

- Masters (large PNGs, not in git): `%USERPROFILE%\starfall-art\masters\<group>\<id>.png`
- Game copies (in git, served to players): `public/art/<group>/<id>.webp` at full 4K quality ~85, plus `public/art/<group>/<id>-1080.webp` (1920 wide, or 1024 for portraits) for normal quality.
- 3D models: `public/models/<id>.glb`.
- Manifest of everything made, with the prompt used: `art/manifest.json`.
