// Vesper Canyon Run — game state, flight model, input and the main loop.
// Take off from Ember Flats at dusk, thread 14 ember rings up the river
// canyon against the failing light, and land at Vesper Field.
import { World, STRIPS, WORLD, riverX, riverSlope, mulberry32 } from './world.js';
import { Renderer, W, H } from './render.js';
import { Hud } from './hud.js';
import { AudioEngine } from './audio.js';

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const world = new World(20261221);
const renderer = new Renderer(
  document.getElementById('sky'),
  document.getElementById('terrain'),
  document.getElementById('overlay'),
  world,
);
const hud = new Hud(world);
const audio = new AudioEngine();
const statusEl = document.getElementById('status');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrapDelta = (d) => (d > WORLD / 2 ? d - WORLD : d < -WORLD / 2 ? d + WORLD : d);

const S = {
  mode: 'title', // title | playing | paused | ended
  camera: 'chase',
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0,
  speed: 0, vy: 0, throttle: 0, grounded: true,
  score: 0, timeLeft: 150, hull: 100, combo: 0,
  rings: world.course, nextRing: 0, ringsPassed: 0, centreHits: 0,
  particles: [], birds: [],
  message: '', messageSub: '', messageUntil: 0,
  stall: false, terrainWarn: false, showHelp: false,
  screenX: 0, screenY: 0, shake: 0,
  endTitle: '', endSub: '', best: 0,
  speedKt: 0, altFt: 0, headingDeg: 0, vsi: 0,
  prevRingSide: 1, balloonCooldown: 0, started: false,
};
try { S.best = Number(localStorage.getItem('vesper-canyon-best')) || 0; } catch { /* private mode */ }

// A loose flock that wheels over the river.
{
  const rand = mulberry32(4242);
  S.birdCentre = { x: riverX(2100), y: 215, z: 2100 };
  for (let i = 0; i < 11; i++) {
    S.birds.push({
      phase: rand() * 6.28, radius: 26 + rand() * 46, speed: 0.24 + rand() * 0.12,
      x: 0, y: 215, z: 0,
    });
  }
}

function resetFlight() {
  const home = STRIPS[0];
  S.x = home.x; S.z = home.z + 210; S.y = home.y + 3;
  S.yaw = 0; S.pitch = 0; S.roll = 0; S.speed = 0; S.vy = 0;
  S.throttle = 0; S.grounded = true;
  S.score = 0; S.timeLeft = 150; S.hull = 100; S.combo = 0;
  S.nextRing = 0; S.ringsPassed = 0; S.centreHits = 0;
  S.particles.length = 0; S.started = false; S.shake = 0;
  for (const r of S.rings) r.passed = false;
  S.prevRingSide = ringSide();
  cam.yaw = 0; cam.pitch = 0; cam.roll = 0;
}

const cam = { x: 0, y: 200, z: 0, yaw: 0, pitch: 0, roll: 0 };

function say(text, sub = '', secs = 2.4) {
  S.message = text; S.messageSub = sub;
  S.messageUntil = performance.now() / 1000 + secs;
  statusEl.textContent = sub ? `${text}. ${sub}` : text;
}

function ringSide() {
  const r = S.rings[S.nextRing];
  if (!r) return 1;
  return Math.sign(wrapDelta(S.x - r.x) * r.nx + wrapDelta(S.z - r.z) * r.nz) || 1;
}

// ---- input ---------------------------------------------------------------
const keys = new Set();
const mouse = { x: 0, y: 0, active: false, lastMove: 0 };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  audio.start();
  if (e.code === 'KeyC' && S.mode === 'playing') S.camera = S.camera === 'chase' ? 'cockpit' : 'chase';
  if (e.code === 'KeyM') say(audio.toggleMute() ? 'SOUND OFF' : 'SOUND ON', '', 1.2);
  if (e.code === 'KeyH') S.showHelp = !S.showHelp;
  if (e.code === 'KeyP') {
    if (S.mode === 'playing') S.mode = 'paused';
    else if (S.mode === 'paused') S.mode = 'playing';
  }
  if (e.code === 'KeyR' && S.mode !== 'title') startRun();
  if ((e.code === 'Enter' || e.code === 'Space') && S.mode === 'title') startRun();
});
addEventListener('keyup', (e) => keys.delete(e.code));
const overlay = document.getElementById('overlay');
function pointerPos(e) {
  const rect = overlay.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * W,
    y: ((e.clientY - rect.top) / rect.height) * H,
  };
}
addEventListener('pointermove', (e) => {
  const p = pointerPos(e);
  mouse.x = clamp((p.x - W / 2) / (W * 0.34), -1, 1);
  mouse.y = clamp((p.y - H / 2) / (H * 0.34), -1, 1);
  mouse.active = true;
  mouse.lastMove = performance.now();
});
addEventListener('pointerdown', (e) => {
  audio.start();
  const p = pointerPos(e);
  if (S.mode === 'title') {
    const b = S.startButton;
    if (b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) startRun();
  } else if (S.mode === 'ended') startRun();
});
addEventListener('wheel', (e) => {
  if (S.mode === 'playing') S.throttle = clamp(S.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
}, { passive: true });

function startRun() {
  resetFlight();
  S.mode = 'playing';
  audio.start(); audio.click();
  say('EMBER FLATS', 'Throttle up with W — rotate at 48 kt', 3);
}

function endRun(title, sub, fanfare = false) {
  S.mode = 'ended';
  S.endTitle = title; S.endSub = sub;
  if (S.score > S.best) {
    S.best = S.score;
    try { localStorage.setItem('vesper-canyon-best', String(S.best)); } catch { /* ignore */ }
  }
  if (fanfare) audio.fanfare();
  statusEl.textContent = `${title}. ${sub} Score ${S.score}.`;
}

// ---- flight model ---------------------------------------------------------
function update(dt, time) {
  // Controls: keys and mouse blend; mouse only while it has moved recently.
  const mouseFresh = mouse.active && performance.now() - mouse.lastMove < 4000;
  let pitchIn = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
  let rollIn = (keys.has('ArrowRight') || keys.has('KeyD') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('KeyA') ? 1 : 0);
  if (mouseFresh && !S.grounded) {
    if (!pitchIn) pitchIn = clamp(-mouse.y * 1.15, -1, 1);
    if (!rollIn) rollIn = clamp(mouse.x * 1.15, -1, 1);
  }
  if (keys.has('KeyW')) S.throttle = clamp(S.throttle + dt * 0.55, 0, 1);
  if (keys.has('KeyS')) S.throttle = clamp(S.throttle - dt * 0.55, 0, 1);
  const brake = keys.has('KeyB') || keys.has('Space');
  const rudder = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);

  if (S.started) S.timeLeft -= dt;
  if (S.timeLeft <= 0 && S.mode === 'playing') {
    S.timeLeft = 0;
    endRun('The light went', 'Dusk closed over the canyon. The rings keep their counsel tonight.');
    return;
  }

  const groundH = world.heightAt(S.x, S.z);
  if (S.grounded) {
    const accel = S.throttle * 13.5 - 0.0016 * S.speed * S.speed - (brake ? 26 : 2.2);
    S.speed = Math.max(0, S.speed + accel * dt);
    if (S.speed > 4) S.started = true;
    S.yaw += rudder * dt * clamp(S.speed / 40, 0, 1) * 0.5;
    S.roll = lerp(S.roll, rollIn * 0.06, dt * 4);
    S.pitch = lerp(S.pitch, pitchIn > 0 && S.speed > 30 ? 0.16 : 0.01, dt * 3);
    S.x += Math.sin(S.yaw) * S.speed * dt;
    S.z += -Math.cos(S.yaw) * S.speed * dt;
    S.y = world.heightAt(S.x, S.z) + 3;
    S.vy = 0;
    if (S.speed > 35 && pitchIn > 0.25) {
      S.grounded = false;
      S.vy = 6;
      say('AIRBORNE', 'Follow the gold beacon to ring 1', 2.2);
    }
    checkLandingComplete();
  } else {
    // Attitude chases the pilot's targets; a stall makes her mushy and
    // drops the nose whether you like it or not.
    S.stall = S.speed < 30;
    const authority = S.stall ? 0.45 : 1;
    const targetRoll = rollIn * 0.82;
    const targetPitch = pitchIn * 0.46 - (S.stall ? 0.34 : 0);
    S.roll += clamp(targetRoll - S.roll, -dt * 2.4 * authority, dt * 2.4 * authority);
    S.pitch += clamp(targetPitch - S.pitch, -dt * 1.5 * authority, dt * 1.5 * authority);
    // Canyon gusts.
    const gust = Math.sin(time * 1.7 + S.z * 0.004) * Math.sin(time * 0.9 + S.x * 0.003);
    S.roll += gust * dt * 0.10;
    // Coordinated turn from bank.
    S.yaw += Math.tan(clamp(S.roll, -1.1, 1.1)) * dt * 0.37 * clamp(64 / Math.max(34, S.speed), 0.55, 1.5);
    S.yaw += rudder * dt * 0.22;
    // Speed: thrust, drag, gravity along the flight path, air brake.
    const accel = S.throttle * 19 - 0.0026 * S.speed * S.speed
      - 27 * Math.sin(S.pitch) - (brake ? 13 : 0);
    S.speed = clamp(S.speed + accel * dt, 10, 96);
    const sink = S.stall ? (30 - S.speed) * 0.7 : 0;
    S.vy = S.speed * Math.sin(S.pitch) - sink + gust * 2.2;
    const horiz = S.speed * Math.cos(S.pitch);
    S.x += Math.sin(S.yaw) * horiz * dt;
    S.z += -Math.cos(S.yaw) * horiz * dt;
    S.y += S.vy * dt;
    if (S.y > 540) { S.y = 540; S.pitch = Math.min(S.pitch, 0); }
    S.terrainWarn = S.y - groundH < 42 && S.vy < -4;
    if (S.y <= groundH + 3) touchGround(groundH);
  }
  S.x = ((S.x % WORLD) + WORLD) % WORLD;
  S.z = ((S.z % WORLD) + WORLD) % WORLD;

  checkRing();
  checkBalloons(dt);
  emitExhaust(dt);
  updateDerived();
  audio.update(S.throttle, S.speed, S.mode === 'playing');
}

function touchGround(groundH) {
  const strip = STRIPS.find((st) =>
    Math.abs(wrapDelta(S.x - st.x)) < st.wid * 0.85 &&
    Math.abs(wrapDelta(S.z - st.z)) < st.len * 0.55);
  const aligned = Math.abs(Math.sin(S.yaw)) < 0.38;
  if (strip && aligned && S.vy > -16 && S.speed < 60 && Math.abs(S.roll) < 0.4) {
    S.grounded = true;
    S.y = strip.y + 3;
    S.pitch = 0.01; S.roll = 0; S.vy = 0;
    S.yaw = Math.cos(S.yaw) >= 0 ? 0 : Math.PI;
    audio.thud();
    say(`TOUCHDOWN — ${strip.name.toUpperCase()}`, S.nextRing >= S.rings.length ? 'Roll out and brake (B)' : 'Throttle up to take off again', 2.6);
    checkLandingComplete();
    return;
  }
  // Rough arrival: bounce, bleed speed, bend something.
  const impact = Math.abs(S.vy) + Math.max(0, S.speed - 60) * 0.4;
  S.hull -= 12 + impact * 0.9;
  S.shake = Math.min(1, 0.4 + impact / 40);
  S.y = groundH + 9;
  S.pitch = Math.max(S.pitch, 0.14);
  S.speed *= 0.55;
  S.combo = 0;
  audio.thud();
  if (S.hull <= 0) {
    S.hull = 0;
    endRun('Down in the canyon', 'She settled into the rocks as the last light failed. Walk out at dawn.');
  } else {
    say('HARD CONTACT', `Hull ${Math.round(S.hull)}% — climb away`, 2);
  }
}

function checkLandingComplete() {
  if (S.mode !== 'playing' || !S.grounded) return;
  const dest = STRIPS[1];
  const atDest = Math.abs(wrapDelta(S.x - dest.x)) < dest.wid &&
    Math.abs(wrapDelta(S.z - dest.z)) < dest.len * 0.6;
  if (atDest && S.nextRing >= S.rings.length && S.speed < 26) {
    const bonus = Math.round(S.timeLeft) * 25 + Math.round(S.hull) * 10;
    S.score += bonus;
    endRun('Home before dark', `All 14 rings threaded and landed at Vesper Field. Bonus +${bonus.toLocaleString('en-US')}.`, true);
  }
}

function checkRing() {
  const ring = S.rings[S.nextRing];
  if (!ring || S.grounded) return;
  const side = ringSide();
  const dx = wrapDelta(S.x - ring.x), dz = wrapDelta(S.z - ring.z);
  const along = dx * ring.nx + dz * ring.nz;
  if (side !== S.prevRingSide && Math.abs(along) < 60) {
    const radial = Math.hypot(S.y - ring.y, -dx * ring.nz + dz * ring.nx);
    if (radial <= ring.r) {
      ring.passed = true;
      S.ringsPassed++;
      const centre = radial < ring.r * 0.38;
      if (centre) S.centreHits++;
      const pts = 1000 + Math.round((1 - radial / ring.r) * 500);
      S.score += pts;
      S.timeLeft += 6;
      S.combo++;
      burst(ring.x, ring.y, ring.z, '255,205,110');
      audio.chime(S.combo);
      say(centre ? 'CENTRE HIT!' : `RING ${S.nextRing + 1} CLEAR`,
        `+${pts.toLocaleString('en-US')} pts · +6 s${S.nextRing + 1 >= S.rings.length ? ' · now land at Vesper Field' : ''}`, 2.2);
      S.nextRing++;
      S.prevRingSide = ringSide();
      return;
    }
    if (radial <= ring.r + 16) say('SO CLOSE', 'Clip the edge — circle back through the middle', 1.8);
  }
  S.prevRingSide = side;
  // Flew well past it: count it missed rather than trapping the pilot.
  if (along > 520) {
    say(`RING ${S.nextRing + 1} MISSED`, 'No points — the course rolls on', 2);
    S.combo = 0;
    S.nextRing++;
    S.prevRingSide = ringSide();
  }
}

function checkBalloons(dt) {
  S.balloonCooldown = Math.max(0, S.balloonCooldown - dt);
  if (S.grounded || S.balloonCooldown > 0) return;
  for (const bal of world.balloons) {
    const dx = wrapDelta(S.x - bal.x), dz = wrapDelta(S.z - bal.z), dy = S.y - bal.y;
    if (dx * dx + dz * dz + dy * dy < (bal.r + 7) ** 2) {
      S.hull -= 18;
      S.shake = 0.8;
      S.speed *= 0.68;
      S.pitch = Math.max(S.pitch, 0.1);
      S.balloonCooldown = 2.5;
      S.combo = 0;
      audio.thud(); audio.alarm();
      burst(S.x, S.y, S.z, '255,150,110');
      if (S.hull <= 0) { S.hull = 0; endRun('Balloon strike', 'Canvas and wicker won that argument.'); }
      else say('BALLOON STRIKE!', `Hull ${Math.round(S.hull)}%`, 2.2);
      break;
    }
  }
}

function burst(x, y, z, col) {
  const rand = Math.random;
  for (let i = 0; i < 42; i++) {
    const a = rand() * 6.28, sp = 8 + rand() * 30;
    S.particles.push({
      x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, vz: (rand() - 0.5) * sp,
      life: 1, size: 1.6 + rand() * 2.4, col,
    });
  }
}

function emitExhaust(dt) {
  if (S.throttle > 0.25 && S.mode === 'playing' && Math.random() < dt * 40) {
    S.particles.push({
      x: S.x - Math.sin(S.yaw) * 8, y: S.y - 1, z: S.z + Math.cos(S.yaw) * 8,
      vx: -Math.sin(S.yaw) * 6, vy: -1.5, vz: Math.cos(S.yaw) * 6,
      life: 0.7, size: 2.2, col: '235,220,205',
    });
  }
}

function updateParticles(dt) {
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.vy += 3 * dt; // warm air rises
    p.life -= dt * 0.9;
    if (p.life <= 0) S.particles.splice(i, 1);
  }
}

function updateBirds(time) {
  const c = S.birdCentre;
  c.x = riverX(c.z);
  c.z -= 3.2 * (1 / 60);
  if (c.z < 300) c.z = 3600;
  for (const bird of S.birds) {
    const a = time * bird.speed + bird.phase;
    bird.x = c.x + Math.cos(a) * bird.radius;
    bird.z = c.z + Math.sin(a) * bird.radius;
    bird.y = c.y + Math.sin(a * 2.3) * 9;
  }
}

function updateDerived() {
  S.speedKt = S.speed * 1.35;
  S.altFt = Math.max(0, S.y * 3.2);
  S.headingDeg = ((S.yaw * 180 / Math.PI) % 360 + 360) % 360;
  S.vsi = S.vy * 3.2 * 60;
}

// Title-screen autopilot: a lazy scenic run up the canyon.
function demoFlight(time) {
  const z = 3050 - ((time * 58) % 2500);
  S.z = z;
  S.x = riverX(z) + Math.sin(time * 0.35) * 46;
  S.y = 168 + Math.sin(time * 0.5) * 20;
  const slope = riverSlope(z);
  S.yaw = Math.atan2(-slope, 1) + Math.sin(time * 0.35) * 0.08;
  S.roll = clamp(-slope * 0.55 + Math.cos(time * 0.35) * 0.16, -0.55, 0.55);
  S.pitch = Math.cos(time * 0.5) * 0.05;
  S.speed = 66; S.throttle = 0.72; S.grounded = false;
  S.nextRing = 4;
  S.rings.forEach((r, i) => { r.passed = i < 4; });
  updateDerived();
}

// ---- camera + render -------------------------------------------------------
function updateCamera(dt) {
  const fx = Math.sin(S.yaw), fz = -Math.cos(S.yaw);
  if (S.camera === 'cockpit' && S.mode !== 'title') {
    cam.x = S.x + fx * 4; cam.z = S.z + fz * 4; cam.y = S.y + 3.4;
    cam.yaw = S.yaw; cam.pitch = S.pitch; cam.roll = S.roll;
  } else {
    const back = S.mode === 'title' ? 58 : 47;
    const tx = S.x - fx * back, tz = S.z - fz * back;
    const ty = Math.max(S.y + 15, world.heightAt(tx, tz) + 9);
    const k = shot ? 1 : 1 - Math.exp(-dt * 7);
    cam.x += wrapDelta(tx - cam.x) * k;
    cam.z += wrapDelta(tz - cam.z) * k;
    cam.y += (ty - cam.y) * k;
    let dyaw = S.yaw - cam.yaw;
    dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
    cam.yaw += dyaw * (shot ? 1 : 1 - Math.exp(-dt * 5.5));
    cam.pitch = lerp(cam.pitch, S.pitch * 0.55 - 0.045, shot ? 1 : 1 - Math.exp(-dt * 5));
    cam.roll = lerp(cam.roll, S.roll * 0.84, shot ? 1 : 1 - Math.exp(-dt * 6));
  }
  if (S.shake > 0.01) {
    cam.x += (Math.random() - 0.5) * S.shake * 3;
    cam.y += (Math.random() - 0.5) * S.shake * 3;
    S.shake *= Math.exp(-dt * 3.2);
  }
  S.screenX = lerp(S.screenX, -S.roll * 46, shot ? 1 : 1 - Math.exp(-dt * 4));
  S.screenY = lerp(S.screenY, S.pitch * 34, shot ? 1 : 1 - Math.exp(-dt * 4));
}

function render(time) {
  renderer.drawSky(cam, time);
  renderer.drawTerrain(cam);
  const g = renderer.ctx;
  g.clearRect(0, 0, W, H);
  const basis = renderer.basis(cam);
  renderer.drawObjects(cam, basis, S, time);
  if (S.camera === 'cockpit' && S.mode !== 'title') renderer.drawCockpit(S, time);
  else { if (S.mode === 'title') S.screenY = -64; renderer.drawPlane(S, time); }
  hud.draw(g, S, performance.now() / 1000);
}

// ---- screenshot staging (?shot=cover|cockpit|bank|title) ------------------
function stageShot(name) {
  const place = (x, y, z, yaw, pitch, roll) => {
    S.x = x; S.y = y; S.z = z; S.yaw = yaw; S.pitch = pitch; S.roll = roll;
    S.grounded = false; S.speed = 74; S.throttle = 0.82;
    cam.x = x; cam.y = y; cam.z = z; cam.yaw = yaw; cam.pitch = pitch; cam.roll = roll;
  };
  S.mode = 'playing';
  S.score = 6850; S.timeLeft = 97; S.hull = 92; S.started = true;
  if (name === 'cover') {
    const ring = S.rings[5];
    S.rings.forEach((r, i) => { r.passed = i < 5; });
    S.nextRing = 5; S.ringsPassed = 5;
    place(ring.x - ring.nx * 185, ring.y + 9, ring.z - ring.nz * 185,
      Math.atan2(ring.nx, -ring.nz), 0.015, -0.16);
    say('RING 6 AHEAD', '+1,240 pts · +6 s', 9999);
  } else if (name === 'cockpit') {
    S.camera = 'cockpit';
    S.rings.forEach((r) => { r.passed = true; });
    S.nextRing = S.rings.length; S.ringsPassed = 14;
    S.score = 17300; S.timeLeft = 64;
    const dest = STRIPS[1];
    place(dest.x + 6, dest.y + 88, dest.z + 560, 0.01, -0.115, 0.03);
    S.speed = 47; S.throttle = 0.34;
    say('VESPER FIELD', 'Final approach — all 14 rings clear', 9999);
  } else if (name === 'bank') {
    const ring = S.rings[8];
    S.rings.forEach((r, i) => { r.passed = i < 8; });
    S.nextRing = 8; S.ringsPassed = 8; S.score = 11200;
    place(ring.x - ring.nx * 320 - 84, ring.y + 20, ring.z - ring.nz * 320,
      Math.atan2(ring.nx, -ring.nz) + 0.23, 0.04, 0.5);
    say('CENTRE HIT!', '+1,480 pts · +6 s', 9999);
  } else if (name === 'title') {
    S.mode = 'title';
    demoFlight(7.8); S.roll *= 0.45;
    cam.x = S.x; cam.y = S.y; cam.z = S.z;
  }
  updateDerived();
  updateCamera(1);
}

// ---- boot + loop -----------------------------------------------------------
function fitCanvases() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  for (const id of ['sky', 'terrain', 'overlay']) {
    const el = document.getElementById(id);
    el.style.width = `${Math.floor(W * scale)}px`;
    el.style.height = `${Math.floor(H * scale)}px`;
  }
}
addEventListener('resize', fitCanvases);
fitCanvases();

resetFlight();
if (shot) stageShot(shot);
window.__vesper = S; // handy for automated play-tests

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = now;
  const time = shot ? 12.34 : now / 1000;
  if (!shot) {
    if (S.mode === 'title') demoFlight(time);
    else if (S.mode === 'playing') update(dt, time);
    else if (S.mode === 'ended') { S.speed = Math.max(0, S.speed - dt * 8); audio.update(0, 0, false); }
    updateParticles(dt);
    updateBirds(time);
    updateCamera(dt);
  }
  render(time);
}
requestAnimationFrame(frame);
