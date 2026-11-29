import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Hand-built models from `public/models`, made in Blender (see
 * art/blender/README.md for the conventions). Each is fetched the first time
 * the scene asks for it; until it arrives, and in builds without it, the
 * caller keeps drawing the procedural version.
 */

let available: Set<string> | null = null;
const loaded = new Map<string, THREE.Group>();
const pending = new Set<string>();
const loader = new GLTFLoader();
let onReady: () => void = () => undefined;

/** Read the list of models this build ships with. */
export async function loadModelIndex(ready: () => void): Promise<void> {
  onReady = ready;
  try {
    const res = await fetch('./models/index.json', { cache: 'no-cache' });
    if (!res.ok) return;
    const list = (await res.json()) as unknown;
    if (Array.isArray(list)) available = new Set(list.filter((x): x is string => typeof x === 'string'));
    onReady();
  } catch {
    /* single-file build: procedural models only */
  }
}

export function hasModel(id: string): boolean {
  return available?.has(id) ?? false;
}

/** Whether a model is loaded and can be drawn now. Starts the download if not. */
export function modelReady(id: string): boolean {
  if (loaded.has(id)) return true;
  if (!hasModel(id) || pending.has(id)) return false;
  pending.add(id);
  loader.load(
    `./models/${id}.glb`,
    (gltf) => {
      pending.delete(id);
      loaded.set(id, gltf.scene);
      onReady();
    },
    undefined,
    () => {
      // A broken or missing file: stay procedural for the rest of the session.
      pending.delete(id);
      available?.delete(id);
    },
  );
  return false;
}

/**
 * A copy of a loaded model. Geometry is shared; engine and light materials are
 * copied so each instance can be throttled and blinked on its own.
 */
export function modelCopy(id: string): THREE.Group | null {
  const source = loaded.get(id);
  if (!source) return null;
  const copy = source.clone(true);
  copy.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.castShadow = false;
    o.receiveShadow = false;
    if (inside(o, 'engine')) o.material = Array.isArray(o.material) ? o.material.map((m) => m.clone()) : o.material.clone();
  });
  return copy;
}

function inside(o: THREE.Object3D, name: string): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p.name === name) return true;
  return false;
}

/**
 * Give a hull model the same running gear as a procedural one: an additive
 * plume cone at every nozzle, and the engine glow that `setThrottle` drives.
 */
export function rigHull(model: THREE.Group, exhaust: THREE.Material): THREE.Group {
  const plumes: THREE.Mesh[] = [];
  const glow: THREE.MeshStandardMaterial[] = [];
  model.traverse((o) => {
    if (/^plume_\d+$/.test(o.name)) {
      const r = Number((o.userData as { radius?: number }).radius) || 0.03;
      const plume = new THREE.Mesh(new THREE.ConeGeometry(r * 0.8, r * 7, 14, 1, true), exhaust);
      plume.rotation.x = -Math.PI / 2;
      plume.userData = { baseZ: 0, length: r * 7 };
      plume.visible = false;
      o.add(plume);
      plumes.push(plume);
    }
    if (o instanceof THREE.Mesh && inside(o, 'engine')) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.userData['baseEmissive'] = m.emissiveIntensity;
          glow.push(m);
        }
      }
    }
  });
  model.userData['plumes'] = plumes;
  model.userData['glow'] = glow;
  return model;
}
