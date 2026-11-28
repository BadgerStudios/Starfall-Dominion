import * as THREE from 'three';

/**
 * Sky, gas giant and rings, drawn entirely by shaders.
 *
 * Nothing here samples a bitmap: every star, cloud band and ring gap is
 * computed per pixel from noise functions. That is what makes the backdrop
 * hold up at 4K - there is no texture resolution to run out of.
 */

const NOISE = /* glsl */ `
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float vnoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
          mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
          mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float fbm(vec3 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 6; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + vec3(1.7, 9.2, 4.1);
      a *= 0.5;
    }
    return s;
  }
`;

/* --------------------------------------------------------------------- sky */

export function createSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms: { uSun: { value: new THREE.Vector3(1, 0.3, 0.6).normalize() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSun;
      ${NOISE}

      // One layer of stars: at most one per cell, at a jittered position.
      vec3 starLayer(vec3 d, float scale, float density) {
        float size = 190.0 / scale;
        vec3 p = d * scale;
        vec3 cell = floor(p);
        float h = hash13(cell);
        if (h > density) return vec3(0.0);
        vec3 centre = cell + 0.25 + 0.5 * vec3(hash13(cell + 3.1), hash13(cell + 7.7), hash13(cell + 11.3));
        float dist = length(p - centre);
        float mag = pow(hash13(cell + 19.0), 9.0);
        float core = smoothstep((0.075 + mag * 0.075) / size, 0.0, dist);
        vec3 tint = mix(vec3(1.0, 0.80, 0.62), vec3(0.68, 0.82, 1.0), hash13(cell + 5.0));
        return tint * core * core * (0.30 + mag * 3.6);
      }

      void main() {
        vec3 d = normalize(vDir);

        // A broad luminous band, as if looking along a galactic plane.
        vec3 axis = normalize(vec3(0.28, 0.9, -0.33));
        float lat = dot(d, axis);
        float band = exp(-lat * lat * 7.0);

        float warp = fbm(d * 3.1);
        float cloud = fbm(d * 2.2 + warp * 1.4);
        float fine = fbm(d * 9.0 + cloud * 2.0);
        float density = smoothstep(0.38, 0.86, cloud) * (0.25 + 0.75 * band);

        vec3 teal = vec3(0.030, 0.105, 0.135);
        vec3 violet = vec3(0.075, 0.045, 0.120);
        vec3 ember = vec3(0.150, 0.060, 0.030);
        float hue = fbm(d * 1.3 + 4.0);
        vec3 nebula = mix(teal, violet, smoothstep(0.35, 0.65, hue));
        nebula = mix(nebula, ember, smoothstep(0.62, 0.85, fbm(d * 1.9 - 2.0)) * 0.8);

        // Dark dust lanes cut through the bright band.
        float dust = smoothstep(0.50, 0.72, fbm(d * 5.5 + 12.0)) * band;

        vec3 col = vec3(0.004, 0.006, 0.010);
        col += nebula * density * (0.42 + 0.7 * fine);
        col += vec3(0.05, 0.055, 0.07) * band * 0.35;
        col *= 1.0 - dust * 0.75;

        vec3 stars = starLayer(d, 190.0, 0.34) + starLayer(d, 95.0, 0.20) + starLayer(d, 420.0, 0.42) * 0.55;
        stars *= 1.0 - dust * 0.6;
        col += stars * (0.7 + band * 0.9);

        // Soft halo toward the star itself.
        float s = max(dot(d, uSun), 0.0);
        col += vec3(1.0, 0.86, 0.66) * (pow(s, 90.0) * 0.5 + pow(s, 9.0) * 0.035);

        gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

/* ------------------------------------------------------------------ planet */

export interface Giant {
  group: THREE.Group;
  update(time: number, camera: THREE.Camera): void;
}

export function createGiant(radius: number, sunDir: THREE.Vector3): Giant {
  const group = new THREE.Group();
  const uniforms = {
    uSun: { value: sunDir.clone() },
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
  };

  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 128, 96),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vObj;
        varying vec3 vWorldN;
        varying vec3 vWorld;
        void main() {
          vObj = normalize(position);
          vWorldN = normalize(mat3(modelMatrix) * normal);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vObj;
        varying vec3 vWorldN;
        varying vec3 vWorld;
        uniform vec3 uSun;
        uniform vec3 uCam;
        uniform float uTime;
        ${NOISE}

        vec3 bandColour(float t) {
          // Storm-slate, ochre and bone, in a hand-picked order.
          vec3 a = vec3(0.115, 0.165, 0.215);
          vec3 b = vec3(0.330, 0.400, 0.450);
          vec3 c = vec3(0.620, 0.560, 0.430);
          vec3 d = vec3(0.780, 0.730, 0.610);
          vec3 e = vec3(0.420, 0.300, 0.230);
          float x = fract(t);
          float k = floor(t);
          float pick = hash13(vec3(k, 3.0, 7.0));
          float next = hash13(vec3(k + 1.0, 3.0, 7.0));
          vec3 c0 = pick < 0.25 ? a : pick < 0.5 ? b : pick < 0.72 ? c : pick < 0.9 ? d : e;
          vec3 c1 = next < 0.25 ? a : next < 0.5 ? b : next < 0.72 ? c : next < 0.9 ? d : e;
          return mix(c0, c1, smoothstep(0.25, 0.75, x));
        }

        void main() {
          vec3 p = normalize(vObj);
          float lat = p.y;
          float lon = atan(p.z, p.x);

          // Zonal flow: stretch noise hard along longitude so it reads as wind.
          vec3 flow = vec3(p.x * 2.2, lat * 15.0, p.z * 2.2);
          float turb = fbm(flow + vec3(uTime * 0.012, 0.0, uTime * 0.008));
          float curl = fbm(vec3(p.x * 6.0, lat * 34.0, p.z * 6.0) - uTime * 0.02);
          float warped = lat + (turb - 0.5) * 0.085 + (curl - 0.5) * 0.02;

          vec3 col = mix(bandColour(warped * 7.5 + 20.0), bandColour(warped * 19.0 + 3.0), 0.32);
          col = mix(col, vec3(0.50, 0.47, 0.42), 0.22);
          // Fine streaks inside each band.
          float streak = fbm(vec3(p.x * 9.0 + turb * 5.0, warped * 90.0, p.z * 9.0));
          col *= 0.78 + 0.44 * streak;

          // One great storm, drifting.
          vec2 sp = vec2(mod(lon - uTime * 0.004 + 3.14159, 6.28318) - 3.9, (lat + 0.27) * 3.2);
          float sd = length(sp * vec2(1.0, 1.9));
          float swirl = fbm(vec3(sp * 9.0 + sd * 6.0, uTime * 0.03));
          float storm = smoothstep(0.34, 0.05, sd);
          col = mix(col, mix(vec3(0.62, 0.30, 0.19), vec3(0.86, 0.62, 0.42), swirl), storm * 0.85);

          // Polar haze.
          col = mix(col, vec3(0.22, 0.30, 0.36), smoothstep(0.62, 0.98, abs(lat)));

          vec3 n = normalize(vWorldN);
          vec3 v = normalize(uCam - vWorld);
          float ndl = dot(n, uSun);
          float day = smoothstep(-0.12, 0.42, ndl);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);

          vec3 lit = pow(col, vec3(1.35)) * (day * 0.95 + 0.01);
          // Limb darkening on the day side, a thin blue scatter at the edge.
          lit *= mix(1.0, 0.55, fres * day);
          lit += vec3(0.20, 0.36, 0.56) * fres * day * 0.35;
          // Warm terminator.
          lit += vec3(0.50, 0.20, 0.08) * smoothstep(0.0, 0.2, ndl) * smoothstep(0.42, 0.1, ndl) * 0.10;

          gl_FragColor = vec4(lit, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  group.add(surface);

  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.045, 96, 64),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      vertexShader: /* glsl */ `
        varying vec3 vWorldN;
        varying vec3 vWorld;
        void main() {
          vWorldN = normalize(mat3(modelMatrix) * normal);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vWorldN;
        varying vec3 vWorld;
        uniform vec3 uSun;
        uniform vec3 uCam;
        void main() {
          vec3 n = normalize(vWorldN);
          vec3 v = normalize(uCam - vWorld);
          float rim = pow(max(dot(-n, v), 0.0), 2.2);
          float halo = smoothstep(0.0, 0.55, rim) * (1.0 - smoothstep(0.55, 1.0, rim));
          float day = smoothstep(-0.35, 0.5, dot(n, uSun));
          gl_FragColor = vec4(vec3(0.30, 0.52, 0.78) * halo * day * 0.9, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  group.add(atmosphere);

  const rings = new THREE.Mesh(
    new THREE.RingGeometry(radius * 1.3, radius * 1.95, 256, 1),
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uInner: { value: radius * 1.3 }, uOuter: { value: radius * 1.95 }, uRadius: { value: radius } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vWorld;
        varying vec3 vCentre;
        void main() {
          vLocal = position;
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          vCentre = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vLocal;
        varying vec3 vWorld;
        varying vec3 vCentre;
        uniform vec3 uSun;
        uniform float uInner;
        uniform float uOuter;
        uniform float uRadius;
        ${NOISE}
        void main() {
          float r = length(vLocal.xy);
          float t = (r - uInner) / (uOuter - uInner);

          // Ringlets at three scales, plus two clean gaps.
          float fine = vnoise(vec3(t * 220.0, 1.0, 0.0));
          float mid = vnoise(vec3(t * 46.0, 5.0, 0.0));
          float broad = vnoise(vec3(t * 9.0, 9.0, 0.0));
          float density = 0.25 + 0.75 * (broad * 0.55 + mid * 0.3 + fine * 0.15);
          density *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.9, t);
          density *= 1.0 - smoothstep(0.02, 0.0, abs(t - 0.58)) * 0.95;
          density *= 1.0 - smoothstep(0.012, 0.0, abs(t - 0.83)) * 0.85;
          density *= 0.55 + 0.45 * smoothstep(0.1, 0.5, t);

          // Planet shadow: is the planet between this point and the star?
          vec3 rel = vWorld - vCentre;
          float along = dot(rel, uSun);
          float off = length(rel - along * uSun);
          float shadow = along < 0.0 ? smoothstep(uRadius * 0.96, uRadius * 1.04, off) : 1.0;

          vec3 col = mix(vec3(0.52, 0.47, 0.40), vec3(0.83, 0.80, 0.72), mid);
          col = mix(col, vec3(0.40, 0.44, 0.50), smoothstep(0.7, 1.0, t) * 0.6);
          col *= 0.05 + 0.95 * shadow;

          gl_FragColor = vec4(col * 0.42, density * 0.62);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  rings.rotation.x = -Math.PI / 2;
  group.add(rings);

  return {
    group,
    update(time, camera) {
      uniforms.uTime.value = time;
      uniforms.uCam.value.copy(camera.position);
    },
  };
}

/** Soft radial glow, drawn once at high resolution. */
export function glowTexture(inner: string, outer: string, size = 512): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const h = size / 2;
    const g = ctx.createRadialGradient(h, h, 0, h, h, h);
    g.addColorStop(0, inner);
    g.addColorStop(0.18, outer);
    g.addColorStop(0.5, 'rgba(0,0,0,0.06)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
