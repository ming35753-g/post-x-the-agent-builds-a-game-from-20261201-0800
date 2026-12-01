/* Starfall — catch the falling stars, dodge the meteors.
 *
 * Built from one prompt:
 *   "Build me a tiny browser game: catch the falling stars, dodge the
 *    meteors, 60 seconds on the clock, 3 lives, combos for streaks —
 *    and make it gorgeous."
 *
 * Vanilla JS, no dependencies, no network. Canvas 1080x1920 (9:16).
 * Play it with the mouse, touch, or the arrow keys. Space starts a
 * round, P pauses, R restarts after game over.
 *
 * Query params:
 *   ?demo=1      autopilot plays the round itself
 *   ?seed=N      fixed RNG seed (7 if omitted)
 *   ?t=SECONDS   jump the simulation straight to that time — the video
 *                build uses this to render exact frames
 *   ?autoplay=1  skip the title screen, start at once
 *
 * The simulation is deterministic for a given seed: everything the
 * round does draws from one seeded generator (mulberry32). Only the
 * visuals use Math.random (screen shake) and performance.now()
 * (twinkle, pulsing text) — neither feeds back into the round, so the
 * score for a seed is the same every time you run it.
 */
'use strict';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const W = 1080, H = 1920;

/* ----- the one seeded generator the whole round draws from ----- */
const params = new URLSearchParams(location.search);
let seed = (parseInt(params.get('seed') || '7', 10) >>> 0) || 7;
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = mulberry32(seed);
function reseed(s) { seed = (s >>> 0) || 7; rand = mulberry32(seed); }

/* ----- round state ----- */
const GAME_LEN = 60;          // seconds per round
const START_LIVES = 3;
const state = {
  phase: 'title',             // title | playing | paused | over
  endReason: 'time',          // 'time' (clock ran out) or 'lives' (all lives lost)
  time: 0,                    // seconds elapsed in the round
  timeLeft: GAME_LEN,
  score: 0,
  best: 0,
  lives: START_LIVES,
  combo: 0,                   // consecutive stars caught without a miss
  mult: 1,                    // score multiplier from combo (1..5)
  caught: 0,
  missed: 0,                  // stars that hit the floor
  meteorsDodged: 0,
  meteorsHit: 0,
  rainbowCaught: 0,
  shake: 0,                   // screen-shake magnitude, decays
  flash: 0,                   // red flash on meteor hit, decays
  invuln: 0,                  // brief grace after a meteor hit — no chain deaths
  catcherX: W / 2,
  catcherTarget: W / 2,
  catcherY: H - 260,
  items: [],                  // falling {kind, x, y, vy, r, rot, vr, hue}
  particles: [],              // burst sparks {x, y, vx, vy, life, max, color, size}
  floats: [],                 // floating score text {x, y, text, life, color, size}
  spawnAcc: 0,
  speed: 1,                   // difficulty multiplier, ramps with time
  lastTs: 0,
  demo: params.get('demo') === '1',
  autoplay: params.get('autoplay') === '1' || params.get('demo') === '1',
};
try { state.best = parseInt(localStorage.getItem('starfall-best') || '0', 10) || 0; } catch (e) { /* private mode */ }

/* ----- background starfield: fixed, seeded once, never re-rolled ----- */
const bgStars = [];
{
  const r = mulberry32(1337);
  for (let i = 0; i < 150; i++) {
    bgStars.push({ x: r() * W, y: r() * H, r: 0.6 + r() * 2.0, tw: r() * Math.PI * 2, sp: 0.4 + r() * 1.2 });
  }
}

/* ----- tiny synth: soft blips, guarded (no audio until a gesture) ----- */
let audioCtx = null;
function beep(freq, dur, type, vol) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') return;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + dur);
  } catch (e) { /* audio unavailable — the game plays on silently */ }
}
function unlockAudio() { try { if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume(); } catch (e) {} }

/* ----- spawning -----
 * One roll decides the kind: meteors get likelier as the round goes on
 * (15% rising to 22%), and about 2% of the rest are rainbow bonus
 * stars. Fall speed grows with time and with the round's speed ramp.
 *
 * Fairness, so the round never boxes the player in: a fresh meteor must
 * spawn clear of recent ones, and at most 3 may be live at once. A
 * meteor that cannot spawn safely comes down as a star instead.
 * (The order of rand() calls here is part of the round's determinism:
 *  the roll, then x, then the fall speed, size, spin and hue, in that
 *  order — change it and a seed's score changes with it.) */
function spawnItem() {
  const t = state.time;
  const meteorChance = Math.min(0.15 + t * 0.0013, 0.22); // more meteors late
  const roll = rand();
  let kind = 'star';
  if (roll < meteorChance) kind = 'meteor';
  else if (roll > 0.98) kind = 'rainbow';                 // rare bonus star
  const speedBase = (300 + t * 7) * state.speed;
  if (kind === 'meteor') {
    const liveMeteors = state.items.filter(i => i.kind === 'meteor');
    let x = 70 + rand() * (W - 140);
    if (liveMeteors.length >= 3) kind = 'star';
    else {
      for (let tries = 0; tries < 3; tries++) {
        const blocked = liveMeteors.some(m => m.y < 500 && Math.abs(m.x - x) < 240);
        if (!blocked) break;
        x = 70 + rand() * (W - 140);
        if (tries === 2) kind = 'star';
      }
    }
    if (kind === 'meteor') {
      state.items.push({
        kind, x, y: -60,
        vy: speedBase * (0.85 + rand() * 0.5) * 1.05,
        r: 34 + rand() * 14, rot: rand() * Math.PI * 2, vr: (rand() - 0.5) * 2.4, hue: 45,
      });
      return;
    }
  }
  const item = {
    kind,
    x: 70 + rand() * (W - 140),
    y: -60,
    vy: speedBase * (0.85 + rand() * 0.5) * (kind === 'meteor' ? 1.05 : 1),
    r: kind === 'meteor' ? 34 + rand() * 14 : 30 + rand() * 10,
    rot: rand() * Math.PI * 2,
    vr: (rand() - 0.5) * 2.4,
    hue: kind === 'rainbow' ? 0 : 45 + rand() * 8,
  };
  state.items.push(item);
}

/* ----- particles & floating text -----
 * Bursts also draw from the seeded generator (angle, speed, lifetime,
 * size — four draws per spark, in that order), so a catch or a hit
 * spends the same draws every time a seed is run. */
function burst(x, y, color, n, power) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, sp = (60 + rand() * power);
    state.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
      life: 0, max: 0.5 + rand() * 0.5, color, size: 3 + rand() * 6,
    });
  }
}
function addFloat(x, y, text, color, size) {
  state.floats.push({ x, y, text, life: 0, color, size: size || 44 });
}

/* ----- scoring -----
 * A star is +10, a rainbow star +50, both times the combo multiplier
 * (x1 up to x5: +1 step every 4 catches in a row). A rainbow also
 * hands back a life when one is missing. A meteor costs a life and
 * resets the combo, then grants 1.2s of grace so hits cannot chain —
 * a meteor caught inside the grace window is counted dodged instead.
 * A star that hits the floor breaks the combo. */
function catchStar(item) {
  state.caught++;
  state.combo++;
  state.mult = Math.min(1 + Math.floor(state.combo / 4), 5);
  const pts = (item.kind === 'rainbow' ? 50 : 10) * state.mult;
  state.score += pts;
  if (item.kind === 'rainbow') {
    state.rainbowCaught++;
    if (state.lives < START_LIVES) { state.lives++; addFloat(item.x, item.y - 130, '+1 LIFE ♥', '#ff8fa3', 46); }
  }
  burst(item.x, item.y, item.kind === 'rainbow' ? '#ff9dff' : '#ffd94d', item.kind === 'rainbow' ? 26 : 16, 320);
  addFloat(item.x, item.y - 20, '+' + pts, item.kind === 'rainbow' ? '#ff9dff' : '#ffe98a', item.kind === 'rainbow' ? 56 : 44);
  if (state.mult >= 3) addFloat(item.x, item.y - 80, 'COMBO x' + state.mult, '#7df9ff', 40);
  beep(520 + Math.min(state.combo, 12) * 40, 0.14, 'sine', 0.07);
  if (item.kind === 'rainbow') beep(1040, 0.25, 'triangle', 0.08);
}
function hitMeteor(item) {
  if (state.invuln > 0) { state.meteorsDodged++; return; } // grace period: it whistles past
  state.meteorsHit++;
  state.lives--;
  state.invuln = 1.2;
  state.combo = 0; state.mult = 1;
  state.shake = 26; state.flash = 1;
  burst(item.x, state.catcherY, '#ff5a4d', 30, 420);
  addFloat(state.catcherX, state.catcherY - 90, 'OUCH! -1 LIFE', '#ff6b5e', 52);
  beep(140, 0.3, 'sawtooth', 0.09);
  if (state.lives <= 0) endRound('lives');
}
function missStar(item) {
  state.missed++;
  state.combo = 0; state.mult = 1;
  addFloat(item.x, H - 420, 'miss', 'rgba(255,255,255,0.55)', 36);
}

/* ----- round flow ----- */
function startRound() {
  state.phase = 'playing';
  state.endReason = 'time';
  state.time = 0; state.timeLeft = GAME_LEN;
  state.score = 0; state.lives = START_LIVES;
  state.combo = 0; state.mult = 1;
  state.caught = 0; state.missed = 0;
  state.meteorsDodged = 0; state.meteorsHit = 0; state.rainbowCaught = 0;
  state.items = []; state.particles = []; state.floats = [];
  state.spawnAcc = 0; state.speed = 1;
  state.shake = 0; state.flash = 0; state.invuln = 0;
  state.catcherX = W / 2; state.catcherTarget = W / 2;
  reseed(seed);
}
function endRound(reason) {
  state.phase = 'over';
  state.endReason = reason || 'time';
  if (state.score > state.best) {
    state.best = state.score;
    try { localStorage.setItem('starfall-best', String(state.best)); } catch (e) {}
  }
}

/* ----- update -----
 * One step of dt seconds. Effects decay first, then — only while a
 * round is playing — the clock runs, the spawn rate rises (an item
 * every 0.62s at the start, every 0.34s by the end), the autopilot
 * steers in demo mode, the catcher eases toward its target, and every
 * falling item moves and is resolved: caught in the basket, or gone
 * past the floor. The round ends when the clock runs out. */
function update(dt) {
  // decay effects always
  state.shake = Math.max(0, state.shake - dt * 60);
  state.flash = Math.max(0, state.flash - dt * 2.2);
  state.invuln = Math.max(0, state.invuln - dt);
  for (const p of state.particles) { p.life += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 500 * dt; }
  state.particles = state.particles.filter(p => p.life < p.max);
  for (const f of state.floats) { f.life += dt; f.y -= 70 * dt; }
  state.floats = state.floats.filter(f => f.life < 1.1);
  if (state.phase !== 'playing') return;

  state.time += dt;
  state.timeLeft = Math.max(0, GAME_LEN - state.time);
  state.speed = 1 + state.time / GAME_LEN * 0.9; // ~1.9x by the end

  // spawn: faster as the round goes on
  const interval = Math.max(0.62 - state.time * 0.005, 0.34);
  state.spawnAcc += dt;
  while (state.spawnAcc >= interval) { state.spawnAcc -= interval; spawnItem(); }

  // autopilot (demo mode + video capture): chase the lowest star, shun meteors
  if (state.demo) autopilot(dt);

  // catcher eases toward its target (fast, slightly laggy = feels alive)
  const dx = state.catcherTarget - state.catcherX;
  state.catcherX += dx * Math.min(1, dt * 20);

  // move + resolve items
  const catchY = state.catcherY, catchHalf = 140;
  for (let i = state.items.length - 1; i >= 0; i--) {
    const it = state.items[i];
    it.y += it.vy * dt; it.rot += it.vr * dt;
    const inCatcherBand = Math.abs(it.y - catchY) < 46;
    const inCatcherX = Math.abs(it.x - state.catcherX) < catchHalf;
    if (inCatcherBand && inCatcherX) {
      if (it.kind === 'meteor') hitMeteor(it); else catchStar(it);
      state.items.splice(i, 1);
      continue;
    }
    if (it.y > H + 80) {
      if (it.kind === 'meteor') state.meteorsDodged++;
      else missStar(it);
      state.items.splice(i, 1);
    }
  }
  if (state.timeLeft <= 0 && state.phase === 'playing') endRound('time');
}

/* ----- autopilot: simple but good — it wins rounds -----
 * Every frame it samples candidate positions across the screen and
 * picks the one that is safest from incoming meteors while nearest
 * the lowest star. Dodging is scored, not hard-coded, so two meteors
 * at once still leave it somewhere safe to stand. */
function autopilot(dt) {
  // the star that lands soonest decides the reward
  let tgt = null, tgtY = -1;
  for (const it of state.items) {
    if (it.kind === 'meteor') continue;
    if (it.y > tgtY && it.y < state.catcherY - 40) { tgt = it; tgtY = it.y; }
  }
  let bestX = state.catcherX, bestScore = -Infinity;
  for (let cx = 90; cx <= W - 90; cx += 60) {
    let danger = 0;
    for (const it of state.items) {
      if (it.kind !== 'meteor') continue;
      const tHit = (state.catcherY - it.y) / Math.max(1, it.vy);
      if (tHit > 0 && tHit < 1.4) {
        const d = Math.abs(it.x - cx);
        if (d < 220) danger += (1.4 - tHit) * (220 - d) / 220;
      }
    }
    let reward = 0;
    if (tgt) reward = Math.max(0, 1 - Math.abs(tgt.x - cx) / 540) * (tgt.kind === 'rainbow' ? 1.5 : 1);
    const stay = Math.max(0, 1 - Math.abs(cx - state.catcherX) / 540) * 0.15; // avoid jitter
    const score = reward + stay - danger * 2.2;
    if (score > bestScore) { bestScore = score; bestX = cx; }
  }
  state.catcherTarget = bestX;
  void dt;
}

/* ----- drawing: the falling things ----- */
function drawStar(x, y, r, rot, color, glow) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.shadowColor = glow; ctx.shadowBlur = 26;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const ang = (i * Math.PI) / 5 - Math.PI / 2;
    const rad = i % 2 === 0 ? r : r * 0.45;
    ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(-r * 0.18, -r * 0.2, r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
function drawMeteor(x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(rot);
  ctx.shadowColor = '#ff3b2f'; ctx.shadowBlur = 30;
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  g.addColorStop(0, '#ff8a5c'); g.addColorStop(0.45, '#c22e1f'); g.addColorStop(1, '#4a0d08');
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i < 9; i++) {
    const ang = (i / 9) * Math.PI * 2;
    const rad = r * (0.78 + ((i * 37) % 10) / 10 * 0.35);
    ctx[i === 0 ? 'moveTo' : 'lineTo'](Math.cos(ang) * rad, Math.sin(ang) * rad);
  }
  ctx.closePath(); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,220,180,0.9)';
  ctx.beginPath(); ctx.arc(-r * 0.25, -r * 0.3, r * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

/* ----- drawing: the moon catcher ----- */
function drawCatcher() {
  const x = state.catcherX, y = state.catcherY;
  ctx.save();
  // blink while invulnerable after a meteor hit — the grace period is visible
  if (state.invuln > 0) ctx.globalAlpha = 0.55 + 0.45 * Math.sin(performance.now() / 60);
  ctx.shadowColor = '#8b5cf6'; ctx.shadowBlur = 34;
  // crescent-moon basket: a glowing violet arc
  ctx.strokeStyle = '#b79cff'; ctx.lineWidth = 16; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y, 108, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke();
  ctx.strokeStyle = '#7c3aed'; ctx.lineWidth = 30;
  ctx.beginPath(); ctx.arc(x, y, 108, Math.PI * 0.18, Math.PI * 0.82); ctx.stroke();
  ctx.shadowBlur = 0;
  // moon face: two sleepy eyes + smile, so it reads as a character
  ctx.fillStyle = '#efe7ff';
  ctx.beginPath(); ctx.arc(x - 34, y - 18, 9, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + 34, y - 18, 9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#efe7ff'; ctx.lineWidth = 7; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(x, y + 6, 26, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  ctx.restore();
}

/* ----- drawing: score, combo, timer, lives ----- */
function drawHUD() {
  ctx.save();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  // score
  ctx.font = '800 92px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.shadowColor = 'rgba(255,217,77,0.7)'; ctx.shadowBlur = 22;
  ctx.fillText(String(state.score).padStart(4, '0'), 48, 128);
  ctx.shadowBlur = 0;
  // combo multiplier
  if (state.mult > 1) {
    ctx.font = '800 54px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#7df9ff';
    ctx.fillText('x' + state.mult + ' COMBO', 52, 196);
  }
  // timer bar + seconds
  const frac = state.timeLeft / GAME_LEN;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.beginPath(); ctx.roundRect(48, 228, 420, 18, 9); ctx.fill();
  ctx.fillStyle = frac > 0.25 ? '#ffd94d' : '#ff6b5e';
  ctx.beginPath(); ctx.roundRect(48, 228, Math.max(18, 420 * frac), 18, 9); ctx.fill();
  ctx.font = '700 44px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillText(Math.ceil(state.timeLeft) + 's', 486, 252);
  // lives (hearts)
  ctx.textAlign = 'right';
  ctx.font = '72px "Inter", "Segoe UI", system-ui, sans-serif';
  for (let i = 0; i < START_LIVES; i++) {
    ctx.fillStyle = i < state.lives ? '#ff5d73' : 'rgba(255,255,255,0.18)';
    ctx.fillText('♥', W - 48 - i * 84, 132);
  }
  ctx.restore();
}

/* ----- drawing: title, game-over, paused ----- */
function drawTitle() {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.shadowColor = 'rgba(255,217,77,0.9)'; ctx.shadowBlur = 40;
  ctx.font = '900 150px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffe98a';
  ctx.fillText('STARFALL', W / 2, 700);
  ctx.shadowBlur = 0;
  ctx.font = '600 46px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.fillText('catch the stars · dodge the meteors', W / 2, 800);
  ctx.font = '500 40px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText('60 seconds · 3 lives · combos pay more · rainbow heals', W / 2, 872);
  const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 300);
  ctx.globalAlpha = pulse;
  ctx.font = '800 52px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#7df9ff';
  ctx.fillText(state.demo ? '▶ autopilot playing…' : '▶ tap or press SPACE to play', W / 2, 1080);
  ctx.globalAlpha = 1;
  if (state.best > 0) {
    ctx.font = '600 40px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('best score: ' + state.best, W / 2, 1180);
  }
  ctx.restore();
}
function drawGameOver() {
  ctx.save();
  ctx.fillStyle = 'rgba(7,3,18,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 120px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffe98a';
  ctx.shadowColor = 'rgba(255,217,77,0.8)'; ctx.shadowBlur = 34;
  ctx.fillText(state.endReason === 'lives' ? 'GAME OVER' : "TIME'S UP!", W / 2, 640);
  ctx.shadowBlur = 0;
  ctx.font = '800 200px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(String(state.score), W / 2, 880);
  ctx.font = '600 46px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText(state.caught + ' stars caught · ' + state.rainbowCaught + ' rainbow', W / 2, 980);
  ctx.fillText(state.meteorsDodged + ' meteors dodged · ' + state.meteorsHit + ' hit · ' + state.missed + ' missed', W / 2, 1050);
  if (state.score >= state.best && state.score > 0) {
    ctx.fillStyle = '#7df9ff';
    ctx.font = '800 52px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('★ NEW BEST! ★', W / 2, 1160);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 42px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('best: ' + state.best, W / 2, 1160);
  }
  const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 300);
  ctx.globalAlpha = pulse;
  ctx.fillStyle = '#7df9ff';
  ctx.font = '800 52px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('press R or tap to play again', W / 2, 1300);
  ctx.restore();
}
function drawPaused() {
  ctx.save();
  ctx.fillStyle = 'rgba(7,3,18,0.6)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = '900 110px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('PAUSED', W / 2, H / 2);
  ctx.font = '600 44px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText('press P to resume', W / 2, H / 2 + 90);
  ctx.restore();
}

/* ----- drawing: one frame -----
 * Night sky, nebula blobs, twinkling background stars, the falling
 * items, the sparks, the floating score text, the catcher, the HUD,
 * and the screen for whichever phase the round is in. The red flash
 * after a meteor hit is kept faint once the round is over, so the
 * game-over screen stays readable when a final hit ends the round. */
function render(now) {
  ctx.save();
  // Visual-only jitter uses Math.random, never the seeded rand() —
  // the simulation must stay deterministic for a given seed.
  if (state.shake > 0.3) ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
  // night sky
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#160b33'); sky.addColorStop(0.55, '#0b0620'); sky.addColorStop(1, '#070312');
  ctx.fillStyle = sky; ctx.fillRect(-40, -40, W + 80, H + 80);
  // nebula blobs
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath(); ctx.ellipse(220, 480, 300, 200, 0.4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#db2777';
  ctx.beginPath(); ctx.ellipse(880, 1150, 340, 220, -0.3, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  // twinkling background stars
  for (const s of bgStars) {
    ctx.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(now / 900 * s.sp + s.tw));
    ctx.fillStyle = '#cfe4ff';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // falling items
  for (const it of state.items) {
    if (it.kind === 'meteor') drawMeteor(it.x, it.y, it.r, it.rot);
    else if (it.kind === 'rainbow') drawStar(it.x, it.y, it.r, it.rot, '#ff9dff', '#ff5df2');
    else drawStar(it.x, it.y, it.r, it.rot, '#ffd94d', '#ffb700');
  }
  // particles
  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, 1 - p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - p.life / p.max * 0.5), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // floating score text
  ctx.textAlign = 'center';
  for (const f of state.floats) {
    ctx.globalAlpha = Math.max(0, 1 - f.life / 1.1);
    ctx.font = '800 ' + f.size + 'px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
  if (state.phase !== 'title') drawCatcher();
  if (state.phase === 'playing' || state.phase === 'paused' || state.phase === 'over') drawHUD();
  if (state.phase === 'title') drawTitle();
  if (state.phase === 'over') drawGameOver();
  if (state.phase === 'paused') drawPaused();
  // red flash on meteor hit — capped once the round is over
  const flashCap = state.phase === 'over' ? 0.05 : 0.22;
  if (state.flash > 0.01) {
    ctx.fillStyle = 'rgba(255,40,30,' + Math.min(state.flash * 0.22, flashCap).toFixed(3) + ')';
    ctx.fillRect(-40, -40, W + 80, H + 80);
  }
  ctx.restore();
}

/* ----- input: pointer, keys, tab hiding ----- */
function pointerToX(clientX) {
  const rect = canvas.getBoundingClientRect();
  return (clientX - rect.left) / rect.width * W;
}
function onPointer(clientX) {
  unlockAudio();
  if (state.demo) return; // autopilot owns the catcher in demo mode
  state.catcherTarget = Math.max(90, Math.min(W - 90, pointerToX(clientX)));
  if (state.phase === 'title') startRound();
  else if (state.phase === 'over') startRound();
}
canvas.addEventListener('pointermove', e => onPointer(e.clientX));
canvas.addEventListener('pointerdown', e => onPointer(e.clientX));
const keys = {};
window.addEventListener('keydown', e => {
  unlockAudio();
  keys[e.key] = true;
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (state.phase === 'title' || state.phase === 'over') startRound();
  } else if (e.key === 'p' || e.key === 'P') {
    if (state.phase === 'playing') state.phase = 'paused';
    else if (state.phase === 'paused') state.phase = 'playing';
  } else if (e.key === 'r' || e.key === 'R') {
    if (state.phase === 'over' || state.phase === 'paused') startRound();
  }
});
window.addEventListener('keyup', e => { keys[e.key] = false; });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.phase === 'playing') state.phase = 'paused';
});
function keyboardSteer(dt) {
  if (state.demo) return;
  const speed = 1500;
  if (keys['ArrowLeft'] || keys['a']) state.catcherTarget -= speed * dt;
  if (keys['ArrowRight'] || keys['d']) state.catcherTarget += speed * dt;
  state.catcherTarget = Math.max(90, Math.min(W - 90, state.catcherTarget));
}

/* ----- deterministic jump: ?t=SECONDS (video build) -----
 * Re-simulate from the start at exactly 60 steps a second. The video
 * capture renders any second of a round this way, and the play-test
 * numbers come from running a whole round this way. */
function jumpTo(seconds) {
  startRound();
  const step = 1 / 60;
  let t = 0;
  while (t < seconds && state.phase === 'playing') {
    keyboardSteer(step);
    update(step);
    t += step;
  }
}

/* ----- main loop -----
 * Real time drives it: dt is the gap since the last frame, clamped
 * to 0.05s so a tab switch cannot jump the round forward. */
function frame(ts) {
  const now = ts || 0;
  let dt = state.lastTs ? (now - state.lastTs) / 1000 : 0.016;
  state.lastTs = now;
  dt = Math.min(dt, 0.05); // clamp tab-switch jumps
  keyboardSteer(dt);
  update(dt);
  render(now);
  requestAnimationFrame(frame);
}

/* ----- headless test hooks (also used by the video capture) -----
 * window.__starfall lets a headless browser drive the game: start a
 * round, jump it to a time, render one frame, and read the round's
 * numbers back. The video's play-test table comes from these hooks. */
window.__starfall = {
  state,
  startRound, jumpTo,
  renderAt(ms) { render(ms); },
  snapshot() {
    return {
      phase: state.phase, time: +state.time.toFixed(2), timeLeft: +state.timeLeft.toFixed(2),
      score: state.score, lives: state.lives, combo: state.combo, mult: state.mult,
      caught: state.caught, missed: state.missed,
      meteorsDodged: state.meteorsDodged, meteorsHit: state.meteorsHit,
      rainbowCaught: state.rainbowCaught, items: state.items.length,
    };
  },
};

/* ----- boot -----
 * ?t=SECONDS renders one frozen frame of the round at that time (the
 * video build's frame capture). ?demo=1 or ?autoplay=1 starts a round
 * at once. Otherwise the title screen waits for a tap or Space. */
if (params.get('t') !== null) {
  jumpTo(parseFloat(params.get('t')) || 0);
  state.lastTs = 0;
  render(0);
} else if (state.autoplay) {
  startRound();
  requestAnimationFrame(frame);
} else {
  requestAnimationFrame(frame);
}
