// Petir Circuit v2 — race state: menu, countdown, racing, results.
// Owns lap + position tracking (progress along the centerline), nitro and
// slipstream, the starting grid, and the deterministic ?shot= states the
// screenshots are taken from.
import { clamp, nearestPoint, headingAt, dist2 } from "./util.js";
import { TRACKS, trackById } from "./tracks.js";
import { CARS, makeCar, stepCar } from "./cars.js";
import { makeRival, driveRival } from "./ai.js";

export const TOTAL_LAPS = 3;

export class Race {
  constructor(audio) {
    this.audio = audio;
    this.state = "menu";
    this.track = TRACKS[0];
    this.trackIdx = 0;
    this.carIdx = 0;
    this.cars = [];
    this.brains = [];
    this.time = 0;
    this.countT = 0;
    this.results = [];
    this.shake = 0;
    this.msg = "";
    this.msgT = 0;
    this.shot = null;
  }

  player() {
    return this.cars[0];
  }

  positionOf(car) {
    // Finished cars rank by finish time (earlier wins); the rest rank by
    // progress along the track.
    const score = (c) => (c.finished ? 1e9 - c.finishTime : c.dist);
    let pos = 1;
    for (const c of this.cars) {
      if (c !== car && score(c) > score(car)) pos++;
    }
    return pos;
  }

  // Place all eight cars on the grid, two abreast, player fifth: a fight
  // through the field, but a win is on the table for a clean drive.
  grid() {
    const t = this.track;
    const start = t.pts[0];
    const h = headingAt(t, 0);
    const px = Math.cos(h + Math.PI / 2);
    const py = Math.sin(h + Math.PI / 2);
    const order = [7, 6, 5, 4, 0, 3, 2, 1];
    order.forEach((ci, row) => {
      const car = this.cars[ci];
      const back = 40 + Math.floor(row / 2) * 62;
      const side = row % 2 === 0 ? -34 : 34;
      car.x = start.x - Math.cos(h) * back + px * side;
      car.y = start.y - Math.sin(h) * back + py * side;
      car.angle = h;
      car.speed = 0;
      car.dist = -back;
      car.seg = 0;
      car.lap = 1;
      car.lapsDone = 0;
      car.finished = false;
      car.finishTime = 0;
      car.bestLap = 0;
      car.lapStart = 0;
      car.lastLapTime = 0;
      car.padHits = new Set();
      car.skid = [];
    });
  }

  buildField() {
    this.cars = CARS.map((d, i) => makeCar(d, i === 0));
    this.brains = CARS.map((_, i) => makeRival(i * 3 + 1));
  }

  startRace() {
    this.buildField();
    this.grid();
    this.state = "countdown";
    this.countT = 0;
    this.time = 0;
    this.results = [];
    this.audio.countdown();
  }

  // Progress bookkeeping for one car: nearest centerline point, distance
  // along the loop, lap edges, boost pads, off-track flag.
  trackCar(car, dt) {
    const t = this.track;
    const n = t.pts.length;
    const seg = nearestPoint(t, car.x, car.y, car.seg);
    let delta = seg - car.seg;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    car.seg = seg;
    car.dist += delta * 6;
    const p = t.pts[seg];
    const d = Math.hypot(car.x - p.x, car.y - p.y);
    const wasOff = car.offTrack;
    car.offTrack = d > t.width / 2 + 8;
    if (car.offTrack && !wasOff && car.isPlayer) this.flash("OFF TRACK — SLOW!");
    const lapLen = t.length;
    // Laps completed: a lap only counts after a full loop. The grid sits
    // behind the line, so crossing it at the start is not a lap.
    const lapsDone = car.dist >= 0 ? Math.floor(car.dist / lapLen) : 0;
    if (lapsDone > car.lapsDone) {
      const lt = this.time - car.lapStart;
      car.lastLapTime = lt;
      if (!car.bestLap || lt < car.bestLap) car.bestLap = lt;
      car.lapStart = this.time;
      car.lapsDone = lapsDone;
      if (car.isPlayer) {
        this.flash(lapsDone === TOTAL_LAPS - 1 ? "FINAL LAP!" : "LAP " + (lapsDone + 1) + " / " + TOTAL_LAPS);
      }
    }
    car.lap = Math.min(lapsDone + 1, TOTAL_LAPS);
    if (lapsDone >= TOTAL_LAPS && !car.finished) {
      car.finished = true;
      car.finishTime = this.time;
      this.results.push(car);
      if (car.isPlayer) {
        // The race ends when the player crosses the line: project the
        // rest of the field's finish times so the table shows all eight.
        const lapLen = t.length;
        for (const other of this.cars) {
          if (other.finished) continue;
          other.finished = true;
          other.finishTime = this.time + Math.max(0, (TOTAL_LAPS * lapLen - other.dist) / Math.max(other.speed, 60));
          this.results.push(other);
        }
        this.audio.finish();
        this.state = "finish";
      }
    }
    // Boost pads: crossing one refills nitro and kicks the car.
    for (let i = 0; i < t.pads.length; i++) {
      const padSeg = t.pads[i];
      if (Math.abs(seg - padSeg) < 4 && !car.padHits.has(i + ":" + car.lap)) {
        car.padHits.add(i + ":" + car.lap);
        car.nitro = clamp(car.nitro + 25, 0, 100);
        car.speed = Math.min(car.speed + 40, car.def.top * 1.5);
        if (car.isPlayer) this.audio.boost();
      }
    }
  }

  // Slipstream: sitting close behind a rival builds a meter; a full meter
  // pays out as extra top speed until it drains.
  slipstream(car, dt) {
    let best = null;
    let bestGap = Infinity;
    for (const other of this.cars) {
      if (other === car || other.finished) continue;
      const gap = other.dist - car.dist;
      if (gap > 25 && gap < 130 && gap < bestGap) {
        bestGap = gap;
        best = other;
      }
    }
    if (best) {
      car.slip = clamp(car.slip + dt * 34, 0, 100);
    } else if (car.slip >= 60) {
      car.slip = clamp(car.slip - dt * 45, 0, 100);
    } else {
      car.slip = clamp(car.slip - dt * 12, 0, 100);
    }
  }

  flash(text) {
    this.msg = text;
    this.msgT = 2.2;
  }

  update(dt, input) {
    this.msgT = Math.max(0, this.msgT - dt);
    this.shake = Math.max(0, this.shake - dt * 3);
    if (this.state === "menu") {
      if (input.clicked("start")) this.startRace();
      if (input.clicked("next-track")) this.trackIdx = (this.trackIdx + 1) % TRACKS.length;
      if (input.clicked("prev-track")) this.trackIdx = (this.trackIdx - 1 + TRACKS.length) % TRACKS.length;
      this.track = TRACKS[this.trackIdx];
      for (let i = 0; i < TRACKS.length; i++) {
        if (input.clicked("track-" + i)) {
          this.trackIdx = i;
          this.track = TRACKS[i];
        }
      }
      for (let i = 0; i < CARS.length; i++) {
        if (input.clicked("car-" + i)) this.carIdx = i;
      }
      if (input.pressed("Enter")) this.startRace();
      if (input.pressed("KeyM")) this.audio.toggleMute();
      return;
    }
    if (this.state === "countdown") {
      this.countT += dt;
      if (this.countT >= 1.6) {
        this.state = "racing";
        this.time = 0;
        for (const c of this.cars) c.lapStart = 0;
      }
      return;
    }
    if (this.state === "racing") {
      this.time += dt;
      const p = this.player();
      const ctl = input.drive();
      stepCar(p, ctl, this.track, dt);
      if (p.boosting && p.nitro > 1) this.shake = Math.max(this.shake, 0.25);
      for (let i = 1; i < this.cars.length; i++) {
        const c = this.cars[i];
        if (c.finished) continue;
        const cCtl = driveRival(c, this.brains[i], this.track, p, dt, this.time);
        stepCar(c, cCtl, this.track, dt);
      }
      for (const c of this.cars) {
        if (c.finished) continue;
        this.trackCar(c, dt);
        this.slipstream(c, dt);
      }
      this.audio.update(p.speed, p.def.top, p.drift > 0.4, true);
      if (input.pressed("KeyM")) this.audio.toggleMute();
      return;
    }
    if (this.state === "finish") {
      if (input.clicked("again")) this.startRace();
      if (input.clicked("change")) {
        this.state = "menu";
        this.buildField();
      }
      if (input.pressed("Enter")) this.startRace();
      return;
    }
  }

  // Deterministic showcase states for the screenshots. Each one sets the
  // field to a fixed, readable moment: no wall clock, no input needed.
  applyShot(shot) {
    this.shot = shot;
    if (shot === "select") {
      this.state = "menu";
      this.trackIdx = 1;
      this.track = TRACKS[1];
      this.carIdx = 3;
      this.buildField();
      return;
    }
    this.buildField();
    this.grid();
    if (shot === "race") {
      this.state = "racing";
      this.time = 47.3;
      this.trackIdx = 0;
      this.track = TRACKS[0];
      this.setFieldProgress([0.36, 0.39, 0.378, 0.368, 0.345, 0.33, 0.315, 0.3], 2);
      const p = this.player();
      p.nitro = 62;
      p.slip = 58;
      p.speed = 340;
      p.boosting = true;
      return;
    }
    if (shot === "boost") {
      this.state = "racing";
      this.time = 61.8;
      this.trackIdx = 2;
      this.track = TRACKS[2];
      this.setFieldProgress([0.55, 0.585, 0.572, 0.56, 0.538, 0.522, 0.506, 0.49], 2);
      const p = this.player();
      p.nitro = 38;
      p.drift = 0.9;
      p.speed = 355;
      p.boosting = true;
      // Aim the nose off the racing line so the drift reads in one frame.
      p.angle += 0.45;
      // Skid trail along the car's rear axis: two overlapping dashes per
      // step so the drift reads as tire marks, not a stray smudge.
      const bx = Math.cos(p.angle);
      const by = Math.sin(p.angle);
      for (let i = 1; i <= 36; i++) {
        p.skid.push({ x: p.x - bx * i * 9, y: p.y - by * i * 9, a: p.angle, life: 1 - i * 0.02 });
      }
      return;
    }
    if (shot === "finish") {
      this.state = "finish";
      this.time = 84.6;
      this.trackIdx = 0;
      this.track = TRACKS[0];
      this.setFieldProgress([0.995, 1.0, 0.99, 0.985, 0.978, 0.97, 0.962, 0.955], 3);
      const order = [...this.cars].sort((a, b) => b.dist - a.dist);
      order.forEach((c, i) => {
        c.finished = true;
        c.finishTime = 78.4 + i * 1.7;
        c.bestLap = 24.1 + i * 0.6;
        c.lastLapTime = c.bestLap;
      });
      this.results = order;
      return;
    }
  }

  // Spread the field along the track at fixed progress fractions so a shot
  // shows a real mid-race order. `lap` is the lap the field is on.
  setFieldProgress(fracs, lap) {
    const t = this.track;
    const n = t.pts.length;
    const lapLen = t.length;
    this.cars.forEach((car, i) => {
      const f = fracs[i % fracs.length];
      const target = (lap - 1) * lapLen + f * lapLen;
      const seg = Math.floor(((target % lapLen) / lapLen) * n) % n;
      const pt = t.pts[seg];
      const h = headingAt(t, seg);
      const side = (i % 2 === 0 ? -1 : 1) * 26;
      car.x = pt.x + Math.cos(h + Math.PI / 2) * side;
      car.y = pt.y + Math.sin(h + Math.PI / 2) * side;
      car.angle = h;
      car.speed = 300 + (i % 3) * 18;
      car.dist = target;
      car.seg = seg;
      car.lap = Math.min(lap, TOTAL_LAPS);
      car.lapsDone = lap - 1;
      car.lapStart = 0;
    });
  }
}
