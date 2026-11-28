import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HULL_BY_ID, NODES, NODE_BY_ID } from '../content';
import type { NodeDef } from '../content/types';
import type { GameState, ShipInstance } from '../sim/types';
import { buildHull, hullScale, setThrottle } from './hulls';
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

export interface ViewCallbacks {
  onPickShip(id: number): void;
  onPickNode(id: string): void;
  onPickNothing(): void;
}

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
const GIANT_POS = new THREE.Vector3(-70, -40, -150);
const SIGNAL = new THREE.Color(0x6fd6e6);
const TRACERS = 10;

function nodeVec(id: string): THREE.Vector3 {
  const n = NODE_BY_ID[id];
  return n ? new THREE.Vector3(n.x, n.y, n.z) : new THREE.Vector3();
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
  last: THREE.Vector3;
  hull: string;
}

interface NodeView {
  group: THREE.Group;
  marker: THREE.Sprite;
  label: HTMLDivElement;
  pick: THREE.Mesh;
  signature: string;
  extra: THREE.Object3D | null;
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
  private readonly shipPicks: THREE.Object3D[] = [];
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
  private down: { x: number; y: number } | null = null;
  private quality: Quality = 'high';

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly labelLayer: HTMLElement,
    private readonly callbacks: ViewCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x020305);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 14000);
    this.camera.position.set(-10, 215, 335);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, -6);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 16;
    this.controls.maxDistance = 760;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.autoRotateSpeed = 0.28;
    this.controls.addEventListener('start', () => {
      this.focusTarget = null;
    });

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
    key.position.copy(SUN).multiplyScalar(500);
    this.scene.add(key);
    this.scene.add(new THREE.HemisphereLight(0x2f4658, 0x090706, 0.55));
    const bounce = new THREE.DirectionalLight(0x5f8fb0, 0.5);
    bounce.position.copy(GIANT_POS);
    this.scene.add(bounce);

    this.sky = createSky();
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
    this.sun.scale.setScalar(900);
    this.scene.add(this.sun);

    this.giant = createGiant(55, SUN);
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
        dashSize: 3.5,
        gapSize: 2.5,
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

    canvas.addEventListener('pointerdown', (e) => {
      this.down = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', (e) => {
      const d = this.down;
      this.down = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
      this.pick(e.clientX, e.clientY);
    });

    this.resize();
  }

  /* ---------------------------------------------------------------- scene */

  /** Faint range rings and bearing ticks on the ecliptic plane. */
  private buildEcliptic(): void {
    const material = new THREE.LineBasicMaterial({ color: 0x4a5a6a, transparent: true, opacity: 0.2, depthWrite: false });
    for (const radius of [60, 120, 180, 240]) {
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
      const inner = i % 6 === 0 ? 232 : 237;
      ticks.push(new THREE.Vector3(Math.cos(a) * inner, 0, Math.sin(a) * inner));
      ticks.push(new THREE.Vector3(Math.cos(a) * 240, 0, Math.sin(a) * 240));
    }
    this.scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ticks), material));
  }

  private buildNode(def: NodeDef): void {
    const group = new THREE.Group();
    group.position.set(def.x, def.y, def.z);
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
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -def.y, 0)]),
          new THREE.LineBasicMaterial({ color: 0x5a6a7a, transparent: true, opacity: 0.35 }),
        ),
      );
    }

    const pick = new THREE.Mesh(new THREE.SphereGeometry(13, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    pick.userData = { node: def.id };
    group.add(pick);

    const extra = def.id === 'tallow' ? null : buildScenery(def.id);
    if (extra) group.add(extra);

    const label = document.createElement('div');
    label.className = 'map-label node';
    label.addEventListener('click', () => this.callbacks.onPickNode(def.id));
    this.labelLayer.appendChild(label);

    this.nodes.set(def.id, { group, marker, label, pick, signature: '', extra });
  }

  private rebuildStation(state: GameState): void {
    const levels: Record<string, number> = {};
    for (const [key, mod] of Object.entries(state.station.modules)) levels[key] = mod.level;
    const signature = Object.keys(levels).sort().map((k) => `${k}${levels[k]}`).join('.');
    if (signature === this.stationSignature) return;
    this.stationSignature = signature;
    this.scene.remove(this.station);
    this.station.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.station = buildStation(levels);
    this.station.position.copy(nodeVec(state.station.node));
    this.scene.add(this.station);
  }

  /** One orbiting group of hostile craft per held location. */
  private ensurePickets(state: GameState): void {
    for (const [node, force] of Object.entries(state.hostiles)) {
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
    if (existing && existing.hull === ship.hull) return existing;

    const def = HULL_BY_ID[ship.hull];
    const group = new THREE.Group();
    const model = def ? buildHull(def) : new THREE.Group();
    if (def) model.scale.setScalar(hullScale(def));
    group.add(model);

    const pick = new THREE.Mesh(new THREE.SphereGeometry(7, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    pick.userData = { ship: ship.id };
    group.add(pick);
    this.shipPicks.push(pick);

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

    const label = document.createElement('div');
    label.className = 'map-label ship';
    label.textContent = ship.name;
    label.addEventListener('click', () => this.callbacks.onPickShip(ship.id));
    this.labelLayer.appendChild(label);

    const view: ShipView = { group, model, marker, label, route, last: new THREE.Vector3(Number.NaN, 0, 0), hull: ship.hull };
    this.ships.set(ship.id, view);
    return view;
  }

  /** Where a ship should be drawn at fractional display time `clock`. */
  shipPosition(state: GameState, ship: ShipInstance, clock: number): THREE.Vector3 {
    const stationed = state.ships
      .filter((s) => s.node === ship.node && s.job.kind !== 'travelling')
      .sort((a, b) => a.id - b.id);
    const slot = Math.max(0, stationed.findIndex((s) => s.id === ship.id));
    const centre = nodeVec(ship.node);
    const ringOffset = (angle: number, radius: number, lift: number): THREE.Vector3 =>
      centre.clone().add(new THREE.Vector3(Math.cos(angle) * radius, lift, Math.sin(angle) * radius));

    const job = ship.job;
    switch (job.kind) {
      case 'travelling': {
        const from = nodeVec(job.from).add(new THREE.Vector3(0, 3, 0));
        const to = nodeVec(job.to).add(new THREE.Vector3(0, 3, 0));
        const span = Math.max(1, job.arrivesAt - job.departedAt);
        const t = Math.min(1, Math.max(0, (clock - job.departedAt) / span));
        const eased = t * t * (3 - 2 * t);
        return from.lerp(to, eased);
      }
      case 'mining':
        return ringOffset(clock * 0.05 + slot * 2.2, 9, 1.5);
      case 'surveying':
        return ringOffset(clock * 0.04 + slot * 2.2, 17, 5);
      case 'engaged':
        return ringOffset(clock * 0.22 + slot * 2.2, 13, 2 + Math.sin(clock * 0.9) * 2);
      case 'activity':
        return ringOffset(clock * 0.07 + slot * 2.2, 14, 3 + Math.sin(clock * 0.3 + slot) * 1.5);
      case 'idle':
        return ringOffset(0.7 + slot * 1.1, ship.node === 'tallow' ? 24 : 15, 3 + (slot % 3) * 2.2);
    }
  }

  /* ---------------------------------------------------------------- frame */

  frame(state: GameState, clock: number, focus: ViewFocus): void {
    this.rebuildStation(state);
    this.ensurePickets(state);

    const spin = this.station.getObjectByName('spin');
    if (spin) spin.rotation.y = clock * 0.02;

    // Nodes.
    for (const def of NODES) {
      const view = this.nodes.get(def.id);
      const live = state.nodes[def.id];
      if (!view || !live) continue;
      view.group.visible = live.discovered;
      view.pick.visible = live.discovered;
      view.label.style.display = live.discovered ? '' : 'none';
      if (!live.discovered) continue;

      const selected = focus.selectedNode === def.id || focus.previewTo === def.id;
      view.marker.material.opacity = selected ? 1 : 0.62;
      view.marker.scale.setScalar(selected ? 0.074 + Math.sin(clock * 3) * 0.003 : 0.056);
      view.marker.material.rotation = selected ? clock * 0.25 : 0;

      const shipsHere = state.ships.filter((s) => s.node === def.id && s.job.kind !== 'travelling').length;
      const hostile = state.hostiles[def.id] !== undefined;
      const signature = `${selected}|${shipsHere}|${hostile}|${live.surveyed}`;
      if (signature !== view.signature) {
        view.signature = signature;
        view.label.classList.toggle('selected', selected);
        view.label.classList.toggle('hostile', hostile);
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
        craft.position.set(Math.cos(a) * 20, Math.sin(a * 2) * 3 + data.lift * 2.5, Math.sin(a) * 20);
        craft.rotation.y = -a;
      });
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

      const throttle =
        ship.job.kind === 'travelling' ? 1 : ship.job.kind === 'idle' ? 0 : ship.job.kind === 'engaged' ? 0.8 : 0.3;
      setThrottle(view.model, throttle, Math.sin(clock * 31 + ship.id) * 0.5 + 0.5);

      if (ship.job.kind === 'travelling') {
        view.route.geometry.setFromPoints([pos, nodeVec(ship.job.to).add(new THREE.Vector3(0, 3, 0))]);
        view.route.visible = true;
      } else {
        view.route.visible = false;
      }
      if (ship.job.kind === 'engaged') {
        flashNode = ship.job.node;
        fighter = pos.clone();
      }

      const isSelected = focus.selectedShip === ship.id;
      const inGroup = isSelected || focus.group.includes(ship.id);
      view.marker.material.color.set(inGroup ? 0x6fd6e6 : 0xece4d2);
      view.label.classList.toggle('selected', isSelected);
      if (view.label.textContent !== ship.name) view.label.textContent = ship.name;
      // Ships idling at the anchorage are summarised by the station label.
      const docked = ship.job.kind === 'idle' && ship.node === state.station.node;
      if (docked && !isSelected) view.label.style.visibility = 'hidden';
      else this.place(view.label, pos, 0, 26);
    }
    for (const [id, view] of this.ships) {
      if (seen.has(id)) continue;
      this.scene.remove(view.group, view.route);
      view.label.remove();
      this.ships.delete(id);
    }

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

    if (this.focusTarget) {
      this.controls.target.lerp(this.focusTarget, 0.08);
      if (this.controls.target.distanceTo(this.focusTarget) < 0.5) this.focusTarget = null;
    }
    this.controls.update();

    // The sky and star sit at infinity: they follow the camera.
    this.sky.position.copy(this.camera.position);
    this.sun.position.copy(this.camera.position).addScaledVector(SUN, 3600);
    this.giant.update(clock, this.camera);

    if (this.quality === 'performance') this.renderer.render(this.scene, this.camera);
    else this.composer.render();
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

  private pick(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    const live = this.shipPicks.filter((p) => p.parent?.parent === this.scene);
    const shipHit = this.raycaster.intersectObjects(live, false)[0];
    if (shipHit) {
      this.callbacks.onPickShip((shipHit.object.userData as { ship: number }).ship);
      return;
    }
    const nodePicks = [...this.nodes.values()].filter((n) => n.group.visible).map((n) => n.pick);
    const nodeHit = this.raycaster.intersectObjects(nodePicks, false)[0];
    if (nodeHit) {
      this.callbacks.onPickNode((nodeHit.object.userData as { node: string }).node);
      return;
    }
    this.callbacks.onPickNothing();
  }

  focusOn(nodeId: string): void {
    if (NODE_BY_ID[nodeId]) this.focusTarget = nodeVec(nodeId);
  }

  /** Slow orbit for the title screen. */
  setCinematic(on: boolean): void {
    this.controls.autoRotate = on;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    this.resize();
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
