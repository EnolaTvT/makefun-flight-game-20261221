// Vesper Canyon Run — procedural world.
// A tileable heightfield + baked colour map of a desert canyon at dusk: a
// winding river carved between banded mesas, two plateau airstrips, and the
// ring course that follows the river north. Everything is generated from a
// seed at load; there are no assets.

export const WORLD = 4096;          // world units, wraps on both axes
export const GRID = 1024;           // heightfield cells per side
export const CELL = WORLD / GRID;   // 4 units per cell
export const WATER_Y = 16;

// Deterministic PRNG so every visitor flies the same canyon.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise: lattice points wrap, so the map tiles seamlessly.
function makeNoise(seed) {
  const rand = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = (rand() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const val = (ix, iy) => perm[(perm[ix & 255] + iy) & 255] / 255;
  const smooth = (t) => t * t * (3 - 2 * t);
  return (x, y, period) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const w = (i) => ((i % period) + period) % period;
    const a = val(w(xi), w(yi)), b = val(w(xi + 1), w(yi));
    const c = val(w(xi), w(yi + 1)), d = val(w(xi + 1), w(yi + 1));
    const u = smooth(xf), v = smooth(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

const K = (Math.PI * 2) / WORLD;
// The river's centreline. Frequencies are whole cycles per world so it wraps.
export function riverX(z) {
  return WORLD / 2 + 640 * Math.sin(2 * K * z) + 290 * Math.sin(5 * K * z + 1.7) + 90 * Math.sin(11 * K * z + 0.6);
}
export function riverSlope(z) { // dx/dz of the centreline
  return 640 * 2 * K * Math.cos(2 * K * z) + 290 * 5 * K * Math.cos(5 * K * z + 1.7) + 90 * 11 * K * Math.cos(11 * K * z + 0.6);
}

// Airstrips: home strip in the south, destination strip in the north.
// heading 0 = pointing north (-z). Both sit on flattened plateaus.
export const STRIPS = [
  { name: 'Ember Flats', x: riverX(3560) + 430, z: 3560, y: 148, len: 560, wid: 46 },
  { name: 'Vesper Field', x: riverX(360) - 430, z: 360, y: 152, len: 560, wid: 46 },
];

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const sstep = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

export class World {
  constructor(seed = 20261221) {
    this.heights = new Float32Array(GRID * GRID);
    this.colors = new Uint32Array(GRID * GRID); // ABGR packed, ready for ImageData
    this.build(seed);
    this.course = this.buildCourse();
    this.balloons = this.buildBalloons(seed);
    this.clouds = this.buildClouds(seed);
  }

  build(seed) {
    const noise = makeNoise(seed);
    const fbm = (x, y) => {
      // x,y in world units; octaves with whole-cycle periods for tiling.
      let sum = 0, amp = 0.55, total = 0;
      for (const [cycles, a] of [[4, 0.55], [8, 0.27], [16, 0.14], [32, 0.07], [64, 0.035]]) {
        sum += a * noise((x / WORLD) * cycles, (y / WORLD) * cycles, cycles);
        total += a; amp *= 0.5;
      }
      return sum / total;
    };
    const H = this.heights;
    for (let gy = 0; gy < GRID; gy++) {
      const z = gy * CELL;
      const rx = riverX(z);
      for (let gx = 0; gx < GRID; gx++) {
        const x = gx * CELL;
        // Mesa country: fbm pushed through terraces so plateaus get flat
        // tops and steep banded walls.
        const n = fbm(x, z);
        const terraced = Math.floor(n * 7) / 7 + sstep(0.72, 1, (n * 7) % 1) / 7;
        let h = 30 + Math.pow(terraced, 1.35) * 300 + fbm(x + 900, z + 400) * 26;
        // Carve the canyon along the river.
        let dRiver = Math.abs(x - rx);
        dRiver = Math.min(dRiver, WORLD - dRiver);
        const carve = sstep(70, 430, dRiver);
        h = mix(WATER_Y - 4 + fbm(x, z + 2000) * 5, h, Math.pow(carve, 1.25));
        // Flatten the airstrip plateaus (with a soft apron).
        for (const s of STRIPS) {
          let dx = Math.abs(x - s.x); dx = Math.min(dx, WORLD - dx);
          let dz = Math.abs(z - s.z); dz = Math.min(dz, WORLD - dz);
          const d = Math.max(dx - s.wid * 1.6, dz - s.len * 0.62);
          h = mix(s.y, h, sstep(0, 190, d));
        }
        H[gy * GRID + gx] = h;
      }
    }
    this.paint(seed);
  }

  paint(seed) {
    const noise = makeNoise(seed ^ 0x9e3779b9);
    const H = this.heights, C = this.colors;
    // Dusk palette, low to high: wet bank, sand, rust, brick, plum shadow,
    // pale cap rock. Sun sits low in the west (-x), warm.
    const bands = [
      [14, 226, 190, 138], [34, 216, 160, 96], [70, 198, 116, 66],
      [115, 176, 84, 52], [165, 148, 66, 48], [215, 124, 62, 52],
      [265, 168, 104, 78], [400, 196, 140, 104],
    ];
    const bandColor = (h, jitter) => {
      const hh = h + jitter * 14;
      for (let i = 1; i < bands.length; i++) {
        if (hh <= bands[i][0]) {
          const [h1, r1, g1, b1] = bands[i - 1], [h2, r2, g2, b2] = bands[i];
          const t = clamp01((hh - h1) / (h2 - h1));
          return [mix(r1, r2, t), mix(g1, g2, t), mix(b1, b2, t)];
        }
      }
      return bands[bands.length - 1].slice(1);
    };
    for (let gy = 0; gy < GRID; gy++) {
      const z = gy * CELL, rx = riverX(z);
      for (let gx = 0; gx < GRID; gx++) {
        const x = gx * CELL, i = gy * GRID + gx, h = H[i];
        const hx = H[gy * GRID + ((gx + 1) & (GRID - 1))] - H[gy * GRID + ((gx - 1) & (GRID - 1))];
        const hz = H[((gy + 1) & (GRID - 1)) * GRID + gx] - H[((gy - 1) & (GRID - 1)) * GRID + gx];
        // Baked lambert from the low western sun + slope darkening.
        const shade = Math.min(1.32, Math.max(0.42, 0.88 - hx * 0.036 + hz * 0.010));
        let [r, g, b] = bandColor(h, noise(gx / 9, gy / 9, 114) - 0.5);
        let dRiver = Math.abs(x - rx); dRiver = Math.min(dRiver, WORLD - dRiver);
        if (h < WATER_Y + 1.5 && dRiver < 120) {
          // River: deep teal with a sunset glitter path baked in.
          const glit = Math.pow(noise(gx / 3, gy / 3, 342), 3) * 90;
          r = 26 + glit; g = 92 + glit * 0.7; b = 104 + glit * 0.45;
        } else {
          // Scrub speckle on gentle low ground.
          const scrub = noise(gx / 2.2, gy / 2.2, 466);
          if (h > 30 && h < 150 && Math.abs(hx) + Math.abs(hz) < 5 && scrub > 0.88) {
            r = mix(r, 74, 0.20); g = mix(g, 92, 0.20); b = mix(b, 52, 0.20);
          }
          const strata = ((h / 23) % 1 + 1) % 1 < 0.12 ? 0.90 : 1;
          r *= shade * strata; g *= shade * strata; b *= shade * strata;
        }
        // Runway paint: asphalt, threshold bars, centreline dashes.
        for (const s of STRIPS) {
          let dx = x - s.x; if (dx > WORLD / 2) dx -= WORLD; if (dx < -WORLD / 2) dx += WORLD;
          let dz = z - s.z; if (dz > WORLD / 2) dz -= WORLD; if (dz < -WORLD / 2) dz += WORLD;
          if (Math.abs(dx) < s.wid / 2 && Math.abs(dz) < s.len / 2) {
            r = 52; g = 50; b = 56;
            const edge = Math.abs(dx) > s.wid / 2 - 3;
            const dash = Math.abs(dx) < 1.6 && ((dz % 64) + 64) % 64 < 34;
            const thresh = Math.abs(dz) > s.len / 2 - 26 && Math.abs(((dx % 11) + 11) % 11 - 5.5) < 2.6;
            if (edge || dash || thresh) { r = 238; g = 230; b = 210; }
          }
        }
        C[i] = (255 << 24) | (Math.min(255, b) << 16) | (Math.min(255, g) << 8) | Math.min(255, r);
      }
    }
  }

  // Bilinear height sample, wrapping.
  heightAt(x, z) {
    const gx = (((x / CELL) % GRID) + GRID) % GRID;
    const gz = (((z / CELL) % GRID) + GRID) % GRID;
    const x0 = Math.floor(gx), z0 = Math.floor(gz);
    const x1 = (x0 + 1) & (GRID - 1), z1 = (z0 + 1) & (GRID - 1);
    const fx = gx - x0, fz = gz - z0, H = this.heights;
    const a = H[z0 * GRID + x0], b = H[z0 * GRID + x1];
    const c = H[z1 * GRID + x0], d = H[z1 * GRID + x1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  // 14 ember rings following the river from the home strip to Vesper Field.
  buildCourse() {
    const rings = [];
    const N = 14;
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const z = 3220 - t * 2680;                       // 3220 → 540, heading north
      const sway = Math.sin(i * 1.9) * 55;             // weave across the channel
      const x = riverX(z) + sway;
      const y = WATER_Y + 96 + Math.sin(i * 2.3) * 34 + t * 26;
      // Ring plane normal = course direction there (mostly northward).
      const dz = -1, dx = riverSlope(z) * -1 + Math.cos(i * 1.9) * 0.18;
      const len = Math.hypot(dx, dz);
      rings.push({ x, y, z, nx: dx / len, nz: dz / len, r: 30, passed: false, flash: 0 });
    }
    return rings;
  }

  buildBalloons(seed) {
    const rand = mulberry32(seed ^ 0x51ab);
    const hues = [[214, 84, 60], [66, 130, 180], [232, 168, 64], [128, 84, 170], [72, 160, 110], [206, 96, 140]];
    return Array.from({ length: 9 }, (_, i) => {
      const z = 300 + rand() * 3300;
      return {
        x: riverX(z) + (rand() - 0.5) * 700, z,
        y: 190 + rand() * 130, r: 17 + rand() * 7,
        drift: 2 + rand() * 3, phase: rand() * 6.28,
        c1: hues[i % hues.length], c2: hues[(i + 3) % hues.length],
      };
    });
  }

  buildClouds(seed) {
    const rand = mulberry32(seed ^ 0x77c3);
    return Array.from({ length: 46 }, () => ({
      x: rand() * WORLD, z: rand() * WORLD,
      y: 330 + rand() * 190, s: 130 + rand() * 260, a: 0.10 + rand() * 0.16,
    }));
  }

  // Small terrain thumbnail for the minimap, painted once.
  minimap(size = 168) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = size;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(size, size);
    const px = new Uint32Array(img.data.buffer);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        px[y * size + x] = this.colors[(((y / size) * GRID) | 0) * GRID + (((x / size) * GRID) | 0)];
    ctx.putImageData(img, 0, 0);
    return cv;
  }
}
