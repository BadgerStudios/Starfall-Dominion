import * as THREE from 'three';

/**
 * Surface textures, painted to canvases at load.
 *
 * Hull plating, lit windows and rock are all drawn procedurally from a seeded
 * generator, so they are identical on every run and need no image files.
 */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function finish(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Recursive panel layout: big plates split into smaller ones, unevenly. */
function panels(
  rand: () => number,
  x: number,
  y: number,
  w: number,
  h: number,
  depth: number,
  out: [number, number, number, number][],
): void {
  if (depth <= 0 || (w < 70 && h < 70) || (depth < 3 && rand() < 0.22)) {
    out.push([x, y, w, h]);
    return;
  }
  const splitWide = w > h ? rand() < 0.8 : rand() < 0.2;
  const t = 0.3 + rand() * 0.4;
  if (splitWide) {
    panels(rand, x, y, w * t, h, depth - 1, out);
    panels(rand, x + w * t, y, w * (1 - t), h, depth - 1, out);
  } else {
    panels(rand, x, y, w, h * t, depth - 1, out);
    panels(rand, x, y + h * t, w, h * (1 - t), depth - 1, out);
  }
}

export interface Plating {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

/** Neutral grey plating; the material colour tints it per manufacturer. */
export function platingTexture(seed: number, size = 1024): Plating {
  const rand = rng(seed);
  const colour = document.createElement('canvas');
  const height = document.createElement('canvas');
  colour.width = colour.height = height.width = height.height = size;
  const c = colour.getContext('2d');
  const b = height.getContext('2d');
  if (!c || !b) return { map: finish(colour, true), bump: finish(height, false) };

  c.fillStyle = '#b4b4b4';
  c.fillRect(0, 0, size, size);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, size, size);

  const list: [number, number, number, number][] = [];
  panels(rand, 0, 0, size, size, 6, list);

  for (const [x, y, w, h] of list) {
    const shade = 176 + Math.floor(rand() * 34);
    c.fillStyle = `rgb(${shade},${shade},${shade})`;
    c.fillRect(x, y, w, h);
    const lift = 122 + Math.floor(rand() * 14);
    b.fillStyle = `rgb(${lift},${lift},${lift})`;
    b.fillRect(x, y, w, h);

    const roll = rand();
    if (roll < 0.1 && w > 60 && h > 40) {
      // Vent grille.
      const inset = 10;
      c.fillStyle = '#3c3c3c';
      b.fillStyle = '#404040';
      for (let gy = y + inset; gy < y + h - inset; gy += 7) {
        c.fillRect(x + inset, gy, w - inset * 2, 3);
        b.fillRect(x + inset, gy, w - inset * 2, 3);
      }
    } else if (roll < 0.17 && w > 40 && h > 40) {
      // Access hatch.
      c.strokeStyle = '#5a5a5a';
      c.lineWidth = 2;
      c.strokeRect(x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5);
      b.fillStyle = '#9a9a9a';
      b.fillRect(x + w * 0.25, y + h * 0.25, w * 0.5, h * 0.5);
    } else if (roll < 0.21) {
      // Painted marking.
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(x + 6, y + h * 0.42, Math.min(w - 12, 60), h * 0.12);
    }

    // Seams.
    c.strokeStyle = 'rgba(40,40,40,0.9)';
    c.lineWidth = 2;
    c.strokeRect(x + 0.5, y + 0.5, w, h);
    b.strokeStyle = '#202020';
    b.lineWidth = 3;
    b.strokeRect(x + 0.5, y + 0.5, w, h);

    // Rivets at the corners of larger plates.
    if (w > 50 && h > 50) {
      c.fillStyle = 'rgba(60,60,60,0.8)';
      b.fillStyle = '#c8c8c8';
      for (const [rx, ry] of [
        [x + 7, y + 7],
        [x + w - 7, y + 7],
        [x + 7, y + h - 7],
        [x + w - 7, y + h - 7],
      ] as const) {
        c.fillRect(rx - 1, ry - 1, 2, 2);
        b.fillRect(rx - 2, ry - 2, 4, 4);
      }
    }
  }

  // Grime and scoring: long faint streaks.
  for (let i = 0; i < 160; i += 1) {
    const sx = rand() * size;
    const sy = rand() * size;
    c.fillStyle = `rgba(20,20,20,${0.03 + rand() * 0.06})`;
    c.fillRect(sx, sy, 2 + rand() * 4, 30 + rand() * 160);
  }
  return { map: finish(colour, true), bump: finish(height, false) };
}

/** Rows of lit and unlit windows, for emissive maps. */
export function windowTexture(seed: number, warm = true, size = 512): THREE.CanvasTexture {
  const rand = rng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    for (let y = 14; y < size - 10; y += 26) {
      if (rand() < 0.18) continue;
      for (let x = 8; x < size - 10; x += 14) {
        if (rand() < 0.42) continue;
        const bright = 0.5 + rand() * 0.5;
        ctx.fillStyle = warm
          ? `rgba(255,${200 + Math.floor(rand() * 40)},${130 + Math.floor(rand() * 60)},${bright})`
          : `rgba(150,235,255,${bright})`;
        ctx.fillRect(x, y, 7, 10);
      }
    }
  }
  return finish(canvas, true);
}

/** Mottled rock, used for colour and relief on asteroids. */
export function rockTexture(seed: number, size = 512): THREE.CanvasTexture {
  const rand = rng(seed);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#7a7a7a';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i += 1) {
      const r = 2 + rand() * rand() * 38;
      const v = Math.floor(40 + rand() * 170);
      ctx.fillStyle = `rgba(${v},${v},${v},${0.05 + rand() * 0.16})`;
      ctx.beginPath();
      ctx.arc(rand() * size, rand() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Small sharp craters.
    for (let i = 0; i < 120; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 2 + rand() * 9;
      ctx.fillStyle = 'rgba(25,25,25,0.5)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(210,210,210,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x - 0.6, y - 0.6, r, Math.PI, Math.PI * 1.6);
      ctx.stroke();
    }
  }
  return finish(canvas, false);
}

/** Thin, crisp targeting reticle for map markers. */
export function reticleTexture(size = 512): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const h = size / 2;
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'butt';
    ctx.lineWidth = size / 130;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(h, h, h * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = size / 64;
    // Four bright arcs.
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(h, h, h * 0.72, a - 0.2, a + 0.2);
      ctx.stroke();
    }
    ctx.lineWidth = size / 100;
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      ctx.beginPath();
      ctx.moveTo(h + Math.cos(a) * h * 0.80, h + Math.sin(a) * h * 0.80);
      ctx.lineTo(h + Math.cos(a) * h * 0.95, h + Math.sin(a) * h * 0.95);
      ctx.stroke();
    }
  }
  return new THREE.CanvasTexture(canvas);
}
