import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { HullDef } from '../content/types';
import { platingTexture, windowTexture } from './textures';

/**
 * Hull models, assembled procedurally.
 *
 * Each class has a bevelled fuselage extruded from a plan outline, textured
 * plating, lit windows, running lights and engine exhausts. Bow is +Z and the
 * model is about one unit long; the caller scales by class. Manufacturer
 * families share a palette:
 *
 *  Hallow Yards       - pale ceramic over slate, thin spars, sensor masts
 *  Orisel Fabrication - ochre industrial plating, wide blocky holds
 *  Ketch Drive Works  - dark gunmetal, oversized drives, ember trim
 *
 * These remain generated geometry, not sculpted production art.
 */

interface Mats {
  hull: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  windows: THREE.MeshStandardMaterial;
  engine: THREE.MeshBasicMaterial;
  exhaust: THREE.MeshBasicMaterial;
  navRed: THREE.MeshBasicMaterial;
  navGreen: THREE.MeshBasicMaterial;
  beacon: THREE.MeshBasicMaterial;
}

const PALETTE = {
  'Hallow Yards': { hull: 0xd9dcd8, trim: 0x4f6f7c, engine: 0x7fdcf2 },
  'Orisel Fabrication': { hull: 0xb08a44, trim: 0x5a5648, engine: 0xffb45e },
  'Ketch Drive Works': { hull: 0x596069, trim: 0xc8602e, engine: 0xff7a3c },
} as const;

const cache = new Map<string, Mats>();
let sharedPlating: ReturnType<typeof platingTexture> | null = null;
let sharedWindows: THREE.CanvasTexture | null = null;

function hdr(hex: number, gain: number): THREE.Color {
  return new THREE.Color(hex).multiplyScalar(gain);
}

function materials(manufacturer: string): Mats {
  const hit = cache.get(manufacturer);
  if (hit) return hit;
  const p = PALETTE[manufacturer as keyof typeof PALETTE] ?? PALETTE['Hallow Yards'];
  sharedPlating ??= platingTexture(7);
  sharedWindows ??= windowTexture(3);
  const plate = (color: number, metalness: number, roughness: number): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({
      color,
      map: sharedPlating?.map ?? null,
      bumpMap: sharedPlating?.bump ?? null,
      bumpScale: 1.4,
      metalness,
      roughness,
    });
  const mats: Mats = {
    hull: plate(p.hull, 0.55, 0.5),
    trim: plate(p.trim, 0.65, 0.42),
    dark: plate(0x23262b, 0.8, 0.55),
    windows: new THREE.MeshStandardMaterial({
      color: 0x0c0d10,
      metalness: 0.9,
      roughness: 0.25,
      emissive: 0xffffff,
      emissiveMap: sharedWindows,
      emissiveIntensity: 2.6,
    }),
    engine: new THREE.MeshBasicMaterial({ color: hdr(p.engine, 5) }),
    exhaust: new THREE.MeshBasicMaterial({
      color: hdr(p.engine, 1.6),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    navRed: new THREE.MeshBasicMaterial({ color: hdr(0xff3a2a, 4) }),
    navGreen: new THREE.MeshBasicMaterial({ color: hdr(0x38ff7a, 4) }),
    beacon: new THREE.MeshBasicMaterial({ color: hdr(0xffffff, 4) }),
  };
  cache.set(manufacturer, mats);
  return mats;
}

/* ------------------------------------------------------------------- parts */

type Pt = readonly [number, number];

/**
 * Bevelled body from a half plan outline. `half` runs bow to stern along the
 * starboard side as [x, z] pairs and is mirrored to port.
 */
function fuselage(g: THREE.Object3D, m: THREE.Material, half: readonly Pt[], thickness: number, y = 0): THREE.Mesh {
  const shape = new THREE.Shape();
  const first = half[0] ?? ([0, 0] as const);
  shape.moveTo(first[0], first[1]);
  for (const [x, z] of half.slice(1)) shape.lineTo(x, z);
  for (const [x, z] of [...half].reverse()) if (x > 0) shape.lineTo(-x, z);
  shape.closePath();
  const bevel = Math.min(0.014, thickness * 0.3);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, thickness - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, thickness / 2 - bevel, 0);
  // Extrude UVs are in model units; scale them so plating reads at this size.
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 1.6, uv.getY(i) * 1.6);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.y = y;
  g.add(mesh);
  return mesh;
}

function box(g: THREE.Object3D, m: THREE.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

/** Cylinder or cone lying along Z. */
function tube(
  g: THREE.Object3D,
  m: THREE.Material,
  rBow: number,
  rStern: number,
  length: number,
  x = 0,
  y = 0,
  z = 0,
  sides = 16,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rBow, rStern, length, sides), m);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

function engine(g: THREE.Group, mats: Mats, r: number, x: number, y: number, z: number): void {
  tube(g, mats.dark, r * 0.85, r * 1.1, r * 1.5, x, y, z, 18);
  tube(g, mats.trim, r * 1.12, r * 1.12, r * 0.22, x, y, z - r * 0.5, 18);
  tube(g, mats.engine, r * 0.78, r * 0.82, 0.012, x, y, z - r * 0.77, 18);
  const plume = new THREE.Mesh(new THREE.ConeGeometry(r * 0.8, r * 7, 14, 1, true), mats.exhaust);
  plume.rotation.x = -Math.PI / 2;
  plume.position.set(x, y, z - r * 0.78 - r * 3.5);
  plume.userData = { baseZ: z - r * 0.78, length: r * 7 };
  plume.visible = false;
  g.add(plume);
  (g.userData['plumes'] as THREE.Mesh[]).push(plume);
}

function windowsStrip(g: THREE.Object3D, mats: Mats, w: number, h: number, d: number, x: number, y: number, z: number): void {
  box(g, mats.windows, w, h, d, x, y, z);
}

function navLights(g: THREE.Object3D, mats: Mats, halfBeam: number, y: number, z: number): void {
  const geo = new THREE.SphereGeometry(0.008, 8, 6);
  const red = new THREE.Mesh(geo, mats.navRed);
  red.position.set(-halfBeam, y, z);
  const green = new THREE.Mesh(geo, mats.navGreen);
  green.position.set(halfBeam, y, z);
  g.add(red, green);
}

function turret(g: THREE.Object3D, mats: Mats, r: number, x: number, y: number, z: number, barrel: number): void {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.15, r * 0.8, 14), mats.trim);
  base.position.set(x, y, z);
  g.add(base);
  tube(g, mats.dark, r * 0.14, r * 0.14, barrel, x - r * 0.3, y + r * 0.2, z + barrel / 2, 8);
  tube(g, mats.dark, r * 0.14, r * 0.14, barrel, x + r * 0.3, y + r * 0.2, z + barrel / 2, 8);
}

function dish(g: THREE.Object3D, m: THREE.Material, r: number, x: number, y: number, z: number): void {
  const d = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), m);
  d.rotation.x = -Math.PI / 2.4;
  d.scale.y = 0.5;
  d.position.set(x, y, z);
  (d.material as THREE.Material).side = THREE.DoubleSide;
  g.add(d);
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.04, r * 0.04, r * 0.7, 6), m);
  feed.position.set(x, y + r * 0.25, z + r * 0.2);
  feed.rotation.x = Math.PI / 5;
  g.add(feed);
}

/* ------------------------------------------------------------------ hulls */

export function buildHull(def: HullDef): THREE.Group {
  const g = new THREE.Group();
  g.userData = { plumes: [] as THREE.Mesh[] };
  const m = materials(def.manufacturer);

  switch (def.silhouette) {
    case 'surveyor': {
      fuselage(g, m.hull, [[0, 0.5], [0.03, 0.4], [0.055, 0.12], [0.065, -0.2], [0.045, -0.36], [0, -0.38]], 0.075);
      fuselage(g, m.trim, [[0, 0.02], [0.3, -0.14], [0.33, -0.2], [0.3, -0.24], [0.05, -0.2]], 0.012, -0.004);
      fuselage(g, m.dark, [[0, 0.3], [0.022, 0.24], [0.03, 0.04], [0, 0.0]], 0.03, 0.04);
      windowsStrip(g, m, 0.036, 0.008, 0.1, 0, 0.058, 0.18);
      tube(g, m.trim, 0.004, 0.006, 0.34, 0, 0.0, 0.64, 6);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.16, 6), m.trim);
      mast.position.set(0, 0.11, -0.06);
      g.add(mast);
      dish(g, m.hull, 0.07, 0, 0.19, -0.06);
      box(g, m.dark, 0.012, 0.03, 0.2, 0.3, 0.0, -0.18);
      box(g, m.dark, 0.012, 0.03, 0.2, -0.3, 0.0, -0.18);
      navLights(g, m, 0.32, 0.01, -0.2);
      engine(g, m, 0.04, 0, 0, -0.38);
      engine(g, m, 0.018, 0.045, -0.01, -0.36);
      engine(g, m, 0.018, -0.045, -0.01, -0.36);
      break;
    }
    case 'prospector': {
      fuselage(g, m.hull, [[0, 0.3], [0.1, 0.26], [0.15, 0.08], [0.15, -0.26], [0.1, -0.36], [0, -0.36]], 0.19);
      fuselage(g, m.trim, [[0, 0.18], [0.17, 0.14], [0.17, -0.2], [0, -0.24]], 0.05, -0.1);
      // Ribbed ore hold.
      for (let i = 0; i < 5; i += 1) box(g, m.dark, 0.32, 0.2, 0.012, 0, 0, 0.1 - i * 0.075);
      // Cab.
      fuselage(g, m.hull, [[0, 0.24], [0.05, 0.2], [0.06, 0.06], [0, 0.04]], 0.07, 0.11);
      windowsStrip(g, m, 0.09, 0.022, 0.012, 0, 0.125, 0.235);
      // Cutting head on twin booms.
      box(g, m.trim, 0.03, 0.03, 0.34, 0.1, -0.02, 0.42);
      box(g, m.trim, 0.03, 0.03, 0.34, -0.1, -0.02, 0.42);
      box(g, m.dark, 0.24, 0.04, 0.04, 0, -0.02, 0.56);
      const head = tube(g, m.dark, 0.012, 0.085, 0.16, 0, -0.02, 0.66, 10);
      head.material = m.dark;
      tube(g, m.engine, 0.014, 0.014, 0.012, 0, -0.02, 0.745, 8);
      for (let i = 0; i < 6; i += 1) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 4), m.trim);
        const a = (i * Math.PI) / 3;
        tooth.position.set(Math.cos(a) * 0.06, -0.02 + Math.sin(a) * 0.06, 0.63);
        tooth.rotation.x = Math.PI / 2;
        g.add(tooth);
      }
      box(g, m.dark, 0.05, 0.05, 0.12, 0.16, 0.06, -0.12);
      box(g, m.dark, 0.05, 0.05, 0.12, -0.16, 0.06, -0.12);
      navLights(g, m, 0.16, 0.1, -0.3);
      engine(g, m, 0.05, 0.075, 0, -0.37);
      engine(g, m, 0.05, -0.075, 0, -0.37);
      break;
    }
    case 'hauler': {
      box(g, m.dark, 0.07, 0.07, 1.0, 0, 0, 0);
      // Bridge module at the bow.
      fuselage(g, m.hull, [[0, 0.6], [0.07, 0.56], [0.1, 0.44], [0.08, 0.38], [0, 0.38]], 0.12, 0.02);
      windowsStrip(g, m, 0.13, 0.02, 0.012, 0, 0.06, 0.572);
      // Six cargo bays with frames between them.
      for (let i = 0; i < 3; i += 1) {
        const z = 0.24 - i * 0.26;
        for (const side of [1, -1]) {
          box(g, i === 1 ? m.trim : m.hull, 0.17, 0.2, 0.22, side * 0.125, 0, z);
          box(g, m.dark, 0.18, 0.012, 0.23, side * 0.125, 0.1, z);
          box(g, m.dark, 0.012, 0.21, 0.012, side * 0.21, 0, z + 0.1);
          box(g, m.dark, 0.012, 0.21, 0.012, side * 0.21, 0, z - 0.1);
        }
        box(g, m.dark, 0.46, 0.03, 0.02, 0, 0.11, z + 0.125);
      }
      // Drive block.
      fuselage(g, m.hull, [[0, -0.4], [0.16, -0.42], [0.18, -0.52], [0.12, -0.58], [0, -0.58]], 0.16);
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.2, 5), m.trim);
      antenna.position.set(0.04, 0.2, 0.46);
      g.add(antenna);
      navLights(g, m, 0.21, 0.1, 0.36);
      engine(g, m, 0.062, 0.085, 0, -0.6);
      engine(g, m, 0.062, -0.085, 0, -0.6);
      break;
    }
    case 'corvette': {
      fuselage(g, m.hull, [[0, 0.54], [0.04, 0.34], [0.11, -0.02], [0.21, -0.3], [0.17, -0.4], [0, -0.36]], 0.07);
      fuselage(g, m.dark, [[0, 0.3], [0.035, 0.18], [0.05, -0.24], [0, -0.3]], 0.05, 0.05);
      fuselage(g, m.trim, [[0, 0.1], [0.24, -0.3], [0.2, -0.34], [0.02, -0.06]], 0.014, -0.01);
      windowsStrip(g, m, 0.05, 0.012, 0.09, 0, 0.078, 0.14);
      // Wingtip weapon pods.
      for (const side of [1, -1]) {
        tube(g, m.dark, 0.022, 0.026, 0.3, side * 0.2, 0.0, -0.18, 12);
        tube(g, m.trim, 0.008, 0.008, 0.18, side * 0.2, 0.0, 0.05, 8);
        const fin = box(g, m.trim, 0.008, 0.11, 0.14, side * 0.12, 0.07, -0.3);
        fin.rotation.x = -0.3;
      }
      turret(g, m, 0.035, 0, 0.09, -0.06, 0.14);
      navLights(g, m, 0.21, 0.01, -0.3);
      engine(g, m, 0.058, 0.08, 0.005, -0.4);
      engine(g, m, 0.058, -0.08, 0.005, -0.4);
      break;
    }
    case 'tender': {
      fuselage(g, m.hull, [[0, 0.4], [0.09, 0.36], [0.12, 0.1], [0.12, -0.3], [0.08, -0.4], [0, -0.4]], 0.16);
      fuselage(g, m.trim, [[0, 0.3], [0.06, 0.26], [0.07, -0.2], [0, -0.24]], 0.05, 0.1);
      windowsStrip(g, m, 0.012, 0.03, 0.34, 0.123, 0.02, 0.0);
      windowsStrip(g, m, 0.012, 0.03, 0.34, -0.123, 0.02, 0.0);
      // Fabrication ring on four struts.
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 10, 40), m.trim);
      ring.position.set(0, 0, 0.06);
      g.add(ring);
      const inner = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.008, 6, 40), m.engine);
      inner.position.set(0, 0, 0.085);
      g.add(inner);
      for (let i = 0; i < 4; i += 1) {
        const strut = box(g, m.dark, 0.014, 0.16, 0.014, 0, 0, 0.06);
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        strut.position.set(Math.cos(a) * 0.17, Math.sin(a) * 0.17, 0.06);
        strut.rotation.z = a + Math.PI / 2;
      }
      // Crane arms.
      for (const side of [1, -1]) {
        const upper = box(g, m.trim, 0.022, 0.022, 0.26, side * 0.1, 0.16, 0.3);
        upper.rotation.x = -0.35;
        const fore = box(g, m.dark, 0.016, 0.016, 0.2, side * 0.1, 0.16, 0.5);
        fore.rotation.x = 0.5;
      }
      dish(g, m.hull, 0.06, 0, 0.2, -0.2);
      navLights(g, m, 0.13, 0.08, -0.3);
      engine(g, m, 0.06, 0, 0.01, -0.42);
      engine(g, m, 0.028, 0.08, -0.03, -0.41);
      engine(g, m, 0.028, -0.08, -0.03, -0.41);
      break;
    }
    case 'frigate': {
      fuselage(g, m.hull, [[0, 0.62], [0.04, 0.52], [0.085, 0.2], [0.11, -0.1], [0.2, -0.3], [0.2, -0.48], [0.1, -0.55], [0, -0.55]], 0.12);
      fuselage(g, m.dark, [[0, 0.42], [0.05, 0.3], [0.07, -0.1], [0.13, -0.3], [0.13, -0.44], [0, -0.46]], 0.05, 0.08);
      fuselage(g, m.trim, [[0, 0.2], [0.23, -0.3], [0.23, -0.46], [0.19, -0.5], [0.02, -0.1]], 0.02, -0.03);
      // Bridge tower.
      box(g, m.hull, 0.09, 0.09, 0.16, 0, 0.16, -0.16);
      box(g, m.dark, 0.06, 0.03, 0.1, 0, 0.215, -0.17);
      windowsStrip(g, m, 0.094, 0.02, 0.012, 0, 0.175, -0.078);
      windowsStrip(g, m, 0.012, 0.02, 0.4, 0.088, 0.03, 0.16);
      windowsStrip(g, m, 0.012, 0.02, 0.4, -0.088, 0.03, 0.16);
      // Spinal driver under the bow.
      tube(g, m.dark, 0.026, 0.03, 0.74, 0, -0.085, 0.36, 14);
      tube(g, m.trim, 0.034, 0.034, 0.03, 0, -0.085, 0.72, 14);
      tube(g, m.engine, 0.018, 0.018, 0.01, 0, -0.085, 0.736, 10);
      for (let i = 0; i < 4; i += 1) tube(g, m.trim, 0.036, 0.036, 0.016, 0, -0.085, 0.1 + i * 0.14, 14);
      turret(g, m, 0.04, 0, 0.135, 0.22, 0.16);
      turret(g, m, 0.034, 0.1, 0.1, -0.32, 0.12);
      turret(g, m, 0.034, -0.1, 0.1, -0.32, 0.12);
      for (const side of [1, -1]) {
        const fin = box(g, m.trim, 0.01, 0.16, 0.16, side * 0.19, 0.08, -0.42);
        fin.rotation.x = -0.25;
        box(g, m.dark, 0.05, 0.05, 0.22, side * 0.2, -0.01, -0.2);
      }
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.004, 0.18, 5), m.trim);
      mast.position.set(0.02, 0.31, -0.2);
      g.add(mast);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), m.beacon);
      beacon.position.set(0.02, 0.4, -0.2);
      g.add(beacon);
      navLights(g, m, 0.23, 0.0, -0.4);
      engine(g, m, 0.066, 0.115, 0.0, -0.56);
      engine(g, m, 0.066, -0.115, 0.0, -0.56);
      engine(g, m, 0.05, 0, 0.05, -0.56);
      break;
    }
  }
  return g;
}

/** Scale engine plumes with throttle (0 = cold, 1 = full burn). */
export function setThrottle(model: THREE.Object3D, throttle: number, flicker: number): void {
  const plumes = (model.userData['plumes'] as THREE.Mesh[] | undefined) ?? [];
  for (const plume of plumes) {
    plume.visible = throttle > 0.02;
    if (!plume.visible) continue;
    const data = plume.userData as { baseZ: number; length: number };
    const s = throttle * (0.85 + 0.15 * flicker);
    plume.scale.set(1, s, 1);
    plume.position.z = data.baseZ - (data.length * s) / 2;
  }
  // Models from file also carry glowing nozzle throats.
  for (const m of (model.userData['glow'] as THREE.MeshStandardMaterial[] | undefined) ?? []) {
    const base = Number(m.userData['baseEmissive'] ?? 1);
    m.emissiveIntensity = base * (0.3 + 0.7 * throttle * (0.9 + 0.1 * flicker));
  }
}

/** World-unit length for each class, so a frigate reads larger than a survey boat. */
export function hullScale(def: HullDef): number {
  switch (def.silhouette) {
    case 'surveyor':
      return 7;
    case 'prospector':
      return 8.5;
    case 'corvette':
      return 10;
    case 'tender':
      return 11;
    case 'hauler':
      return 12.5;
    case 'frigate':
      return 15;
  }
}

/**
 * Render every hull once to a small image, for the fleet list and shipyard.
 * Uses a short-lived renderer of its own so the main scene is untouched.
 */
export function renderHullThumbnails(defs: readonly HullDef[], width = 480, height = 270): Record<string, string> {
  const out: Record<string, string> = {};
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return out;
  }
  renderer.setSize(width, height, false);
  renderer.setPixelRatio(2);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const key = new THREE.DirectionalLight(0xfff0dc, 3.2);
  key.position.set(3, 4, 2);
  const rim = new THREE.DirectionalLight(0x6fb8d8, 2.2);
  rim.position.set(-4, 1, -3);
  scene.add(key, rim);

  const camera = new THREE.PerspectiveCamera(24, width / height, 0.1, 50);
  for (const def of defs) {
    const model = buildHull(def);
    model.rotation.y = -0.95;
    scene.add(model);
    // Frame on the hull itself, then light the engines: plumes would
    // otherwise stretch the bounds and shrink the ship in its frame.
    const boxed = new THREE.Box3().setFromObject(model);
    setThrottle(model, 0.35, 1);
    const centre = boxed.getCenter(new THREE.Vector3());
    const reach = boxed.getSize(new THREE.Vector3()).length();
    camera.position.set(centre.x, centre.y + reach * 0.3, centre.z + reach * 1.22);
    camera.lookAt(centre);
    renderer.render(scene, camera);
    out[def.id] = renderer.domElement.toDataURL('image/png');
    scene.remove(model);
  }
  pmrem.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}

/** The additive exhaust material a manufacturer's engines use, for models loaded from file. */
export function exhaustMaterial(manufacturer: string): THREE.Material {
  return materials(manufacturer).exhaust;
}
