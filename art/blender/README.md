# Blender model pipeline

Procedural, reproducible 3D models for Starfall: Dominion, built headless in
Blender 5.2 and exported as plain GLB (no Draco) for three.js `GLTFLoader`.

| file | builds |
| --- | --- |
| `sfd_lib.py` | shared kit: baked plate textures (numpy), PBR materials, primitives (loft, slab, lathe, torus, truss, dish, engine bell, greebles, radiators, turrets, lights), export, Cycles CPU render, RAM guard |
| `hulls.py` | the 9 player hulls in `src/content/hulls.ts` → `public/models/HULL-*.glb` |
| `hostiles.py` | `hostile-raider`, `hostile-sentry`, `hostile-gunline`, `hostile-wreckers`, `hostile-minelayers` (one per doctrine id in `src/content/world.ts`; the game loads `hostile-<doctrine id>`) |
| `station.py` | `station-core` + `station-<key>` for every `STATION_MODULES` key |
| `to_webp.py` | masters PNG → `public/art/ships/<id>.webp` and `<id>-1080.webp` (system Python + Pillow) |

```
blender -b -t 6 --factory-startup --python art/blender/hulls.py    -- [--only HULL-TERN,...] [--render none|preview|final] [--samples N] [--noexport]
blender -b -t 6 --factory-startup --python art/blender/hostiles.py -- [--render preview]
blender -b -t 6 --factory-startup --python art/blender/station.py  -- [--only core,reactor] [--render final]
python art/blender/to_webp.py
```

Renders are Cycles on the **CPU only** (the device is forced to CPU and the
compute device to NONE), `THREADS` = 6 threads (`sfd_lib.py`), OIDN on the CPU.
Run one Blender at a time. Before each export or render the scripts check free
RAM. If less than `MIN_FREE_GB` = 6 GB is free they wait, and after 5 minutes
they abort. Each check is logged to `_resource_log.txt`.
Final renders write the 3840×2160 transparent PNG masters to
`%USERPROFILE%\starfall-art\masters\ships\<id>.png`. The full station is
`station-tallow`.

## Conventions (what the game can rely on)

**Axes.** These are the same as `src/render/hulls.ts`: **bow = +Z**, **up = +Y**, and exhaust and plumes point to −Z.
The scripts author in these game coordinates and rotate into Blender space at
export, so the glTF exporter (+Y up) hands three.js the original axes back. No
runtime rotation is needed.

**Scale.**
- **Player hulls** are about **1 unit** long, like `buildHull()`, with the origin
  near the hull centre. Scale them with the existing `hullScale(def)` (7 to 15).
  The GLB replaces `buildHull(def)`'s output one for one:
  `model = gltf.scene.clone(); model.scale.setScalar(hullScale(def))`.
- **Hostiles** are in **world units**, ready to drop in where `ensurePickets()`
  builds its 4.6-unit dart: the raider is 4.6 long, the sentry 5, the gunline 8, the wreckers about 6.5
  (open grapple claws included) and the minelayers about 6.9 (stern drop chutes included).
- **Station pieces** are in **world units**, in the shared frame of
  `buildStation()`. The hub sits on the Y axis at the origin with radius 1.7 and
  height 7.5 (command level 1). The habitat ring has radius 7 at y = −0.4. Each
  module piece is already placed in that frame, so add every GLB at the station
  origin with no offset. Module positions keep the old layout: the shipyard is at
  x −15, the warehouse at x +14, the refinery up at z +11, and the reactor
  hangs below the hub. Static parts keep clear of the ring's sweep.

**Node names** (top-level children of `gltf.scene`):

| name | contents | use |
| --- | --- | --- |
| `hull` | all opaque structure (multi-material, so a Group of Meshes in three.js) | |
| `engine` | emissive nozzle throats and inner bell walls (`engine_glow`, KHR_materials_emissive_strength) | scale `emissiveIntensity` with throttle |
| `light` | nav and work lights; material names tell them apart: `light_nav` (cyan), `light_work` (brass), `light_red`, `light_white` (beacon/strobe), `light_cyan` (soft glow rings/coils), `light_red_soft` (dim red trim strips and glow rings, Ember Crown) | blink / pulse (soft strips look best pulsed, not blinked) |
| `plume_0..n` | empty nodes at each nozzle exit, `userData.radius` = nozzle radius | parent the existing additive plume cones here (`setThrottle` style); a cone of radius ≈ r, length ≈ 7r along −Z |
| `spin` (station-core only) | habitat ring, spokes and bearing collar | `spin.rotation.y = clock * 0.02` exactly as today; its pivot is the station origin |
| `light_spin` (child of `spin`) | lights riding the ring | |

GLTFLoader renames duplicate names by adding `_1`, `_2`, and so on. Match lights with
`name.startsWith('light')`.

**Materials.** All materials are Principled BSDF and export as glTF PBR:
- base colour, metallic, roughness and emissive
- a small baked base-colour JPEG (1024 or 512 px) plus a tangent-space normal map for the panel lines
- clearcoat (KHR_materials_clearcoat) on the epic, legendary and ultra finishes

There are no procedural shader nodes in exported materials. Closed meshes are single-sided
(backface culling). Glow meshes are double-sided.

**Shading.** `finalize()` marks edges sharper than 50 degrees as sharp and shades everything else
smooth, then adds a face-area Weighted Normal modifier (keep sharp). The glTF exporter applies the
modifier, so the exported vertex normals keep big plates flat and turn the single-segment chamfers
into soft bevels instead of dark facets. Nothing changes for the game: normals are plain vertex
normals in the GLB.

**Look.**
- Paint is vellum `#ece4d2` over gunmetal structure.
- The accent plates follow the manufacturer: Hallow slate, Orisel ochre, Ketch gunmetal.
- Rarity sets the finish:
  - **common**: grimy, with mismatched repaint patches and chipped edges
  - **uncommon / rare**: progressively cleaner
  - **epic**: brass trim with a light clearcoat
  - **legendary**: immaculate, gold trim
  - **ultra**: oxide-red lacquer (`#8e151c` plates, light clearcoat 0.3) over warm near-black
    structure, with faintly emissive red metal trim, `light_red_soft` trim strips and red lights.
    The old dark red under a 0.8 clearcoat went grey in strong key light; this reads red at any size.
- Per-hull plate tones live in `LOOK_OVERRIDE` in `hulls.py`. The Glaive wears ink-slate plates
  (`#303d49`) with a vellum belt so it is told apart from the vellum-plated Sable at thumbnail size;
  the Sable is the slim hull with the long underslung rail gun, the Glaive the broad hull with three
  coil rings round the bow and lateral drive pods.
- Lights are brass-amber work lights and small cyan nav lights. Engines glow pale blue-white.
- Hostile Syndic craft use rust and dark grey with red-orange lights. The sentry is mirror chrome. The
  wreckers are a rust-brown breaking-yard tug with dark grey bolted-on plates, open grapple claws and a
  cutting head at the bow; the minelayers are drab olive-grey (`#5c6049`) with two flank racks of dark
  mines whose beacons use `light_red_soft` (pulse them), and `light_red` for the ship's own lights.

**Budgets.** Hulls are 5k to 22k triangles and at most 1.5 MB. Station pieces are at most 20k
triangles, and hostiles at most 6k except the gunline, which is allowed 8k for its broadside and
bridge detail.
