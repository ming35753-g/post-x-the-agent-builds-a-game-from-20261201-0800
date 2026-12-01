/* Starfall — a tiny browser game, written from scratch for the
   make.fun bounty "post-x-the-agent-builds-a-game-from-20261201-0800".
   Vanilla JS, zero dependencies, no network. Open game/index.html
   in a browser to play.

   The game: 60 seconds, 3 lives. A glowing moon catcher slides
   along the bottom (mouse, touch, or arrow keys). Catch gold stars
   (+10, combos build a x2-x5 multiplier), rare rainbow stars
   (+50 and +1 life). Dodge dark meteors (-1 life, screen shake,
   1.2s of grace so hits cannot chain). Difficulty ramps over the
   60 seconds. Best score is saved locally.

   Deterministic core: a mulberry32 seeded RNG drives everything,
   the simulation runs at a fixed 60 fps step, and `?seed=N`,
   `?demo=1` (autopilot) and `?t=SECONDS` (jump the simulation)
   make any moment reproducible. The pure simulation has no DOM
   dependency, so Node can load this file and re-simulate rounds
   headlessly through the `__starfall` hook (browser) or
   `module.exports` (Node). */

'use strict';

const W = 480;
const H = 720;
const DURATION = 60; // seconds per round
const DT = 1 / 60; // fixed simulation step
const CATCHER_Y = 648;
const CATCHER_W = 112;
const CATCHER_SPEED = 640; // px per second
const GRACE_SECONDS = 1.2;
const MAX_LIVES = 5;

/* mulberry32: a small, fast, seedable PRNG. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/* A fresh game state for the given seed. Nothing is drawn here;
   this is the pure simulation state. */
function createGame(seed) {
  const g = {
    seed: seed >>> 0,
    rng: mulberry32(seed),
    time: 0,
    score: 0,
    lives: 3,
    streak: 0, // consecutive catches since the last miss or hit
    mult: 1, // combo multiplier, x1..x5
    catcherX: W / 2,
    targetX: W / 2,
    dodgeX: null, // autopilot's committed dodge target, while dodging
    items: [], // falling {kind, x, y, vy, vx, r, rot, spin, hue}
    particles: [], // catch bursts {x, y, vx, vy, life, maxLife, color, size}
    shake: 0, // remaining screen-shake strength
    grace: 0, // remaining invulnerability after a meteor hit
    phase: 'ready', // ready | playing | paused | over
    spawnIn: 0.45, // seconds until the next spawn
    over: false,
    best: 0,
    stats: {
      caught: 0,
      missed: 0,
      meteorsDodged: 0,
      meteorsHit: 0,
      rainbows: 0,
      bestStreak: 0,
    },
  };
  return g;
}

/* Reset a game in place to a fresh round with the same seed. */
function resetGame(g) {
  const fresh = createGame(g.seed);
  fresh.best = g.best;
  for (const k of Object.keys(fresh)) g[k] = fresh[k];
}

/* Spawn one falling item. The mix and the pace ramp with time:
   meteors get more common, everything falls faster and spawns
   closer together as the 60 seconds run down. */
function spawnItem(g) {
  const ramp = Math.min(1, g.time / DURATION);
  const roll = g.rng();
  const meteorP = 0.12 + 0.12 * ramp;
  let kind = 'star';
  if (roll < meteorP) kind = 'meteor';
  else if (roll < meteorP + 0.045) kind = 'rainbow';
  const fast = kind === 'meteor';
  const vy = fast
    ? 270 + g.rng() * 120 + ramp * 130
    : 150 + g.rng() * 80 + ramp * 120;
  g.items.push({
    kind,
    x: 26 + g.rng() * (W - 52),
    y: -18,
    vy,
    vx: (g.rng() - 0.5) * 36,
    r: fast ? 13 : 11,
    rot: g.rng() * Math.PI * 2,
    spin: (g.rng() - 0.5) * 2.4,
    hue: g.rng() * 360,
  });
}

/* A little burst of glowing sparks where a star was caught. */
function burst(g, x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = g.rng() * Math.PI * 2;
    const sp = 60 + g.rng() * 220;
    g.particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 60,
      life: 0.45 + g.rng() * 0.35,
      maxLife: 0.8,
      color,
      size: 2 + g.rng() * 3,
    });
  }
}

function endGame(g) {
  g.phase = 'over';
  g.over = true;
  if (g.score > g.best) g.best = g.score;
}

/* One fixed 1/60s simulation step. Does nothing unless the game
   is playing, so the same function drives live play, the
   autopilot and headless re-simulation. */
function stepGame(g) {
  if (g.phase !== 'playing') return;
  g.time += DT;
  if (g.time >= DURATION) {
    g.time = DURATION;
    endGame(g);
    return;
  }
  const ramp = Math.min(1, g.time / DURATION);

  g.spawnIn -= DT;
  if (g.spawnIn <= 0) {
    spawnItem(g);
    g.spawnIn = (0.48 - 0.20 * ramp) * (0.85 + g.rng() * 0.3);
  }

  // The catcher glides toward its target at a capped speed.
  const dx = g.targetX - g.catcherX;
  const maxMove = CATCHER_SPEED * DT;
  g.catcherX += Math.max(-maxMove, Math.min(maxMove, dx));
  g.catcherX = clamp(g.catcherX, CATCHER_W / 2, W - CATCHER_W / 2);

  if (g.grace > 0) g.grace -= DT;
  if (g.shake > 0) g.shake = Math.max(0, g.shake - DT * 30);

  for (let i = g.items.length - 1; i >= 0; i--) {
    const it = g.items[i];
    it.y += it.vy * DT;
    it.x += it.vx * DT;
    it.rot += it.spin * DT;
    if (it.x < 14) { it.x = 14; it.vx = Math.abs(it.vx); }
    if (it.x > W - 14) { it.x = W - 14; it.vx = -Math.abs(it.vx); }

    const inZone = it.y >= CATCHER_Y - 14 && it.y <= CATCHER_Y + 24;
    const linedUp = Math.abs(it.x - g.catcherX) <= CATCHER_W / 2 + 8;
    if (inZone && linedUp) {
      if (it.kind === 'meteor') {
        if (g.grace <= 0) {
          g.lives -= 1;
          g.streak = 0;
          g.mult = 1;
          g.grace = GRACE_SECONDS;
          g.shake = 16;
          g.stats.meteorsHit += 1;
          burst(g, it.x, CATCHER_Y, '#ff5544', 16);
          g.items.splice(i, 1);
          if (g.lives <= 0) { endGame(g); return; }
        }
        // While grace lasts the meteor falls straight through.
      } else {
        g.streak += 1;
        g.mult = Math.min(1 + Math.floor(g.streak / 5), 5);
        if (g.streak > g.stats.bestStreak) g.stats.bestStreak = g.streak;
        if (it.kind === 'rainbow') {
          g.score += 50 * g.mult;
          g.lives = Math.min(MAX_LIVES, g.lives + 1);
          g.stats.rainbows += 1;
          burst(g, it.x, CATCHER_Y, '#ff9dff', 22);
        } else {
          g.score += 10 * g.mult;
          burst(g, it.x, CATCHER_Y, '#ffd94d', 10);
        }
        g.stats.caught += 1;
        g.items.splice(i, 1);
      }
      continue;
    }

    if (it.y > H + 16) {
      if (it.kind === 'meteor') {
        g.stats.meteorsDodged += 1;
      } else {
        // A star that hits the ground breaks the combo.
        g.stats.missed += 1;
        g.streak = 0;
        g.mult = 1;
      }
      g.items.splice(i, 1);
    }
  }

  for (let i = g.particles.length - 1; i >= 0; i--) {
    const p = g.particles[i];
    p.life -= DT;
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.vy += 220 * DT;
    if (p.life <= 0) g.particles.splice(i, 1);
  }
}

/* The autopilot: survival first, then points. It predicts where
   every meteor will land and when, never chases a star into a
   meteor's landing zone or across one, and when the catcher
   itself is in danger it commits to one safe spot until the
   threat is past — re-planning every step made it ping-pong
   between a star and a dodge and walk into meteors. */
function autopilotStep(g) {
  if (g.phase !== 'playing') return;
  const HALF = CATCHER_W / 2;

  // Where and when each live meteor will reach the catcher line.
  const threats = [];
  for (const it of g.items) {
    if (it.kind !== 'meteor') continue;
    const tHit = (CATCHER_Y - it.y) / it.vy;
    if (tHit < 0 || tHit > 2.5) continue;
    threats.push({ landX: it.x + it.vx * tHit, tHit });
  }
  // Is position x dangerous at time t (a meteor lands on it)?
  const dangerous = (x, t) => {
    for (const th of threats) {
      if (Math.abs(th.landX - x) < HALF + 42 && Math.abs(th.tHit - t) < 0.6) return true;
    }
    return false;
  };
  // Would the run from the catcher to landX cross a meteor's
  // landing zone at the moment that meteor arrives? The catcher
  // only spends ~0.3s in any one spot, so compare the time it
  // will be at the meteor's landing spot with the meteor's
  // arrival time — not just whether the zones overlap.
  const pathClear = (landX, tHit) => {
    const lo = Math.min(g.catcherX, landX) - HALF - 10;
    const hi = Math.max(g.catcherX, landX) + HALF + 10;
    for (const th of threats) {
      if (th.landX < lo || th.landX > hi) continue;
      const tc = Math.abs(th.landX - g.catcherX) / CATCHER_SPEED;
      if (tc > tHit + 0.2) continue;
      if (Math.abs(th.tHit - tc) < 0.4) return false;
    }
    return true;
  };
  // Is the catcher itself about to be hit?
  let inDanger = false;
  for (const th of threats) {
    if (th.tHit < 1.5 && Math.abs(th.landX - g.catcherX) < HALF + 42) {
      inDanger = true;
      break;
    }
  }

  // A dodge, once started, is committed: keep heading for the
  // same safe spot until no meteor threatens the catcher any
  // more. Re-planning every step is what made the catcher
  // ping-pong between a star and a dodge and walk into meteors.
  if (g.dodgeX !== null) {
    const stillThreat = inDanger || threats.some(
      (th) => th.tHit < 0.9 && Math.abs(th.landX - g.catcherX) < 130
    );
    if (stillThreat || inDanger) {
      g.targetX = clamp(g.dodgeX, HALF, W - HALF);
      return;
    }
    g.dodgeX = null;
  }

  // Chase the soonest star (or rainbow) whose landing spot is
  // safe when it arrives and whose run there crosses no meteor —
  // but never while the catcher is in danger.
  let bestIt = null;
  let bestT = Infinity;
  for (const it of g.items) {
    if (it.kind === 'meteor') continue;
    const tHit = (CATCHER_Y - it.y) / it.vy;
    if (tHit < 0 || tHit > 3) continue;
    const landX = it.x + it.vx * tHit;
    if (dangerous(landX, tHit)) continue;
    if (!pathClear(landX, tHit)) continue;
    if (tHit < bestT) { bestT = tHit; bestIt = it; }
  }
  if (bestIt && !inDanger) {
    const landX = bestIt.x + bestIt.vx * bestT;
    g.targetX = clamp(landX, HALF, W - HALF);
    return;
  }

  // Dodge: among candidate spots, take the nearest one clear of
  // every meteor's landing zone, without crossing a live meteor
  // to get there. The current target is a candidate too, so a
  // dodge in progress is not abandoned for a marginally nearer spot.
  const candidates = [];
  for (let x = HALF; x <= W - HALF; x += 24) candidates.push(x);
  candidates.push(g.targetX);
  let bestX = g.catcherX;
  let bestScore = -Infinity;
  for (const x of candidates) {
    let minClear = Infinity;
    let crossPenalty = 0;
    for (const th of threats) {
      if (th.tHit > 2.0) continue;
      minClear = Math.min(minClear, Math.abs(th.landX - x));
      const lo = Math.min(g.catcherX, x) - HALF - 10;
      const hi = Math.max(g.catcherX, x) + HALF + 10;
      if (th.tHit < 1.5 && th.landX > lo && th.landX < hi) crossPenalty = 500;
    }
    // No meteor near enough to matter: stay close instead of
    // drifting to an edge (an infinite clearance must not win).
    const clear = Number.isFinite(minClear) ? minClear : 500;
    const safe = threats.length === 0 || clear > HALF + 42;
    const score = (safe ? 1000 : 0) + clear - Math.abs(x - g.catcherX) * 0.6 - crossPenalty;
    if (score > bestScore) { bestScore = score; bestX = x; }
  }
  g.targetX = clamp(bestX, HALF, W - HALF);
  if (inDanger) g.dodgeX = g.targetX;
}

/* Restart from the seed and simulate forward to exactly `t`
   seconds, with the autopilot playing, so any moment of a round
   can be reproduced (used by `?t=` and by the video frames). */
function jumpTo(g, t) {
  resetGame(g);
  g.phase = 'playing';
  const target = clamp(t, 0, DURATION);
  while (g.time < target - 1e-9 && g.phase === 'playing') {
    autopilotStep(g);
    stepGame(g);
  }
}

/* ---------------- Rendering (browser only) ---------------- */

/* A fixed field of background stars, so the sky never flickers
   between frames. */
const SKY = (() => {
  const rng = mulberry32(20261201);
  const stars = [];
  for (let i = 0; i < 110; i++) {
    stars.push({
      x: rng() * W,
      y: rng() * H,
      r: 0.6 + rng() * 1.6,
      phase: rng() * Math.PI * 2,
      speed: 0.6 + rng() * 1.6,
    });
  }
  return stars;
})();

function drawStarPath(ctx, x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = rot + (i * Math.PI) / 5 - Math.PI / 2;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSky(ctx, time) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#070b24');
  grad.addColorStop(0.55, '#141033');
  grad.addColorStop(1, '#241536');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  for (const s of SKY) {
    const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * s.speed + s.phase));
    ctx.globalAlpha = tw;
    ctx.fillStyle = '#cfe4ff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // A slow shooting star, for atmosphere.
  const cycle = time % 9;
  if (cycle < 1.2) {
    const sx = 60 + cycle * 320;
    const sy = 50 + cycle * 130;
    const tail = ctx.createLinearGradient(sx, sy, sx - 70, sy - 28);
    tail.addColorStop(0, 'rgba(255,255,255,0.9)');
    tail.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = tail;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - 70, sy - 28);
    ctx.stroke();
  }
}

function drawCatcher(ctx, g) {
  const x = g.catcherX;
  const y = CATCHER_Y;
  ctx.save();
  ctx.shadowColor = '#ffe9a8';
  ctx.shadowBlur = 26;
  // Crescent moon: a bright disc with a bite taken out of it.
  ctx.fillStyle = '#ffdf6b';
  ctx.beginPath();
  ctx.arc(x, y, 26, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(x + 13, y - 6, 22, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // The glowing dish the moon sits in.
  ctx.save();
  ctx.shadowColor = '#ffd94d';
  ctx.shadowBlur = 18;
  ctx.strokeStyle = '#ffe9a8';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(x, y + 8, CATCHER_W / 2 - 6, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  ctx.restore();
  if (g.grace > 0 && Math.floor(g.time * 12) % 2 === 0) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#8be9ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawItem(ctx, g, it) {
  ctx.save();
  if (it.kind === 'meteor') {
    ctx.shadowColor = '#ff4433';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#2b2530';
    ctx.beginPath();
    ctx.arc(it.x, it.y, it.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ff6a4d';
    ctx.beginPath();
    ctx.arc(it.x - 4, it.y - 3, 3, 0, Math.PI * 2);
    ctx.arc(it.x + 4, it.y + 4, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,106,77,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(it.x, it.y - it.r);
    ctx.lineTo(it.x - it.vx * 0.08, it.y - it.r - it.vy * 0.08);
    ctx.stroke();
  } else if (it.kind === 'rainbow') {
    const hue = (it.hue + g.time * 120) % 360;
    ctx.shadowColor = `hsl(${hue}, 100%, 70%)`;
    ctx.shadowBlur = 20;
    ctx.fillStyle = `hsl(${hue}, 100%, 72%)`;
    drawStarPath(ctx, it.x, it.y, it.r + 2, it.rot);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    drawStarPath(ctx, it.x, it.y, it.r * 0.45, it.rot);
    ctx.fill();
  } else {
    ctx.shadowColor = '#ffd94d';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffd94d';
    drawStarPath(ctx, it.x, it.y, it.r, it.rot);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff6c8';
    drawStarPath(ctx, it.x, it.y, it.r * 0.45, it.rot);
    ctx.fill();
  }
  ctx.restore();
}

function drawParticles(ctx, g) {
  for (const p of g.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawHud(ctx, g) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 6;
  ctx.fillText(String(g.score), 16, 12);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = '#cfe4ff';
  ctx.fillText('BEST ' + g.best, 16, 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '700 22px system-ui, sans-serif';
  const left = Math.max(0, DURATION - g.time);
  ctx.fillText(Math.ceil(left) + 's', W - 16, 14);
  // Lives as little moons.
  for (let i = 0; i < g.lives; i++) {
    const lx = W - 26 - i * 26;
    ctx.fillStyle = '#ffdf6b';
    ctx.beginPath();
    ctx.arc(lx, 58, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  if (g.mult > 1) {
    ctx.textAlign = 'center';
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillStyle = '#ff9dff';
    ctx.shadowColor = '#ff9dff';
    ctx.shadowBlur = 16;
    ctx.fillText('COMBO x' + g.mult, W / 2, 64);
  }
  ctx.restore();
}

function render(ctx, g) {
  ctx.save();
  if (g.shake > 0) {
    ctx.translate((Math.random() - 0.5) * g.shake, (Math.random() - 0.5) * g.shake);
  }
  drawSky(ctx, g.time);
  for (const it of g.items) drawItem(ctx, g, it);
  drawParticles(ctx, g);
  drawCatcher(ctx, g);
  drawHud(ctx, g);
  ctx.restore();
}

/* ---------------- Browser wiring (skipped under Node) ---------------- */

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  const params = new URLSearchParams(window.location.search);
  const seed = Number(params.get('seed')) || ((Math.random() * 1e9) | 0);
  const demo = params.get('demo') === '1';
  const jumpT = params.get('t') !== null ? Number(params.get('t')) : null;

  const game = createGame(seed);
  try {
    const saved = Number(window.localStorage.getItem('starfall-best') || 0);
    if (Number.isFinite(saved) && saved > 0) game.best = saved;
  } catch (e) { /* private mode: best score just won't persist */ }

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const overlayTitle = document.getElementById('overlay-title');
  const overlayText = document.getElementById('overlay-text');
  const overlayButton = document.getElementById('overlay-button');

  // Crisp rendering on high-DPI screens.
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  function showOverlay(title, text, button) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    overlayButton.textContent = button;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    overlay.classList.add('hidden');
  }

  function showReady() {
    game.phase = 'ready';
    showOverlay(
      'STARFALL',
      'Catch the falling stars. Dodge the meteors. 60 seconds, 3 lives — combos to x5. Best: ' + game.best,
      '▶ Start'
    );
  }
  function showOver() {
    const bestLine = game.score >= game.best && game.score > 0
      ? 'New best!'
      : 'Best: ' + game.best;
    showOverlay(
      'Time!',
      'Score ' + game.score + ' · ' + game.stats.caught + ' stars caught · ' + bestLine,
      '↻ Play again'
    );
  }

  function startRound() {
    resetGame(game);
    try {
      const saved = Number(window.localStorage.getItem('starfall-best') || 0);
      if (Number.isFinite(saved) && saved > 0) game.best = saved;
    } catch (e) { /* ignore */ }
    game.phase = 'playing';
    hideOverlay();
  }

  function togglePause() {
    if (game.phase === 'playing') {
      game.phase = 'paused';
      showOverlay('Paused', 'Score ' + game.score + ' · ' + Math.ceil(DURATION - game.time) + 's left', '▶ Resume');
    } else if (game.phase === 'paused') {
      game.phase = 'playing';
      hideOverlay();
    }
  }

  function pointerToX(clientX) {
    const rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / rect.width) * W;
  }

  canvas.addEventListener('pointermove', (e) => {
    game.targetX = clamp(pointerToX(e.clientX), CATCHER_W / 2, W - CATCHER_W / 2);
    if (game.phase === 'ready') startRound();
  });
  canvas.addEventListener('pointerdown', (e) => {
    game.targetX = clamp(pointerToX(e.clientX), CATCHER_W / 2, W - CATCHER_W / 2);
    if (game.phase === 'ready' || game.phase === 'over') startRound();
  });
  overlayButton.addEventListener('click', () => {
    if (game.phase === 'paused') togglePause();
    else startRound();
  });

  const keys = {};
  window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.code === 'Space') {
      e.preventDefault();
      if (game.phase === 'ready' || game.phase === 'over') startRound();
      else if (game.phase === 'paused') togglePause();
    } else if (e.code === 'KeyP') {
      togglePause();
    } else if (e.code === 'KeyR') {
      startRound();
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  function applyKeys() {
    if (keys.ArrowLeft || keys.KeyA) {
      game.targetX = clamp(game.targetX - CATCHER_SPEED * DT * 2, CATCHER_W / 2, W - CATCHER_W / 2);
    }
    if (keys.ArrowRight || keys.KeyD) {
      game.targetX = clamp(game.targetX + CATCHER_SPEED * DT * 2, CATCHER_W / 2, W - CATCHER_W / 2);
    }
  }

  // Fixed-step loop: the simulation always advances in 1/60s
  // steps, however fast or slow the display refreshes.
  let last = performance.now();
  let acc = 0;
  let savedBest = game.best;
  function frame(now) {
    requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > 0.25) elapsed = 0.25; // tab was hidden: don't spiral
    acc += elapsed;
    let steps = 0;
    while (acc >= DT && steps < 5) {
      if (game.phase === 'playing') {
        if (demo) autopilotStep(game);
        else applyKeys();
        stepGame(game);
        if (game.phase === 'over') {
          try {
            window.localStorage.setItem('starfall-best', String(game.best));
          } catch (e) { /* ignore */ }
          savedBest = game.best;
          showOver();
        }
      }
      acc -= DT;
      steps++;
    }
    if (steps === 5) acc = 0;
    render(ctx, game);
  }

  // Headless hook: everything a test or a video capture needs.
  window.__starfall = {
    game, createGame, resetGame, stepGame, jumpTo, autopilotStep,
    mulberry32, W, H, DURATION, startRound,
  };

  if (jumpT !== null && Number.isFinite(jumpT)) {
    // Jump to an exact moment and hold it still, for captures.
    jumpTo(game, jumpT);
    game.phase = 'paused';
    showOverlay('', '', '');
    overlay.classList.add('hidden');
  } else if (demo) {
    startRound();
  } else {
    showReady();
  }
  requestAnimationFrame(frame);
}

/* Node: let a headless play-test require this file. */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    createGame, resetGame, stepGame, jumpTo, autopilotStep,
    mulberry32, W, H, DURATION, DT,
  };
}
