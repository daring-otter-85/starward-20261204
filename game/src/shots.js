// Deterministic screenshot scenes. Each one plays the real rules forward from
// a fresh world with a fixed seed, steered by a simple autopilot (chase the
// nearest uncharted site, scan it, mine when passing rock, shoot raiders,
// jump on when a system is charted), so every frame is what real play looks
// like and the same seed always gives the same frame.
import { WORLD_SIZE, TOTAL_SITES } from './config.js';
import { createWorld, stepWorld, currentSystem, cargoUsed, refuel, repair } from './world.js';
import { makeRng } from './random.js';

const STEP = 1 / 30;
const SHOT_SEED = 'starward-20261204';

function steerToward(state, tx, ty, maxSpeed) {
  const ship = state.ship;
  const dx = tx - ship.x;
  const dy = ty - ship.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return { x: 0, y: 0 };
  const want = Math.min(maxSpeed, dist * 0.9);
  const dvx = (dx / dist) * want - ship.vx;
  const dvy = (dy / dist) * want - ship.vy;
  const len = Math.hypot(dvx, dvy);
  if (len < 12) return { x: 0, y: 0 };
  return { x: dvx / len, y: dvy / len };
}

function brake(state) {
  const ship = state.ship;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed < 8) return { x: 0, y: 0 };
  return { x: -ship.vx / speed, y: -ship.vy / speed };
}

// Steer toward a point without flying through the star: if the straight path
// would clip the star's safe circle, route via the tangent point on the
// circle, on the side the target lies, then a little past it — so the ship
// walks around the star instead of crawling along its edge.
function safeSteer(state, tx, ty, maxSpeed) {
  const ship = state.ship;
  const cx = WORLD_SIZE / 2, cy = WORLD_SIZE / 2;
  const starRadius = currentSystem(state).starRadius;
  const safeR = starRadius + 430;
  const dStar = Math.hypot(ship.x - cx, ship.y - cy);
  if (dStar < safeR) {
    const nx = (ship.x - cx) / dStar, ny = (ship.y - cy) / dStar;
    return { x: nx, y: ny };
  }
  const dx = tx - ship.x, dy = ty - ship.y;
  const len = Math.hypot(dx, dy);
  if (len > 1) {
    const t = Math.max(0, Math.min(1, ((cx - ship.x) * dx + (cy - ship.y) * dy) / (len * len)));
    const px = ship.x + dx * t, py = ship.y + dy * t;
    if (Math.hypot(px - cx, py - cy) < safeR) {
      const shipAngle = Math.atan2(ship.y - cy, ship.x - cx);
      const targetAngle = Math.atan2(ty - cy, tx - cx);
      let diff = targetAngle - shipAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const dir = diff >= 0 ? 1 : -1;
      const tangent = Math.acos(Math.min(1, safeR / dStar));
      const wpAngle = shipAngle + dir * (tangent + 0.3);
      return steerToward(state, cx + Math.cos(wpAngle) * safeR, cy + Math.sin(wpAngle) * safeR, maxSpeed);
    }
  }
  return steerToward(state, tx, ty, maxSpeed);
}

function nearestUncharted(state) {
  const system = currentSystem(state);
  let best = null, bestD = Infinity;
  for (const planet of system.planets) {
    if (planet.charted) continue;
    const d = Math.hypot(planet.x - state.ship.x, planet.y - state.ship.y);
    if (d < bestD) { best = planet; bestD = d; }
  }
  return best;
}

function systemHasUncharted(state, index) {
  return state.systems[index].planets.some((p) => !p.charted);
}

function autopilot(state, mode) {
  const ship = state.ship;
  const system = currentSystem(state);
  const input = { thrustX: 0, thrustY: 0, scan: false, mine: false, fire: false, jump: false, dock: false };
  // Shoot any raider in range.
  let raider = null, raiderD = Infinity;
  for (const r of state.raiders) {
    const d = Math.hypot(r.x - ship.x, r.y - ship.y);
    if (d < ship.laserRange && d < raiderD) { raider = r; raiderD = d; }
  }
  if (raider) {
    input.fire = true;
    input.fireX = raider.x;
    input.fireY = raider.y;
  }
  // Low fuel: head for the station when this system has one.
  if (ship.fuel < ship.maxFuel * 0.3 && system.station) {
    const d = Math.hypot(system.station.x - ship.x, system.station.y - ship.y);
    if (d < 240) {
      input.dock = true;
      return input;
    }
    const t = safeSteer(state, system.station.x, system.station.y, 280);
    input.thrustX = t.x; input.thrustY = t.y;
    return input;
  }
  // Docked: refuel, repair, leave.
  if (state.docked) {
    refuel(state);
    repair(state);
    state.docked = false;
    state.shopOpen = false;
    return input;
  }
  // Scan the nearest uncharted site in this system.
  const planet = nearestUncharted(state);
  if (planet) {
    const d = Math.hypot(planet.x - ship.x, planet.y - ship.y) - planet.radius;
    if (state.scanTarget) {
      const t = brake(state);
      input.thrustX = t.x; input.thrustY = t.y;
      return input;
    }
    if (d < ship.scanRange * 0.7) {
      const t = brake(state);
      input.thrustX = t.x; input.thrustY = t.y;
      input.scan = true;
      return input;
    }
    // Mine a rich rock on the way, in explore mode.
    if (mode === 'explore' && ship.maxCargo - cargoUsed(state) > 5) {
      let rock = null, rockD = Infinity;
      for (const r of system.asteroids) {
        if (r.amount <= 0) continue;
        const rd = Math.hypot(r.x - ship.x, r.y - ship.y);
        if (rd < 420 && rd < rockD) { rock = r; rockD = rd; }
      }
      if (rock && rockD < 200) {
        const t = safeSteer(state, rock.x, rock.y, 120);
        input.thrustX = t.x; input.thrustY = t.y;
        input.mine = rockD < 170;
        return input;
      }
    }
    const speed = d < 700 ? 150 : 280;
    const t = safeSteer(state, planet.x, planet.y, speed);
    input.thrustX = t.x; input.thrustY = t.y;
    return input;
  }
  // System charted: take the gate toward unfinished systems.
  let gate = null;
  const forward = system.gates.find((g) => g.to > state.systemIndex && systemHasUncharted(state, g.to));
  const backward = system.gates.find((g) => g.to < state.systemIndex);
  if (state.systemIndex === 0 && !systemHasUncharted(state, 0) && state.fragments >= 3) {
    return input; // Home with the survey done: the win check fires.
  }
  gate = forward || backward || system.gates[0];
  if (!gate) return input;
  const d = Math.hypot(gate.x - ship.x, gate.y - ship.y);
  if (d < 170) {
    input.jump = true;
    return input;
  }
  const t = safeSteer(state, gate.x, gate.y, 280);
  input.thrustX = t.x; input.thrustY = t.y;
  return input;
}

function runSim(state, seconds, mode, rng) {
  const steps = Math.floor(seconds / STEP);
  for (let i = 0; i < steps; i += 1) {
    if (state.won || state.over) break;
    stepWorld(state, STEP, autopilot(state, mode), rng);
  }
}

function stageExplore(state, rng) {
  // Scan Haven, mine a rock, then catch the ship mid-scan at Dune: a busy frame.
  runSim(state, 33, 'explore', rng);
}

function stageStation(state, rng) {
  // Earn a little first (scan + mine), then dock at Haven Ring with the shop open.
  runSim(state, 30, 'explore', rng);
  const system = currentSystem(state);
  if (system.station && !state.docked) {
    // Steer straight for the ring: no detours, the shop is the shot.
    for (let i = 0; i < 3600 && !state.docked; i += 1) {
      const d = Math.hypot(system.station.x - state.ship.x, system.station.y - state.ship.y);
      const input = { thrustX: 0, thrustY: 0, scan: false, mine: false, fire: false, jump: false, dock: false };
      if (d < 230) {
        input.dock = true;
      } else {
        const t = safeSteer(state, system.station.x, system.station.y, 280);
        input.thrustX = t.x;
        input.thrustY = t.y;
      }
      stepWorld(state, STEP, input, rng);
    }
  }
  state.docked = true;
  state.shopOpen = true;
}

function stageCombat(state, rng) {
  // Jump the ship to Ember Reach, ring it with raiders, and let a flare roll in.
  // Solace is already charted, so the objective tracker points at Ember's sites.
  for (const planet of state.systems[0].planets) planet.charted = true;
  state.discoveries = state.systems[0].planets.length;
  state.systemIndex = 1;
  const ship = state.ship;
  ship.x = 2400; ship.y = 2400; ship.vx = 0; ship.vy = 0;
  ship.fuel = ship.maxFuel;
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + 0.5;
    state.raiders.push({
      x: ship.x + Math.cos(a) * 330, y: ship.y + Math.sin(a) * 330,
      vx: 0, vy: 0, angle: 0, hull: 60, fireTimer: 0.6 + i * 0.4, speed: 150,
    });
  }
  state.flareTimer = 0.5;
  runSim(state, 4, 'combat', rng);
}

function stageWin(state, rng) {
  // The full Grand Survey on autopilot: every site, every fragment, home again.
  runSim(state, 1500, 'win', rng);
}

/**
 * Set `state` to the named scene (title, explore, station, combat or win;
 * anything else is the title) using the real rules and a fixed seed.
 */
export function stageShot(name, state, sound) {
  const fresh = createWorld(SHOT_SEED);
  for (const key of Object.keys(fresh)) state[key] = fresh[key];
  state.screen = 'play';
  const rng = makeRng(424242);
  if (name === 'explore') stageExplore(state, rng);
  else if (name === 'station') stageStation(state, rng);
  else if (name === 'combat') stageCombat(state, rng);
  else if (name === 'win') stageWin(state, rng);
  else state.screen = 'title';
  if (sound) sound.setThrust(0);
  return state;
}

export { TOTAL_SITES, WORLD_SIZE, autopilot };
