import * as THREE from 'three';
import { NODE_BY_ID } from '../content';
import { SPECIES, type SpeciesDef, type ShipGrammar } from '../content/species';
import { modelCopy, modelReady, rigHull } from './models';

/**
 * The life of the Shelf: the ships of thirty-one peoples flying their own
 * lanes between the places they haunt, the shuttles that buzz around Tallow,
 * and the station's lights. Pure picture: nothing here touches the rules, and
 * every position is a function of the campaign clock and a fixed seed, so
 * every player on the Shelf sees the same traffic at the same moment.
 *
 * Each ship has a precomputed schedule of legs (dwell at a haunt, then fly to
 * the next). Far away a ship is a coloured point of light; close up it is the
 * people's Blender model (`species-<id>.glb`) or a procedural stand-in built
 * from its ship grammar until that loads.
 */

/** Same conversion as SystemView: sim units to world units. */
const WORLD = 60;
/** Beyond this camera distance traffic draws as points of light only. */
const TRAFFIC_LOD = 7000;
/** Labels show for the nearest few ships inside this distance. */
const LABEL_RANGE = 2600;
const MAX_LABELS = 8;

interface Leg {
  from: string;
  to: string;
  /** Leaves `from` at, arrives at `to` at, leaves `to` again at (seconds). */
  depart: number;
  arrive: number;
  leave: number;
  /** Sideways bow of the flight path, world units. */
  bow: number;
}

interface TrafficShip {
  species: SpeciesDef;
  index: number;
  legs: Leg[];
  span: number;
  group: THREE.Group;
  body: THREE.Group;
  glb: boolean;
  dot: THREE.Sprite;
  label: HTMLDivElement;
  orbit: number;
  phase: number;
  /** Where it is now: a node id while dwelling, null in flight. */
  at: string | null;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

function nodeVec(id: string): THREE.Vector3 {
  const n = NODE_BY_ID[id];
  return n ? new THREE.Vector3(n.x, n.y, n.z).multiplyScalar(WORLD) : new THREE.Vector3();
}

/** Cruise speed in sim units a second, by role. Couriers hurry; hermits drift. */
const ROLE_SPEED: Record<string, number> = { courier: 1.4, hunter: 1.2, trader: 0.8, scholar: 0.8, warden: 0.9, scavenger: 0.9, miner: 0.6, pilgrim: 0.5, hermit: 0.3 };
/** Seconds spent at each haunt, by role. */
const ROLE_DWELL: Record<string, [number, number]> = { courier: [40, 120], hunter: [120, 400], trader: [180, 600], scholar: [300, 900], warden: [300, 900], scavenger: [240, 700], miner: [400, 1200], pilgrim: [600, 1800], hermit: [900, 2400] };

/** A long fixed schedule for one ship; positions repeat after `span` seconds. */
function schedule(species: SpeciesDef, index: number): { legs: Leg[]; span: number } {
  const rand = mulberry(hash(`${species.id}#${index}`));
  const haunts = species.haunts.filter((h) => NODE_BY_ID[h]);
  const legs: Leg[] = [];
  const speed = ROLE_SPEED[species.role] ?? 0.8;
  const [dMin, dMax] = ROLE_DWELL[species.role] ?? [200, 600];
  let here = haunts[Math.floor(rand() * haunts.length)] ?? 'tallow';
  let t = 0;
  for (let i = 0; i < 40; i += 1) {
    // Favour the first haunts: they are where this people mostly is.
    const options = haunts.filter((h) => h !== here);
    const pick = options.length ? options[Math.min(options.length - 1, Math.floor(Math.pow(rand(), 1.6) * options.length))]! : here;
    const a = NODE_BY_ID[here]!;
    const b = NODE_BY_ID[pick]!;
    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const fly = Math.max(30, dist / speed);
    const dwell = dMin + rand() * (dMax - dMin);
    legs.push({ from: here, to: pick, depart: t, arrive: t + fly, leave: t + fly + dwell, bow: (rand() - 0.5) * dist * WORLD * 0.25 });
    t += fly + dwell;
    here = pick;
  }
  return { legs, span: t };
}

/* ------------------------------------------------------- procedural stand-ins */

function mat(colour: string, rough = 0.6, metal = 0.5): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: new THREE.Color(colour), roughness: rough, metalness: metal });
}

function glowMat(colour: string): THREE.MeshStandardMaterial {
  const c = new THREE.Color(colour);
  return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.4, roughness: 1, metalness: 0 });
}

/**
 * A recognisable shape per grammar, about one unit long with the bow at +Z,
 * scaled to the people's ship size by the caller. Cheap: a few primitives.
 */
function standIn(grammar: ShipGrammar, hull: string, trim: string, light: string): THREE.Group {
  const g = new THREE.Group();
  const H = mat(hull);
  const T = mat(trim, 0.5, 0.6);
  const L = glowMat(light);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    g.add(mesh);
    return mesh;
  };
  const half = Math.PI / 2;
  switch (grammar) {
    case 'barge':
      add(new THREE.BoxGeometry(0.28, 0.2, 0.8), H);
      add(new THREE.BoxGeometry(0.34, 0.12, 0.5), T, 0, -0.16, -0.05);
      add(new THREE.BoxGeometry(0.2, 0.1, 0.12), L, 0, 0.12, 0.38);
      for (const x of [-0.1, 0.1]) add(new THREE.CylinderGeometry(0.05, 0.07, 0.12, 10), T, x, 0, -0.46, half);
      break;
    case 'needle':
      add(new THREE.ConeGeometry(0.08, 0.9, 10), H, 0, 0, 0.05, half);
      for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.32, 0.01, 0.16), T, s * 0.14, 0, -0.25, 0, s * 0.4);
      add(new THREE.SphereGeometry(0.05, 10, 8), L, 0, 0, -0.42);
      break;
    case 'lattice':
      for (const x of [-0.12, 0.12]) for (const y of [-0.08, 0.08]) add(new THREE.BoxGeometry(0.02, 0.02, 0.9), T, x, y, 0);
      add(new THREE.BoxGeometry(0.18, 0.14, 0.2), H, 0, 0, 0.25);
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.25, 10), H, 0, 0, -0.15, half);
      add(new THREE.BoxGeometry(0.05, 0.05, 0.05), L, 0, 0.1, 0.36);
      break;
    case 'shell':
      add(new THREE.SphereGeometry(0.3, 18, 12), H).scale.set(0.8, 0.55, 1.4);
      add(new THREE.TorusGeometry(0.22, 0.012, 6, 24), L, 0, 0, 0.1).scale.set(0.9, 0.6, 1);
      break;
    case 'ring':
      add(new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8), T, 0, 0, 0, half);
      add(new THREE.TorusGeometry(0.34, 0.05, 10, 32), H);
      add(new THREE.TorusGeometry(0.34, 0.012, 6, 32), L, 0, 0, 0.02);
      break;
    case 'sail':
      add(new THREE.SphereGeometry(0.06, 10, 8), H);
      add(new THREE.CylinderGeometry(0.01, 0.01, 1, 6), T, 0, 0, 0, half);
      for (let i = 0; i < 3; i += 1) {
        const sail = add(new THREE.CircleGeometry(0.4, 16, 0, Math.PI * 0.6), new THREE.MeshStandardMaterial({ color: new THREE.Color(hull), emissive: new THREE.Color(light), emissiveIntensity: 0.25, transparent: true, opacity: 0.55, side: THREE.DoubleSide }), 0, 0, 0.1);
        sail.rotation.set(0, 0, (i * Math.PI * 2) / 3);
      }
      break;
    case 'grown':
      for (let i = 0; i < 5; i += 1) add(new THREE.SphereGeometry(0.16 - i * 0.02, 12, 8), H, 0, Math.sin(i) * 0.03, 0.3 - i * 0.16).scale.set(1.2, 0.8, 1.3);
      for (let i = 0; i < 6; i += 1) add(new THREE.SphereGeometry(0.02, 6, 4), L, (i % 2 ? 1 : -1) * 0.13, 0.04, 0.25 - i * 0.1);
      break;
    case 'cluster':
      for (let i = 0; i < 5; i += 1) add(new THREE.SphereGeometry(0.15, 14, 10), i % 2 ? T : H, Math.cos(i * 1.3) * 0.2, Math.sin(i * 1.3) * 0.12, (i - 2) * 0.12);
      add(new THREE.SphereGeometry(0.05, 8, 6), L, 0, 0.18, 0.2);
      break;
    case 'monolith':
      add(new THREE.BoxGeometry(0.14, 0.9, 0.4), H, 0, 0.1, 0);
      add(new THREE.BoxGeometry(0.15, 0.02, 0.41), L, 0, 0.55, 0);
      break;
    case 'spindle':
      add(new THREE.CylinderGeometry(0.02, 0.12, 0.9, 14), H, 0, 0, 0, half);
      for (const z of [-0.2, 0.05]) add(new THREE.TorusGeometry(0.14, 0.015, 6, 20), T, 0, 0, z);
      add(new THREE.SphereGeometry(0.035, 8, 6), L, 0, 0, 0.44);
      break;
    case 'rock':
      add(new THREE.DodecahedronGeometry(0.42, 1), mat(hull, 0.95, 0.05)).scale.set(1, 0.8, 1.1);
      add(new THREE.TorusGeometry(0.1, 0.02, 6, 16), L, 0, 0, 0.44);
      break;
    case 'swarm':
      for (let i = 0; i < 28; i += 1) {
        const r = mulberry(i * 7919)();
        add(new THREE.SphereGeometry(0.025, 6, 4), i % 4 ? H : L, Math.cos(i * 2.4) * 0.35 * r, Math.sin(i * 1.7) * 0.2 * r, Math.sin(i * 2.4) * 0.35 * r);
      }
      break;
  }
  return g;
}

function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* --------------------------------------------------------------- the world */

export interface LifeCallbacks {
  /** A traffic label was tapped: open that people's codex entry. */
  onSpecies(id: string): void;
}

export class WorldLife {
  private readonly ships: TrafficShip[] = [];
  private readonly root = new THREE.Group();
  private readonly dotTex = dotTexture();
  private readonly exhaust = new THREE.MeshBasicMaterial({ color: 0x9fdfff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  private readonly shuttles: { group: THREE.Group; radius: number; speed: number; tilt: number; phase: number; lift: number }[] = [];
  private density = 1;
  private stationLights: { mat: THREE.MeshStandardMaterial; base: number; phase: number; kind: 'blink' | 'pulse' }[] = [];
  private stationId = '';

  constructor(
    scene: THREE.Scene,
    private readonly labelLayer: HTMLElement,
    private readonly callbacks: LifeCallbacks,
  ) {
    this.root.name = 'world-life';
    scene.add(this.root);
    for (const species of SPECIES) {
      for (let i = 0; i < species.traffic; i += 1) this.ships.push(this.makeShip(species, i));
    }
    this.makeShuttles();
  }

  private makeShip(species: SpeciesDef, index: number): TrafficShip {
    const { legs, span } = schedule(species, index);
    const group = new THREE.Group();
    const body = standIn(species.ship.grammar, species.ship.hull, species.ship.trim, species.ship.light);
    body.scale.setScalar(species.ship.size);
    group.add(body);
    const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: new THREE.Color(species.ship.light), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false }));
    dot.scale.setScalar(species.ship.size > 30 ? 0.016 : 0.009);
    group.add(dot);
    this.root.add(group);
    const label = document.createElement('div');
    label.className = `map-label traffic stance-${species.stance}`;
    label.textContent = species.ship.name;
    label.style.visibility = 'hidden';
    label.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSpecies(species.id);
    });
    this.labelLayer.appendChild(label);
    const r = mulberry(hash(`${species.id}@${index}`));
    return { species, index, legs, span, group, body, glb: false, dot, label, orbit: 90 + r() * 260, phase: r() * Math.PI * 2, at: null };
  }

  /** Little craft that come and go around Tallow: tugs, tenders, shuttles. */
  private makeShuttles(): void {
    const colours = ['#ece4d2', '#c9a35c', '#6fd6e6'];
    for (let i = 0; i < 7; i += 1) {
      const r = mulberry(4241 + i * 31);
      const g = new THREE.Group();
      const body = standIn(i % 3 === 0 ? 'barge' : 'needle', '#d8d2c0', '#3a3a3a', colours[i % 3] ?? '#6fd6e6');
      body.scale.setScalar(2.2 + r() * 1.4);
      g.add(body);
      const dot = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: new THREE.Color(colours[i % 3] ?? '#6fd6e6'), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false }));
      dot.scale.setScalar(0.005);
      g.add(dot);
      this.root.add(g);
      this.shuttles.push({ group: g, radius: 110 + r() * 220, speed: (0.04 + r() * 0.06) * (r() < 0.5 ? 1 : -1), tilt: (r() - 0.5) * 0.6, phase: r() * Math.PI * 2, lift: (r() - 0.5) * 60 });
    }
  }

  /** Performance mode keeps half the traffic and no shuttles. */
  setQuality(quality: 'performance' | 'high' | 'ultra'): void {
    this.density = quality === 'performance' ? 0.5 : 1;
  }

  /** Pick up the station's light materials once per rebuild, to blink and pulse them. */
  watchStation(station: THREE.Object3D): void {
    if (station.uuid === this.stationId) return;
    this.stationId = station.uuid;
    this.stationLights = [];
    const seen = new Set<THREE.Material>();
    station.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      list.forEach((m, i) => {
        if (!(m instanceof THREE.MeshStandardMaterial) || seen.has(m)) return;
        const name = m.name || '';
        const kind = /light_(red|white)/.test(name) ? 'blink' : /light_(cyan|red_soft)|glow/.test(name) ? 'pulse' : null;
        if (!kind) return;
        // Each instance blinks on its own: give it its own material.
        const own = m.clone();
        if (Array.isArray(o.material)) o.material[i] = own;
        else o.material = own;
        seen.add(own);
        this.stationLights.push({ mat: own, base: own.emissiveIntensity || 1, phase: this.stationLights.length * 0.37, kind });
      });
    });
  }

  /** Where one traffic ship is at time t: position, heading, and the node it is dwelling at. */
  private where(ship: TrafficShip, t: number, out: THREE.Vector3, ahead: THREE.Vector3): string | null {
    const local = ((t + ship.phase * 997) % ship.span + ship.span) % ship.span;
    const leg = ship.legs.find((l) => local < l.leave) ?? ship.legs[ship.legs.length - 1]!;
    const a = nodeVec(leg.from);
    const b = nodeVec(leg.to);
    if (local < leg.arrive) {
      const u = Math.max(0, Math.min(1, (local - leg.depart) / Math.max(1, leg.arrive - leg.depart)));
      const ease = u * u * (3 - 2 * u);
      const side = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3(0, 1, 0)).normalize();
      const lift = new THREE.Vector3(0, 30 + ship.index * 12, 0);
      const pointAt = (k: number): THREE.Vector3 =>
        new THREE.Vector3().lerpVectors(a, b, k).addScaledVector(side, Math.sin(k * Math.PI) * leg.bow).add(lift);
      out.copy(pointAt(ease));
      ahead.copy(pointAt(Math.min(1, ease + 0.01)));
      return null;
    }
    // Dwelling: a slow orbit round the haunt, outside the player's berths.
    const ang = ship.phase + (local - leg.arrive) * (0.02 + 0.01 * (ship.index % 3)) * (ship.index % 2 ? 1 : -1);
    const r = ship.orbit + (leg.to === 'tallow' ? 220 : 60);
    out.set(b.x + Math.cos(ang) * r, b.y + 20 + Math.sin(ang * 0.7) * 14 + ship.index * 8, b.z + Math.sin(ang) * r);
    const d = (ship.index % 2 ? 1 : -1) * 0.05;
    ahead.set(b.x + Math.cos(ang + d) * r, out.y, b.z + Math.sin(ang + d) * r);
    return leg.to;
  }

  /**
   * Move everything for this frame. `clock` is campaign seconds (smooth), so
   * traffic keeps pace with the game speed. `place` positions a DOM label.
   */
  update(clock: number, camera: THREE.Camera, stationPos: THREE.Vector3, place: (el: HTMLElement, world: THREE.Vector3, dx: number, dy: number) => void): void {
    const pos = new THREE.Vector3();
    const ahead = new THREE.Vector3();
    const cam = camera.position;
    const near: { ship: TrafficShip; d: number }[] = [];
    this.ships.forEach((ship, i) => {
      const shown = this.density >= 1 || i % 2 === 0;
      ship.group.visible = shown;
      if (!shown) {
        ship.label.style.visibility = 'hidden';
        return;
      }
      ship.at = this.where(ship, clock, pos, ahead);
      ship.group.position.copy(pos);
      if (ahead.distanceToSquared(pos) > 1e-6) ship.group.lookAt(ahead);
      const d = cam.distanceTo(pos);
      const close = d < TRAFFIC_LOD * (ship.species.ship.size > 30 ? 3 : 1);
      ship.body.visible = close;
      ship.dot.visible = !close || d > TRAFFIC_LOD * 0.6;
      if (close && !ship.glb && modelReady(`species-${ship.species.id}`)) this.swapModel(ship);
      this.throttle(ship, ship.at === null);
      if (d < LABEL_RANGE) near.push({ ship, d });
      else ship.label.style.visibility = 'hidden';
    });
    near.sort((a, b) => a.d - b.d);
    near.forEach(({ ship }, i) => {
      if (i >= MAX_LABELS) {
        ship.label.style.visibility = 'hidden';
        return;
      }
      place(ship.label, ship.group.position, 0, -14);
    });

    // Shuttles round Tallow.
    for (const s of this.shuttles) {
      s.group.visible = this.density >= 1;
      if (!s.group.visible) continue;
      const ang = s.phase + clock * s.speed;
      s.group.position.set(stationPos.x + Math.cos(ang) * s.radius, stationPos.y + s.lift + Math.sin(ang * 2) * 8, stationPos.z + Math.sin(ang) * s.radius * (1 - Math.abs(s.tilt)));
      const next = ang + Math.sign(s.speed) * 0.05;
      s.group.lookAt(stationPos.x + Math.cos(next) * s.radius, s.group.position.y, stationPos.z + Math.sin(next) * s.radius * (1 - Math.abs(s.tilt)));
    }

    // Station lights: beacons blink, soft strips breathe.
    const now = performance.now() / 1000;
    for (const l of this.stationLights) {
      if (l.kind === 'blink') l.mat.emissiveIntensity = (now * 0.8 + l.phase) % 1.6 < 0.12 ? l.base * 2.2 : l.base * 0.25;
      else l.mat.emissiveIntensity = l.base * (0.7 + 0.3 * Math.sin(now * 1.3 + l.phase));
    }
  }

  private swapModel(ship: TrafficShip): void {
    const model = modelCopy(`species-${ship.species.id}`);
    if (!model) return;
    rigHull(model, this.exhaust);
    ship.group.remove(ship.body);
    ship.body = model;
    ship.group.add(model);
    ship.glb = true;
  }

  private throttle(ship: TrafficShip, flying: boolean): void {
    const plumes = ship.body.userData['plumes'] as THREE.Mesh[] | undefined;
    if (plumes) for (const p of plumes) p.visible = flying;
  }

  /** Peoples with a ship dwelling at one of these places right now: the codex marks them as seen. */
  seenAt(places: ReadonlySet<string>): string[] {
    const out = new Set<string>();
    for (const ship of this.ships) if (ship.group.visible && ship.at && places.has(ship.at)) out.add(ship.species.id);
    return [...out];
  }

  /** Where each people's ships are now, for the codex ("last seen at"). */
  whereabouts(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const ship of this.ships) {
      if (!ship.at) continue;
      (out[ship.species.id] ??= []).push(ship.at);
    }
    return out;
  }
}
