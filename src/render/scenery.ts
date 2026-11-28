import * as THREE from 'three';
import { glowTexture } from './space';
import { platingTexture, rockTexture, windowTexture } from './textures';

/**
 * Location scenery and the player's station.
 *
 * Every structure is built from primitives with shared plating, window and
 * rock textures. Emissive surfaces are given values above 1.0 so that the
 * bloom pass picks them out: lit windows, radiators and beacons glow, and
 * plain hull does not.
 */

let kit: Kit | null = null;

interface Kit {
  plate: (color: number, metalness?: number, roughness?: number) => THREE.MeshStandardMaterial;
  lit: (color: number, warm?: boolean, intensity?: number) => THREE.MeshStandardMaterial;
  glow: (color: number, gain?: number) => THREE.MeshBasicMaterial;
  rock: THREE.CanvasTexture;
}

function getKit(): Kit {
  if (kit) return kit;
  const plating = platingTexture(21);
  const warm = windowTexture(11, true);
  const cool = windowTexture(12, false);
  kit = {
    plate: (color, metalness = 0.6, roughness = 0.5) =>
      new THREE.MeshStandardMaterial({ color, map: plating.map, bumpMap: plating.bump, bumpScale: 1.2, metalness, roughness }),
    lit: (color, isWarm = true, intensity = 2.2) =>
      new THREE.MeshStandardMaterial({
        color,
        map: plating.map,
        bumpMap: plating.bump,
        bumpScale: 1,
        metalness: 0.6,
        roughness: 0.5,
        emissive: 0xffffff,
        emissiveMap: isWarm ? warm : cool,
        emissiveIntensity: intensity,
      }),
    glow: (color, gain = 4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(gain) }),
    rock: rockTexture(5),
  };
  return kit;
}

function halo(color: [string, string], scale: number, name?: string): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture(color[0], color[1]),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.scale.setScalar(scale);
  if (name) sprite.name = name;
  return sprite;
}

/* ------------------------------------------------------------------- rocks */

/** Lumpy asteroid: an icosphere pushed in and out by layered sine noise. */
function rockGeometry(seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    const n =
      Math.sin(v.x * 2.1 + seed) * Math.cos(v.y * 1.7 + seed * 2) * 0.22 +
      Math.sin(v.y * 4.3 + seed * 3) * Math.sin(v.z * 3.9 + seed) * 0.11 +
      Math.cos(v.z * 7.7 + v.x * 6.1 + seed * 5) * 0.05;
    v.multiplyScalar(1 + n);
    pos.setXYZ(i, v.x, v.y * (0.75 + (seed % 3) * 0.08), v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function lavaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 512, 512);
    ctx.lineCap = 'round';
    for (let i = 0; i < 46; i += 1) {
      let x = (i * 137) % 512;
      let y = (i * 251) % 512;
      ctx.strokeStyle = `rgba(255,${120 + ((i * 37) % 90)},40,${0.5 + ((i * 13) % 50) / 100})`;
      ctx.lineWidth = 1 + ((i * 7) % 4);
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 7; s += 1) {
        x += Math.sin(i * 3.1 + s * 1.9) * 34;
        y += Math.cos(i * 2.3 + s * 2.7) * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function asteroidField(hot: boolean): THREE.Group {
  const k = getKit();
  const g = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({
    color: hot ? 0x3a322c : 0x8a8f94,
    map: k.rock,
    bumpMap: k.rock,
    bumpScale: 3,
    roughness: 0.95,
    metalness: hot ? 0.35 : 0.05,
    ...(hot ? { emissive: 0xffffff, emissiveMap: lavaTexture(), emissiveIntensity: 1.5 } : {}),
  });
  const variants = 4;
  const per = 46;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let variant = 0; variant < variants; variant += 1) {
    const mesh = new THREE.InstancedMesh(rockGeometry(variant * 1.7 + (hot ? 9 : 0)), material, per);
    for (let i = 0; i < per; i += 1) {
      const n = variant * per + i;
      const a = n * 2.39996;
      const rad = 4 + (((n * 47) % 100) / 100) ** 0.8 * 24;
      const y = (((n * 29) % 100) / 100 - 0.5) * (hot ? 7 : 12) + (hot ? 0 : Math.sin(a * 3) * 3);
      const big = n % 23 === 0;
      const s = big ? 2.6 + ((n * 7) % 10) / 6 : 0.35 + (((n * 71) % 100) / 100) ** 2 * 1.5;
      q.setFromEuler(new THREE.Euler(n, n * 1.7, n * 0.3));
      m.compose(new THREE.Vector3(Math.cos(a) * rad, y, Math.sin(a) * rad), q, new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(i, m);
    }
    g.add(mesh);
  }
  // Fine dust catching the light.
  const dust: number[] = [];
  for (let i = 0; i < 500; i += 1) {
    const a = i * 2.39996;
    const rad = 3 + ((i * 53) % 100) / 100 * 30;
    dust.push(Math.cos(a) * rad, (((i * 31) % 100) / 100 - 0.5) * 12, Math.sin(a) * rad);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
  g.add(
    new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: hot ? 0xc8683a : 0xcfd6dc,
        size: 0.22,
        transparent: true,
        opacity: hot ? 0.7 : 0.45,
        depthWrite: false,
      }),
    ),
  );
  if (hot) {
    const ember = halo(['rgba(255,150,80,0.22)', 'rgba(255,80,20,0.07)'], 60);
    g.add(ember);
  }
  return g;
}

/* ---------------------------------------------------------------- scenery */

export function buildScenery(id: string): THREE.Object3D | null {
  const k = getKit();
  const g = new THREE.Group();
  switch (id) {
    case 'gap': {
      const mat = new THREE.MeshStandardMaterial({ color: 0x8b9298, map: k.rock, bumpMap: k.rock, bumpScale: 4, roughness: 1 });
      const a = new THREE.Mesh(rockGeometry(2.2), mat);
      a.scale.setScalar(6.5);
      a.position.set(-17, 4, 6);
      const b = new THREE.Mesh(rockGeometry(6.1), mat);
      b.scale.setScalar(4.4);
      b.position.set(16, -5, -8);
      // Channel buoys marking the clear lane.
      for (let i = 0; i < 6; i += 1) {
        const buoy = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), k.glow(i % 2 ? 0x38ff7a : 0xff3a2a, 5));
        buoy.position.set((i % 2 ? 1 : -1) * 5, 0, -14 + Math.floor(i / 2) * 14);
        g.add(buoy);
      }
      g.add(a, b);
      return g;
    }
    case 'ladder':
      return asteroidField(false);
    case 'cinder':
      return asteroidField(true);
    case 'hollows': {
      const cap = k.plate(0x9aa1a6, 0.7, 0.4);
      const body = k.lit(0xa9b0b4, true, 2.4);
      const panel = new THREE.MeshStandardMaterial({ color: 0x1b2f44, metalness: 0.9, roughness: 0.25 });
      for (let i = 0; i < 9; i += 1) {
        const hab = new THREE.Group();
        hab.add(new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 6.5, 28, 1, true), body));
        for (const y of [3.25, -3.25]) {
          const end = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.56, 0.6, 28), cap);
          end.position.y = y + Math.sign(y) * 0.3;
          if (y < 0) end.rotation.x = Math.PI;
          hab.add(end);
        }
        const collar = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.1, 8, 28), cap);
        collar.rotation.x = Math.PI / 2;
        hab.add(collar);
        for (const side of [1, -1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.05, 1.5), panel);
          wing.position.set(side * 3.4, 0, 0);
          hab.add(wing);
        }
        const dock = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), k.glow(0x7fe3f2, 5));
        dock.position.y = 3.95;
        hab.add(dock);
        hab.position.set(((i % 3) - 1) * 9.5, (i % 2) * 2 - 1, (Math.floor(i / 3) - 1) * 6.5);
        g.add(hab);
      }
      return g;
    }
    case 'needle': {
      const mat = k.plate(0xa2aab0, 0.75, 0.38);
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 1.15, 46, 12), mat));
      for (let i = 0; i < 5; i += 1) {
        const collar = new THREE.Mesh(new THREE.TorusGeometry(2.9 - i * 0.5, 0.13, 8, 36), mat);
        collar.rotation.x = Math.PI / 2;
        collar.position.y = -18 + i * 8.5;
        g.add(collar);
        for (let s = 0; s < 3; s += 1) {
          const spoke = new THREE.Mesh(new THREE.BoxGeometry((2.9 - i * 0.5) * 2, 0.07, 0.07), mat);
          spoke.rotation.y = (s * Math.PI) / 3;
          spoke.position.y = collar.position.y;
          g.add(spoke);
        }
      }
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 4, 16, 1, true), k.lit(0x8e959a, false, 2));
      base.position.y = -22;
      g.add(base);
      const tip = halo(['rgba(255,255,255,1)', 'rgba(127,227,242,0.55)'], 9, 'tip');
      tip.position.y = 23.5;
      g.add(tip);
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), k.glow(0x9aeeff, 8));
      core.position.y = 23.2;
      g.add(core);
      return g;
    }
    case 'quietus': {
      const obelisk = new THREE.Mesh(new THREE.OctahedronGeometry(3.2, 0), k.plate(0x2a2630, 0.9, 0.3));
      obelisk.scale.y = 1.8;
      obelisk.name = 'core';
      const cage = new THREE.Mesh(
        new THREE.OctahedronGeometry(5.2, 0),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0xc9a0f0).multiplyScalar(2.2), wireframe: true }),
      );
      cage.name = 'cage';
      g.add(obelisk, cage, halo(['rgba(255,255,255,0.9)', 'rgba(190,130,240,0.45)'], 26, 'halo'));
      return g;
    }
    case 'breakers': {
      const hull = k.plate(0x7a6452, 0.5, 0.75);
      const rib = k.plate(0x2f2a26, 0.7, 0.7);
      for (let i = 0; i < 3; i += 1) {
        const a = (i * Math.PI * 2) / 3;
        const hulk = new THREE.Group();
        hulk.add(new THREE.Mesh(new THREE.BoxGeometry(5, 4, 9), hull));
        // The cut end: bare frames with no plating left on them.
        for (let r = 0; r < 5; r += 1) {
          const frame = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.16, 6, 4, Math.PI * 2), rib);
          frame.rotation.z = Math.PI / 4;
          frame.scale.set(1.3, 1.05, 1);
          frame.position.z = 5.5 + r * 1.5;
          hulk.add(frame);
        }
        const keel = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 8), rib);
        keel.position.set(0, -1.9, 8);
        hulk.add(keel);
        hulk.position.set(Math.cos(a) * 12, (i - 1) * 2.5, Math.sin(a) * 12);
        hulk.rotation.set(0.2 * i, -a + Math.PI / 2, 0.15 * i);
        g.add(hulk);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3, 12, 1, true), k.lit(0x6a5a4e, true, 2.2));
      g.add(hub);
      const torch = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), k.glow(0xffb060, 9));
      torch.name = 'torch';
      torch.position.set(8.5, 2, 9);
      g.add(torch, halo(['rgba(255,220,170,0.9)', 'rgba(255,130,50,0.4)'], 8, 'torchglow'));
      return g;
    }
    case 'lantern': {
      const hull = k.plate(0xe4e9e0, 0.5, 0.4);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 12, 24, 1, true), k.lit(0xdfe6dc, false, 1.8));
      body.rotation.z = Math.PI / 2;
      for (const x of [6, -6]) {
        const cap = new THREE.Mesh(new THREE.SphereGeometry(1.6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hull);
        cap.rotation.z = x > 0 ? -Math.PI / 2 : Math.PI / 2;
        cap.position.x = x;
        g.add(cap);
      }
      const dishMesh = new THREE.Mesh(new THREE.SphereGeometry(4.4, 28, 10, 0, Math.PI * 2, 0, Math.PI / 3.2), hull);
      hull.side = THREE.DoubleSide;
      dishMesh.rotation.x = Math.PI;
      dishMesh.position.set(0, 7.4, 0);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3, 6), hull);
      stalk.position.y = 2.6;
      const panelMat = new THREE.MeshStandardMaterial({ color: 0x1c3a52, roughness: 0.25, metalness: 0.9 });
      for (const z of [7.5, -7.5]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.08, 10), panelMat);
        wing.position.z = z;
        g.add(wing);
      }
      const lamp = halo(['rgba(235,255,235,1)', 'rgba(111,174,125,0.6)'], 7, 'lamp');
      lamp.position.set(8.2, 0, 0);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), k.glow(0xa9ffc0, 7));
      bulb.position.copy(lamp.position);
      g.add(body, dishMesh, stalk, lamp, bulb);
      return g;
    }
    case 'countinghouse': {
      const white = k.plate(0xf2eee4, 0.35, 0.3);
      const gold = new THREE.MeshStandardMaterial({ color: 0xd4ad5c, roughness: 0.22, metalness: 1 });
      const slab = new THREE.Mesh(new THREE.CylinderGeometry(11, 12, 1.4, 6), white);
      const tower = new THREE.Mesh(new THREE.BoxGeometry(4.6, 13, 4.6), k.lit(0xf2eee4, true, 1.6));
      tower.position.y = 7;
      const crown = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.6, 5.6), gold);
      crown.position.y = 13.8;
      const ringA = new THREE.Mesh(new THREE.TorusGeometry(14.5, 0.22, 8, 72), gold);
      ringA.rotation.x = Math.PI / 2;
      ringA.name = 'ring';
      const beam = new THREE.Mesh(new THREE.BoxGeometry(15, 0.28, 0.28), gold);
      beam.position.y = 15.6;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 2, 8), gold);
      post.position.y = 14.8;
      for (const x of [-7.2, 7.2]) {
        const pan = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.6, 0.35, 20), gold);
        pan.position.set(x, 13.2, 0);
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 4), gold);
        chain.position.set(x, 14.4, 0);
        g.add(pan, chain);
      }
      const light = halo(['rgba(255,244,214,0.8)', 'rgba(210,170,90,0.3)'], 16);
      light.position.y = 15.6;
      g.add(slab, tower, crown, ringA, beam, post, light);
      return g;
    }
    case 'deepwell': {
      const dark = k.plate(0x2a2f36, 0.75, 0.6);
      const vault = new THREE.Mesh(new THREE.BoxGeometry(36, 7, 16), dark);
      g.add(vault);
      for (const x of [-18.6, 18.6]) {
        const end = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 18), dark);
        end.position.x = x;
        g.add(end);
      }
      const hot = new THREE.MeshStandardMaterial({
        color: 0x2a0c08,
        emissive: new THREE.Color(0xff3a16),
        emissiveIntensity: 2.3,
        roughness: 0.9,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < 12; i += 1) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 15, 14), hot);
        fin.position.set(-16.5 + i * 3, 11, 0);
        g.add(fin);
      }
      const strip = new THREE.Mesh(new THREE.BoxGeometry(31, 0.25, 0.3), k.glow(0x7fe3f2, 5));
      strip.position.set(0, -1, 8.2);
      strip.name = 'strip';
      const warmth = halo(['rgba(255,120,60,0.35)', 'rgba(255,60,20,0.12)'], 80);
      warmth.position.y = 10;
      g.add(strip, warmth);
      return g;
    }
    default:
      return null;
  }
}

/* ----------------------------------------------------------------- station */

/** Tallow Station. Grows with its facilities so progress is visible on the map. */
export function buildStation(levels: Record<string, number>): THREE.Group {
  const k = getKit();
  const lv = (key: string): number => levels[key] ?? 0;
  const root = new THREE.Group();
  const hull = k.plate(0xddd6c4, 0.5, 0.45);
  const dark = k.plate(0x3a4148, 0.75, 0.55);
  const ringMat = k.lit(0xd9d2c0, true, 2.4);
  ringMat.emissiveMap = ringMat.emissiveMap?.clone() ?? null;
  if (ringMat.emissiveMap) {
    ringMat.emissiveMap.repeat.set(10, 1);
    ringMat.emissiveMap.needsUpdate = true;
  }

  const spin = new THREE.Group();
  spin.name = 'spin';
  root.add(spin);

  const hubHeight = 6 + lv('command') * 1.5;
  spin.add(new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, hubHeight, 24, 1, true), k.lit(0xd9d2c0, true, 2)));
  for (const y of [hubHeight / 2, -hubHeight / 2]) {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.75, 0.8, 24), hull);
    cap.position.y = y + Math.sign(y) * 0.4;
    if (y < 0) cap.rotation.x = Math.PI;
    spin.add(cap);
  }
  const rings = Math.min(3, 1 + Math.floor(lv('command') / 2));
  for (let r = 0; r < rings; r += 1) {
    const radius = 7 + r * 3;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.7, 12, 72), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = r * 1.3 - 0.4;
    spin.add(ring);
    for (let i = 0; i < 4; i += 1) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 2, 0.35, 0.35), dark);
      spoke.rotation.y = (i * Math.PI) / 4 + r * 0.2;
      spoke.position.y = ring.position.y;
      spin.add(spoke);
    }
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), k.glow(0xffffff, 6));
  beacon.position.y = hubHeight / 2 + 1.1;
  spin.add(beacon);

  // Static structures hang off the hub and do not turn with the ring.
  for (let i = 0; i < lv('reactor'); i += 1) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.28, 10, 28), k.glow(0x7fe3f2, 3.2));
    coil.rotation.x = Math.PI / 2;
    coil.position.y = -hubHeight / 2 - 1.6 - i * 1.3;
    root.add(coil);
  }
  if (lv('reactor') > 0) {
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, lv('reactor') * 1.3 + 1, 12), dark);
    core.position.y = -hubHeight / 2 - 1.6 - (lv('reactor') - 1) * 0.65;
    root.add(core);
  }
  for (let i = 0; i < lv('shipyard'); i += 1) {
    const slip = new THREE.Group();
    slip.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 12), dark));
    for (let f = 0; f < 4; f += 1) {
      const frame = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.12, 6, 4), dark);
      frame.rotation.z = Math.PI / 4;
      frame.position.set(0, 1.6, -4 + f * 2.8);
      slip.add(frame);
    }
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.1, 10), k.glow(0xffd9a0, 3));
    lamp.position.y = 0.32;
    slip.add(lamp);
    slip.position.set(-15 - i * 4.6, -2.2, 3);
    root.add(slip);
  }
  for (let i = 0; i < lv('warehouse'); i += 1) {
    const tank = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.2, 3.2), i % 2 ? dark : hull);
    tank.position.set(13.5 + (i % 2) * 2.6, 3.8 + Math.floor(i / 2) * 2.6, -3);
    root.add(tank);
  }
  for (let i = 0; i < lv('refinery'); i += 1) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.85, 5, 12), dark);
    stack.position.set(3 + i * 2, 6, 11);
    const mouth = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 12), k.glow(0xff8a3a, 5));
    mouth.position.set(3 + i * 2, 8.5, 11);
    root.add(stack, mouth);
  }
  if (lv('surveylab') > 0) {
    const dishMat = k.plate(0xddd6c4, 0.4, 0.35);
    dishMat.side = THREE.DoubleSide;
    const dishMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.4 + lv('surveylab') * 0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 3.2),
      dishMat,
    );
    dishMesh.rotation.x = Math.PI;
    dishMesh.position.set(0, hubHeight / 2 + 6.2 + lv('surveylab') * 0.5, 0);
    const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.4, 6), dark);
    stalk.position.y = hubHeight / 2 + 2.6;
    root.add(dishMesh, stalk);
  }
  return root;
}
