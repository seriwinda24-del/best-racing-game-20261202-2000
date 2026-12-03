// Petir Circuit v2 — the eight-car field and arcade car physics.
// Silhouettes are drawn from a small set of body shapes; each car reads
// apart by colour, shape and its stat bars on the select screen.
import { clamp, angleLerp } from "./util.js";

export const CARS = [
  { name: "VOLT", color: "#ffd23f", accent: "#fff3b0", shape: 0, top: 430, accel: 300, grip: 1.0, note: "You — balanced bolt" },
  { name: "KOMET", color: "#ff5a5a", accent: "#ffc4c4", shape: 1, top: 445, accel: 285, grip: 0.94, note: "Top speed monster" },
  { name: "KILAT", color: "#4d9fff", accent: "#cfe6ff", shape: 0, top: 425, accel: 315, grip: 0.98, note: "Quick off the line" },
  { name: "SENJA", color: "#ff8c42", accent: "#ffe0bd", shape: 2, top: 420, accel: 295, grip: 1.04, note: "Grips the corners" },
  { name: "ANGIN", color: "#7dff9e", accent: "#d8ffe2", shape: 1, top: 435, accel: 290, grip: 0.96, note: "Slippery fast" },
  { name: "BATU", color: "#b9b9c9", accent: "#ffffff", shape: 2, top: 415, accel: 280, grip: 1.08, note: "A rock in corners" },
  { name: "OMBAK", color: "#c77dff", accent: "#ecd9ff", shape: 0, top: 428, accel: 305, grip: 0.99, note: "Smooth operator" },
  { name: "API", color: "#ff4d6d", accent: "#ffd0da", shape: 1, top: 440, accel: 288, grip: 0.95, note: "Burns the straights" },
];

export function makeCar(def, isPlayer) {
  return {
    def,
    isPlayer: !!isPlayer,
    x: 0,
    y: 0,
    angle: 0,
    speed: 0,
    steer: 0,
    drift: 0,
    nitro: 60,
    boosting: false,
    slip: 0,
    offTrack: false,
    lap: 1,
    lapsDone: 0,
    dist: 0,
    seg: 0,
    finished: false,
    finishTime: 0,
    bestLap: 0,
    lapStart: 0,
    lastLapTime: 0,
    padHits: new Set(),
    skid: [],
  };
}

// One arcade physics step. `ctl` is { up, down, left, right, boost }.
// Track shape (centerline + width) is passed in so the car knows when it
// leaves the asphalt; dt is seconds (clamped by the caller).
export function stepCar(car, ctl, track, dt) {
  const d = car.def;
  const topSpeed = d.top * (car.boosting ? 1.45 : 1) * (car.slip >= 60 ? 1.08 : 1);
  const accel = d.accel * (ctl.up ? 1 : 0);
  const brake = ctl.down ? 620 : 0;
  if (ctl.up) car.speed += accel * dt;
  if (ctl.down) car.speed -= brake * dt;
  if (!ctl.up && !ctl.down) car.speed -= car.speed * 0.45 * dt;
  if (car.speed < 0) car.speed = Math.max(car.speed, -90);
  // Rolling drag grows with speed so the car settles near its top speed.
  car.speed -= car.speed * Math.abs(car.speed) * 0.00042 * dt;
  if (car.offTrack) car.speed -= car.speed * 1.1 * dt;
  car.speed = clamp(car.speed, -90, topSpeed);

  // Steering: sharper at low speed, gentle at full speed. Hard steering
  // at speed starts a drift: less grip, skid marks, nitro gain.
  const spd = Math.abs(car.speed);
  const steerAuthority = clamp(1 - spd / 620, 0.35, 1) * d.grip;
  const targetSteer = (ctl.left ? -1 : 0) + (ctl.right ? 1 : 0);
  car.steer = angleLerp(car.steer, targetSteer, clamp(dt * 9, 0, 1));
  const wantDrift = spd > 230 && Math.abs(car.steer) > 0.75 && ctl.up;
  car.drift = wantDrift ? Math.min(1, car.drift + dt * 3) : Math.max(0, car.drift - dt * 4);
  const turnRate = car.steer * 2.6 * steerAuthority * (car.speed >= 0 ? 1 : -1);
  car.angle += turnRate * dt * (car.drift > 0.4 ? 1.35 : 1);
  // Hard steering at speed scrubs pace: corners reward braking early
  // instead of flat-out sawing at the wheel.
  if (Math.abs(car.steer) > 0.7 && spd > 280) {
    car.speed -= car.speed * 0.4 * dt;
  }

  // Move, then push back out of the wall: the track edge is a soft wall
  // that scrubs speed instead of stopping the car dead.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  car.x += nx * car.speed * dt;
  car.y += ny * car.speed * dt;
  if (car.drift > 0.4 && spd > 200) {
    car.nitro = clamp(car.nitro + dt * 16, 0, 100);
    car.skid.push({ x: car.x, y: car.y, a: car.angle, life: 1 });
    if (car.skid.length > 90) car.skid.shift();
  }
  for (const s of car.skid) s.life -= dt * 0.25;
  car.skid = car.skid.filter((s) => s.life > 0);

  // Boost drains the tank; without charge there is no boost.
  if (ctl.boost && car.nitro > 0 && car.speed > 60) {
    car.boosting = true;
    car.nitro = Math.max(0, car.nitro - dt * 38);
  } else {
    car.boosting = false;
    car.nitro = clamp(car.nitro + dt * 2.2, 0, 100);
  }
}
