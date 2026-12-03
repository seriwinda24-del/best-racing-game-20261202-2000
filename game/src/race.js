// Race: the state machine (menu -> countdown -> racing -> finished), lap
// counting, live positions, timing and the results table. Three laps, six
// cars, grid start under lights.
import { clamp } from './util.js';
import {
  CAR_DEFS, makeCar, placeOnGrid, stepCar, aiInput, resetProgressTracking,
} from './cars.js';
import { gridSlot, SAMPLE_COUNT, TRACK_LENGTH } from './track.js';

export const TOTAL_LAPS = 3;
export const LIGHT_STEPS = 3;
export const LIGHT_INTERVAL = 0.85;

export const PHASE = {
  MENU: 'menu',
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  FINISHED: 'finished',
  PAUSED: 'paused',
};

export function makeRace() {
  const cars = CAR_DEFS.map((def, i) => makeCar(def, i));
  return {
    cars,
    player: cars[0],
    phase: PHASE.MENU,
    time: 0, // race clock, runs only while racing
    countdown: 0,
    lights: 0,
    goTime: 0,
    message: '',
    messageUntil: 0,
    results: null,
    bestLapEver: 0,
    lapFlash: 0,
    pausedFrom: null,
    winnerName: '',
    shotZoom: 0, // staged screenshots may ask for a closer camera
  };
}

export function startRace(race) {
  // Player starts last (P6) so the race is about fighting through the field.
  const order = [5, 4, 3, 2, 1, 0]; // grid order: SENJA front ... VOLT last
  order.forEach((carIndex, gridPos) => {
    const car = race.cars[carIndex];
    placeOnGrid(car, gridSlot(gridPos));
    car.sampleIndex = 0;
    resetProgressTracking(car);
    car.progress = -gridPos * 6; // grid stagger behind the line
    car._prevIndex = 0;
  });
  race.phase = PHASE.COUNTDOWN;
  race.time = 0;
  race.countdown = 0;
  race.lights = 0;
  race.results = null;
  race.message = '';
  race.bestLapEver = 0;
  race.winnerName = '';
}

export function toMenu(race) {
  race.phase = PHASE.MENU;
  race.results = null;
  race.time = 0;
}

// Live positions, best first, by progress along the track.
export function positions(race) {
  return [...race.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
}

export function playerPosition(race) {
  return positions(race).indexOf(race.player) + 1;
}

// Gap in seconds to the car ahead of the player (rough, from progress).
export function gapToAhead(race) {
  const order = positions(race);
  const i = order.indexOf(race.player);
  if (i <= 0) return 0;
  const ahead = order[i - 1];
  const samples = ahead.progress - race.player.progress;
  const metres = (samples / SAMPLE_COUNT) * TRACK_LENGTH;
  const speed = Math.max(120, Math.abs(race.player.speed));
  return metres / speed;
}

function completeLap(race, car, time) {
  const lapTime = time - car.lapStart;
  car.lastLapTime = lapTime;
  if (!car.bestLapTime || lapTime < car.bestLapTime) car.bestLapTime = lapTime;
  if (!race.bestLapEver || lapTime < race.bestLapEver) race.bestLapEver = lapTime;
  car.lapStart = time;
  if (car === race.player) {
    if (car.lap === TOTAL_LAPS) {
      race.lapFlash = 1;
      race.message = 'FINAL LAP';
      race.messageUntil = time + 2.2;
    } else {
      race.message = `LAP ${car.lap} — ${formatTime(lapTime)}`;
      race.messageUntil = time + 2.0;
    }
  }
}

function finishCar(race, car, time) {
  car.finished = true;
  car.finishTime = time;
  if (car === race.player) {
    race.phase = PHASE.FINISHED;
    race.results = buildResults(race);
    race.winnerName = positions(race)[0].def.name;
  }
}

function buildResults(race) {
  const order = positions(race);
  return order.map((car, i) => ({
    pos: i + 1,
    name: car.def.name,
    driver: car.def.driver,
    color: car.def.color,
    player: car === race.player,
    total: car.finished ? car.finishTime : null,
    best: car.bestLapTime || null,
    laps: car.lap,
  }));
}

// Advance the race one fixed step. `input` is the player's control state;
// `emit` receives ('skid'|'smoke'|'dust'|'wall', car). Returns nothing.
export function stepRace(race, input, dt, emit) {
  if (race.phase === PHASE.COUNTDOWN) {
    race.countdown += dt;
    const lit = Math.floor(race.countdown / LIGHT_INTERVAL);
    race.lights = Math.min(lit, LIGHT_STEPS);
    if (race.countdown >= LIGHT_STEPS * LIGHT_INTERVAL + 0.35) {
      race.phase = PHASE.RACING;
      race.goTime = race.countdown;
      for (const car of race.cars) car.lapStart = 0;
      race.message = 'GO!';
      race.messageUntil = 1.2;
    }
    // Cars sit on the grid, engines revving: tiny shake, no motion.
    return;
  }
  if (race.phase !== PHASE.RACING) return;

  race.time += dt;
  if (race.messageUntil && race.time > race.messageUntil) race.message = '';
  if (race.lapFlash > 0) race.lapFlash = Math.max(0, race.lapFlash - dt * 0.5);

  const player = race.player;
  const playerProgress = player.progress;
  for (const car of race.cars) {
    if (car.finished) continue;
    const control = car.def.player
      ? input
      : aiInput(car, race.cars, playerProgress, dt, race.time);
    stepCar(car, control, dt, race.time, emit);

    // Lap counting: progress wraps once per lap.
    const lapFloat = car.progress / SAMPLE_COUNT;
    const lap = Math.floor(lapFloat) + 1;
    if (lap > car.lap) {
      const crossed = lap - car.lap;
      for (let k = 0; k < crossed; k++) {
        car.lap += 1;
        completeLap(race, car, race.time);
        if (car.lap > TOTAL_LAPS) {
          finishCar(race, car, race.time);
          break;
        }
      }
    }
  }

  // If every AI finished before the player, keep the race alive until the
  // player crosses the line; results then show the AI times.
  if (race.phase === PHASE.FINISHED && !race.results) {
    race.results = buildResults(race);
  }
}

export function formatTime(t) {
  if (!t || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export function formatGap(seconds) {
  if (!seconds || seconds <= 0) return '';
  return `+${seconds.toFixed(1)}s`;
}

export { clamp };
