// Rendering: dusk sky, voxel-space canyon terrain (front-to-back columns
// into an ImageData buffer), projected rings / balloons / clouds / strip
// lights, the chase-view aircraft and the lit cockpit.
import { GRID, CELL, WORLD, STRIPS } from './world.js';

export const W = 1280, H = 720;
export const FOCAL = 940; // ~68° horizontal FOV
const CX = W / 2, CY = H / 2;
const FOG = [233, 152, 108]; // peach haze the canyon melts into

export class Renderer {
  constructor(skyCanvas, terrainCanvas, overlayCanvas, world) {
    this.sky = skyCanvas.getContext('2d');
    this.terr = terrainCanvas.getContext('2d');
    this.ctx = overlayCanvas.getContext('2d');
    this.world = world;
    this.img = this.terr.createImageData(W, H);
    this.px = new Uint32Array(this.img.data.buffer);
    this.ybuf = new Int16Array(W);
    // Precompute the ray-march distance ladder and its fog factors.
    this.steps = [];
    for (let d = 7; d < 2900; d *= 1.0165) this.steps.push(d);
    this.fogF = this.steps.map((d) => 1 - Math.exp(-d / 1350));
    this.stars = Array.from({ length: 130 }, (_, i) => ({
      x: ((i * 7919) % W), y: ((i * 104729) % (H * 0.42)), r: 0.6 + ((i * 31) % 10) / 9,
      tw: (i % 7) / 7,
    }));
  }

  // Camera basis from yaw/pitch/roll. yaw 0 = north (-z), pitch + = nose up,
  // roll + = banked right.
  basis(cam) {
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const fwd = [sy * cp, sp, -cy * cp];
    let right = [cy, 0, sy];
    let up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0],
    ];
    const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
    const r2 = right.map((v, i) => v * cr - up[i] * sr);
    const u2 = right.map((v, i) => v * sr + up[i] * cr);
    return { fwd, right: r2, up: u2 };
  }

  // Project a world point (wrap-aware). Returns [sx, sy, dist] or null.
  project(cam, b, x, y, z) {
    let dx = x - cam.x, dz = z - cam.z;
    if (dx > WORLD / 2) dx -= WORLD; if (dx < -WORLD / 2) dx += WORLD;
    if (dz > WORLD / 2) dz -= WORLD; if (dz < -WORLD / 2) dz += WORLD;
    const dy = y - cam.y;
    const f = dx * b.fwd[0] + dy * b.fwd[1] + dz * b.fwd[2];
    if (f < 4) return null;
    const r = dx * b.right[0] + dy * b.right[1] + dz * b.right[2];
    const u = dx * b.up[0] + dy * b.up[1] + dz * b.up[2];
    return [CX + (r / f) * FOCAL, CY - (u / f) * FOCAL, f];
  }

  drawSky(cam, time) {
    const g = this.sky;
    const horizon = CY + Math.tan(cam.pitch) * FOCAL + H * 0.04;
    g.save();
    g.translate(CX, CY);
    g.rotate(-cam.roll * 0.92);
    g.translate(-CX, -CY);
    const grad = g.createLinearGradient(0, -H * 0.3, 0, horizon + 60);
    grad.addColorStop(0, '#1c1e46');
    grad.addColorStop(0.34, '#46305e');
    grad.addColorStop(0.58, '#8a3d5c');
    grad.addColorStop(0.8, '#d96a4a');
    grad.addColorStop(1, '#f7b267');
    g.fillStyle = grad;
    g.fillRect(-W * 0.4, -H * 0.4, W * 1.8, horizon + H * 0.4 + 80);
    // Stars fading in overhead.
    for (const s of this.stars) {
      const a = Math.max(0, 0.75 - s.y / (H * 0.5)) * (0.55 + 0.45 * Math.sin(time * 1.7 + s.tw * 9));
      if (a <= 0.02) continue;
      g.fillStyle = `rgba(230,235,255,${a.toFixed(3)})`;
      g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.29); g.fill();
    }
    // The sun, low in the west (heading 270°), and a crescent moon opposite.
    const sunAz = -Math.PI / 2;
    let dAz = sunAz - cam.yaw;
    dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));
    if (Math.abs(dAz) < 1.5) {
      const sx = CX + Math.tan(dAz) * FOCAL, sy = horizon - 52;
      const glow = g.createRadialGradient(sx, sy, 4, sx, sy, 430);
      glow.addColorStop(0, 'rgba(255,214,150,0.95)');
      glow.addColorStop(0.18, 'rgba(255,166,96,0.55)');
      glow.addColorStop(0.55, 'rgba(240,110,80,0.18)');
      glow.addColorStop(1, 'rgba(240,110,80,0)');
      g.fillStyle = glow;
      g.fillRect(sx - 440, sy - 440, 880, 880);
      g.fillStyle = '#ffe3ae';
      g.beginPath(); g.arc(sx, sy, 34, 0, 6.29); g.fill();
      g.fillStyle = 'rgba(255,240,205,0.9)';
      g.beginPath(); g.arc(sx, sy, 27, 0, 6.29); g.fill();
    }
    let mAz = Math.PI / 2 - cam.yaw;
    mAz = Math.atan2(Math.sin(mAz), Math.cos(mAz));
    if (Math.abs(mAz) < 1.4) {
      const mx = CX + Math.tan(mAz) * FOCAL, my = horizon - 300;
      g.fillStyle = 'rgba(238,240,248,0.92)';
      g.beginPath(); g.arc(mx, my, 17, 0, 6.29); g.fill();
      g.fillStyle = 'rgba(52,42,84,0.92)';
      g.beginPath(); g.arc(mx + 9, my - 5, 14.5, 0, 6.29); g.fill();
    }
    // Long dusk cloud bands, drifting slowly, lit from below.
    for (let i = 0; i < 7; i++) {
      const seed = i * 137.5;
      const bx = ((seed * 3.1 + time * (2 + i)) % (W * 1.7)) - W * 0.35;
      const by = horizon - 90 - i * 52 - Math.sin(seed) * 22;
      const bw = 260 + (i % 3) * 150;
      const cg = g.createRadialGradient(bx, by, 6, bx, by, bw / 2);
      cg.addColorStop(0, i % 2 ? 'rgba(96,52,84,0.50)' : 'rgba(255,150,104,0.34)');
      cg.addColorStop(1, 'rgba(96,52,84,0)');
      g.fillStyle = cg;
      g.save(); g.translate(bx, by); g.scale(1, 0.16); g.translate(-bx, -by);
      g.beginPath(); g.arc(bx, by, bw / 2, 0, 6.29); g.fill(); g.restore();
    }
    g.restore();
  }

  drawTerrain(cam) {
    const { heights, colors } = this.world;
    const px = this.px, ybuf = this.ybuf;
    px.fill(0);
    ybuf.fill(H);
    const horizon = CY + Math.tan(cam.pitch) * FOCAL + H * 0.04;
    const tilt = Math.tan(cam.roll);
    const sinYaw = Math.sin(cam.yaw), cosYaw = Math.cos(cam.yaw);
    const steps = this.steps, fogF = this.fogF;
    for (let sx = 0; sx < W; sx += 2) {
      const ang = Math.atan((sx - CX) / FOCAL);
      const ca = Math.cos(ang), sa = Math.sin(ang);
      // Ray direction in world xz: forward rotated by the column angle.
      const dirx = sinYaw * ca + cosYaw * sa;
      const dirz = -cosYaw * ca + sinYaw * sa;
      const colHorizon = horizon - (sx - CX) * tilt;
      let top = H;
      for (let si = 0; si < steps.length; si++) {
        const d = steps[si];
        const wx = cam.x + dirx * d, wz = cam.z + dirz * d;
        const gx = (((wx / CELL) | 0) % GRID + GRID) % GRID;
        const gz = (((wz / CELL) | 0) % GRID + GRID) % GRID;
        const idx = gz * GRID + gx;
        const h = heights[idx];
        const yProj = colHorizon + ((cam.y - h) / (d * ca)) * FOCAL;
        const yTop = yProj < 0 ? 0 : yProj | 0;
        if (yTop < top) {
          const c = colors[idx], f = fogF[si];
          const dith = 0.982 + (((sx * 73856093) ^ (si * 19349663)) & 255) / 255 * 0.036;
          const inv = (1 - f) * dith;
          const r = ((c & 255) * inv + FOG[0] * f) | 0;
          const gg = (((c >> 8) & 255) * inv + FOG[1] * f) | 0;
          const b = (((c >> 16) & 255) * inv + FOG[2] * f) | 0;
          const packed = (255 << 24) | (b << 16) | (gg << 8) | r;
          let o = yTop * W + sx;
          for (let y = yTop; y < top; y++, o += W) { px[o] = packed; px[o + 1] = packed; }
          top = yTop;
          if (top <= 0) break;
        }
      }
      ybuf[sx] = top;
    }
    this.terr.putImageData(this.img, 0, 0);
  }

  drawObjects(cam, b, state, time) {
    const g = this.ctx;
    const items = [];
    for (const c of this.world.clouds) {
      const p = this.project(cam, b, c.x, c.y, c.z);
      if (p && p[2] < 2600) items.push({ d: p[2], draw: () => this.cloud(g, p, c) });
    }
    for (const bal of this.world.balloons) {
      const bx = bal.x + Math.sin(time * 0.05 + bal.phase) * 30;
      const by = bal.y + Math.sin(time * 0.3 + bal.phase) * 5;
      const p = this.project(cam, b, bx, by, bal.z);
      if (p && p[2] < 2400) items.push({ d: p[2], draw: () => this.balloon(g, p, bal) });
    }
    state.rings.forEach((ring, i) => {
      const p = this.project(cam, b, ring.x, ring.y, ring.z);
      if (p && p[2] < (i === state.nextRing ? 2600 : 1650)) items.push({ d: p[2], draw: () => this.ring(g, cam, b, ring, i === state.nextRing, time) });
    });
    items.sort((a, b2) => b2.d - a.d);
    for (const it of items) it.draw();
    this.stripLights(g, cam, b, time);
    this.particles(g, cam, b, state.particles);
    this.birds(g, cam, b, state.birds, time);
  }

  cloud(g, p, c) {
    const r = (c.s * FOCAL) / p[2] / 2;
    if (r < 6) return;
    const grad = g.createRadialGradient(p[0], p[1], r * 0.1, p[0], p[1], r);
    grad.addColorStop(0, `rgba(255,196,160,${c.a})`);
    grad.addColorStop(0.6, `rgba(214,130,130,${c.a * 0.55})`);
    grad.addColorStop(1, 'rgba(190,110,130,0)');
    g.fillStyle = grad;
    g.save(); g.translate(p[0], p[1]); g.scale(1, 0.34); g.translate(-p[0], -p[1]);
    g.beginPath(); g.arc(p[0], p[1], r, 0, 6.29); g.fill(); g.restore();
  }

  balloon(g, p, bal) {
    const r = (bal.r * FOCAL) / p[2];
    if (r < 3) return;
    const [x, y] = p;
    g.save();
    g.beginPath();
    g.moveTo(x, y + r * 1.25);
    g.bezierCurveTo(x - r * 1.05, y + r * 0.5, x - r * 0.92, y - r * 0.95, x, y - r);
    g.bezierCurveTo(x + r * 0.92, y - r * 0.95, x + r * 1.05, y + r * 0.5, x, y + r * 1.25);
    g.clip();
    const [r1, g1, b1] = bal.c1, [r2, g2, b2] = bal.c2;
    for (let i = -3; i < 4; i++) {
      g.fillStyle = i % 2 ? `rgb(${r1},${g1},${b1})` : `rgb(${r2},${g2},${b2})`;
      const sx = x + (i / 3.4) * r;
      g.beginPath();
      g.ellipse(sx, y, r * 0.34, r * 1.15, 0, 0, 6.29);
      g.fill();
    }
    const shade = g.createLinearGradient(x - r, 0, x + r, 0);
    shade.addColorStop(0, 'rgba(255,190,130,0.35)');
    shade.addColorStop(0.55, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(30,16,48,0.42)');
    g.fillStyle = shade;
    g.fillRect(x - r * 1.1, y - r * 1.1, r * 2.2, r * 2.5);
    g.restore();
    // Ropes + basket + burner glow.
    g.strokeStyle = 'rgba(40,26,30,0.85)';
    g.lineWidth = Math.max(1, r * 0.03);
    g.beginPath();
    g.moveTo(x - r * 0.34, y + r * 1.05); g.lineTo(x - r * 0.2, y + r * 1.62);
    g.moveTo(x + r * 0.34, y + r * 1.05); g.lineTo(x + r * 0.2, y + r * 1.62);
    g.stroke();
    g.fillStyle = '#6d4a2f';
    g.fillRect(x - r * 0.24, y + r * 1.6, r * 0.48, r * 0.34);
    g.fillStyle = 'rgba(255,170,80,0.85)';
    g.beginPath(); g.arc(x, y + r * 1.42, Math.max(1.4, r * 0.09), 0, 6.29); g.fill();
  }

  ring(g, cam, b, ring, isNext, time) {
    // Sample the torus circle in 3D and stroke the projected loop.
    const rx = -ring.nz, rz = ring.nx; // ring's horizontal axis
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const ox = rx * Math.cos(a) * ring.r, oz = rz * Math.cos(a) * ring.r;
      const oy = Math.sin(a) * ring.r;
      const p = this.project(cam, b, ring.x + ox, ring.y + oy, ring.z + oz);
      if (!p) return;
      pts.push(p);
    }
    const centre = this.project(cam, b, ring.x, ring.y, ring.z);
    if (!centre) return;
    const dist = centre[2];
    const pulse = isNext ? 0.75 + 0.25 * Math.sin(time * 4.2) : 1;
    const col = ring.passed ? [110, 255, 170] : isNext ? [255, 196, 84] : [96, 220, 230];
    const alpha = ring.passed ? 0.3 : isNext ? 0.95 : 0.42;
    // Beacon pillar to the ground for the next ring.
    if (isNext && !ring.passed) {
      const groundY = this.world.heightAt(ring.x, ring.z);
      const gp = this.project(cam, b, ring.x, groundY, ring.z);
      if (gp) {
        const grad = g.createLinearGradient(0, centre[1], 0, gp[1]);
        grad.addColorStop(0, `rgba(255,196,84,${0.34 * pulse})`);
        grad.addColorStop(1, 'rgba(255,196,84,0)');
        g.fillStyle = grad;
        const wdt = Math.max(3, (ring.r * 0.5 * FOCAL) / dist);
        g.fillRect(centre[0] - wdt / 2, centre[1], wdt, gp[1] - centre[1]);
        g.fillStyle = `rgba(255,190,90,${0.22 * pulse})`;
        g.beginPath();
        g.ellipse(gp[0], gp[1], wdt * 2.6, wdt * 0.55, 0, 0, 6.29);
        g.fill();
      }
    }
    const path = () => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])));
      g.closePath();
    };
    if (isNext && !ring.passed) { // glassy fill so the target reads instantly
      path();
      g.fillStyle = `rgba(255,205,110,${0.10 * pulse})`;
      g.fill();
    }
    const core = Math.max(2, (2.6 * FOCAL) / dist);
    path();
    g.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${alpha * 0.28})`;
    g.lineWidth = core * 3.4; g.stroke();
    path();
    g.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${alpha})`;
    g.lineWidth = core; g.stroke();
    // Orbiting sparkles on the next ring.
    if (isNext && !ring.passed) {
      for (let i = 0; i < 5; i++) {
        const a = time * 1.6 + (i / 5) * Math.PI * 2;
        const p = this.project(cam, b,
          ring.x + rx * Math.cos(a) * ring.r, ring.y + Math.sin(a) * ring.r, ring.z + rz * Math.cos(a) * ring.r);
        if (!p) continue;
        g.fillStyle = 'rgba(255,240,200,0.95)';
        g.beginPath(); g.arc(p[0], p[1], Math.max(1.6, core * 0.8), 0, 6.29); g.fill();
      }
    }
  }

  stripLights(g, cam, b, time) {
    for (const s of STRIPS) {
      for (let dz = -s.len / 2; dz <= s.len / 2; dz += 56) {
        for (const side of [-1, 1]) {
          const p = this.project(cam, b, s.x + side * (s.wid / 2 + 4), s.y + 2, s.z + dz);
          if (!p || p[2] > 2200) continue;
          const r = Math.max(1.2, (1.5 * FOCAL) / p[2]);
          const end = Math.abs(dz) > s.len / 2 - 30;
          g.fillStyle = end ? 'rgba(120,255,160,0.9)' : 'rgba(255,205,120,0.9)';
          g.beginPath(); g.arc(p[0], p[1], r, 0, 6.29); g.fill();
          g.fillStyle = end ? 'rgba(120,255,160,0.18)' : 'rgba(255,205,120,0.18)';
          g.beginPath(); g.arc(p[0], p[1], r * 3, 0, 6.29); g.fill();
        }
      }
    }
  }

  particles(g, cam, b, list) {
    for (const pt of list) {
      const p = this.project(cam, b, pt.x, pt.y, pt.z);
      if (!p) continue;
      const r = Math.max(1, (pt.size * FOCAL) / p[2]);
      g.fillStyle = `rgba(${pt.col},${(pt.life * 0.5).toFixed(3)})`;
      g.beginPath(); g.arc(p[0], p[1], r, 0, 6.29); g.fill();
    }
  }

  birds(g, cam, b, flock, time) {
    g.strokeStyle = 'rgba(34,24,44,0.85)';
    for (const bird of flock) {
      const p = this.project(cam, b, bird.x, bird.y + Math.sin(time * 2 + bird.phase) * 2, bird.z);
      if (!p || p[2] > 900) continue;
      const s = Math.max(2, (3.2 * FOCAL) / p[2]);
      const flap = Math.sin(time * 9 + bird.phase) * s * 0.55;
      g.lineWidth = Math.max(1, s * 0.14);
      g.beginPath();
      g.moveTo(p[0] - s, p[1] - flap);
      g.quadraticCurveTo(p[0] - s * 0.3, p[1] + s * 0.18, p[0], p[1]);
      g.quadraticCurveTo(p[0] + s * 0.3, p[1] + s * 0.18, p[0] + s, p[1] - flap);
      g.stroke();
    }
  }

  // The player's aircraft, chase view: a cream-and-ember high-wing bush
  // plane seen from behind and slightly above, banking with the turn.
  drawPlane(state, time) {
    const g = this.ctx;
    const x = CX + state.screenX, y = H * 0.635 + state.screenY;
    const bank = -state.roll * 0.88;
    const s = 1.06;
    g.save();
    g.translate(x, y);
    g.rotate(bank);
    g.scale(s, s);
    // Soft shadow of the airframe glow / exhaust haze behind.
    // Wings (high-wing, slight dihedral, ember tips).
    const wing = (side) => {
      const grad = g.createLinearGradient(0, -26, 0, 16);
      grad.addColorStop(0, '#f3e3c2'); grad.addColorStop(0.55, '#dfc294'); grad.addColorStop(1, '#a87f52');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(side * 14, -30);
      g.lineTo(side * 196, -46);
      g.quadraticCurveTo(side * 208, -44, side * 206, -32);
      g.lineTo(side * 190, -8);
      g.lineTo(side * 20, 4);
      g.closePath(); g.fill();
      g.fillStyle = '#e4572e';
      g.beginPath();
      g.moveTo(side * 168, -43); g.lineTo(side * 196, -46);
      g.quadraticCurveTo(side * 208, -44, side * 206, -32);
      g.lineTo(side * 190, -8); g.lineTo(side * 164, -12);
      g.closePath(); g.fill();
      // Aileron line + strut.
      g.strokeStyle = 'rgba(90,58,34,0.55)'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(side * 60, -14); g.lineTo(side * 186, -24); g.stroke();
      g.strokeStyle = '#7c5a38'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(side * 22, 26); g.lineTo(side * 96, -22); g.stroke();
      // Nav light.
      const blink = Math.sin(time * 5.2) > 0.55;
      g.fillStyle = side < 0 ? '#ff4444' : '#3dff7a';
      g.beginPath(); g.arc(side * 203, -34, blink ? 5 : 3.2, 0, 6.29); g.fill();
      if (blink) {
        g.fillStyle = side < 0 ? 'rgba(255,68,68,0.25)' : 'rgba(61,255,122,0.25)';
        g.beginPath(); g.arc(side * 203, -34, 13, 0, 6.29); g.fill();
      }
    };
    wing(-1); wing(1);
    // Tailplane + fin (closest to camera, drawn over the fuselage rear).
    const tailGrad = g.createLinearGradient(0, 30, 0, 78);
    tailGrad.addColorStop(0, '#e8d0a4'); tailGrad.addColorStop(1, '#9a7448');
    g.fillStyle = tailGrad;
    g.beginPath();
    g.moveTo(-88, 52); g.lineTo(-16, 40); g.lineTo(16, 40); g.lineTo(88, 52);
    g.lineTo(80, 68); g.lineTo(-80, 68); g.closePath(); g.fill();
    g.fillStyle = '#e4572e';
    g.beginPath();
    g.moveTo(-88, 52); g.lineTo(-64, 48); g.lineTo(-60, 66); g.lineTo(-80, 68); g.closePath(); g.fill();
    g.beginPath();
    g.moveTo(88, 52); g.lineTo(64, 48); g.lineTo(60, 66); g.lineTo(80, 68); g.closePath(); g.fill();
    // Fuselage: tapered body running away from the camera.
    const body = g.createLinearGradient(-34, 0, 34, 0);
    body.addColorStop(0, '#8a6238'); body.addColorStop(0.32, '#e9d3a6');
    body.addColorStop(0.52, '#f7ead0'); body.addColorStop(0.78, '#c9a26a'); body.addColorStop(1, '#77522e');
    g.fillStyle = body;
    g.beginPath();
    g.moveTo(-13, 66);
    g.bezierCurveTo(-30, 30, -34, -6, -27, -34);
    g.bezierCurveTo(-20, -58, -10, -70, 0, -70);
    g.bezierCurveTo(10, -70, 20, -58, 27, -34);
    g.bezierCurveTo(34, -6, 30, 30, 13, 66);
    g.quadraticCurveTo(0, 74, -13, 66);
    g.fill();
    // Ember cheatline.
    g.fillStyle = '#e4572e';
    g.beginPath();
    g.moveTo(-29, 6); g.quadraticCurveTo(0, -4, 29, 6);
    g.lineTo(27, 20); g.quadraticCurveTo(0, 10, -27, 20); g.closePath(); g.fill();
    // Cabin glass with sunset glint.
    const glass = g.createLinearGradient(-22, -66, 22, -26);
    glass.addColorStop(0, '#2b3a5e'); glass.addColorStop(0.45, '#7d5a78');
    glass.addColorStop(0.72, '#f0a56a'); glass.addColorStop(1, '#33415f');
    g.fillStyle = glass;
    g.beginPath();
    g.moveTo(-21, -30);
    g.bezierCurveTo(-20, -56, -10, -67, 0, -67);
    g.bezierCurveTo(10, -67, 20, -56, 21, -30);
    g.quadraticCurveTo(0, -22, -21, -30);
    g.fill();
    g.strokeStyle = 'rgba(60,40,26,0.8)'; g.lineWidth = 2; g.stroke();
    g.beginPath(); g.moveTo(0, -67); g.lineTo(0, -27); g.stroke();
    // Fin + rudder with registration stripe.
    g.fillStyle = '#e4572e';
    g.beginPath();
    g.moveTo(-4, 66); g.lineTo(-3, 8); g.quadraticCurveTo(0, -2, 6, 6);
    g.lineTo(9, 66); g.quadraticCurveTo(2, 72, -4, 66); g.fill();
    g.fillStyle = '#f7ead0';
    g.fillRect(-2.5, 26, 9, 7);
    // Tailwheel + main gear fairings peeking below.
    g.fillStyle = '#3a3230';
    g.beginPath(); g.ellipse(-38, 34, 9, 15, 0.25, 0, 6.29); g.fill();
    g.beginPath(); g.ellipse(38, 34, 9, 15, -0.25, 0, 6.29); g.fill();
    g.fillStyle = '#e4572e';
    g.beginPath(); g.ellipse(-38, 30, 6, 10, 0.25, 0, 6.29); g.fill();
    g.beginPath(); g.ellipse(38, 30, 6, 10, -0.25, 0, 6.29); g.fill();
    // Beacon strobe on the fin.
    if (Math.sin(time * 5.2 + 2) > 0.8) {
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.beginPath(); g.arc(2, 4, 4.5, 0, 6.29); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.25)';
      g.beginPath(); g.arc(2, 4, 14, 0, 6.29); g.fill();
    }
    g.restore();
  }

  // Cockpit view: canopy frame, cowl + prop blur, lit six-pack gauges.
  drawCockpit(state, time) {
    const g = this.ctx;
    // Canopy pillars.
    g.fillStyle = 'rgba(26,20,26,0.92)';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(120, 0); g.lineTo(46, H); g.lineTo(0, H); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(W, 0); g.lineTo(W - 120, 0); g.lineTo(W - 46, H); g.lineTo(W, H); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(0, 0); g.lineTo(W, 0); g.lineTo(W, 34); g.quadraticCurveTo(CX, 66, 0, 34); g.closePath(); g.fill();
    // Cowl + spinning prop disc.
    const cowl = g.createLinearGradient(CX - 150, 0, CX + 150, 0);
    cowl.addColorStop(0, '#6e4a2a'); cowl.addColorStop(0.5, '#d9b47e'); cowl.addColorStop(1, '#5d3e22');
    g.fillStyle = cowl;
    g.beginPath();
    g.moveTo(CX - 150, H); g.quadraticCurveTo(CX - 122, H - 168, CX - 44, H - 192);
    g.lineTo(CX + 44, H - 192); g.quadraticCurveTo(CX + 122, H - 168, CX + 150, H);
    g.closePath(); g.fill();
    g.fillStyle = '#e4572e';
    g.fillRect(CX - 46, H - 196, 92, 10);
    const propA = time * (14 + state.throttle * 40);
    g.save(); g.translate(CX, H - 194);
    g.fillStyle = 'rgba(240,230,215,0.10)';
    g.beginPath(); g.ellipse(0, 0, 215, 26, 0, 0, 6.29); g.fill();
    g.rotate(Math.sin(propA) * 0.05);
    g.fillStyle = 'rgba(52,40,34,0.55)';
    g.beginPath(); g.ellipse(0, 0, 212, 9, 0, 0, 6.29); g.fill();
    g.restore();
    // Dashboard.
    const dashY = H - 168;
    const dash = g.createLinearGradient(0, dashY, 0, H);
    dash.addColorStop(0, '#2e2530'); dash.addColorStop(0.25, '#1d1822'); dash.addColorStop(1, '#120e16');
    g.fillStyle = dash;
    g.beginPath();
    g.moveTo(120, H); g.lineTo(150, dashY + 26);
    g.quadraticCurveTo(CX, dashY - 34, W - 150, dashY + 26);
    g.lineTo(W - 120, H); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,180,100,0.35)'; g.lineWidth = 2; g.stroke();
    const gauge = (x, y, r, label, frac, text, col = '#ffd9a0') => {
      g.fillStyle = '#0b0e16';
      g.beginPath(); g.arc(x, y, r, 0, 6.29); g.fill();
      g.strokeStyle = 'rgba(255,205,150,0.75)'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, r, 0, 6.29); g.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
        g.strokeStyle = 'rgba(255,225,190,0.8)'; g.lineWidth = i % 5 ? 1.2 : 2.4;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
        g.lineTo(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93);
        g.stroke();
      }
      const na = Math.PI * 0.75 + Math.min(1, Math.max(0, frac)) * Math.PI * 1.5;
      g.strokeStyle = col; g.lineWidth = 3;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(na) * r * 0.78, y + Math.sin(na) * r * 0.78); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(x, y, 3.4, 0, 6.29); g.fill();
      g.fillStyle = 'rgba(255,230,200,0.92)';
      g.font = `600 ${Math.round(r * 0.34)}px system-ui, sans-serif`;
      g.textAlign = 'center';
      g.fillText(text, x, y + r * 0.58);
      g.fillStyle = 'rgba(255,205,150,0.65)';
      g.font = `600 ${Math.round(r * 0.26)}px system-ui, sans-serif`;
      g.fillText(label, x, y - r * 0.42);
    };
    const gy = dashY + 78, gr = 52;
    gauge(CX - 330, gy, gr, 'SPEED KT', state.speedKt / 200, String(Math.round(state.speedKt)));
    gauge(CX - 200, gy, gr, 'ALT FT', (state.altFt % 1000) / 1000, String(Math.round(state.altFt)));
    // Artificial horizon in the middle.
    g.save();
    g.beginPath(); g.arc(CX - 70, gy, gr, 0, 6.29); g.clip();
    g.translate(CX - 70, gy); g.rotate(state.roll);
    const pitchPx = state.pitch * 90;
    g.fillStyle = '#3d5a8a'; g.fillRect(-gr, -gr + pitchPx, gr * 2, gr);
    g.fillStyle = '#8a5a34'; g.fillRect(-gr, pitchPx, gr * 2, gr);
    g.fillStyle = '#ffe9c4'; g.fillRect(-gr, pitchPx - 1.5, gr * 2, 3);
    g.restore();
    g.strokeStyle = 'rgba(255,205,150,0.75)'; g.lineWidth = 2;
    g.beginPath(); g.arc(CX - 70, gy, gr, 0, 6.29); g.stroke();
    g.strokeStyle = '#ffd9a0'; g.lineWidth = 3;
    g.beginPath();
    g.moveTo(CX - 70 - 26, gy); g.lineTo(CX - 70 - 8, gy); g.lineTo(CX - 70, gy + 7);
    g.lineTo(CX - 70 + 8, gy); g.lineTo(CX - 70 + 26, gy); g.stroke();
    gauge(CX + 60, gy, gr, 'HDG', state.headingDeg / 360, String(Math.round(state.headingDeg)).padStart(3, '0') + '°');
    gauge(CX + 190, gy, gr, 'VSI', 0.5 + state.vsi / 4000, (state.vsi >= 0 ? '+' : '') + Math.round(state.vsi));
    gauge(CX + 320, gy, gr, 'THROTTLE', state.throttle, Math.round(state.throttle * 100) + '%', '#ffb066');
    // Yoke.
    g.strokeStyle = '#17121c'; g.lineWidth = 15; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(CX - 70, H + 6); g.lineTo(CX - 70, gy + 66);
    g.moveTo(CX - 70 - 58, gy + 78); g.quadraticCurveTo(CX - 70, gy + 52, CX - 70 + 58, gy + 78);
    g.stroke();
    g.strokeStyle = 'rgba(255,190,120,0.5)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(CX - 70 - 58, gy + 72); g.quadraticCurveTo(CX - 70, gy + 46, CX - 70 + 58, gy + 72); g.stroke();
    // Gunsight-style reticle where the nose points.
    g.strokeStyle = 'rgba(160,255,220,0.75)'; g.lineWidth = 2;
    g.beginPath(); g.arc(CX, CY - 26, 17, 0, 6.29); g.stroke();
    g.beginPath();
    g.moveTo(CX - 30, CY - 26); g.lineTo(CX - 20, CY - 26);
    g.moveTo(CX + 20, CY - 26); g.lineTo(CX + 30, CY - 26);
    g.moveTo(CX, CY - 26 - 30); g.lineTo(CX, CY - 26 - 20);
    g.stroke();
  }
}
