// HUD: compass tape, speed/altitude tapes, course minimap, score panel,
// warnings, title and summary screens. Drawn on the overlay canvas.
import { W, H } from './render.js';
import { WORLD, STRIPS } from './world.js';

const CX = W / 2;
const INK = 'rgba(190,255,232,0.95)';
const AMBER = 'rgba(255,205,130,0.95)';
const PANEL = 'rgba(14,16,30,0.52)';

function panel(g, x, y, w, h, r = 10) {
  g.fillStyle = PANEL;
  g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  g.strokeStyle = 'rgba(140,255,220,0.28)'; g.lineWidth = 1.2; g.stroke();
}

export class Hud {
  constructor(world) {
    this.minimap = world.minimap(172);
    this.world = world;
  }

  draw(g, s, time) {
    if (s.mode !== 'title') {
      this.compass(g, s);
      this.tape(g, 26, s.speedKt, 10, 'KT', 'SPEED');
      this.tape(g, W - 104, s.altFt, 100, 'FT', 'ALT');
      this.scorePanel(g, s);
      this.map(g, s);
      this.nextRingArrow(g, s, time);
    }
    if (s.message && time < s.messageUntil) this.toast(g, s.message, s.messageSub);
    if (s.mode === 'playing' && !(s.message && time < s.messageUntil)) {
      if (s.stall) this.warning(g, 'STALL — NOSE DOWN', time);
      else if (s.terrainWarn) this.warning(g, 'TERRAIN', time);
      if (s.grounded) this.hint(g, s.speedKt < 36 ? 'W — THROTTLE UP · ROTATE AT 48 KT' : 'PULL BACK — ↑ / MOUSE', s.camera === 'cockpit');
      else if (s.nextRing >= s.rings.length) this.hint(g, 'ALL RINGS CLEAR — LAND AT VESPER FIELD (GREEN LIGHTS)', s.camera === 'cockpit');
    }
    if (s.mode === 'title') this.title(g, s, time);
    if (s.mode === 'paused') this.centerCard(g, 'PAUSED', ['P — resume · R — restart · C — camera · M — sound']);
    if (s.mode === 'ended') this.ended(g, s);
    if (s.mode === 'playing' && s.showHelp) this.help(g);
  }

  compass(g, s) {
    const w = 460, x = CX - w / 2, y = 16;
    panel(g, x, y, w, 44);
    g.save();
    g.beginPath(); g.roundRect(x, y, w, 44, 10); g.clip();
    const pxPerDeg = 3.4;
    g.textAlign = 'center';
    for (let d = -80; d <= 80; d += 5) {
      const heading = Math.round((s.headingDeg + d) / 5) * 5;
      const off = (heading - s.headingDeg) * pxPerDeg;
      const tx = CX + off;
      const norm = ((heading % 360) + 360) % 360;
      const major = norm % 30 === 0;
      g.strokeStyle = major ? INK : 'rgba(190,255,232,0.45)';
      g.lineWidth = major ? 2 : 1;
      g.beginPath(); g.moveTo(tx, y + 30); g.lineTo(tx, y + (major ? 18 : 24)); g.stroke();
      if (major) {
        const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[norm] ?? String(norm / 10).padStart(2, '0');
        g.fillStyle = norm % 90 === 0 ? AMBER : INK;
        g.font = '700 15px system-ui, sans-serif';
        g.fillText(label, tx, y + 16);
      }
    }
    g.restore();
    // Lubber line + digital heading.
    g.fillStyle = '#ffb066';
    g.beginPath(); g.moveTo(CX - 7, y + 44); g.lineTo(CX + 7, y + 44); g.lineTo(CX, y + 54); g.closePath(); g.fill();
    panel(g, CX - 44, y + 56, 88, 30, 8);
    g.fillStyle = INK; g.font = '700 19px ui-monospace, monospace'; g.textAlign = 'center';
    g.fillText(String(Math.round(s.headingDeg) % 360).padStart(3, '0') + '°', CX, y + 78);
  }

  tape(g, x, value, step, unit, label) {
    const y = 242, h = 268, w = 78;
    panel(g, x, y, w, h);
    g.save();
    g.beginPath(); g.roundRect(x, y, w, h, 10); g.clip();
    const pxPerUnit = step === 10 ? 2.6 : 0.26;
    const midY = y + h / 2;
    g.textAlign = 'center';
    const base = Math.round(value / step) * step;
    for (let v = base - step * 8; v <= base + step * 8; v += step) {
      if (v < 0) continue;
      const ty = midY - (v - value) * pxPerUnit;
      if (ty < y + 8 || ty > y + h - 8) continue;
      g.strokeStyle = 'rgba(190,255,232,0.6)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(x + 8, ty); g.lineTo(x + 24, ty); g.stroke();
      g.beginPath(); g.moveTo(x + w - 24, ty); g.lineTo(x + w - 8, ty); g.stroke();
      g.fillStyle = 'rgba(190,255,232,0.85)';
      g.font = '600 14px ui-monospace, monospace';
      g.fillText(String(v), x + w / 2, ty + 5);
    }
    g.restore();
    // Current-value window.
    g.fillStyle = 'rgba(10,26,30,0.92)';
    g.beginPath(); g.roundRect(x - 4, midY - 20, w + 8, 40, 8); g.fill();
    g.strokeStyle = '#ffb066'; g.lineWidth = 1.6; g.stroke();
    g.fillStyle = '#ffe2b0'; g.font = '800 24px ui-monospace, monospace'; g.textAlign = 'center';
    g.fillText(String(Math.round(value)), x + w / 2, midY + 8);
    g.fillStyle = AMBER; g.font = '700 12px system-ui, sans-serif';
    g.fillText(`${label} ${unit}`, x + w / 2, y - 8);
  }

  scorePanel(g, s) {
    const x = 26, y = 16, w = 252, h = 104;
    panel(g, x, y, w, h);
    g.textAlign = 'left';
    g.fillStyle = AMBER; g.font = '800 15px system-ui, sans-serif';
    g.fillText('VESPER CANYON RUN', x + 14, y + 24);
    g.fillStyle = INK; g.font = '700 21px ui-monospace, monospace';
    g.fillText(`SCORE ${s.score.toLocaleString('en-US')}`, x + 14, y + 52);
    const t = Math.max(0, s.timeLeft);
    g.fillStyle = t < 20 ? '#ff7a6a' : INK;
    g.fillText(`TIME ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, x + 14, y + 78);
    // Ring pips.
    for (let i = 0; i < s.rings.length; i++) {
      const px = x + 150 + (i % 7) * 14, py = y + 68 + Math.floor(i / 7) * 15;
      g.fillStyle = s.rings[i].passed ? '#6effaa' : i === s.nextRing ? '#ffc454' : 'rgba(150,220,230,0.4)';
      g.beginPath(); g.arc(px, py, i === s.nextRing ? 5 : 4, 0, 6.29); g.fill();
    }
    // Hull bar.
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fillRect(x + 14, y + 90, 224, 6);
    g.fillStyle = s.hull > 45 ? '#6effaa' : s.hull > 20 ? '#ffc454' : '#ff6a5a';
    g.fillRect(x + 14, y + 90, 224 * Math.max(0, s.hull) / 100, 6);
    g.fillStyle = 'rgba(230,240,255,0.75)'; g.font = '600 10px system-ui, sans-serif';
    g.fillText('HULL', x + 14, y + 88);
  }

  map(g, s) {
    const size = 172, x = W - size - 22, y = 16;
    panel(g, x - 6, y - 6, size + 12, size + 30);
    g.save();
    g.beginPath(); g.roundRect(x, y, size, size, 8); g.clip();
    g.drawImage(this.minimap, x, y);
    g.fillStyle = 'rgba(20,16,44,0.22)'; g.fillRect(x, y, size, size);
    const mx = (wx) => x + ((((wx % WORLD) + WORLD) % WORLD) / WORLD) * size;
    const mz = (wz) => y + ((((wz % WORLD) + WORLD) % WORLD) / WORLD) * size;
    // Course line + rings.
    g.strokeStyle = 'rgba(255,220,150,0.55)'; g.lineWidth = 1.4;
    g.beginPath();
    s.rings.forEach((r, i) => (i ? g.lineTo(mx(r.x), mz(r.z)) : g.moveTo(mx(r.x), mz(r.z))));
    g.stroke();
    s.rings.forEach((r, i) => {
      g.fillStyle = r.passed ? '#6effaa' : i === s.nextRing ? '#ffc454' : 'rgba(160,230,240,0.8)';
      g.beginPath(); g.arc(mx(r.x), mz(r.z), i === s.nextRing ? 4 : 2.6, 0, 6.29); g.fill();
    });
    for (const strip of STRIPS) {
      g.fillStyle = '#ffffff';
      g.fillRect(mx(strip.x) - 2, mz(strip.z) - 7, 4, 14);
    }
    // Plane arrow.
    g.save();
    g.translate(mx(s.x), mz(s.z));
    g.rotate(s.yaw);
    g.fillStyle = '#ffb066';
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill();
    g.restore();
    g.restore();
    g.fillStyle = AMBER; g.font = '700 11px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('EMBER CANYON · N ↑', x + size / 2, y + size + 18);
  }

  nextRingArrow(g, s, time) {
    if (s.mode !== 'playing') return;
    const target = s.rings[s.nextRing] ?? STRIPS[1];
    let dx = target.x - s.x, dz = target.z - s.z;
    if (dx > WORLD / 2) dx -= WORLD; if (dx < -WORLD / 2) dx += WORLD;
    if (dz > WORLD / 2) dz -= WORLD; if (dz < -WORLD / 2) dz += WORLD;
    const bearing = Math.atan2(dx, -dz);
    let rel = bearing - s.yaw;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const dist = Math.hypot(dx, dz);
    if (Math.abs(rel) < 0.32 && dist < 1500) return; // it's in view already
    const ax = CX + Math.sin(rel) * 330, ay = 150 + (1 - Math.cos(rel)) * 60;
    g.save();
    g.translate(ax, ay);
    g.rotate(rel);
    const bob = 1 + Math.sin(time * 5) * 0.12;
    g.scale(bob, bob);
    g.fillStyle = 'rgba(255,196,84,0.95)';
    g.beginPath(); g.moveTo(0, -20); g.lineTo(13, 8); g.lineTo(0, 2); g.lineTo(-13, 8); g.closePath(); g.fill();
    g.restore();
    g.fillStyle = AMBER; g.font = '700 14px ui-monospace, monospace'; g.textAlign = 'center';
    g.fillText(`${s.nextRing < s.rings.length ? 'RING ' + (s.nextRing + 1) : 'LAND'} · ${Math.round(dist)}m`, ax, ay + 34);
  }

  toast(g, text, sub) {
    g.textAlign = 'center';
    g.font = '800 44px system-ui, sans-serif';
    g.fillStyle = 'rgba(20,14,30,0.55)';
    g.fillText(text, CX + 2, 168);
    g.fillStyle = '#ffe2b0';
    g.fillText(text, CX, 166);
    if (sub) {
      g.font = '600 19px system-ui, sans-serif';
      g.fillStyle = INK;
      g.fillText(sub, CX, 196);
    }
  }

  warning(g, text, time) {
    if (Math.sin(time * 9) < -0.2) return;
    panel(g, CX - 150, 238, 300, 42);
    g.fillStyle = '#ff8a76'; g.font = '800 24px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText('⚠ ' + text, CX, 267);
  }

  hint(g, text, cockpit = false) {
    const y = cockpit ? H - 218 : H - 56;
    panel(g, CX - 300, y, 600, 38);
    g.fillStyle = INK; g.font = '700 17px system-ui, sans-serif'; g.textAlign = 'center';
    g.fillText(text, CX, y + 25);
  }

  title(g, s, time) {
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(16,14,40,0.42)');
    grad.addColorStop(0.55, 'rgba(16,14,40,0.06)');
    grad.addColorStop(1, 'rgba(16,10,28,0.55)');
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.fillStyle = 'rgba(255,205,150,0.9)';
    g.font = '700 19px system-ui, sans-serif';
    g.fillText('E M B E R   F L A T S   ·   D U S K   P A T R O L', CX, 118);
    g.font = '900 92px Georgia, "Times New Roman", serif';
    g.fillStyle = 'rgba(30,16,34,0.65)';
    g.fillText('Vesper Canyon Run', CX + 3, 205);
    const titleGrad = g.createLinearGradient(0, 130, 0, 210);
    titleGrad.addColorStop(0, '#fff3d6'); titleGrad.addColorStop(0.6, '#ffc98a'); titleGrad.addColorStop(1, '#f08a54');
    g.fillStyle = titleGrad;
    g.fillText('Vesper Canyon Run', CX, 202);
    g.font = '600 21px system-ui, sans-serif';
    g.fillStyle = 'rgba(240,244,255,0.94)';
    g.fillText('Thread 14 ember rings up the river canyon before the light goes,', CX, 248);
    g.fillText('then put her down at Vesper Field. Mind the balloons.', CX, 276);
    // Start button.
    const bw = 340, bh = 62, bx = CX - bw / 2, by = 512;
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
    g.fillStyle = `rgba(228,87,46,${0.88 + pulse * 0.12})`;
    g.beginPath(); g.roundRect(bx, by, bw, bh, 16); g.fill();
    g.strokeStyle = 'rgba(255,230,190,0.9)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff6e6'; g.font = '800 26px system-ui, sans-serif';
    g.fillText('▶  TAKE OFF', CX, by + 41);
    s.startButton = { x: bx, y: by, w: bw, h: bh };
    g.font = '600 16px system-ui, sans-serif';
    g.fillStyle = 'rgba(235,240,255,0.88)';
    g.fillText('Mouse steers · W/S throttle · A/D roll · ↑↓ pitch · C camera · B brake · P pause', CX, 616);
    g.fillText('Each ring +6 s and up to 1,500 pts · centre hits pay more · landing banks the bonus', CX, 644);
    if (s.best > 0) {
      g.fillStyle = AMBER; g.font = '700 17px ui-monospace, monospace';
      g.fillText(`BEST ${s.best.toLocaleString('en-US')}`, CX, 682);
    }
  }

  centerCard(g, title, lines) {
    g.fillStyle = 'rgba(12,10,28,0.55)'; g.fillRect(0, 0, W, H);
    panel(g, CX - 300, 250, 600, 190, 18);
    g.textAlign = 'center';
    g.fillStyle = '#ffe2b0'; g.font = '900 54px Georgia, serif';
    g.fillText(title, CX, 330);
    g.fillStyle = INK; g.font = '600 19px system-ui, sans-serif';
    lines.forEach((line, i) => g.fillText(line, CX, 378 + i * 30));
  }

  ended(g, s) {
    g.fillStyle = 'rgba(12,10,28,0.45)'; g.fillRect(0, 0, W, H);
    panel(g, CX - 330, 168, 660, 380, 20);
    g.textAlign = 'center';
    g.fillStyle = '#ffe2b0'; g.font = '900 52px Georgia, serif';
    g.fillText(s.endTitle, CX, 244);
    g.fillStyle = 'rgba(240,244,255,0.92)'; g.font = '600 20px system-ui, sans-serif';
    g.fillText(s.endSub, CX, 282);
    const rows = [
      ['Rings threaded', `${s.ringsPassed} / ${s.rings.length}`],
      ['Centre hits', String(s.centreHits)],
      ['Time remaining', `${Math.max(0, Math.floor(s.timeLeft))} s`],
      ['Hull', `${Math.max(0, Math.round(s.hull))}%`],
      ['FINAL SCORE', s.score.toLocaleString('en-US')],
    ];
    rows.forEach(([k, v], i) => {
      const y = 334 + i * 38;
      g.textAlign = 'left'; g.fillStyle = 'rgba(210,228,255,0.85)';
      g.font = i === 4 ? '800 23px system-ui, sans-serif' : '600 20px system-ui, sans-serif';
      g.fillText(k, CX - 250, y);
      g.textAlign = 'right'; g.fillStyle = i === 4 ? '#ffc454' : INK;
      g.font = '800 23px ui-monospace, monospace';
      g.fillText(v, CX + 250, y);
    });
    g.textAlign = 'center';
    g.fillStyle = AMBER; g.font = '700 19px system-ui, sans-serif';
    g.fillText('Press R or click to fly again', CX, 532);
  }

  help(g) {
    panel(g, CX - 330, 150, 660, 400, 18);
    g.textAlign = 'left';
    g.fillStyle = '#ffe2b0'; g.font = '800 28px system-ui, sans-serif';
    g.fillText('CONTROLS', CX - 290, 200);
    const rows = [
      ['Mouse', 'pitch & roll (move away from centre)'],
      ['W / S or wheel', 'throttle up / down'],
      ['A / D or ← →', 'roll into a turn'],
      ['↑ / ↓', 'pitch nose up / down'],
      ['Q / E', 'rudder'],
      ['B or Space', 'wheel brake / air brake'],
      ['C', 'chase ⇄ cockpit camera'],
      ['P · M · R · H', 'pause · mute · restart · this help'],
    ];
    g.font = '600 19px system-ui, sans-serif';
    rows.forEach(([k, v], i) => {
      const y = 244 + i * 36;
      g.fillStyle = AMBER; g.fillText(k, CX - 290, y);
      g.fillStyle = 'rgba(238,244,255,0.92)'; g.fillText(v, CX - 60, y);
    });
  }
}
