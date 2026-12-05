// STARWARD — the renderer: one canvas, one camera, every screen.
//
// The world is drawn in world coordinates through a camera that follows
// the ship; the HUD, the log, the minimap and the shop are drawn in screen
// coordinates on top. Overlays (title, pause, shop, win, game over) are
// drawn last, and the win and game-over overlays are fully opaque so no
// HUD element can bleed through them.
import { VIEW_WIDTH, VIEW_HEIGHT, WORLD_SIZE, TOTAL_SITES, UPGRADES, RESOURCE_COLORS, RESOURCE_NAMES } from './config.js';
import { hashSeed, makeRng } from './random.js';
import { currentSystem, cargoUsed, score } from './world.js';

const W = VIEW_WIDTH;
const H = VIEW_HEIGHT;
const CENTER = WORLD_SIZE / 2;

// A fixed sky: the same stars every run, so a screenshot is reproducible.
const SKY = (() => {
  const rng = makeRng(hashSeed('starward-sky'));
  const stars = [];
  for (let i = 0; i < 260; i += 1) {
    stars.push({
      x: rng() * WORLD_SIZE,
      y: rng() * WORLD_SIZE,
      r: 0.6 + rng() * 1.7,
      tw: rng() * Math.PI * 2,
      warm: rng() < 0.25,
    });
  }
  const nebulae = [];
  for (let i = 0; i < 9; i += 1) {
    nebulae.push({
      x: rng() * WORLD_SIZE,
      y: rng() * WORLD_SIZE,
      r: 500 + rng() * 700,
      hue: rng(),
    });
  }
  return { stars, nebulae };
})();

const NEBULA_COLORS = ['90, 60, 160', '40, 90, 140', '160, 70, 60', '50, 110, 90'];

// The camera follows the ship and clamps to the world edge; on the title
// screen it drifts slowly across Solace so the menu sits over live space.
export function cameraFor(state) {
  if (state.screen === 'title') {
    const t = Date.now() / 1000;
    return {
      x: CENTER - W / 2 + Math.cos(t * 0.03) * 500,
      y: CENTER - H / 2 + Math.sin(t * 0.023) * 380,
    };
  }
  const ship = state.ship;
  return {
    x: Math.max(0, Math.min(WORLD_SIZE - W, ship.x - W / 2)),
    y: Math.max(0, Math.min(WORLD_SIZE - H, ship.y - H / 2)),
  };
}

function text(ctx, str, x, y, size, color, align, weight) {
  ctx.font = `${weight || ''} ${size}px "Courier New", ui-monospace, monospace`;
  ctx.fillStyle = color;
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(str, x, y);
}

function bar(ctx, x, y, w, h, frac, fill, bg) {
  ctx.fillStyle = bg || 'rgba(255,255,255,0.12)';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w, h);
}

// Deterministic speckles for a planet, from its name — craters and seas
// that never move between runs.
function planetSpeckles(planet) {
  const rng = makeRng(hashSeed(`planet:${planet.name}`));
  const spots = [];
  for (let i = 0; i < 14; i += 1) {
    const a = rng() * Math.PI * 2;
    const d = rng() * planet.radius * 0.7;
    spots.push({
      x: Math.cos(a) * d,
      y: Math.sin(a) * d,
      r: 3 + rng() * planet.radius * 0.12,
      dark: rng() < 0.6,
    });
  }
  return spots;
}

// Deterministic craggy outline for an asteroid, from its seed.
function rockPoints(rock) {
  const rng = makeRng(rock.seed || 1);
  const pts = [];
  const n = 9;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    const r = rock.radius * (0.72 + rng() * 0.4);
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

function drawBackground(ctx, cam, system, time) {
  const g = ctx.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, 900);
  g.addColorStop(0, system.tint);
  g.addColorStop(1, '#04050a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  for (const n of SKY.nebulae) {
    const sx = n.x - cam.x;
    const sy = n.y - cam.y;
    if (sx < -n.r || sx > W + n.r || sy < -n.r || sy > H + n.r) continue;
    const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, n.r);
    const c = NEBULA_COLORS[Math.floor(n.hue * NEBULA_COLORS.length)];
    rg.addColorStop(0, `rgba(${c},0.10)`);
    rg.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(sx - n.r, sy - n.r, n.r * 2, n.r * 2);
  }

  for (const s of SKY.stars) {
    const sx = s.x - cam.x;
    const sy = s.y - cam.y;
    if (sx < 0 || sx > W || sy < 0 || sy > H) continue;
    const a = 0.45 + 0.4 * Math.sin(time * 1.4 + s.tw);
    ctx.fillStyle = s.warm ? `rgba(255, 230, 180, ${a})` : `rgba(220, 235, 255, ${a})`;
    ctx.fillRect(sx, sy, s.r, s.r);
  }
}

function drawStar(ctx, cam, system, time, flarePhase) {
  const sx = CENTER - cam.x;
  const sy = CENTER - cam.y;
  const r = system.starRadius;
  const flaring = flarePhase !== 'calm';
  const glowR = r * (flaring ? 3.4 : 2.6);
  const g = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, glowR);
  g.addColorStop(0, system.starColor);
  g.addColorStop(0.35, system.starColor + '55');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, glowR, 0, Math.PI * 2);
  ctx.fill();
  const body = ctx.createRadialGradient(sx - r * 0.25, sy - r * 0.25, r * 0.1, sx, sy, r);
  body.addColorStop(0, '#fff6d8');
  body.addColorStop(0.55, system.starColor);
  body.addColorStop(1, '#ff9a3c');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, system.star, sx, sy - r - 14, 13, '#eaf2ff', 'center');
}

function drawPlanet(ctx, cam, planet, time, scanning) {
  const sx = planet.x - cam.x;
  const sy = planet.y - cam.y;
  if (sx < -planet.radius - 60 || sx > W + planet.radius + 60 || sy < -planet.radius - 60 || sy > H + planet.radius + 60) return;
  const atmo = ctx.createRadialGradient(sx, sy, planet.radius * 0.7, sx, sy, planet.radius * 1.25);
  atmo.addColorStop(0, 'rgba(0,0,0,0)');
  atmo.addColorStop(1, planet.color + '44');
  ctx.fillStyle = atmo;
  ctx.beginPath();
  ctx.arc(sx, sy, planet.radius * 1.25, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = planet.color;
  ctx.beginPath();
  ctx.arc(sx, sy, planet.radius, 0, Math.PI * 2);
  ctx.fill();
  for (const s of planetSpeckles(planet)) {
    ctx.fillStyle = s.dark ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    ctx.arc(sx + s.x, sy + s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Lit rim on the star side, dark limb away from it.
  const la = Math.atan2(CENTER - planet.y, CENTER - planet.x);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, planet.radius - 1, la - 1.1, la + 1.1);
  ctx.stroke();

  if (!planet.charted) {
    // The green ring: an uncharted survey site, in range to scan.
    const pulse = 0.55 + 0.35 * Math.sin(time * 3);
    ctx.strokeStyle = `rgba(125, 255, 154, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(sx, sy, planet.radius + 16, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    text(ctx, planet.site, sx, sy - planet.radius - 30, 12, '#7dff9a', 'center');
  } else {
    ctx.strokeStyle = 'rgba(255, 215, 106, 0.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, planet.radius + 10, 0, Math.PI * 2);
    ctx.stroke();
    text(ctx, `✓ ${planet.site}`, sx, sy - planet.radius - 26, 12, '#ffd76a', 'center');
  }

  if (scanning) {
    ctx.strokeStyle = '#7dff9a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(sx, sy, planet.radius + 24, -Math.PI / 2, -Math.PI / 2 + scanning * Math.PI * 2);
    ctx.stroke();
  }
  text(ctx, planet.name, sx, sy + planet.radius + 20, 12, '#c9d6e8', 'center');
}

function drawGasGiant(ctx, cam, giant, time) {
  const sx = giant.x - cam.x;
  const sy = giant.y - cam.y;
  if (sx < -giant.radius - 80 || sx > W + giant.radius + 80 || sy < -giant.radius - 80 || sy > H + giant.radius + 80) return;
  ctx.fillStyle = giant.color;
  ctx.beginPath();
  ctx.arc(sx, sy, giant.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(sx, sy, giant.radius, 0, Math.PI * 2);
  ctx.clip();
  for (let i = -3; i <= 3; i += 1) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(sx - giant.radius, sy + i * giant.radius * 0.28 - 8, giant.radius * 2, 16);
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(125, 255, 154, 0.7)';
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.arc(sx, sy, giant.radius + 220, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  text(ctx, `${giant.name} — scoop hydrogen here`, sx, sy - giant.radius - 26, 12, '#7dff9a', 'center');
  text(ctx, giant.name, sx, sy + giant.radius + 20, 12, '#c9d6e8', 'center');
}

function drawStation(ctx, cam, station, time) {
  const sx = station.x - cam.x;
  const sy = station.y - cam.y;
  if (sx < -220 || sx > W + 220 || sy < -220 || sy > H + 220) return;
  ctx.strokeStyle = '#dfe9f5';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(sx, sy, 64, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(223,233,245,0.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 44, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + time * 0.05;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(a) * 44, sy + Math.sin(a) * 44);
    ctx.lineTo(sx + Math.cos(a) * 64, sy + Math.sin(a) * 64);
    ctx.stroke();
  }
  const blink = Math.sin(time * 4) > 0;
  ctx.fillStyle = blink ? '#ffd76a' : '#7a6a3a';
  ctx.beginPath();
  ctx.arc(sx, sy - 64, 4, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, station.name, sx, sy - 84, 13, '#eaf2ff', 'center', 'bold');
  text(ctx, 'Press D to dock', sx, sy + 88, 12, '#7d93ad', 'center');
}

function drawGate(ctx, cam, gate, time) {
  const sx = gate.x - cam.x;
  const sy = gate.y - cam.y;
  if (sx < -120 || sx > W + 120 || sy < -120 || sy > H + 120) return;
  ctx.strokeStyle = 'rgba(120, 220, 255, 0.9)';
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 10]);
  ctx.lineDashOffset = -time * 30;
  ctx.beginPath();
  ctx.arc(sx, sy, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(120, 220, 255, 0.4)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(sx, sy, 40, 0, Math.PI * 2);
  ctx.stroke();
  const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, 40);
  g.addColorStop(0, 'rgba(160, 230, 255, 0.5)');
  g.addColorStop(1, 'rgba(160, 230, 255, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(sx, sy, 40, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, `Jump gate → ${gate.name}`, sx, sy - 72, 12, '#78dcff', 'center');
  text(ctx, 'Press J nearby', sx, sy + 76, 11, '#7d93ad', 'center');
}

function drawAsteroid(ctx, cam, rock, time) {
  const sx = rock.x - cam.x;
  const sy = rock.y - cam.y;
  if (sx < -80 || sx > W + 80 || sy < -80 || sy > H + 80) return;
  const pts = rockPoints(rock);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(rock.angle);
  ctx.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
  ctx.closePath();
  ctx.fillStyle = rock.amount > 0 ? '#8a7a68' : '#5a5148';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (rock.amount > 0) {
    ctx.fillStyle = RESOURCE_COLORS[rock.resource] || '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  if (rock.amount > 0 && rock.radius > 20) {
    text(ctx, RESOURCE_NAMES[rock.resource] || rock.resource, sx, sy + rock.radius + 14, 10, '#9fb2c8', 'center');
  }
}

function drawRaider(ctx, cam, raider, time) {
  const sx = raider.x - cam.x;
  const sy = raider.y - cam.y;
  if (sx < -60 || sx > W + 60 || sy < -60 || sy > H + 60) return;
  ctx.save();
  ctx.translate(sx, sy);
  ctx.rotate(raider.angle);
  // A hot exhaust glow so a hostile reads at a glance, even in a flare wash.
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
  glow.addColorStop(0, 'rgba(255, 90, 74, 0.35)');
  glow.addColorStop(1, 'rgba(255, 90, 74, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c23b2e';
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(-15, -13);
  ctx.lineTo(-8, 0);
  ctx.lineTo(-15, 13);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#ff9a8a';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
  const w = 40;
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(sx - w / 2, sy - 30, w, 5);
  ctx.fillStyle = '#ff5a4a';
  ctx.fillRect(sx - w / 2, sy - 30, (w * Math.max(0, raider.hull)) / raider.maxHull, 5);
}

function drawShip(ctx, cam, state, time) {
  const ship = state.ship;
  const sx = ship.x - cam.x;
  const sy = ship.y - cam.y;
  ctx.save();
  ctx.translate(sx, sy);
  if (ship.invuln > 0 && Math.floor(time * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.rotate(ship.angle);
  // Engine flame: a flickering triangle behind the hull while thrusting.
  if (state.thrusting && ship.fuel > 0) {
    const fl = 16 + Math.sin(time * 42) * 6 + Math.random() * 5;
    ctx.fillStyle = '#ff9a3c';
    ctx.beginPath();
    ctx.moveTo(-12, -6);
    ctx.lineTo(-12 - fl, 0);
    ctx.lineTo(-12, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = '#e8f1ff';
  ctx.beginPath();
  ctx.moveTo(20, 0);
  ctx.lineTo(-13, -11);
  ctx.lineTo(-7, 0);
  ctx.lineTo(-13, 11);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#7fb2ff';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#2e86c1';
  ctx.beginPath();
  ctx.arc(4, 0, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Ablative Shielding shows as a faint ring around the hull.
  if (ship.upgrades.includes('shield')) {
    ctx.strokeStyle = 'rgba(140, 200, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, ship.radius + 10 + Math.sin(time * 2) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Mining beam: a live tether from the nose to the rock being worked.
  if (state.mineBeam) {
    const bx = state.mineBeam.x - cam.x;
    const by = state.mineBeam.y - cam.y;
    const col = RESOURCE_COLORS[state.mineBeam.resource] || '#ffd76a';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.lineDashOffset = -time * 60;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Scan tether: a green line from the ship to the site being scanned.
  if (state.scanTarget) {
    const px = state.scanTarget.x - cam.x;
    const py = state.scanTarget.y - cam.y;
    ctx.strokeStyle = 'rgba(125, 255, 154, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 6]);
    ctx.lineDashOffset = -time * 40;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(px, py);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawBulletsAndParticles(ctx, cam, state) {
  for (const b of state.bullets) {
    const sx = b.x - cam.x;
    const sy = b.y - cam.y;
    ctx.strokeStyle = b.friendly ? '#8fe8ff' : '#ff7a6a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx - b.vx * 0.02, sy - b.vy * 0.02);
    ctx.stroke();
  }
  for (const p of state.particles) {
    const sx = p.x - cam.x;
    const sy = p.y - cam.y;
    const a = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(sx, sy, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- HUD

function drawHud(ctx, state) {
  const ship = state.ship;
  const system = currentSystem(state);
  const time = state.time;

  // Top-left: the ship's vitals.
  ctx.fillStyle = 'rgba(3, 6, 12, 0.62)';
  ctx.fillRect(12, 12, 268, 108);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.strokeRect(12.5, 12.5, 268, 108);
  text(ctx, 'SS WAYFARER', 22, 32, 13, '#eaf2ff', 'left', 'bold');
  text(ctx, 'FUEL', 22, 54, 11, '#9fb2c8');
  bar(ctx, 74, 43, 150, 12, ship.fuel / ship.maxFuel, ship.fuel < ship.maxFuel * 0.25 ? '#ff5a4a' : '#ffb347');
  text(ctx, `${Math.floor(ship.fuel)} / ${Math.floor(ship.maxFuel)}`, 230, 54, 11, '#eaf2ff');
  text(ctx, 'HULL', 22, 76, 11, '#9fb2c8');
  bar(ctx, 74, 65, 150, 12, ship.hull / ship.maxHull, ship.hull < ship.maxHull * 0.3 ? '#ff5a4a' : '#7ddc8a');
  text(ctx, `${Math.ceil(ship.hull)} / ${Math.floor(ship.maxHull)}`, 230, 76, 11, '#eaf2ff');
  text(ctx, `CREDITS ${Math.floor(state.credits)}`, 22, 98, 12, '#ffd76a', 'left', 'bold');
  const cargoText = `CARGO ${cargoUsed(state)} / ${ship.maxCargo}`;
  text(ctx, cargoText, 22, 112, 11, '#9fb2c8');
  const parts = Object.keys(state.cargo).filter((k) => state.cargo[k] > 0);
  if (parts.length > 0) {
    text(ctx, parts.map((k) => `${RESOURCE_NAMES[k]} ${state.cargo[k]}`).join(' · '), 160, 112, 11, '#c9d6e8');
  }

  // Grand Survey objectives, under the vitals.
  const oy = 132;
  ctx.fillStyle = 'rgba(3, 6, 12, 0.62)';
  ctx.fillRect(12, oy, 268, 116);
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.strokeRect(12.5, oy + 0.5, 268, 116);
  text(ctx, 'GRAND SURVEY', 22, oy + 20, 12, '#eaf2ff', 'left', 'bold');
  const sitesDone = state.discoveries >= TOTAL_SITES;
  const relicsDone = state.fragments >= 3;
  const homeDone = sitesDone && relicsDone && state.systemIndex === 0;
  text(ctx, `${sitesDone ? '✓' : '·'} Chart sites  ${state.discoveries} / ${TOTAL_SITES}`, 22, oy + 42, 12, sitesDone ? '#7ddc8a' : '#c9d6e8');
  text(ctx, `${relicsDone ? '✓' : '·'} Relic fragments  ${state.fragments} / 3`, 22, oy + 62, 12, relicsDone ? '#7ddc8a' : '#c9d6e8');
  text(ctx, `${homeDone ? '✓' : '·'} Return to Solace`, 22, oy + 82, 12, homeDone ? '#7ddc8a' : '#c9d6e8');
  text(ctx, `SCORE ${score(state)}`, 22, oy + 104, 12, '#ffd76a', 'left', 'bold');

  // Top-center: where the ship is.
  text(ctx, system.name.toUpperCase(), W / 2, 34, 16, '#eaf2ff', 'center', 'bold');
  text(ctx, system.description, W / 2, 54, 12, '#9fb2c8', 'center');

  // Warnings, centre screen, hard to miss.
  if (ship.fuel < ship.maxFuel * 0.2 && Math.floor(time * 2) % 2 === 0) {
    text(ctx, 'LOW FUEL — panels recharging, or scoop at Amber', W / 2, 84, 13, '#ff9a3c', 'center', 'bold');
  }
  if (state.flarePhase === 'warn') {
    text(ctx, '⚠ SOLAR FLARE INCOMING — CLEAR THE INNER LANES', W / 2, 108, 14, '#ff5a4a', 'center', 'bold');
  } else if (state.flarePhase === 'active') {
    text(ctx, '☀ SOLAR FLARE ACTIVE', W / 2, 108, 14, '#ff5a4a', 'center', 'bold');
  }
  if (state.scooping) {
    text(ctx, 'Scooping hydrogen…', W / 2, H - 130, 12, '#7dff9a', 'center');
  }

  // Scan progress, centre-bottom.
  if (state.scanTarget) {
    const label = `Scanning ${state.scanTarget.site} — ${Math.floor(state.scanProgress * 100)}%`;
    text(ctx, label, W / 2, H - 108, 13, '#7dff9a', 'center', 'bold');
    bar(ctx, W / 2 - 130, H - 98, 260, 8, state.scanProgress, '#7dff9a');
  }

  drawMinimap(ctx, state);
  // The shop draws the log itself, below its panel; the HUD skips it then
  // so the two never stack on the same lines.
  if (!(state.docked && state.shopOpen)) drawLog(ctx, state, H - 14);
}

function drawMinimap(ctx, state) {
  const size = 190;
  const mx = W - size - 14;
  const my = 14;
  const k = size / WORLD_SIZE;
  ctx.fillStyle = 'rgba(3, 6, 12, 0.72)';
  ctx.fillRect(mx, my, size, size);
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.strokeRect(mx + 0.5, my + 0.5, size, size);
  text(ctx, 'CHART', mx + 8, my + 16, 10, '#9fb2c8');

  const system = currentSystem(state);
  ctx.fillStyle = system.starColor;
  ctx.beginPath();
  ctx.arc(mx + CENTER * k, my + CENTER * k, 5, 0, Math.PI * 2);
  ctx.fill();
  for (const p of system.planets) {
    ctx.fillStyle = p.charted ? '#7ddc8a' : '#ffb347';
    ctx.beginPath();
    ctx.arc(mx + p.x * k, my + p.y * k, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  if (system.station) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mx + system.station.x * k - 3, my + system.station.y * k - 3, 6, 6);
  }
  if (system.gasGiant) {
    ctx.fillStyle = '#d99a4e';
    ctx.beginPath();
    ctx.arc(mx + system.gasGiant.x * k, my + system.gasGiant.y * k, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  for (const g of system.gates) {
    ctx.strokeStyle = '#78dcff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(mx + g.x * k, my + g.y * k, 4, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (const r of state.raiders) {
    ctx.fillStyle = '#ff5a4a';
    ctx.beginPath();
    ctx.arc(mx + r.x * k, my + r.y * k, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }
  const ship = state.ship;
  const sx = mx + ship.x * k;
  const sy = my + ship.y * k;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.strokeRect(mx + (ship.x - W / 2) * k, my + (ship.y - H / 2) * k, W * k, H * k);
}

// The ship's log: the last five discoveries, bottom-left. When the shop is
// open the panel owns the middle of the screen, so the log stays pinned to
// the bottom edge and never slides under the shop's footer.
function drawLog(ctx, state, bottomY) {
  const entries = state.log.slice(-5);
  ctx.textAlign = 'left';
  ctx.font = '12px "Courier New", ui-monospace, monospace';
  entries.forEach((entry, i) => {
    const y = bottomY - (entries.length - 1 - i) * 18;
    ctx.fillStyle = 'rgba(3, 6, 12, 0.55)';
    const w = ctx.measureText(entry.text).width + 12;
    ctx.fillRect(12, y - 13, w, 17);
    ctx.fillStyle = i === entries.length - 1 ? '#eaf2ff' : '#9fb2c8';
    ctx.fillText(entry.text, 18, y);
  });
}

// ---------------------------------------------------------------- shop

function drawShop(ctx, state) {
  const ship = state.ship;
  ctx.fillStyle = 'rgba(2, 4, 10, 0.78)';
  ctx.fillRect(0, 0, W, H);

  // The panel owns the middle of the screen and ends well above the log:
  // its footer sits at y 640, the log's top line at y 690.
  const px = 290;
  const py = 80;
  const pw = 700;
  const ph = 560;
  ctx.fillStyle = '#0a1220';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#3a5a80';
  ctx.lineWidth = 2;
  ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

  text(ctx, 'HAVEN RING — TRADE & OUTFIT', px + 30, py + 40, 18, '#eaf2ff', 'left', 'bold');
  text(ctx, `Credits: ${Math.floor(state.credits)}`, px + 30, py + 66, 14, '#ffd76a', 'left', 'bold');
  text(ctx, `Fuel ${Math.floor(ship.fuel)} / ${Math.floor(ship.maxFuel)}   Hull ${Math.ceil(ship.hull)} / ${Math.floor(ship.maxHull)}`, px + 30, py + 88, 13, '#c9d6e8');
  text(ctx, 'Cargo sold on docking. Upgrades install at once and stay fitted.', px + 30, py + 110, 12, '#7d93ad');

  let y = py + 138;
  UPGRADES.forEach((up, i) => {
    const owned = ship.upgrades.includes(up.id);
    const afford = state.credits >= up.price;
    ctx.fillStyle = owned ? 'rgba(125, 220, 138, 0.10)' : 'rgba(255,255,255,0.04)';
    ctx.fillRect(px + 24, y, pw - 48, 52);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(px + 24.5, y + 0.5, pw - 48, 52);
    text(ctx, `${i + 1}`, px + 40, y + 33, 16, '#78dcff', 'left', 'bold');
    text(ctx, up.name, px + 66, y + 24, 14, owned ? '#7ddc8a' : '#eaf2ff', 'left', 'bold');
    text(ctx, up.desc, px + 66, y + 43, 12, '#9fb2c8');
    text(ctx, owned ? 'INSTALLED' : `${up.price} cr`, px + pw - 40, y + 33, 13, owned ? '#7ddc8a' : afford ? '#ffd76a' : '#ff5a4a', 'right', 'bold');
    y += 60;
  });

  // Footer, inside the panel, above the log.
  const fy = py + ph - 34;
  text(ctx, 'F refuel (0.4 cr/u)    R repair (0.6 cr/u)    D undock', px + 30, fy, 13, '#eaf2ff', 'left', 'bold');
  if (state.shopNote) text(ctx, state.shopNote, px + 30, fy - 22, 12, '#ffd76a');

  drawLog(ctx, state, H - 14);
}

// ---------------------------------------------------------------- screens

function drawTitle(ctx, state) {
  ctx.fillStyle = 'rgba(3, 5, 10, 0.82)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'STARWARD', W / 2, 190, 72, '#eaf2ff', 'center', 'bold');
  text(ctx, '— VOYAGE OF THE WAYFARER —', W / 2, 232, 20, '#78dcff', 'center');
  text(ctx, 'Captain of the survey ship SS Wayfarer, you are to chart the', W / 2, 300, 15, '#c9d6e8', 'center');
  text(ctx, 'eleven sites of the Quiet Expanse, recover the three Star Chart', W / 2, 324, 15, '#c9d6e8', 'center');
  text(ctx, 'fragments, and bring the ship home to Solace.', W / 2, 348, 15, '#c9d6e8', 'center');
  text(ctx, 'WASD / arrows — thrust      Mouse — aim, click — fire', W / 2, 410, 14, '#9fb2c8', 'center');
  text(ctx, 'E — scan a site      Space (hold) — mine asteroids', W / 2, 436, 14, '#9fb2c8', 'center');
  text(ctx, 'J — jump gate      D — dock at Haven Ring', W / 2, 462, 14, '#9fb2c8', 'center');
  text(ctx, '1–6 — buy upgrades      F — refuel      R — repair / restart', W / 2, 488, 14, '#9fb2c8', 'center');
  text(ctx, 'P — pause      M — mute', W / 2, 514, 14, '#9fb2c8', 'center');
  const blink = Math.floor(Date.now() / 500) % 2 === 0;
  if (blink) text(ctx, 'PRESS ENTER OR CLICK TO LAUNCH', W / 2, 590, 18, '#ffd76a', 'center', 'bold');
  text(ctx, 'A 2D space exploration game. No network, no downloads — just the Expanse.', W / 2, 660, 12, '#7d93ad', 'center');
}

function drawPause(ctx) {
  ctx.fillStyle = 'rgba(2, 4, 10, 0.66)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'PAUSED', W / 2, H / 2 - 10, 44, '#eaf2ff', 'center', 'bold');
  text(ctx, 'Press P to resume', W / 2, H / 2 + 34, 16, '#9fb2c8', 'center');
}

function drawWin(ctx, state) {
  // Fully opaque: the HUD must not bleed through the victory screen.
  ctx.fillStyle = '#04120a';
  ctx.fillRect(0, 0, W, H);
  drawBackground(ctx, { x: 0, y: 0 }, currentSystem(state), state.time);
  ctx.fillStyle = 'rgba(4, 18, 10, 0.88)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'GRAND SURVEY COMPLETE', W / 2, 220, 48, '#7ddc8a', 'center', 'bold');
  text(ctx, 'The Wayfarer is home. Every site charted, every fragment recovered.', W / 2, 272, 16, '#c9d6e8', 'center');
  text(ctx, `Survey sites   ${state.discoveries} / ${TOTAL_SITES}`, W / 2, 350, 16, '#eaf2ff', 'center');
  text(ctx, `Relic fragments   ${state.fragments} / 3`, W / 2, 380, 16, '#eaf2ff', 'center');
  text(ctx, `Credits earned   ${Math.floor(state.credits)}`, W / 2, 410, 16, '#eaf2ff', 'center');
  text(ctx, `Raiders destroyed   ${state.stats.raidersDestroyed}`, W / 2, 440, 16, '#eaf2ff', 'center');
  text(ctx, `FINAL SCORE   ${score(state)}`, W / 2, 500, 22, '#ffd76a', 'center', 'bold');
  text(ctx, 'Press R to fly again', W / 2, 570, 15, '#9fb2c8', 'center');
}

function drawOver(ctx, state) {
  // Fully opaque, like the win screen: nothing of the HUD shows through.
  ctx.fillStyle = '#120404';
  ctx.fillRect(0, 0, W, H);
  drawBackground(ctx, { x: 0, y: 0 }, currentSystem(state), state.time);
  ctx.fillStyle = 'rgba(18, 4, 4, 0.88)';
  ctx.fillRect(0, 0, W, H);
  text(ctx, 'THE WAYFARER IS LOST', W / 2, 240, 44, '#ff5a4a', 'center', 'bold');
  text(ctx, 'The survey ends here — but the Expanse is still out there.', W / 2, 292, 16, '#c9d6e8', 'center');
  text(ctx, `Survey sites   ${state.discoveries} / ${TOTAL_SITES}`, W / 2, 370, 16, '#eaf2ff', 'center');
  text(ctx, `Relic fragments   ${state.fragments} / 3`, W / 2, 400, 16, '#eaf2ff', 'center');
  text(ctx, `Score   ${score(state)}`, W / 2, 440, 16, '#eaf2ff', 'center');
  text(ctx, 'Press R to try again', W / 2, 510, 15, '#9fb2c8', 'center');
}

// ---------------------------------------------------------------- entry

export function render(state, canvas) {
  const ctx = canvas.getContext('2d');
  const cam = cameraFor(state);
  const system = currentSystem(state);
  const time = state.time;

  drawBackground(ctx, cam, system, time);
  drawStar(ctx, cam, system, time, state.flarePhase);
  if (system.gasGiant) drawGasGiant(ctx, cam, system.gasGiant, time);
  for (const gate of system.gates) drawGate(ctx, cam, gate, time);
  for (const planet of system.planets) {
    drawPlanet(ctx, cam, planet, time, state.scanTarget === planet ? state.scanProgress : 0);
  }
  if (system.station) drawStation(ctx, cam, system.station, time);
  for (const rock of system.asteroids) drawAsteroid(ctx, cam, rock, time);
  for (const raider of state.raiders) drawRaider(ctx, cam, raider, time);
  drawBulletsAndParticles(ctx, cam, state);
  if (state.screen !== 'title') drawShip(ctx, cam, state, time);

  // Flare wash over the whole frame while a flare warns or burns.
  if (system.flare && state.flarePhase !== 'calm') {
    const pulse = state.flarePhase === 'warn' ? 0.10 + 0.05 * Math.sin(time * 6) : 0.16;
    const g = ctx.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, 700);
    g.addColorStop(0, 'rgba(255, 122, 60, 0)');
    g.addColorStop(1, `rgba(255, 122, 60, ${pulse})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  if (state.screen === 'title') {
    drawTitle(ctx, state);
    return;
  }
  drawHud(ctx, state);
  if (state.paused) drawPause(ctx);
  if (state.docked && state.shopOpen) drawShop(ctx, state);
  if (state.won) drawWin(ctx, state);
  else if (state.over) drawOver(ctx, state);
}
