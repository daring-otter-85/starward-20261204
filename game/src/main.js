// STARWARD — the game loop: input in, world stepped, frame drawn.
//
// Screens: title → play → (win | over). P pauses and resumes play; R
// restarts from pause, win, game over or the title; while docked, R repairs
// instead. The loop never steps the world while paused, and the world
// itself owns docking, so a docked ship simply sits in the shop until the
// player undocks with D or Enter.
import { createWorld, stepWorld, refuel, repair, buyUpgrade } from './world.js';
import { render, cameraFor } from './render.js';
import { createInput, attachInput, thrustVector, consumePressed, endFrame } from './input.js';
import { SoundBank } from './audio.js';
import { stageShot } from './shots.js';
import { makeRng } from './random.js';

const SEED = 'starward-20261204';
const canvas = document.getElementById('game');
const input = createInput();
const sound = new SoundBank();
const rng = makeRng((Math.random() * 4294967296) >>> 0);

let muted = false;
let state = createWorld(SEED);

// The world queues sound names; the loop drains them into the synth. The
// world never touches audio itself, so the Node playtest stays silent.
const SFX = {
  scan: () => sound.scanPing(),
  mine: () => sound.mine(),
  coin: () => sound.coin(),
  laser: () => sound.laser(),
  hit: () => sound.hit(),
  explosion: () => sound.explosion(),
  alarm: () => sound.alarm(),
  jump: () => sound.jump(),
  dock: () => sound.dock(),
  pickup: () => sound.pickup(),
  win: () => sound.win(),
};

function launch() {
  state.screen = 'play';
  if (state.log.length === 0) {
    state.log.push({ text: 'Grand Survey: chart 11 sites, recover 3 relic fragments, return to Solace.', t: 0 });
    state.log.push({ text: 'Haven Gardens is in range — press E near a planet to scan it.', t: 0 });
  }
}

function restart() {
  state = createWorld(SEED);
  state.screen = 'play';
  state.log.push({ text: 'Grand Survey: chart 11 sites, recover 3 relic fragments, return to Solace.', t: 0 });
}

// Meta keys run every frame, paused or not — that is what lets P resume.
function handleMetaKeys() {
  if (consumePressed(input, 'm')) {
    muted = !muted;
    sound.setMuted(muted);
  }
  if (consumePressed(input, 'p') && state.screen === 'play') {
    state.paused = !state.paused;
  }
  if (consumePressed(input, 'r')) {
    if (state.docked) {
      repair(state);
    } else if (state.screen === 'win' || state.screen === 'over' || state.screen === 'title' || state.paused) {
      restart();
    }
  }
  if (consumePressed(input, 'f') && state.docked) {
    refuel(state);
  }
  if (state.docked) {
    for (let i = 0; i < 6; i += 1) {
      if (consumePressed(input, String(i + 1))) buyUpgrade(state, i);
    }
  }
  if (state.screen === 'title' && (consumePressed(input, 'enter') || input.clicked)) {
    launch();
  } else if ((state.screen === 'win' || state.screen === 'over') && consumePressed(input, 'enter')) {
    restart();
  }
}

function buildSimInput() {
  const tv = thrustVector(input);
  const cam = cameraFor(state);
  const dPressed = consumePressed(input, 'd');
  const enterPressed = consumePressed(input, 'enter');
  const sim = {
    thrustX: tv.x,
    thrustY: tv.y,
    scan: input.keys.has('e'),
    mine: input.keys.has(' '),
    fire: input.mouseDown,
    fireX: input.mouseX + cam.x,
    fireY: input.mouseY + cam.y,
    jump: consumePressed(input, 'j'),
    dock: false,
    undock: false,
  };
  if (state.docked) {
    // D or Enter leaves the station; the world handles the undock.
    sim.undock = dPressed || enterPressed;
  } else {
    sim.dock = dPressed;
  }
  return sim;
}

// A deterministic screenshot scene (?shot=title|explore|station|combat|win)
// plays the real rules forward from a fixed seed; anything else is the
// title screen, waiting for the player.
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) {
  stageShot(shot, state, sound);
}

attachInput(input, canvas, () => sound.ensure());

// The tab going away pauses the game: a survey run should never die
// because the player looked at another window.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && state.screen === 'play' && !state.paused) {
    state.paused = true;
  }
});

// Handle for the playtest harness and for debugging in the console.
window.__starward = {
  get state() { return state; },
  restart,
  launch,
};

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;

  handleMetaKeys();
  if (state.screen === 'play' && !state.paused) {
    stepWorld(state, dt, buildSimInput(), rng);
    sound.setThrust(state.thrusting ? 1 : 0);
  } else {
    sound.setThrust(0);
  }
  for (const name of state.sfx.splice(0)) {
    const play = SFX[name];
    if (play) play();
  }
  render(state, canvas);
  endFrame(input);
}
requestAnimationFrame(frame);
