// Petir Circuit — entry point. Wires the loop, the effects (skid marks,
// smoke, dust), the menus and the staged screenshot modes (?shot=start,
// ?shot=play, ?shot=drift, ?shot=finish) that freeze a deterministic moment
// of a real race so the screenshots are true renders of this code.
import { clamp, mulberry32 } from './util.js';
import {
  makeRace, startRace, toMenu, stepRace, PHASE, TOTAL_LAPS,
  playerPosition,
} from './race.js';
import { makeInput, attachInput, pollInput, consumePress, consumeClick, endFrame } from './input.js';
import { makeAudio, ensureAudio, updateAudio, beep } from './audio.js';
import {
  VIEW_W, VIEW_H, drawFrame, drawMenu, drawResults, drawPaused,
  menuButtons, resultButtons,
} from './render.js';
import { makeCar, CAR_DEFS, aiTargetSpeed } from './cars.js';
import { sampleAt, gridSlot, SAMPLE_COUNT } from './track.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');

const race = makeRace();
const input = makeInput();
const audio = makeAudio();
attachInput(input, canvas);

// Effects state.
const fx = {
  skids: [], // {x1,y1,x2,y2,alpha}
  particles: [], // {x,y,r,life,max,kind}
  prevWheel: new Map(), // car -> {lx,ly,rx,ry}
};

const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const demo = params.get('demo') === '1';

function emit(kind, car) {
  if (kind === 'skid') {
    // Skid marks only on the asphalt: a slide across the grass kicks up
    // dust instead (see 'dust'), so the racing line stays readable.
    if (car.offTrack) return;
    const prev = fx.prevWheel.get(car);
    const rear = rearWheels(car);
    if (prev) {
      fx.skids.push({ x1: prev.lx, y1: prev.ly, x2: rear.lx, y2: rear.ly, alpha: 1 });
      fx.skids.push({ x1: prev.rx, y1: prev.ry, x2: rear.rx, y2: rear.ry, alpha: 1 });
      if (fx.skids.length > 420) fx.skids.splice(0, fx.skids.length - 420);
    }
    fx.prevWheel.set(car, rear);
  } else if (kind === 'smoke') {
    const rear = rearWheels(car);
    fx.particles.push({
      x: rear.lx, y: rear.ly, r: 7 + Math.random() * 6,
      life: 0.7, max: 0.7, kind: 'smoke',
    });
    if (fx.particles.length > 240) fx.particles.splice(0, fx.particles.length - 240);
  } else if (kind === 'dust') {
    fx.particles.push({
      x: car.x, y: car.y, r: 9 + Math.random() * 8,
      life: 0.6, max: 0.6, kind: 'dust',
    });
  }
}

function rearWheels(car) {
  const fx0 = Math.cos(car.angle);
  const fy0 = Math.sin(car.angle);
  const nx = -fy0;
  const ny = fx0;
  const bx = car.x - fx0 * 15;
  const by = car.y - fy0 * 15;
  return { lx: bx + nx * 11, ly: by + ny * 11, rx: bx - nx * 11, ry: by - ny * 11 };
}

function updateFx(dt) {
  for (const m of fx.skids) m.alpha -= dt * 0.12;
  fx.skids = fx.skids.filter((m) => m.alpha > 0.25);
  for (const p of fx.particles) p.life -= dt;
  fx.particles = fx.particles.filter((p) => p.life > 0);
}

// --- staged screenshots ----------------------------------------------------
// Each shot builds a real race state with a seeded RNG, then steps the
// simulation forward so skid marks, positions and speed are genuine.

function stageShot(name) {
  const rnd = mulberry32(name === 'play' ? 41 : name === 'drift' ? 97 : name === 'finish' ? 13 : 7);
  startRace(race);
  if (name === 'start') {
    race.phase = PHASE.COUNTDOWN;
    race.countdown = 2 * 0.85 + 0.4; // two red lights lit
    race.lights = 2;
    return;
  }
  // Skip the lights: jump straight into racing.
  race.phase = PHASE.RACING;
  race.time = 0;
  for (const car of race.cars) car.lapStart = 0;

  if (name === 'play') {
    // Lap 2, mid-pack fight: the cars start spread along the straight and
    // the S-curves at a speed they can carry in, so each one is at a
    // different phase of the corner instead of piling into it together.
    // The player (index 0) starts mid-pack.
    const slots = [300, 200, 340, 250, 320, 230]; // sample offsets, spread out
    race.cars.forEach((car, i) => {
      const s = sampleAt(slots[i]);
      const off = (i % 2 === 0 ? -34 : 34);
      car.x = s.x - Math.sin(s.angle) * off;
      car.y = s.y + Math.cos(s.angle) * off;
      car.angle = s.angle;
      car.speed = 330 + rnd() * 40;
      car.vx = Math.cos(car.angle) * car.speed;
      car.vy = Math.sin(car.angle) * car.speed;
      car.sampleIndex = slots[i];
      car._prevIndex = slots[i];
      car.progress = SAMPLE_COUNT + slots[i];
      car.lap = 2;
      car.lapStart = 52;
      car.bestLapTime = 58 + rnd() * 6;
    });
    race.player.lap = 2;
    race.time = 62;
    // Drive ~2s of real racing with the autopilot on the player car, so
    // the pack spreads and skids appear without anyone leaving the road.
    runSim(2.0, rnd);
  } else if (name === 'drift') {
    // Player sliding down the long straight, skid marks fresh behind. The
    // car starts on the inside of the straight, already sideways, and flicks
    // the handbrake for a quarter of a second: the slide lays a long pair
    // of skid marks and the car still has road left to catch it on.
    const s = sampleAt(60);
    const p = race.player;
    const nx = -Math.sin(s.angle);
    const ny = Math.cos(s.angle);
    p.x = s.x + nx * -40;
    p.y = s.y + ny * -40;
    p.angle = s.angle + 0.3; // mid-drift, nose wide
    p.speed = 480;
    p.vx = Math.cos(s.angle) * 480;
    p.vy = Math.sin(s.angle) * 480;
    p.sampleIndex = 60;
    p._prevIndex = 60;
    p.progress = 60;
    p.lap = 1;
    p.lapStart = 0;
    p.bestLapTime = 0;
    race.cars.forEach((car, i) => {
      if (car === p) return;
      const idx = [40, 78, 92, 30, 100][i - 1];
      const q = sampleAt(idx);
      car.x = q.x;
      car.y = q.y;
      car.angle = q.angle;
      car.speed = 380 + rnd() * 60;
      car.vx = Math.cos(q.angle) * car.speed;
      car.vy = Math.sin(q.angle) * car.speed;
      car.sampleIndex = idx;
      car._prevIndex = idx;
      car.progress = idx;
      car.lap = 1;
      car.lapStart = 0;
    });
    race.time = 9;
    runSim(0.7, rnd, (i) => ({
      steer: 0.55,
      throttle: 1,
      brake: 0,
      handbrake: i < 15, // handbrake flick, then power out of the slide
    }));
    // Closer camera for this shot, so the sideways car and its skid marks
    // fill the frame instead of reading as a dot on the straight.
    race.shotZoom = 0.95;
  } else if (name === 'finish') {
    // Player crossed the line P2; the results table is up.
    race.time = 187.4;
    race.cars.forEach((car, i) => {
      car.lap = TOTAL_LAPS;
      car.bestLapTime = 56 + rnd() * 8;
      car.lapStart = 0;
    });
    const order = [1, 0, 2, 3, 4, 5]; // KOMET wins, VOLT P2
    order.forEach((carIndex, pos) => {
      const car = race.cars[carIndex];
      car.finished = true;
      car.finishTime = 182.3 + pos * 1.7 + rnd() * 0.8;
      car.progress = TOTAL_LAPS * SAMPLE_COUNT + 40 - pos * 30;
      car.lapStart = car.finishTime - car.bestLapTime; // HUD shows last lap
    });
    race.phase = PHASE.FINISHED;
    race.winnerName = 'KOMET';
    race.results = race.cars
      .map((c) => c)
      .sort((a, b) => a.finishTime - b.finishTime)
      .map((car, i) => ({
        pos: i + 1,
        name: car.def.name,
        driver: car.def.driver,
        color: car.def.color,
        player: car === race.player,
        total: car.finishTime,
        best: car.bestLapTime,
        laps: TOTAL_LAPS,
      }));
    // Park the cars past the line for the backdrop.
    race.cars.forEach((car, i) => {
      const q = sampleAt(30 + i * 14);
      car.x = q.x;
      car.y = q.y;
      car.angle = q.angle;
      car.speed = 0;
      car.vx = 0;
      car.vy = 0;
    });
  }
}

// Step the race without rendering. The player car uses the same autopilot
// as demo mode, so staged shots never drive off the road. `playerInput`
// may be a fixed control object or a function of the step index, for
// staged inputs that change over time (a handbrake flick, then throttle).
function runSim(seconds, rnd, playerInput) {
  const dt = 1 / 60;
  const steps = Math.floor(seconds / dt);
  for (let i = 0; i < steps; i++) {
    const inputState = typeof playerInput === 'function'
      ? playerInput(i, dt)
      : playerInput || autoDemoInput();
    stepRace(race, inputState, dt, emit);
    updateFx(dt);
  }
}

// --- menu / results interaction --------------------------------------------

function inRect(mx, my, r) {
  return mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h;
}

function handleScreens() {
  if (race.phase === PHASE.MENU) {
    const b = menuButtons().start;
    const clicked = consumeClick(input) && inRect(input.mouse.x, input.mouse.y, b);
    if (clicked || consumePress(input, 'Enter')) {
      ensureAudio(audio);
      startRace(race);
    }
    return;
  }
  if (race.phase === PHASE.FINISHED) {
    const btns = resultButtons();
    const clicked = consumeClick(input);
    if ((clicked && inRect(input.mouse.x, input.mouse.y, btns.restart)) || consumePress(input, 'r') || consumePress(input, 'R')) {
      startRace(race);
    } else if ((clicked && inRect(input.mouse.x, input.mouse.y, btns.menu)) || consumePress(input, 'Escape')) {
      toMenu(race);
    }
    return;
  }
  if (consumePress(input, 'p') || consumePress(input, 'P')) {
    if (race.phase === PHASE.PAUSED) {
      race.phase = race.pausedFrom || PHASE.RACING;
    } else if (race.phase === PHASE.RACING || race.phase === PHASE.COUNTDOWN) {
      race.pausedFrom = race.phase;
      race.phase = PHASE.PAUSED;
    }
  }
  if (consumePress(input, 'r') || consumePress(input, 'R')) {
    if (race.phase === PHASE.RACING || race.phase === PHASE.PAUSED) startRace(race);
  }
  if (consumePress(input, 'Escape')) {
    if (race.phase === PHASE.RACING || race.phase === PHASE.PAUSED) toMenu(race);
  }
  if (consumePress(input, 'm') || consumePress(input, 'M')) {
    audio.muted = !audio.muted;
  }
}

// --- main loop ---------------------------------------------------------------

let last = performance.now();
let elapsed = 0;
let prevLights = 0;

function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 1 / 30);
  last = now;
  elapsed += dt;

  pollInput(input);
  handleScreens();

  if (race.phase === PHASE.COUNTDOWN) {
    // Beep on each new light, higher beep on green.
    if (race.lights > prevLights) beep(audio, 440, 0.12);
    prevLights = race.lights;
  }
  if (race.phase === PHASE.RACING && race.message === 'GO!' && race.time < 0.2) {
    beep(audio, 880, 0.3);
  }

  if (!shot || shot === 'demo') {
    // Live play (or demo autoplay) steps the race.
    if (race.phase === PHASE.COUNTDOWN || race.phase === PHASE.RACING) {
      const control = demo && race.phase === PHASE.RACING
        ? autoDemoInput()
        : { steer: input.steer, throttle: input.throttle, brake: input.brake, handbrake: input.handbrake };
      stepRace(race, control, dt, emit);
      updateFx(dt);
    }
  } else {
    // Staged shot: the world is frozen; only particles shimmer.
    updateFx(0);
  }

  const racing = race.phase === PHASE.RACING || race.phase === PHASE.COUNTDOWN;
  updateAudio(
    audio,
    clamp(Math.abs(race.player.speed) / 640, 0, 1),
    race.player.drifting,
    racing,
  );

  drawFrame(ctx, race, fx, input, elapsed);
  if (race.phase === PHASE.MENU) drawMenu(ctx, race, input, elapsed);
  if (race.phase === PHASE.FINISHED) drawResults(ctx, race, input, elapsed);
  if (race.phase === PHASE.PAUSED) drawPaused(ctx);

  endFrame(input);
  requestAnimationFrame(frame);
}

// Demo autopilot: drives the player car so the game can be watched hands-free.
// It reads the road like the AI does: a speed-aware lookahead and an early
// brake for sharp corners, so it holds racing speed through the whole lap.
function autoDemoInput() {
  const p = race.player;
  const look = 14 + Math.abs(p.speed) / 10;
  const ahead = sampleAt(p.sampleIndex + Math.floor(look));
  const want = Math.atan2(ahead.y - p.y, ahead.x - p.x);
  let d = want - p.angle;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  const targetSpeed = aiTargetSpeed(p, null, race.time);
  const speed = Math.abs(p.speed);
  return {
    steer: clamp(d * 2.2, -1, 1),
    throttle: speed < targetSpeed ? 1 : 0.3,
    brake: speed > targetSpeed + 24 ? 1 : 0,
    handbrake: false,
  };
}

// Keep the menu alive behind the title screen: a slow camera drift over the
// start straight with the cars parked on the grid.
function parkGridForMenu() {
  startRace(race);
  race.phase = PHASE.MENU;
  race.time = 0;
}

if (shot) {
  stageShot(shot);
} else {
  parkGridForMenu();
  // Auto-start a demo race when asked (?demo=1), for hands-free play-tests.
  if (demo) startRace(race);
}

requestAnimationFrame(frame);

// Expose a little debug surface for play-tests.
window.__petir = { race, fx };
