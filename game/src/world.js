// STARWARD — the simulation: flight, mining, scanning, combat, trade.
//
// One step of the world is pure arithmetic on `state`: the renderer only
// reads it, the autopilot only steers it, and the same step runs in the
// browser and in the Node playtest harness. Nothing here touches the DOM,
// the canvas, or the clock — determinism comes from the seeded rng the
// caller passes in.
//
// The rules, in one place:
//  * Win: all 11 survey sites charted, all 3 relic fragments recovered,
//    and the ship back in Solace. Lose: hull reaches 0.
//  * Fuel burns on thrust, trickles back from the solar panels, and can be
//    scooped at the gas giant Amber or bought at Haven Ring.
//  * Cargo auto-sells when the ship docks. Credits and log amounts are
//    always whole numbers: mining banks whole units, sales round to whole
//    credits, and refuel/repair charge whole credits per whole unit.
import {
  WORLD_SIZE,
  TOTAL_SITES,
  SHIP,
  ECONOMY,
  UPGRADES,
  SYSTEMS,
  RESOURCE_NAMES,
} from './config.js';
import { hashSeed, makeRng, range, pick } from './random.js';

const CENTER = WORLD_SIZE / 2;
const GATE_NEAR = 170;
const DOCK_NEAR = 240;
const FLARE_WARN_SECONDS = 3;
const FLARE_ACTIVE_SECONDS = 10;
const FLARE_DAMAGE_RADIUS = 300;
const STAR_BURN_MARGIN = 70;

// Resources an asteroid belt can hold, per system. Relic fragments never
// come from rock: only the three anomaly worlds of the Quiet Expanse hold
// them, and only a completed scan recovers one.
const BELT_RESOURCES = {
  solace: ['ferrum', 'ice'],
  ember: ['ferrum'],
  verdant: ['bio', 'ice'],
  frost: ['xenocrystal', 'ice'],
  expanse: ['xenocrystal', 'ferrum'],
};

// Bounty and salvage for a destroyed raider, both whole numbers.
const RAIDER_BOUNTY = 45;
const RAIDER_SALVAGE = 3;

export function currentSystem(state) {
  return state.systems[state.systemIndex];
}

export function cargoUsed(state) {
  let used = 0;
  for (const key of Object.keys(state.cargo)) used += state.cargo[key];
  return used;
}

// Score is the competition's formula: credits earned, plus 100 per survey
// site charted, plus 250 per relic fragment recovered.
export function score(state) {
  return Math.round(state.credits) + 100 * state.discoveries + 250 * state.fragments;
}

function log(state, text) {
  state.log.push({ text, t: state.time });
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

function sfx(state, name) {
  state.sfx.push(name);
}

function addParticle(state, x, y, vx, vy, life, color, size) {
  if (state.particles.length > 420) return;
  state.particles.push({ x, y, vx, vy, life, maxLife: life, color, size });
}

function burst(state, x, y, color, count, speed) {
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const v = speed * (0.3 + Math.random() * 0.7);
    addParticle(state, x, y, Math.cos(a) * v, Math.sin(a) * v, 0.5 + Math.random() * 0.7, color, 2 + Math.random() * 3);
  }
}

// A fresh world from one seed string: the same seed always charts the same
// belts, the same raider waves, the same flare schedule.
export function createWorld(seed) {
  const rng = makeRng(hashSeed(seed || 'starward-20261204'));
  const systems = SYSTEMS.map((def, index) => {
    const planets = def.planets.map((p) => ({
      ...p,
      charted: false,
    }));
    const asteroids = [];
    const pool = BELT_RESOURCES[def.id] || ['ferrum'];
    for (let i = 0; i < def.asteroids; i += 1) {
      let x = 0;
      let y = 0;
      for (let tries = 0; tries < 24; tries += 1) {
        x = range(rng, 320, WORLD_SIZE - 320);
        y = range(rng, 320, WORLD_SIZE - 320);
        const dStar = Math.hypot(x - CENTER, y - CENTER);
        if (dStar < def.starRadius + 320) continue;
        let clear = true;
        for (const p of planets) {
          if (Math.hypot(x - p.x, y - p.y) < p.radius + 170) { clear = false; break; }
        }
        if (def.station && Math.hypot(x - def.station.x, y - def.station.y) < 320) clear = false;
        if (def.gasGiant && Math.hypot(x - def.gasGiant.x, y - def.gasGiant.y) < def.gasGiant.radius + 170) clear = false;
        if (clear) break;
      }
      asteroids.push({
        x,
        y,
        radius: 13 + rng() * 17,
        amount: 6 + Math.floor(rng() * 14),
        resource: pick(rng, pool),
        angle: rng() * Math.PI * 2,
        spin: (rng() - 0.5) * 0.3,
        seed: Math.floor(rng() * 1e9),
      });
    }
    const gates = [];
    if (index > 0) gates.push({ x: 300, y: CENTER, to: index - 1, name: SYSTEMS[index - 1].name });
    if (index < SYSTEMS.length - 1) gates.push({ x: WORLD_SIZE - 300, y: CENTER, to: index + 1, name: SYSTEMS[index + 1].name });
    return {
      ...def,
      planets,
      asteroids,
      gates,
      station: def.station ? { ...def.station } : null,
      gasGiant: def.gasGiant ? { ...def.gasGiant } : null,
    };
  });

  return {
    seed: seed || 'starward-20261204',
    time: 0,
    screen: 'title',
    paused: false,
    systemIndex: 0,
    systems,
    ship: {
      x: 1200,
      y: 1200,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 4,
      radius: SHIP.radius,
      thrust: SHIP.thrust,
      maxSpeed: SHIP.maxSpeed,
      drag: SHIP.drag,
      hull: SHIP.hull,
      maxHull: SHIP.hull,
      hullRegen: 0,
      fuel: SHIP.fuel,
      maxFuel: SHIP.fuel,
      maxCargo: SHIP.cargo,
      scanRange: SHIP.scanRange,
      scanTime: SHIP.scanTime,
      mineRange: SHIP.mineRange,
      mineRate: SHIP.mineRate,
      laserRange: SHIP.laserRange,
      laserDamage: SHIP.laserDamage,
      laserCooldown: SHIP.laserCooldown,
      laserTimer: 0,
      invuln: 0,
      upgrades: [],
    },
    credits: 40,
    cargo: { ferrum: 0, ice: 0, xenocrystal: 0, bio: 0, salvage: 0 },
    mineAcc: 0,
    mineBeam: null,
    discoveries: 0,
    fragments: 0,
    raiders: [],
    raidersSpawnedFor: -1,
    bullets: [],
    particles: [],
    log: [],
    sfx: [],
    docked: false,
    shopOpen: false,
    shopNote: '',
    scanTarget: null,
    scanProgress: 0,
    flareTimer: 26,
    flarePhase: 'calm',
    flareTime: 0,
    flareWarned: false,
    thrusting: false,
    scooping: false,
    burnWarned: false,
    won: false,
    over: false,
    stats: { shotsFired: 0, raidersDestroyed: 0, unitsMined: 0, jumps: 0 },
  };
}

// ---------------------------------------------------------------- trade

function sellCargo(state) {
  let total = 0;
  let units = 0;
  const prices = {
    ferrum: ECONOMY.ferrumPrice,
    ice: ECONOMY.icePrice,
    xenocrystal: ECONOMY.xenocrystalPrice,
    bio: ECONOMY.bioPrice,
    salvage: ECONOMY.salvagePrice,
  };
  for (const key of Object.keys(state.cargo)) {
    const amount = state.cargo[key];
    if (amount > 0) {
      total += amount * (prices[key] || 0);
      units += amount;
      state.cargo[key] = 0;
    }
  }
  total = Math.round(total);
  if (units > 0) {
    state.credits += total;
    log(state, `Sold ${units} units of cargo for ${total} credits.`);
    sfx(state, 'coin');
  }
  return total;
}

// Buy as much fuel as the tank needs and the purse allows, in whole units
// at a whole-credit price. Returns the units bought.
export function refuel(state) {
  const ship = state.ship;
  const need = Math.floor(ship.maxFuel - ship.fuel);
  if (need <= 0) return 0;
  let units = Math.min(need, Math.floor(state.credits / ECONOMY.refuelPricePerUnit));
  if (units <= 0) return 0;
  let cost = Math.round(units * ECONOMY.refuelPricePerUnit);
  while (cost > state.credits && units > 0) {
    units -= 1;
    cost = Math.round(units * ECONOMY.refuelPricePerUnit);
  }
  if (units <= 0) return 0;
  state.credits -= cost;
  ship.fuel = Math.min(ship.maxFuel, ship.fuel + units);
  log(state, `Refuelled ${units} units for ${cost} credits.`);
  return units;
}

// Buy as much hull repair as the ship needs and the purse allows, in whole
// units at a whole-credit price. Returns the units repaired.
export function repair(state) {
  const ship = state.ship;
  const need = Math.floor(ship.maxHull - ship.hull);
  if (need <= 0) return 0;
  let units = Math.min(need, Math.floor(state.credits / ECONOMY.repairPricePerUnit));
  if (units <= 0) return 0;
  let cost = Math.round(units * ECONOMY.repairPricePerUnit);
  while (cost > state.credits && units > 0) {
    units -= 1;
    cost = Math.round(units * ECONOMY.repairPricePerUnit);
  }
  if (units <= 0) return 0;
  state.credits -= cost;
  ship.hull = Math.min(ship.maxHull, ship.hull + units);
  log(state, `Repaired ${units} hull for ${cost} credits.`);
  return units;
}

// Buy one of the six station upgrades by list position (1-6). An upgrade
// can be bought once; its apply() mutates the ship in place.
export function buyUpgrade(state, index) {
  const ship = state.ship;
  const upgrade = UPGRADES[index];
  if (!upgrade) return false;
  if (ship.upgrades.includes(upgrade.id)) {
    state.shopNote = `${upgrade.name} is already installed.`;
    return false;
  }
  if (state.credits < upgrade.price) {
    state.shopNote = `Need ${upgrade.price} credits for ${upgrade.name}.`;
    return false;
  }
  state.credits -= upgrade.price;
  upgrade.apply(ship);
  ship.upgrades.push(upgrade.id);
  state.shopNote = `${upgrade.name} installed.`;
  log(state, `Installed ${upgrade.name} for ${upgrade.price} credits.`);
  sfx(state, 'coin');
  return true;
}

// ---------------------------------------------------------------- flight

function stepFlight(state, dt, input) {
  const ship = state.ship;
  const system = currentSystem(state);
  const cx = CENTER;
  const cy = CENTER;

  ship.laserTimer = Math.max(0, ship.laserTimer - dt);
  ship.invuln = Math.max(0, ship.invuln - dt);

  // Thrust: a direction and a burn. Out of fuel the ship only drifts until
  // the panels trickle enough back to burn again.
  const mag = Math.hypot(input.thrustX || 0, input.thrustY || 0);
  state.thrusting = false;
  if (mag > 0.01 && ship.fuel > 0) {
    const nx = (input.thrustX || 0) / mag;
    const ny = (input.thrustY || 0) / mag;
    ship.vx += nx * ship.thrust * dt;
    ship.vy += ny * ship.thrust * dt;
    ship.fuel = Math.max(0, ship.fuel - SHIP.fuelBurn * dt);
    ship.angle = Math.atan2(ny, nx);
    state.thrusting = true;
  }
  // Solar panels always trickle fuel back, even while drifting.
  ship.fuel = Math.min(ship.maxFuel, ship.fuel + SHIP.solarTrickle * dt);

  // Scoop hydrogen at the gas giant Amber: parking in its envelope refills
  // the tank far faster than the panels ever could.
  state.scooping = false;
  if (system.gasGiant) {
    const d = Math.hypot(ship.x - system.gasGiant.x, ship.y - system.gasGiant.y);
    if (d < system.gasGiant.radius + 220) {
      ship.fuel = Math.min(ship.maxFuel, ship.fuel + 14 * dt);
      state.scooping = true;
    }
  }

  // Star gravity: a gentle pull far out, a firm one close in. Flying too
  // close burns the hull; the burn is steady damage, not a scrape, so no
  // invulnerability window applies here.
  const dxStar = cx - ship.x;
  const dyStar = cy - ship.y;
  const dStar = Math.hypot(dxStar, dyStar) || 1;
  const pull = Math.min(150, 9000000 / (dStar * dStar));
  ship.vx += (dxStar / dStar) * pull * dt;
  ship.vy += (dyStar / dStar) * pull * dt;
  if (dStar < system.starRadius + STAR_BURN_MARGIN) {
    ship.hull -= 12 * dt;
    if (Math.random() < dt * 8) {
      addParticle(state, ship.x, ship.y, (Math.random() - 0.5) * 60, (Math.random() - 0.5) * 60, 0.4, '#ff9a3c', 3);
    }
    if (!state.burnWarned) {
      state.burnWarned = true;
      log(state, 'Warning: hull burning — too close to the star!');
      sfx(state, 'alarm');
    }
  } else if (dStar > system.starRadius + 420) {
    state.burnWarned = false;
  }

  // Drag and the speed cap keep the drift honest.
  const dragFactor = Math.max(0, 1 - ship.drag * dt);
  ship.vx *= dragFactor;
  ship.vy *= dragFactor;
  const speed = Math.hypot(ship.vx, ship.vy);
  if (speed > ship.maxSpeed) {
    ship.vx = (ship.vx / speed) * ship.maxSpeed;
    ship.vy = (ship.vy / speed) * ship.maxSpeed;
  }
  ship.x += ship.vx * dt;
  ship.y += ship.vy * dt;

  // World edge: a soft bounce, not a wall the ship can stick to.
  if (ship.x < 40) { ship.x = 40; ship.vx = Math.abs(ship.vx) * 0.5; }
  if (ship.x > WORLD_SIZE - 40) { ship.x = WORLD_SIZE - 40; ship.vx = -Math.abs(ship.vx) * 0.5; }
  if (ship.y < 40) { ship.y = 40; ship.vy = Math.abs(ship.vy) * 0.5; }
  if (ship.y > WORLD_SIZE - 40) { ship.y = WORLD_SIZE - 40; ship.vy = -Math.abs(ship.vy) * 0.5; }

  // Hull regen comes only from the Ablative Shielding upgrade.
  if (ship.hullRegen > 0) ship.hull = Math.min(ship.maxHull, ship.hull + ship.hullRegen * dt);

  // Planet scrape: hull damage, but only once per invulnerability window,
  // and the ship is pushed clear so it cannot grind along the surface.
  for (const planet of system.planets) {
    const dx = ship.x - planet.x;
    const dy = ship.y - planet.y;
    const d = Math.hypot(dx, dy);
    const minD = planet.radius + ship.radius;
    if (d < minD && d > 0.01) {
      const nx = dx / d;
      const ny = dy / d;
      ship.x = planet.x + nx * minD;
      ship.y = planet.y + ny * minD;
      const radial = ship.vx * nx + ship.vy * ny;
      if (radial < 0) {
        ship.vx -= radial * nx * 1.6;
        ship.vy -= radial * ny * 1.6;
      }
      if (ship.invuln <= 0) {
        ship.hull -= 6;
        ship.invuln = 1;
        log(state, `Hull scrape on ${planet.name} — 6 damage.`);
        sfx(state, 'hit');
        burst(state, ship.x, ship.y, '#ffb347', 8, 120);
      }
    }
  }

  // Asteroid impacts work the same way: one hit per window, then clear.
  for (const rock of system.asteroids) {
    const dx = ship.x - rock.x;
    const dy = ship.y - rock.y;
    const d = Math.hypot(dx, dy);
    const minD = rock.radius + ship.radius;
    if (d < minD && d > 0.01) {
      const nx = dx / d;
      const ny = dy / d;
      ship.x = rock.x + nx * minD;
      ship.y = rock.y + ny * minD;
      const radial = ship.vx * nx + ship.vy * ny;
      if (radial < 0) {
        ship.vx -= radial * nx * 1.6;
        ship.vy -= radial * ny * 1.6;
      }
      if (ship.invuln <= 0) {
        ship.hull -= 4;
        ship.invuln = 1;
        log(state, 'Asteroid impact — 4 damage.');
        sfx(state, 'hit');
        burst(state, ship.x, ship.y, '#c9a27a', 8, 120);
      }
    }
  }
}

// ---------------------------------------------------------------- survey

function stepSurvey(state, dt, input) {
  const ship = state.ship;
  const system = currentSystem(state);

  // E starts a scan on the nearest uncharted site in range. The scan keeps
  // running while the ship holds range; drifting out pauses it, it never
  // resets, so a slow approach still finishes the job.
  if (input.scan && !state.scanTarget) {
    let best = null;
    let bestD = Infinity;
    for (const planet of system.planets) {
      if (planet.charted) continue;
      const d = Math.hypot(planet.x - ship.x, planet.y - ship.y) - planet.radius;
      if (d <= ship.scanRange && d < bestD) { best = planet; bestD = d; }
    }
    if (best) {
      state.scanTarget = best;
      state.scanProgress = 0;
      log(state, `Scanning ${best.site}…`);
      sfx(state, 'scan');
    }
  }
  if (state.scanTarget) {
    const planet = state.scanTarget;
    const d = Math.hypot(planet.x - ship.x, planet.y - ship.y) - planet.radius;
    if (d <= ship.scanRange + 40) {
      state.scanProgress += dt / ship.scanTime;
      if (Math.random() < dt * 6) {
        addParticle(state, planet.x + (Math.random() - 0.5) * planet.radius, planet.y + (Math.random() - 0.5) * planet.radius, 0, 0, 0.5, '#7dff9a', 2);
      }
      if (state.scanProgress >= 1) {
        planet.charted = true;
        state.discoveries += 1;
        state.credits += ECONOMY.siteBonus;
        let text = `Charted ${planet.site} — survey bonus ${ECONOMY.siteBonus} credits.`;
        if (planet.resource === 'relic') {
          state.fragments += 1;
          state.credits += ECONOMY.relicBonus;
          text = `Recovered a Star Chart fragment at ${planet.site} — relic bonus ${ECONOMY.relicBonus} credits.`;
        }
        log(state, text);
        sfx(state, 'pickup');
        burst(state, planet.x, planet.y, '#7dff9a', 16, 160);
        state.scanTarget = null;
        state.scanProgress = 0;
      }
    }
  }

  // Hold Space to mine: the beam extracts whole units from the nearest
  // rock inside mine range, one unit at a time, until the hold is full or
  // the rock runs dry.
  state.mineBeam = null;
  if (input.mine) {
    let rock = null;
    let rockD = Infinity;
    for (const r of system.asteroids) {
      if (r.amount <= 0) continue;
      const d = Math.hypot(r.x - ship.x, r.y - ship.y);
      if (d < ship.mineRange && d < rockD) { rock = r; rockD = d; }
    }
    if (rock) {
      state.mineBeam = { x: rock.x, y: rock.y, resource: rock.resource };
      state.mineAcc += ship.mineRate * dt;
      while (state.mineAcc >= 1) {
        if (cargoUsed(state) >= ship.maxCargo) { state.mineAcc = 0; break; }
        if (rock.amount <= 0) { state.mineAcc = 0; break; }
        state.mineAcc -= 1;
        rock.amount -= 1;
        state.cargo[rock.resource] = (state.cargo[rock.resource] || 0) + 1;
        state.stats.unitsMined += 1;
      }
      if (Math.random() < dt * 10) {
        addParticle(state, rock.x, rock.y, (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 80, 0.4, '#ffd76a', 2);
        sfx(state, 'mine');
      }
    }
  } else {
    state.mineAcc = 0;
  }
}

// ---------------------------------------------------------------- combat

function spawnRaiders(state, rng) {
  const system = currentSystem(state);
  if (!system.raiders) return;
  const ship = state.ship;
  for (let i = 0; i < 3; i += 1) {
    const a = rng() * Math.PI * 2;
    const d = 700 + rng() * 300;
    state.raiders.push({
      x: Math.min(WORLD_SIZE - 60, Math.max(60, ship.x + Math.cos(a) * d)),
      y: Math.min(WORLD_SIZE - 60, Math.max(60, ship.y + Math.sin(a) * d)),
      vx: 0,
      vy: 0,
      angle: 0,
      hull: 60,
      maxHull: 60,
      fireTimer: 1 + rng() * 1.5,
      speed: 150,
    });
  }
  log(state, `Raiders on scope in ${system.name} — three hostiles.`);
  sfx(state, 'alarm');
}

function stepCombat(state, dt, input) {
  const ship = state.ship;

  // The laser fires at the mouse: one bolt per cooldown, straight at the
  // aim point, with the ship's damage and range.
  if (input.fire && ship.laserTimer <= 0 && input.fireX !== undefined) {
    const dx = input.fireX - ship.x;
    const dy = input.fireY - ship.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = 900;
    state.bullets.push({
      x: ship.x + (dx / d) * 24,
      y: ship.y + (dy / d) * 24,
      vx: (dx / d) * speed,
      vy: (dy / d) * speed,
      life: ship.laserRange / speed,
      damage: ship.laserDamage,
      friendly: true,
    });
    ship.laserTimer = ship.laserCooldown;
    state.stats.shotsFired += 1;
    sfx(state, 'laser');
  }

  // Raiders chase inside a kilometre, hold a firing berth, and shoot when
  // the Wayfarer is in range. They are worth a bounty and salvage when
  // destroyed — whole credits, whole units.
  for (const raider of state.raiders) {
    const dx = ship.x - raider.x;
    const dy = ship.y - raider.y;
    const d = Math.hypot(dx, dy) || 1;
    raider.angle = Math.atan2(dy, dx);
    let ax = 0;
    let ay = 0;
    if (d > 420) { ax = dx / d; ay = dy / d; }
    else if (d < 280) { ax = -dx / d; ay = -dy / d; }
    else { ax = -dy / d * 0.6; ay = dx / d * 0.6; }
    raider.vx += ax * raider.speed * dt * 2;
    raider.vy += ay * raider.speed * dt * 2;
    const rs = Math.hypot(raider.vx, raider.vy);
    if (rs > raider.speed) {
      raider.vx = (raider.vx / rs) * raider.speed;
      raider.vy = (raider.vy / rs) * raider.speed;
    }
    raider.x += raider.vx * dt;
    raider.y += raider.vy * dt;
    raider.fireTimer -= dt;
    if (raider.fireTimer <= 0 && d < 520) {
      const bs = 380;
      state.bullets.push({
        x: raider.x + (dx / d) * 20,
        y: raider.y + (dy / d) * 20,
        vx: (dx / d) * bs,
        vy: (dy / d) * bs,
        life: 1.6,
        damage: 6,
        friendly: false,
      });
      raider.fireTimer = 2.2;
      sfx(state, 'laser');
    }
  }

  // Bolts fly, expire, and hit. A friendly bolt that kills a raider pays
  // the bounty and stows salvage if the hold has room.
  const kept = [];
  for (const b of state.bullets) {
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.life -= dt;
    if (b.life <= 0) continue;
    if (b.x < 0 || b.x > WORLD_SIZE || b.y < 0 || b.y > WORLD_SIZE) continue;
    let spent = false;
    if (b.friendly) {
      for (const raider of state.raiders) {
        if (Math.hypot(b.x - raider.x, b.y - raider.y) < 26) {
          raider.hull -= b.damage;
          burst(state, b.x, b.y, '#ff6a5a', 5, 100);
          spent = true;
          break;
        }
      }
    } else if (Math.hypot(b.x - ship.x, b.y - ship.y) < ship.radius + 6) {
      ship.hull -= b.damage;
      sfx(state, 'hit');
      burst(state, ship.x, ship.y, '#ff6a5a', 6, 120);
      spent = true;
    }
    if (!spent) kept.push(b);
  }
  state.bullets = kept;

  const alive = [];
  for (const raider of state.raiders) {
    if (raider.hull <= 0) {
      state.stats.raidersDestroyed += 1;
      state.credits += RAIDER_BOUNTY;
      let text = `Raider destroyed — bounty ${RAIDER_BOUNTY} credits.`;
      if (cargoUsed(state) + RAIDER_SALVAGE <= ship.maxCargo) {
        state.cargo.salvage = (state.cargo.salvage || 0) + RAIDER_SALVAGE;
        text += ` ${RAIDER_SALVAGE} salvage stowed.`;
      }
      log(state, text);
      sfx(state, 'explosion');
      burst(state, raider.x, raider.y, '#ff8a5a', 22, 240);
      burst(state, raider.x, raider.y, '#ffd76a', 12, 160);
    } else {
      alive.push(raider);
    }
  }
  state.raiders = alive;
}

// ---------------------------------------------------------------- gates, dock, flares

function stepGates(state, input) {
  if (!input.jump) return;
  const ship = state.ship;
  const system = currentSystem(state);
  for (const gate of system.gates) {
    if (Math.hypot(gate.x - ship.x, gate.y - ship.y) > GATE_NEAR) continue;
    const from = state.systemIndex;
    state.systemIndex = gate.to;
    const next = currentSystem(state);
    // Arrive at the gate that leads back, a little inside the new system.
    const back = next.gates.find((g) => g.to === from);
    if (back) {
      const toward = back.x < CENTER ? 1 : -1;
      ship.x = back.x + toward * 260;
      ship.y = back.y;
    } else {
      ship.x = CENTER;
      ship.y = CENTER + 800;
    }
    ship.vx *= 0.3;
    ship.vy *= 0.3;
    state.raiders = [];
    state.raidersSpawnedFor = -1;
    state.bullets = [];
    state.scanTarget = null;
    state.scanProgress = 0;
    state.flareTimer = 26;
    state.flarePhase = 'calm';
    state.flareTime = 0;
    state.stats.jumps += 1;
    log(state, `Jumped through the gate to ${next.name}.`);
    sfx(state, 'jump');
    return;
  }
}

function stepDock(state, input) {
  const ship = state.ship;
  const system = currentSystem(state);
  if (state.docked) {
    if (input.undock) {
      state.docked = false;
      state.shopOpen = false;
      state.shopNote = '';
      if (system.station) {
        ship.x = system.station.x + 260;
        ship.y = system.station.y + 60;
        ship.vx = 40;
        ship.vy = 0;
      }
      log(state, 'Undocked from Haven Ring.');
    }
    return;
  }
  if (input.dock && system.station) {
    if (Math.hypot(system.station.x - ship.x, system.station.y - ship.y) < DOCK_NEAR) {
      state.docked = true;
      state.shopOpen = true;
      state.shopNote = '';
      ship.vx = 0;
      ship.vy = 0;
      sellCargo(state);
      log(state, 'Docked at Haven Ring. Cargo sold; the outfitter is open.');
      sfx(state, 'dock');
    }
  }
}

function stepFlares(state, dt, rng) {
  const system = currentSystem(state);
  if (!system.flare) {
    state.flarePhase = 'calm';
    return;
  }
  if (state.flarePhase === 'calm') {
    state.flareTimer -= dt;
    if (state.flareTimer <= 0) {
      state.flarePhase = 'warn';
      state.flareTime = FLARE_WARN_SECONDS;
      log(state, 'Solar flare warning — the star is about to erupt!');
      sfx(state, 'alarm');
    }
  } else if (state.flarePhase === 'warn') {
    state.flareTime -= dt;
    if (state.flareTime <= 0) {
      state.flarePhase = 'active';
      state.flareTime = FLARE_ACTIVE_SECONDS;
      log(state, 'Solar flare! Keep clear of the inner lanes.');
    }
  } else {
    state.flareTime -= dt;
    const dStar = Math.hypot(state.ship.x - CENTER, state.ship.y - CENTER);
    if (dStar < system.starRadius + FLARE_DAMAGE_RADIUS) {
      state.ship.hull -= 3 * dt;
    }
    if (state.flareTime <= 0) {
      state.flarePhase = 'calm';
      state.flareTimer = 40 + rng() * 20;
    }
  }
}

// ---------------------------------------------------------------- the step

export function stepWorld(state, dt, input, rng) {
  if (state.won || state.over) return;
  const safeRng = rng || Math.random;
  state.time += dt;

  // Docked, the ship is parked: the shop is the whole game. Nothing flies,
  // nothing burns, nothing shoots.
  stepDock(state, input);
  if (state.docked) {
    for (const p of state.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    return;
  }

  const system = currentSystem(state);
  if (system.raiders && state.raidersSpawnedFor !== state.systemIndex) {
    spawnRaiders(state, safeRng);
    state.raidersSpawnedFor = state.systemIndex;
  }

  stepFlight(state, dt, input);
  stepSurvey(state, dt, input);
  stepCombat(state, dt, input);
  stepGates(state, input);
  stepFlares(state, dt, safeRng);

  for (const rock of system.asteroids) rock.angle += rock.spin * dt;
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);

  // Win: every site charted, every fragment home, and the ship back in
  // Solace. Lose: the hull gives out.
  if (!state.won && state.discoveries >= TOTAL_SITES && state.fragments >= 3 && state.systemIndex === 0) {
    state.won = true;
    state.screen = 'win';
    log(state, `Grand Survey complete. Final score ${score(state)}.`);
    sfx(state, 'win');
  }
  if (!state.over && state.ship.hull <= 0) {
    state.ship.hull = 0;
    state.over = true;
    state.screen = 'over';
    burst(state, state.ship.x, state.ship.y, '#ff8a5a', 30, 260);
    log(state, 'The Wayfarer is lost.');
    sfx(state, 'explosion');
  }
}

export { RESOURCE_NAMES };
