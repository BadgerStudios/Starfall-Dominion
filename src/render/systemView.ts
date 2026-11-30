import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { PresenceView } from '../../server/profiles';
import { HULL_BY_ID, NODES, NODE_BY_ID } from '../content';
import type { NodeDef } from '../content/types';
import { SPACE, SPACE_RADIUS } from '../sim/rules';
import type { GameState, Point, ShipInstance } from '../sim/types';
import { buildHull, exhaustMaterial, hullScale, setThrottle } from './hulls';
import { WorldLife } from './life';
import { modelCopy, modelReady, rigHull } from './models';
import { buildScenery, buildStation } from './scenery';
import { createGiant, createSky, glowTexture, type Giant } from './space';
import { reticleTexture } from './textures';

/**
 * System map renderer.
 *
 * Strictly a view: it reads canonical state and a fractional display clock and
 * never writes to either. Ship positions are interpolated from each ship's job
 * record, so what is drawn is always derived from simulation events.
 *
 * The picture is rendered in linear HDR, bloomed, then tone-mapped. Sky,
 * planet and rings are procedural shaders, so they stay sharp at any output
 * size; the Ultra setting renders a 4K-wide frame regardless of window size.
 */

export type Quality = 'performance' | 'high' | 'ultra';

/** What a tap or hold landed on. Open space resolves to a whole-unit point on the ecliptic. */
export type PickTarget =
  | { kind: 'ship'; id: number }
  | { kind: 'node'; id: string }
  | { kind: 'space'; point: Point }
  | { kind: 'none' };

export interface ViewCallbacks {
  /** A quick press and release without dragging. */
  onTap(target: PickTarget, additive: boolean): void;
  /** A long press, or a right click: asks for the context menu at a screen point. */
  onHold(target: PickTarget, screen: { x: number; y: number }): void;
  /** Another player's fleet label was tapped: show their profile. */
  onProfile(name: string): void;
  /** A passing ship of one of the Shelf's peoples was tapped: open its codex entry. */
  onSpecies(id: string): void;
}

/** Press time before a touch or click counts as a hold. */
const HOLD_MS = 450;
/** Pointer travel, in pixels, after which a press is a camera drag instead. */
const DRAG_PX = 8;
/** Screen radius, in pixels, within which a tap picks a ship or a location. */
const SHIP_PICK_PX = 26;
const NODE_PICK_PX = 34;

export interface ViewFocus {
  selectedShip: number | null;
  selectedNode: string | null;
  /** Destination of an order being previewed, if any. */
  previewTo: string | null;
  /** Other ships selected alongside the primary one. */
  group: readonly number[];
}

const KIND_COLOR: Record<NodeDef['kind'], number> = {
  anchorage: 0xece4d2,
  waypoint: 0x8fb7c4,
  belt: 0xc9a35c,
  orbit: 0x7fd6c8,
  derelict: 0xe08a62,
  marker: 0xc9a0f0,
  outpost: 0xc9c4b4,
};

const KIND_LABEL: Record<NodeDef['kind'], string> = {
  anchorage: 'Anchorage',
  waypoint: 'Waypoint',
  belt: 'Belt',
  orbit: 'Low orbit',
  derelict: 'Derelict',
  marker: 'Beacon',
  outpost: 'Outpost',
};

const SUN = new THREE.Vector3(400, 170, 300).normalize();

/**
 * World scale. The rules keep the Shelf a few hundred units across so travel
 * times stay readable; the picture multiplies every position by WORLD so the
 * system is vast against the hulls, which keep their size. Stations and site
 * scenery sit in between at SITE_SCALE. Nothing here changes any rule: the
 * two conversions below are the only way sim coordinates reach the scene.
 */
const WORLD = 60;
const SITE_SCALE = 10;
/** Map overlays, one concern each (Civilization's lenses, Oxygen Not Included's overlays). */
export interface Lenses {
  /** What each site holds and who is working it. */
  yields: boolean;
  /** Hostile strength and doctrine on held sites; quiet sites fade. */
  danger: boolean;
  /** Course lines of ships under way. */
  routes: boolean;
  /** Other players' fleets from the presence feed. */
  players: boolean;
}

export const DEFAULT_LENSES: Lenses = { yields: false, danger: false, routes: true, players: true };

const RES_SHORT: Record<string, string> = { alloy: 'Alloy', silicate: 'Silicate', volatile: 'Volatile' };

/** Camera distance beyond which hull meshes give way to their markers. */
const MODEL_LOD = 9000;
/** Beyond this camera distance ships of a fleet wear the fleet's name, once per cluster, instead of their own. */
const FLEET_LABEL_LOD = MODEL_LOD;

const GIANT_POS = new THREE.Vector3(-70, -40, -150).multiplyScalar(WORLD);
const SIGNAL = new THREE.Color(0x6fd6e6);
/** Other players' fleets: strangers in the interface's faint grey, friends in verdigris. */
const GHOST_STRANGER = 0x757265;
const GHOST_FRIEND = 0x86c9a2;
/** Length of the dashed stub ahead of a travelling ghost fleet, in world units. */
const GHOST_STUB = 1.6 * WORLD;
const TRACERS = 10;

function toVec(p: Point): THREE.Vector3 {
  return new THREE.Vector3(p.x, p.y, p.z).multiplyScalar(WORLD);
}

function nodeVec(id: string): THREE.Vector3 {
  const n = NODE_BY_ID[id];
  return n ? new THREE.Vector3(n.x, n.y, n.z).multiplyScalar(WORLD) : new THREE.Vector3();
}

/** A stable fraction in [0, 1) from a player's name, so their ghosts keep their bearing between polls. */
function hashName(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** Chevron used as a constant-size ship marker at strategic zoom. */
function chevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(64, 18);
    ctx.lineTo(104, 106);
    ctx.lineTo(64, 84);
    ctx.lineTo(24, 106);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}

interface ShipView {
  group: THREE.Group;
  model: THREE.Group;
  marker: THREE.Sprite;
  label: HTMLDivElement;
  route: THREE.Line;
  /** Ring on the ecliptic where an open-space course ends. */
  dest: THREE.Mesh;
  last: THREE.Vector3;
  hull: string;
  /** Drawn from the Blender model rather than the procedural builder. */
  glb: boolean;
}

interface NodeView {
  group: THREE.Group;
  marker: THREE.Sprite;
  label: HTMLDivElement;
  signature: string;
  extra: THREE.Object3D | null;
}

/** One other player's fleet from the presence feed: a dim marker, a label, and a stub when under way. */
interface GhostView {
  group: THREE.Group;
  marker: THREE.Sprite;
  stub: THREE.Line;
  label: HTMLDivElement;
  travelling: boolean;
  friend: boolean;
  text: string;
}

export class SystemView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ships = new Map<number, ShipView>();
  private readonly nodes = new Map<string, NodeView>();
  /** Other players' fleets, keyed by player name and fleet index. Never picked by `resolve()`. */
  private readonly presence = new Map<string, GhostView>();
  /** Where each travelling ghost was last reported, in sim units, so two polls give a heading. */
  private readonly ghostLast = new Map<string, Point>();
  /** The player's own alliance tag, worn by their ship and fleet labels. */
  private ownTag: string | null = null;
  private readonly reticle = reticleTexture();
  private readonly chevron = chevronTexture();
  private readonly selection: THREE.Sprite;
  private readonly preview: THREE.Line;
  private readonly sky: THREE.Mesh;
  private readonly sun: THREE.Sprite;
  private readonly giant: Giant;
  private station = new THREE.Group();
  private stationSignature = '';
  private readonly pickets = new Map<string, THREE.Group>();
  private readonly flash: THREE.Sprite;
  private readonly tracers: THREE.LineSegments;
  private focusTarget: THREE.Vector3 | null = null;
  private press: { id: number; x: number; y: number; button: number; timer: number; held: boolean; moved: boolean } | null = null;
  private readonly touches = new Set<number>();
  private readonly holdRing: HTMLDivElement;
  private readonly ping: THREE.Mesh;
  private pingAt = -1;
  private quality: Quality = 'high';
  private readonly life: WorldLife;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labelLayer: HTMLElement,
    private readonly callbacks: ViewCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x020305);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(42, 1, 4, 1_500_000);
    // Start close enough that the home cluster reads; the belts are a zoom out.
    this.camera.position.set(190 * WORLD * 0.3, 150 * WORLD * 0.3, 250 * WORLD * 0.3);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, -2 * WORLD);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 60;
    this.controls.maxDistance = 760 * WORLD;
    // Zoom covers four orders of magnitude: step faster when far out.
    this.controls.zoomSpeed = 1.4;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.autoRotateSpeed = 0.28;
    this.controls.addEventListener('start', () => {
      this.focusTarget = null;
    });
    this.life = new WorldLife(this.scene, labelLayer, { onSpecies: (id) => this.callbacks.onSpecies(id) });

    // HDR pipeline: scene -> bloom -> tone map and colour conversion.
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.42, 0.5, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // Soft image-based reflections so metal reads as metal.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.22;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xfff0dc, 3.6);
    key.position.copy(SUN).multiplyScalar(500 * WORLD);
    this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0x2f4658, 0x090706, 0.55));
    const bounce = new THREE.DirectionalLight(0x5f8fb0, 0.5);
    bounce.position.copy(GIANT_POS);
    this.scene.add(bounce);

    this.sky = createSky();
    this.sky.scale.setScalar(WORLD);
    (this.sky.material as THREE.ShaderMaterial).uniforms['uSun']?.value.copy(SUN);
    this.scene.add(this.sky);

    this.sun = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture('rgba(255,252,240,1)', 'rgba(255,214,150,0.5)'),
        color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(3.2),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.sun.scale.setScalar(900 * WORLD);
    this.scene.add(this.sun);

    this.giant = createGiant(55 * WORLD, SUN);
    this.giant.group.position.copy(GIANT_POS);
    this.giant.group.rotation.set(0.12, 0, 0.24);
    this.scene.add(this.giant.group);

    this.buildEcliptic();
    for (const def of NODES) this.buildNode(def);
    this.scene.add(this.station);

    this.selection = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.reticle,
        color: SIGNAL.clone().multiplyScalar(1.6),
        depthTest: false,
        transparent: true,
        sizeAttenuation: false,
      }),
    );
    this.selection.visible = false;
    this.selection.renderOrder = 5;
    this.scene.add(this.selection);

    this.preview = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({
        color: SIGNAL.clone().multiplyScalar(1.8),
        dashSize: 3.5 * SITE_SCALE,
        gapSize: 2.5 * SITE_SCALE,
        transparent: true,
        opacity: 0.95,
      }),
    );
    this.preview.visible = false;
    this.preview.frustumCulled = false;
    this.scene.add(this.preview);

    this.flash = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture('rgba(255,230,200,1)', 'rgba(255,90,40,0.55)'),
        color: new THREE.Color(3, 2.2, 1.6),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.flash.visible = false;
    this.scene.add(this.flash);

    // Weapons fire: a handful of short-lived line segments, coloured per
    // vertex so outgoing and incoming fire read differently.
    const tracerGeo = new THREE.BufferGeometry();
    tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRACERS * 6), 3));
    tracerGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRACERS * 6), 3));
    this.tracers = new THREE.LineSegments(
      tracerGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.tracers.frustumCulled = false;
    this.tracers.visible = false;
    this.scene.add(this.tracers);

    // Where an order into open space will land: a ring that expands and fades.
    this.ping = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 48),
      new THREE.MeshBasicMaterial({
        color: SIGNAL.clone().multiplyScalar(2.2),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.ping.rotation.x = -Math.PI / 2;
    this.ping.visible = false;
    this.scene.add(this.ping);

    this.holdRing = document.createElement('div');
    this.holdRing.className = 'hold-ring';
    this.holdRing.hidden = true;
    labelLayer.appendChild(this.holdRing);

    this.bindPointer();

    this.resize();
  }

  /* ---------------------------------------------------------------- input */

  /**
   * One gesture model for mouse, pen and touch. A press that stays put and is
   * released quickly is a tap; one held for HOLD_MS, or a right click, is a
   * hold. Anything that moves further than DRAG_PX belongs to the camera.
   */
  private bindPointer(): void {
    const canvas = this.canvas;
    const cancel = (): void => {
      if (!this.press) return;
      window.clearTimeout(this.press.timer);
      this.press = null;
      this.holdRing.hidden = true;
    };

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.touches.add(e.pointerId);
      // A second finger means pinch or pan: never a tap or a hold.
      if (this.touches.size > 1) return cancel();
      if (e.button !== 0 && e.button !== 2) return;
      cancel();
      const press = { id: e.pointerId, x: e.clientX, y: e.clientY, button: e.button, timer: 0, held: false, moved: false };
      if (e.button === 0) {
        press.timer = window.setTimeout(() => {
          press.held = true;
          this.holdRing.hidden = true;
          // Stop the press turning into a camera rotation once the menu is up.
          this.controls.enabled = false;
          this.callbacks.onHold(this.resolve(press.x, press.y), { x: press.x, y: press.y });
        }, HOLD_MS);
        this.holdRing.style.transform = `translate(${press.x}px, ${press.y}px) translate(-50%, -50%)`;
        this.holdRing.hidden = false;
        // Restart the fill animation.
        this.holdRing.classList.remove('run');
        void this.holdRing.offsetWidth;
        this.holdRing.classList.add('run');
      }
      this.press = press;
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = this.press;
      if (!p || p.id !== e.pointerId || p.held || p.moved) return;
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_PX) {
        p.moved = true;
        window.clearTimeout(p.timer);
        this.holdRing.hidden = true;
      }
    });
    const release = (e: PointerEvent): void => {
      this.touches.delete(e.pointerId);
      const p = this.press;
      if (!p || p.id !== e.pointerId) return;
      window.clearTimeout(p.timer);
      this.press = null;
      this.holdRing.hidden = true;
      this.controls.enabled = true;
      if (p.held || p.moved || e.type === 'pointercancel') return;
      const target = this.resolve(e.clientX, e.clientY);
      if (p.button === 2) this.callbacks.onHold(target, { x: e.clientX, y: e.clientY });
      else this.callbacks.onTap(target, e.shiftKey || e.ctrlKey || e.metaKey);
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') cancel();
    });
  }

  /** Map labels answer taps and holds like the thing they name. */
  private bindLabel(label: HTMLElement, target: PickTarget): void {
    let timer = 0;
    let held = false;
    label.addEventListener('pointerdown', (e) => {
      held = false;
      if (e.button !== 0) return;
      const x = e.clientX;
      const y = e.clientY;
      timer = window.setTimeout(() => {
        held = true;
        this.callbacks.onHold(target, { x, y });
      }, HOLD_MS);
    });
    const stop = (): void => window.clearTimeout(timer);
    label.addEventListener('pointerup', stop);
    label.addEventListener('pointerleave', stop);
    label.addEventListener('pointercancel', stop);
    label.addEventListener('click', (e) => {
      if (!held) this.callbacks.onTap(target, e.shiftKey || e.ctrlKey || e.metaKey);
    });
    label.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      window.clearTimeout(timer);
      if (!held) this.callbacks.onHold(target, { x: e.clientX, y: e.clientY });
    });
  }

  /** What lies under a screen point: the nearest ship, else location, else the ecliptic. */
  private resolve(clientX: number, clientY: number): PickTarget {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const screenDistance = (world: THREE.Vector3): number | null => {
      const v = world.clone().project(this.camera);
      if (v.z > 1 || v.z < -1) return null;
      const x = (v.x * 0.5 + 0.5) * rect.width;
      const y = (-v.y * 0.5 + 0.5) * rect.height;
      return Math.hypot(x - sx, y - sy);
    };

    let ship: { id: number; d: number } | null = null;
    for (const [id, view] of this.ships) {
      if (!view.group.visible) continue;
      const d = screenDistance(view.group.position);
      if (d !== null && d <= SHIP_PICK_PX && (!ship || d < ship.d)) ship = { id, d };
    }
    if (ship) return { kind: 'ship', id: ship.id };

    let node: { id: string; d: number } | null = null;
    for (const [id, view] of this.nodes) {
      if (!view.group.visible) continue;
      const d = screenDistance(view.group.position);
      if (d !== null && d <= NODE_PICK_PX && (!node || d < node.d)) node = { id, d };
    }
    if (node) return { kind: 'node', id: node.id };

    const ndc = new THREE.Vector2((sx / rect.width) * 2 - 1, -(sy / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return { kind: 'none' };
    // Back to sim units, kept inside the charted Shelf.
    hit.divideScalar(WORLD);
    const r = Math.hypot(hit.x, hit.z);
    if (r > SPACE_RADIUS - 1) hit.multiplyScalar((SPACE_RADIUS - 2) / r);
    return { kind: 'space', point: { x: Math.round(hit.x), y: 0, z: Math.round(hit.z) } };
  }

  /** Flash a marker where an order was given. */
  mark(point: Point): void {
    this.ping.position.copy(toVec(point)).add(new THREE.Vector3(0, 0.3, 0));
    this.pingAt = performance.now();
  }

  /* ---------------------------------------------------------------- scene */

  /** Faint range rings and bearing ticks on the ecliptic plane. */
  private buildEcliptic(): void {
    const material = new THREE.LineBasicMaterial({ color: 0x4a5a6a, transparent: true, opacity: 0.2, depthWrite: false });
    for (const radius of [60 * WORLD, 120 * WORLD, 180 * WORLD, 240 * WORLD]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 180; i += 1) {
        const a = (i / 180) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
      }
      this.scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), material));
    }
    const ticks: THREE.Vector3[] = [];
    for (let i = 0; i < 72; i += 1) {
      const a = (i / 72) * Math.PI * 2;
      const inner = (i % 6 === 0 ? 232 : 237) * WORLD;
      ticks.push(new THREE.Vector3(Math.cos(a) * inner, 0, Math.sin(a) * inner));
      ticks.push(new THREE.Vector3(Math.cos(a) * 240 * WORLD, 0, Math.sin(a) * 240 * WORLD));
    }
    this.scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), material));
  }

  private buildNode(def: NodeDef): void {
    const group = new THREE.Group();
    group.position.copy(nodeVec(def.id));
    this.scene.add(group);

    const marker = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.reticle,
        color: new THREE.Color(KIND_COLOR[def.kind]),
        transparent: true,
        opacity: 0.8,
        depthTest: false,
        sizeAttenuation: false,
      }),
    );
    marker.scale.setScalar(0.06);
    marker.renderOrder = 4;
    group.add(marker);

    // Tether to the ecliptic so height above the plane is legible.
    if (Math.abs(def.y) > 1) {
      group.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -def.y * WORLD, 0)]),
          new THREE.LineBasicMaterial({ color: 0x5a6a7a, transparent: true, opacity: 0.35 }),
        ),
      );
    }

    const extra = def.id === 'tallow' ? null : buildScenery(def.id);
    if (extra) {
      extra.scale.setScalar(SITE_SCALE);
      group.add(extra);
    }

    const label = document.createElement('div');
    label.className = 'map-label node';
    this.bindLabel(label, { kind: 'node', id: def.id });
    this.labelLayer.appendChild(label);

    this.nodes.set(def.id, { group, marker, label, signature: '', extra });
  }

  private rebuildStation(state: GameState): void {
    const levels: Record<string, number> = {};
    for (const [key, mod] of Object.entries(state.station.modules)) levels[key] = mod.level;
    // Built modules, drawn from Blender pieces once the core and each piece are loaded.
    const built = Object.keys(levels).filter((k) => (levels[k] ?? 0) > 0).sort();
    const core = modelReady('station-core');
    const pieces = core ? built.filter((k) => modelReady(`station-${k}`)) : [];
    const signature = `${built.map((k) => `${k}${levels[k]}`).join('.')}|${core ? pieces.join(',') : 'procedural'}`;
    if (signature === this.stationSignature) return;
    this.stationSignature = signature;
    this.scene.remove(this.station);
    if (!this.station.userData['shared']) {
      this.station.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.station = core ? this.modelStation(pieces) : buildStation(levels);
    this.station.scale.setScalar(SITE_SCALE);
    this.station.position.copy(nodeVec(state.station.node));
    this.scene.add(this.station);
  }

  /** Tallow from the Blender pieces: the hub and ring, plus one piece per built module. */
  private modelStation(pieces: readonly string[]): THREE.Group {
    const g = new THREE.Group();
    // Geometry is shared with the loaded originals: never dispose it.
    g.userData['shared'] = true;
    for (const id of ['station-core', ...pieces.map((k) => `station-${k}`)]) {
      const part = modelCopy(id);
      if (part) g.add(part);
    }
    return g;
  }

  /** One orbiting group of hostile craft per held location. */
  private ensurePickets(state: GameState): void {
    for (const [node, force] of Object.entries(state.hostiles)) {
      const modelId = force.doctrine ? `hostile-${force.doctrine}` : '';
      const glb = modelId ? modelReady(modelId) : false;
      const have = this.pickets.get(node);
      if (have && have.userData['glb'] !== glb) {
        this.scene.remove(have);
        this.pickets.delete(node);
      }
      if (this.pickets.has(node) || !state.nodes[node]?.discovered) continue;
      const covenant = force.name.toLowerCase().includes('covenant');
      const g = new THREE.Group();
      const body = new THREE.MeshStandardMaterial({
        color: covenant ? 0xe8e2d0 : 0x4a3a34,
        metalness: 0.8,
        roughness: 0.35,
      });
      const light = new THREE.MeshBasicMaterial({
        color: new THREE.Color(covenant ? 0xffc04a : 0xff4a2a).multiplyScalar(5),
      });
      const count = Math.min(9, 3 + Math.floor(force.strength / 150));
      for (let i = 0; i < count; i += 1) {
        const model = glb ? modelCopy(modelId) : null;
        if (model) {
          model.userData = { phase: (i * Math.PI * 2) / count, lift: (i % 3) - 1 };
          g.add(model);
          continue;
        }
        const craft = new THREE.Group();
        const dart = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4.6, 5), body);
        dart.rotation.x = Math.PI / 2;
        const wing = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 1.2), body);
        wing.position.z = -1.2;
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 4), light);
        eye.position.z = -2.3;
        craft.add(dart, wing, eye);
        craft.userData = { phase: (i * Math.PI * 2) / count, lift: (i % 3) - 1 };
        g.add(craft);
      }
      g.position.copy(nodeVec(node));
      g.userData['glb'] = glb;
      this.scene.add(g);
      this.pickets.set(node, g);
    }
    for (const [node, g] of this.pickets) {
      if (state.hostiles[node]) continue;
      this.scene.remove(g);
      this.pickets.delete(node);
    }
  }

  /* ---------------------------------------------------------------- ships */

  private ensureShip(ship: ShipInstance): ShipView {
    const existing = this.ships.get(ship.id);
    const def = HULL_BY_ID[ship.hull];
    const glb = def ? modelReady(def.id) : false;
    if (existing && existing.hull === ship.hull && existing.glb === glb) return existing;
    if (existing) {
      // Hull changed, or its model just arrived: rebuild in place.
      this.scene.remove(existing.group, existing.route, existing.dest);
      existing.label.remove();
      this.ships.delete(ship.id);
    }

    const group = new THREE.Group();
    const loaded = def && glb ? modelCopy(def.id) : null;
    const model = def ? (loaded ? rigHull(loaded, exhaustMaterial(def.manufacturer)) : buildHull(def)) : new THREE.Group();
    if (def) model.scale.setScalar(hullScale(def));
    group.add(model);

    // Hulls are small against a system hundreds of units across, so each ship
    // also carries a marker that holds a constant size on screen.
    const marker = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.chevron, color: 0xece4d2, sizeAttenuation: false, depthTest: false, transparent: true }),
    );
    marker.scale.setScalar(0.022);
    marker.position.y = 7;
    marker.renderOrder = 6;
    group.add(marker);
    this.scene.add(group);

    const route = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineBasicMaterial({ color: SIGNAL.clone().multiplyScalar(1.3), transparent: true, opacity: 0.55 }),
    );
    route.frustumCulled = false;
    route.visible = false;
    this.scene.add(route);

    const dest = new THREE.Mesh(
      new THREE.RingGeometry(2.2 * SITE_SCALE, 2.7 * SITE_SCALE, 32),
      new THREE.MeshBasicMaterial({ color: SIGNAL.clone().multiplyScalar(1.4), transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }),
    );
    dest.rotation.x = -Math.PI / 2;
    dest.visible = false;
    this.scene.add(dest);

    const label = document.createElement('div');
    label.className = 'map-label ship';
    label.textContent = ship.name;
    this.bindLabel(label, { kind: 'ship', id: ship.id });
    this.labelLayer.appendChild(label);

    const view: ShipView = {
      group,
      model,
      marker,
      label,
      route,
      dest,
      last: existing ? existing.last.clone() : new THREE.Vector3(Number.NaN, 0, 0),
      hull: ship.hull,
      glb: loaded !== null,
    };
    this.ships.set(ship.id, view);
    return view;
  }

  /** Where a ship should be drawn at fractional display time `clock`. */
  shipPosition(state: GameState, ship: ShipInstance, clock: number): THREE.Vector3 {
    const lift = new THREE.Vector3(0, 3, 0);
    const job = ship.job;
    if (job.kind === 'travelling') {
      // Linear, exactly as the rules move it, so a redirect never jumps.
      const from = (job.fromAt ? toVec(job.fromAt) : nodeVec(job.from)).add(lift);
      const to = (job.toAt ? toVec(job.toAt) : nodeVec(job.to)).add(lift);
      const span = Math.max(1, job.arrivesAt - job.departedAt);
      const t = Math.min(1, Math.max(0, (clock - job.departedAt) / span));
      return from.lerp(to, t);
    }
    if (ship.node === SPACE && ship.at) {
      // Ships holding at the same point spread out a little.
      const at = ship.at;
      const here = state.ships
        .filter((s) => s.node === SPACE && s.at && s.at.x === at.x && s.at.y === at.y && s.at.z === at.z)
        .sort((a, b) => a.id - b.id);
      const slot = Math.max(0, here.findIndex((s) => s.id === ship.id));
      const offset = slot === 0 ? new THREE.Vector3() : new THREE.Vector3(Math.cos(slot * 2.1) * 20, 0, Math.sin(slot * 2.1) * 20);
      return toVec(at).add(lift).add(offset);
    }

    const stationed = state.ships
      .filter((s) => s.node === ship.node && s.job.kind !== 'travelling')
      .sort((a, b) => a.id - b.id);
    const slot = Math.max(0, stationed.findIndex((s) => s.id === ship.id));
    const centre = nodeVec(ship.node);
    const ringOffset = (angle: number, radius: number, lift: number): THREE.Vector3 =>
      centre.clone().add(new THREE.Vector3(Math.cos(angle) * radius, lift, Math.sin(angle) * radius));

    switch (job.kind) {
      // Radii clear the scenery, which sits at SITE_SCALE; hulls keep their own size.
      case 'mining':
        return ringOffset(clock * 0.05 + slot * 2.2, 9 * 4, 1.5);
      case 'surveying':
        return ringOffset(clock * 0.04 + slot * 2.2, 17 * 4, 5);
      case 'engaged':
        return ringOffset(clock * 0.22 + slot * 2.2, 13 * 4, 2 + Math.sin(clock * 0.9) * 2);
      case 'activity':
        return ringOffset(clock * 0.07 + slot * 2.2, 14 * 4, 3 + Math.sin(clock * 0.3 + slot) * 1.5);
      case 'idle':
        return ringOffset(0.7 + slot * 1.1, ship.node === 'tallow' ? 24 * 5 : 15 * 4, 3 + (slot % 3) * 2.2);
    }
  }

  /* ---------------------------------------------------------------- frame */

  private lenses: Lenses = { ...DEFAULT_LENSES };

  setLenses(lenses: Lenses): void {
    this.lenses = { ...lenses };
    // Labels rebuild on their next frame.
    for (const view of this.nodes.values()) view.signature = '';
  }

  frame(state: GameState, clock: number, focus: ViewFocus): void {
    this.rebuildStation(state);
    this.ensurePickets(state);

    const spin = this.station.getObjectByName('spin');
    if (spin) spin.rotation.y = clock * 0.02;
    const ring = this.station.getObjectByName('ring');
    if (ring && ring !== spin) ring.rotation.y = clock * 0.03;
    this.life.watchStation(this.station);
    this.life.update(clock, this.camera, nodeVec(state.station.node), (el, at, dx, dy) => this.place(el, at, dx, dy));

    // Nodes.
    for (const def of NODES) {
      const view = this.nodes.get(def.id);
      const live = state.nodes[def.id];
      if (!view || !live) continue;
      view.group.visible = live.discovered;
      view.label.style.display = live.discovered ? '' : 'none';
      if (!live.discovered) continue;

      const selected = focus.selectedNode === def.id || focus.previewTo === def.id;
      view.marker.material.opacity = selected ? 1 : 0.62;
      view.marker.scale.setScalar(selected ? 0.074 + Math.sin(clock * 3) * 0.003 : 0.056);
      view.marker.material.rotation = selected ? clock * 0.25 : 0;

      const shipsHere = state.ships.filter((s) => s.node === def.id && s.job.kind !== 'travelling').length;
      const hostile = state.hostiles[def.id] !== undefined;
      const lens = this.lenses;
      const force = state.hostiles[def.id];
      const miners = lens.yields ? state.ships.filter((s) => s.job.kind === 'mining' && s.job.node === def.id).length : 0;
      const deposit = lens.yields
        ? Object.entries(live.deposit)
            .filter(([, v]) => (v ?? 0) > 0)
            .map(([k, v]) => `${RES_SHORT[k] ?? k} ${Math.round((v ?? 0) / 100) / 10}k`)
            .join(' · ')
        : '';
      const signature = `${selected}|${shipsHere}|${hostile}|${live.surveyed}|${lens.yields ? `${deposit}|${miners}` : ''}|${lens.danger ? `d${force?.strength ?? 0}` : ''}`;
      if (signature !== view.signature) {
        view.signature = signature;
        view.label.classList.toggle('selected', selected);
        view.label.classList.toggle('hostile', hostile);
        view.label.classList.toggle('lens-quiet', lens.danger && !hostile);
        view.label.innerHTML = '';
        const name = document.createElement('b');
        name.textContent = def.name;
        const kind = document.createElement('span');
        const parts = [KIND_LABEL[def.kind]];
        if (hostile) parts.push('hostile');
        if (live.surveyed) parts.push('surveyed');
        if (shipsHere) parts.push(`${shipsHere} ship${shipsHere > 1 ? 's' : ''}`);
        kind.textContent = parts.join(', ');
        view.label.append(name, kind);
        if (lens.yields && (deposit || miners)) {
          const y = document.createElement('em');
          y.className = 'lens-yield';
          y.textContent = `${deposit || 'worked out'}${miners ? ` · ${miners} mining` : ''}`;
          view.label.append(y);
        }
        if (lens.danger && force) {
          const d = document.createElement('em');
          d.className = 'lens-danger';
          d.textContent = `Strength ${force.strength}${force.doctrine ? ` · ${force.doctrine}` : ''}${force.incursion ? ' · incursion' : ''}`;
          view.label.append(d);
        }
      }
      this.place(view.label, view.group.position, 0, -44);

      const extra = view.extra;
      if (!extra) continue;
      if (def.id === 'needle') extra.getObjectByName('tip')?.scale.setScalar(7 + Math.sin(clock * 2.4) * 3);
      if (def.id === 'breakers') {
        const torch = extra.getObjectByName('torch');
        const glow = extra.getObjectByName('torchglow');
        const on = Math.sin(clock * 1.3) > -0.2 ? 0.4 + Math.abs(Math.sin(clock * 23)) : 0;
        torch?.scale.setScalar(on);
        if (glow && torch) {
          glow.position.copy(torch.position);
          glow.scale.setScalar(on * 9);
        }
      }
      if (def.id === 'lantern') extra.getObjectByName('lamp')?.scale.setScalar(6 + Math.sin(clock * 1.2) * 2.5);
      if (def.id === 'countinghouse') {
        const ring = extra.getObjectByName('ring');
        if (ring) ring.rotation.z = clock * 0.05;
      }
      if (def.id === 'deepwell') {
        const strip = extra.getObjectByName('strip');
        if (strip) strip.visible = Math.floor(clock * 0.5) % 2 === 0;
      }
      if (def.id === 'quietus') {
        const core = extra.getObjectByName('core');
        if (core) core.rotation.y = clock * 0.1;
        const cage = extra.getObjectByName('cage');
        if (cage) cage.rotation.set(clock * 0.07, -clock * 0.12, 0);
        extra.getObjectByName('halo')?.scale.setScalar(24 + Math.sin(clock * 0.8) * 5);
      }
    }

    for (const [node, g] of this.pickets) {
      // Craft drop out of the formation as the force is worn down.
      const force = state.hostiles[node];
      const alive = force ? Math.max(1, Math.ceil((g.children.length * force.strength) / Math.max(1, force.full ?? force.strength))) : 0;
      g.children.forEach((craft, i) => {
        const data = craft.userData as { phase: number; lift: number };
        const a = clock * 0.12 + data.phase;
        craft.visible = i < alive;
        craft.position.set(Math.cos(a) * 20 * 3, Math.sin(a * 2) * 3 + data.lift * 2.5, Math.sin(a) * 20 * 3);
        craft.rotation.y = -a;
      });
    }

    // Fleet labels: zoomed out, each cluster of a fleet's ships (same place or
    // same leg) is named once, on its flagship if it is there, else its lowest hull.
    const fleetOfShip = new Map<number, { name: string; key: string }>();
    const clusterLead = new Map<string, number>();
    for (const [fid, fleet] of Object.entries(state.fleets ?? {})) {
      for (const id of fleet.ships) {
        const ship = state.ships.find((s) => s.id === id);
        if (!ship) continue;
        const where =
          ship.job.kind === 'travelling'
            ? `>${ship.job.to}${ship.job.toAt ? `@${ship.job.toAt.x},${ship.job.toAt.z}` : ''}`
            : `${ship.node}${ship.at ? `@${ship.at.x},${ship.at.z}` : ''}`;
        const key = `${fid}|${where}`;
        fleetOfShip.set(id, { name: fleet.name, key });
        const lead = clusterLead.get(key);
        if (lead === undefined || id === fleet.flagship) clusterLead.set(key, id);
      }
    }

    // Ships.
    const seen = new Set<number>();
    let flashNode: string | null = null;
    let fighter: THREE.Vector3 | null = null;
    for (const ship of state.ships) {
      seen.add(ship.id);
      const view = this.ensureShip(ship);
      const pos = this.shipPosition(state, ship, clock);

      if (Number.isNaN(view.last.x)) view.last.copy(pos).add(new THREE.Vector3(0, 0, -1));
      const moved = pos.clone().sub(view.last);
      view.group.position.copy(pos);
      if (moved.lengthSq() > 1e-6) {
        view.group.lookAt(pos.clone().add(moved.normalize()));
        view.last.copy(pos);
      }

      view.model.visible = this.camera.position.distanceTo(pos) < MODEL_LOD;
      const throttle =
        ship.job.kind === 'travelling' ? 1 : ship.job.kind === 'idle' ? 0 : ship.job.kind === 'engaged' ? 0.8 : 0.3;
      setThrottle(view.model, throttle, Math.sin(clock * 31 + ship.id) * 0.5 + 0.5);

      if (ship.job.kind === 'travelling') {
        const end = ship.job.toAt ? toVec(ship.job.toAt) : nodeVec(ship.job.to);
        // The current leg, then every queued leg after it.
        const course = [pos, end.clone().add(new THREE.Vector3(0, 3, 0))];
        for (const w of ship.queue ?? []) course.push(('to' in w ? nodeVec(w.to) : toVec(w.at)).add(new THREE.Vector3(0, 3, 0)));
        view.route.geometry.setFromPoints(course);
        view.route.visible = this.lenses.routes || focus.selectedShip === ship.id;
        view.dest.visible = ship.job.to === SPACE;
        if (view.dest.visible) {
          view.dest.position.copy(end).add(new THREE.Vector3(0, 0.2, 0));
          view.dest.scale.setScalar(1 + Math.sin(clock * 3 + ship.id) * 0.08);
        }
      } else {
        view.route.visible = false;
        view.dest.visible = false;
      }
      if (ship.job.kind === 'engaged') {
        flashNode = ship.job.node;
        fighter = pos.clone();
      }

      const isSelected = focus.selectedShip === ship.id;
      const inGroup = isSelected || focus.group.includes(ship.id);
      view.marker.material.color.set(inGroup ? 0x6fd6e6 : 0xece4d2);
      view.label.classList.toggle('selected', isSelected);
      const member = fleetOfShip.get(ship.id);
      const asFleet = member !== undefined && !isSelected && this.camera.position.distanceTo(pos) > FLEET_LABEL_LOD;
      const text = `${asFleet && member ? member.name : ship.name}${this.ownTag ? ` [${this.ownTag}]` : ''}`;
      if (view.label.textContent !== text) view.label.textContent = text;
      view.label.classList.toggle('fleet', asFleet);
      // Ships idling at the anchorage are summarised by the station label, and
      // a fleet's cluster by its lead's label when far out.
      const docked = ship.job.kind === 'idle' && ship.node === state.station.node;
      const shadowed = asFleet && member !== undefined && clusterLead.get(member.key) !== ship.id;
      if ((docked && !isSelected) || shadowed) view.label.style.visibility = 'hidden';
      else this.place(view.label, pos, 0, 26);
    }
    for (const [id, view] of this.ships) {
      if (seen.has(id)) continue;
      this.scene.remove(view.group, view.route, view.dest);
      view.label.remove();
      this.ships.delete(id);
    }

    this.drawPresence();

    // Selection reticle and order preview.
    const selected = state.ships.find((s) => s.id === focus.selectedShip);
    if (selected) {
      const pos = this.shipPosition(state, selected, clock);
      this.selection.visible = true;
      this.selection.position.copy(pos);
      this.selection.scale.setScalar(0.05 + Math.sin(clock * 4) * 0.002);
      this.selection.material.rotation = -clock * 0.4;
      if (focus.previewTo && state.nodes[focus.previewTo]?.discovered) {
        this.preview.geometry.setFromPoints([pos, nodeVec(focus.previewTo).add(new THREE.Vector3(0, 3, 0))]);
        this.preview.computeLineDistances();
        this.preview.visible = true;
      } else {
        this.preview.visible = false;
      }
    } else {
      this.selection.visible = false;
      this.preview.visible = false;
    }

    const picket = flashNode ? this.pickets.get(flashNode) : undefined;
    const targets = picket ? picket.children.filter((c) => c.visible) : [];
    if (flashNode && fighter && picket && targets.length > 0) {
      const positions = this.tracers.geometry.getAttribute('position') as THREE.BufferAttribute;
      const colors = this.tracers.geometry.getAttribute('color') as THREE.BufferAttribute;
      const world = new THREE.Vector3();
      let burst: THREE.Vector3 | null = null;
      for (let i = 0; i < TRACERS; i += 1) {
        // Each tracer lives for a fraction of its own short cycle.
        const cycle = clock * (2.6 + i * 0.23) + i * 0.71;
        const phase = cycle - Math.floor(cycle);
        const shot = Math.floor(cycle);
        const target = targets[(shot * 7 + i * 3) % targets.length];
        const live = phase < 0.3 && target !== undefined;
        if (live && target) {
          world.copy(target.position).add(picket.position);
          const outgoing = i % 2 === 0;
          const from = outgoing ? fighter : world;
          const to = outgoing ? world : fighter;
          // Draw a short streak travelling along the line of fire.
          const head = Math.min(1, phase / 0.3 + 0.25);
          const tail = Math.max(0, head - 0.3);
          positions.setXYZ(i * 2, from.x + (to.x - from.x) * tail, from.y + (to.y - from.y) * tail, from.z + (to.z - from.z) * tail);
          positions.setXYZ(i * 2 + 1, from.x + (to.x - from.x) * head, from.y + (to.y - from.y) * head, from.z + (to.z - from.z) * head);
          const c = outgoing ? [1.2, 3.2, 3.8] : [3.8, 1.3, 0.5];
          colors.setXYZ(i * 2, (c[0] ?? 1) * 0.2, (c[1] ?? 1) * 0.2, (c[2] ?? 1) * 0.2);
          colors.setXYZ(i * 2 + 1, c[0] ?? 1, c[1] ?? 1, c[2] ?? 1);
          if (outgoing && phase > 0.2) burst = world.clone();
        } else {
          positions.setXYZ(i * 2, 0, 0, 0);
          positions.setXYZ(i * 2 + 1, 0, 0, 0);
        }
      }
      positions.needsUpdate = true;
      colors.needsUpdate = true;
      this.tracers.visible = true;
      this.flash.visible = burst !== null;
      if (burst) {
        this.flash.position.copy(burst);
        this.flash.scale.setScalar(5 + Math.abs(Math.sin(clock * 37)) * 9);
      }
    } else {
      this.tracers.visible = false;
      this.flash.visible = false;
    }

    if (this.pingAt >= 0) {
      const age = (performance.now() - this.pingAt) / 700;
      if (age >= 1) {
        this.pingAt = -1;
        this.ping.visible = false;
      } else {
        this.ping.visible = true;
        this.ping.scale.setScalar((2 + age * 9) * SITE_SCALE);
        (this.ping.material as THREE.MeshBasicMaterial).opacity = 1 - age;
      }
    }

    if (this.focusTarget) {
      this.controls.target.lerp(this.focusTarget, 0.08);
      if (this.controls.target.distanceTo(this.focusTarget) < 0.5) this.focusTarget = null;
    }
    this.controls.update();

    // The sky and star sit at infinity: they follow the camera.
    this.sky.position.copy(this.camera.position);
    this.sun.position.copy(this.camera.position).addScaledVector(SUN, 3600 * WORLD);
    this.giant.update(clock, this.camera);

    if (this.quality === 'performance') this.renderer.render(this.scene, this.camera);
    else this.composer.render();
  }


  /* ------------------------------------------------------------- presence */

  /** The alliance tag shown after the player's own ship and fleet names. Read-only here. */
  setOwnTag(tag: string | null): void {
    this.ownTag = tag && tag.length ? tag : null;
  }

  /**
   * Other players' fleets, from `/api/social/presence`. One ghost per fleet
   * entry: open-space entries sit where the feed puts them, entries at a
   * location are spread on a ring outside the player's own berths, by index,
   * so they never stack on the station. Called whenever the feed changes;
   * cheap when it has not.
   */
  setPresence(list: readonly PresenceView[]): void {
    const keep = new Set<string>();
    const ringSlot = new Map<string, number>();
    const lift = new THREE.Vector3(0, 6, 0);
    for (const player of list) {
      const friend = player.friend === true;
      player.fleets.forEach((fleet, i) => {
        const key = `${player.name}#${i}`;
        keep.add(key);
        let ghost = this.presence.get(key);
        if (!ghost) {
          ghost = this.buildGhost(player.name);
          this.presence.set(key, ghost);
        }

        let pos: THREE.Vector3;
        let heading: THREE.Vector3 | null = null;
        if (fleet.at) {
          pos = toVec(fleet.at).add(lift);
          if (fleet.travelling) {
            // Two sightings give the true heading; until then the fleet is
            // assumed to be leaving the nearest location.
            const prev = this.ghostLast.get(key);
            if (prev && (prev.x !== fleet.at.x || prev.y !== fleet.at.y || prev.z !== fleet.at.z)) {
              heading = toVec(fleet.at).sub(toVec(prev)).normalize();
            } else {
              let nearest: THREE.Vector3 | null = null;
              let best = Infinity;
              for (const def of NODES) {
                const d = nodeVec(def.id).distanceTo(pos);
                if (d < best) {
                  best = d;
                  nearest = nodeVec(def.id);
                }
              }
              heading = nearest ? pos.clone().sub(nearest).setY(0).normalize() : new THREE.Vector3(1, 0, 0);
              if (heading.lengthSq() < 0.5) heading.set(1, 0, 0);
            }
            this.ghostLast.set(key, { ...fleet.at });
          } else {
            this.ghostLast.delete(key);
          }
        } else {
          const slot = ringSlot.get(fleet.node) ?? 0;
          ringSlot.set(fleet.node, slot + 1);
          const angle = slot * 2.399 + hashName(player.name) * Math.PI * 2;
          const radius = (fleet.node === 'tallow' ? 30 * 5 : 32 * 4);
          pos = nodeVec(fleet.node).add(new THREE.Vector3(Math.cos(angle) * radius, 6 + (slot % 3) * 2, Math.sin(angle) * radius));
          this.ghostLast.delete(key);
        }
        ghost.group.position.copy(pos);
        ghost.travelling = fleet.travelling && heading !== null;
        if (heading) {
          ghost.stub.geometry.setFromPoints([pos, pos.clone().addScaledVector(heading, GHOST_STUB)]);
          ghost.stub.computeLineDistances();
        }

        if (ghost.friend !== friend) {
          ghost.friend = friend;
          const colour = friend ? GHOST_FRIEND : GHOST_STRANGER;
          ghost.marker.material.color.set(colour);
          (ghost.stub.material as THREE.LineDashedMaterial).color.set(colour);
          ghost.label.classList.toggle('friend', friend);
        }
        ghost.label.classList.toggle('travelling', ghost.travelling);
        const text = `${player.name}${player.tag ? ` [${player.tag}]` : ''} · ${fleet.ships} ${fleet.ships === 1 ? 'ship' : 'ships'}`;
        if (ghost.text !== text) {
          ghost.text = text;
          ghost.label.textContent = text;
        }
      });
    }
    for (const [key, ghost] of this.presence) {
      if (keep.has(key)) continue;
      this.scene.remove(ghost.group, ghost.stub);
      ghost.stub.geometry.dispose();
      (ghost.stub.material as THREE.Material).dispose();
      ghost.marker.material.dispose();
      ghost.label.remove();
      this.presence.delete(key);
      this.ghostLast.delete(key);
    }
  }

  private buildGhost(name: string): GhostView {
    const group = new THREE.Group();
    const marker = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.chevron, color: GHOST_STRANGER, sizeAttenuation: false, depthTest: false, transparent: true, opacity: 0.55 }),
    );
    marker.scale.setScalar(0.017);
    marker.renderOrder = 3;
    group.add(marker);
    this.scene.add(group);

    const stub = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
      new THREE.LineDashedMaterial({ color: GHOST_STRANGER, dashSize: 1.1 * SITE_SCALE, gapSize: 0.7 * SITE_SCALE, transparent: true, opacity: 0.6, depthWrite: false }),
    );
    stub.frustumCulled = false;
    stub.visible = false;
    this.scene.add(stub);

    // The label is the only interactive part, and a tap opens the profile:
    // ghosts are never picked by `resolve()` and have no hold menu.
    const label = document.createElement('div');
    label.className = 'map-label other';
    label.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onProfile(name);
    });
    label.addEventListener('contextmenu', (e) => e.preventDefault());
    this.labelLayer.appendChild(label);

    return { group, marker, stub, label, travelling: false, friend: false, text: '' };
  }

  /** Per frame: labels follow their markers; beyond MODEL_LOD only the sprite and label remain. */
  private drawPresence(): void {
    for (const ghost of this.presence.values()) {
      ghost.group.visible = this.lenses.players;
      ghost.label.style.display = this.lenses.players ? '' : 'none';
      if (!this.lenses.players) continue;
      const near = this.camera.position.distanceTo(ghost.group.position) < MODEL_LOD;
      ghost.stub.visible = ghost.travelling && near;
      this.place(ghost.label, ghost.group.position, 0, 22);
    }
  }

  /** Position an HTML label over a world point, hiding it behind the camera. */
  private place(el: HTMLElement, world: THREE.Vector3, dx: number, dy: number): void {
    const v = world.clone().project(this.camera);
    if (v.z > 1 || v.z < -1) {
      el.style.visibility = 'hidden';
      return;
    }
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const x = (v.x * 0.5 + 0.5) * w + dx;
    const y = (-v.y * 0.5 + 0.5) * h + dy;
    el.style.visibility = 'visible';
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
  }

  /** Closest zoom for what is in focus: a station is framed from outside its ring, a hull from close by. */
  private static readonly NEAR_SITE = 160;
  private static readonly NEAR_SHIP = 18;

  focusOn(nodeId: string): void {
    if (!NODE_BY_ID[nodeId]) return;
    this.focusTarget = nodeVec(nodeId);
    this.controls.minDistance = SystemView.NEAR_SITE;
  }

  focusPoint(point: Point): void {
    this.focusTarget = toVec(point);
    this.controls.minDistance = SystemView.NEAR_SHIP;
  }

  /** Centre the camera on a ship where it is drawn now. */
  focusShip(id: number): void {
    const view = this.ships.get(id);
    if (view) {
      this.focusTarget = view.group.position.clone();
      this.controls.minDistance = SystemView.NEAR_SHIP;
    }
  }

  /** Slow orbit for the title screen. */
  setCinematic(on: boolean): void {
    this.controls.autoRotate = on;
  }

  /** Peoples whose ships are at one of these places now. */
  peoplesAt(places: ReadonlySet<string>): string[] {
    return this.life.seenAt(places);
  }

  /** Where each people's ships are dwelling now. */
  peoplesWhereabouts(): Record<string, string[]> {
    return this.life.whereabouts();
  }

  setQuality(quality: Quality): void {
    this.life.setQuality(quality);
    this.quality = quality;
    this.resize();
  }

  /** Read-only snapshot for the console debug handle. */
  debug(): Record<string, unknown> {
    return {
      camera: this.camera.position.toArray().map((v) => Math.round(v)),
      target: this.controls.target.toArray().map((v) => Math.round(v)),
      station: this.station.position.toArray(),
      stationChildren: this.station.children.length,
      stationVisible: this.station.visible,
      ships: [...this.ships.values()].map((v) => ({ pos: v.group.position.toArray().map((n) => Math.round(n)), model: v.model.visible, label: v.label.style.visibility, text: v.label.textContent })),
      ghosts: [...this.presence.entries()].map(([key, g]) => ({ key, pos: g.group.position.toArray().map((n) => Math.round(n)), text: g.text, friend: g.friend, travelling: g.travelling, stub: g.stub.visible, label: g.label.style.visibility })),
      labels: [...this.nodes.values()].map((n) => `${n.label.textContent?.slice(0, 12)}:${n.label.style.visibility}/${n.label.style.display}`),
    };
  }

  /** Pixels actually being rendered, for the settings readout. */
  renderSize(): { width: number; height: number } {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    return { width: Math.round(size.x), height: Math.round(size.y) };
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    let ratio: number;
    if (this.quality === 'performance') ratio = Math.min(dpr, 1);
    else if (this.quality === 'high') ratio = Math.min(dpr, 2);
    // Ultra: at least native, and supersampled up to a 3840-pixel-wide frame.
    else ratio = Math.min(4, Math.max(dpr, 3840 / w));

    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
