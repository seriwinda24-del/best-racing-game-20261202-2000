// Cars: definitions, arcade physics and the AI drivers. Every car shares one
// physics step; the five AI drivers differ in top speed, acceleration, corner
// nerve and racing line, so the field plays differently. Rubber-banding keeps
// the pack close for the whole race without ever teleporting anyone.
import {
  clamp, lerp, wrapAngle, angleDelta, mulberry32,
} from './util.js';
import {
  TRACK_HALF_WIDTH, SAMPLE_COUNT, nearestSample, sampleAt,
  maxCurveAhead, curvatureAhead, clampIndex,
} from './track.js';

export const CAR_LENGTH = 46;
export const CAR_WIDTH = 22;

// Total speed (what the speedometer shows); car.speed is the forward part.
export function totalSpeed(car) {
  return Math.hypot(car.vx, car.vy);
}

// The six cars. The player is VOLT (cyan, open-wheel silhouette with a big
// rear wing). Each AI has its own colour, silhouette and personality.
export const CAR_DEFS = [
  { name: 'VOLT', color: '#22d3ee', dark: '#0e7490', driver: 'YOU', player: true, topSpeed: 640, accel: 430, brake: 760, corner: 1.0, aggression: 0.5, wing: 'big', body: 'open' },
  { name: 'KOMET', color: '#ef4444', dark: '#7f1d1d', driver: 'KOMET', topSpeed: 672, accel: 445, brake: 640, corner: 0.86, aggression: 0.9, wing: 'big', body: 'wedge' },
  { name: 'ANGIN', color: '#4ade80', dark: '#166534', driver: 'ANGIN', topSpeed: 612, accel: 470, brake: 780, corner: 1.12, aggression: 0.45, wing: 'small', body: 'sleek' },
  { name: 'KILAT', color: '#facc15', dark: '#854d0e', driver: 'KILAT', topSpeed: 652, accel: 430, brake: 700, corner: 0.97, aggression: 0.8, wing: 'mid', body: 'wedge' },
  { name: 'BATU', color: '#fb923c', dark: '#7c2d12', driver: 'BATU', topSpeed: 628, accel: 400, brake: 620, corner: 0.9, aggression: 0.6, wing: 'big', body: 'boxy' },
  { name: 'SENJA', color: '#c084fc', dark: '#581c87', driver: 'SENJA', topSpeed: 638, accel: 425, brake: 720, corner: 1.02, aggression: 0.55, wing: 'mid', body: 'sleek' },
];

export function makeCar(def, index) {
  return {
    def,
    index,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0, speed: 0,
    steer: 0, throttle: 0, braking: false, drifting: false,
    sampleIndex: 0, lateral: 0, offTrack: false,
    progress: 0, lap: 1, finished: false, finishTime: 0,
    lastLapTime: 0, bestLapTime: 0, lapStart: 0,
    skid: 0, // 0..1 how hard the tyres are sliding right now
    lineOffset: 0, // AI racing-line offset, eased over time
    targetOffset: 0,
    aiSeed: mulberry32(1000 + index * 77),
    stuckTimer: 0,
  };
}

export function placeOnGrid(car, slot) {
  car.x = slot.x;
  car.y = slot.y;
  car.angle = slot.angle;
  car.vx = 0;
  car.vy = 0;
  car.speed = 0;
  car.progress = 0;
  car.lap = 1;
  car.finished = false;
  car.finishTime = 0;
  car.lastLapTime = 0;
  car.bestLapTime = 0;
  car.sampleIndex = 0;
  car.lateral = 0;
  car.offTrack = false;
}

// One arcade physics step. `input` is {steer -1..1, throttle 0..1, brake 0..1,
// handbrake bool}. Returns events the race layer may use (skid marks, smoke).
export function stepCar(car, input, dt, time, emit) {
  const def = car.def;
  const speed = car.speed;
  const absSpeed = Math.abs(speed);

  // Steering: less authority at very high speed, none when stopped.
  const speedFactor = clamp(absSpeed / 220, 0, 1);
  const steerAuthority = lerp(1.4, 2.5, 1 - clamp(absSpeed / def.topSpeed, 0, 1));
  const targetSteer = clamp(input.steer, -1, 1);
  car.steer = lerp(car.steer, targetSteer, clamp(dt * 10, 0, 1));
  const turnRate = car.steer * steerAuthority * (0.35 + 0.65 * speedFactor) * (speed < 0 ? -1 : 1);
  car.angle = wrapAngle(car.angle + turnRate * dt * (input.handbrake ? 1.35 : 1));

  // Longitudinal: throttle, brake, drag, rolling resistance.
  if (input.throttle > 0) car.speed += def.accel * input.throttle * dt;
  if (input.brake > 0) {
    car.speed -= def.brake * input.brake * dt * (speed > 0 ? 1 : 0.6);
    if (speed > 0 && speed - def.brake * input.brake * dt < 0) car.speed = 0;
  }
  if (!input.throttle && !input.brake) car.speed -= car.speed * 0.25 * dt;
  car.speed -= car.speed * Math.abs(car.speed) * 0.00012 * dt; // aero drag
  if (input.handbrake) car.speed -= car.speed * 0.9 * dt;
  car.speed = clamp(car.speed, -180, def.topSpeed);

  // Grip: velocity chases the heading. Steering hard at speed breaks grip
  // on purpose — that is the drift: the car slides, leaves skid marks and
  // smokes, and the driver trades grip for angle. Handbrake breaks it more.
  const fx = Math.cos(car.angle);
  const fy = Math.sin(car.angle);
  const forwardSpeed = car.vx * fx + car.vy * fy;
  const latX = car.vx - fx * forwardSpeed;
  const latY = car.vy - fy * forwardSpeed;
  const slip = Math.hypot(latX, latY);
  const spdNorm = clamp(absSpeed / def.topSpeed, 0, 1);
  const gripBase = input.handbrake ? 1.6 : 5.2;
  // Catch: past ~26 degrees of slide the tyres bite back hard (unless the
  // handbrake is held), so a drift stays a drift and never becomes a spin.
  const preSlip = Math.abs(angleDelta(car.angle, Math.atan2(car.vy, car.vx)));
  const catchFactor = input.handbrake ? 1 : 1 + Math.max(0, preSlip - 0.45) * 6;
  const grip = gripBase * (1 - spdNorm * 0.35) * (1 - Math.abs(car.steer) * spdNorm * 0.35) * catchFactor;
  const keep = Math.exp(-grip * dt);
  // Recompose the velocity: the forward part comes from the scalar speed
  // (throttle and brake drive it, so a stopped car can always pull away),
  // the lateral part decays with grip. The direction is momentum — it is
  // never pulled toward the heading — so a drift lasts through the corner
  // and grip alone, slowly, realigns the car.
  car.vx = fx * car.speed + latX * keep;
  car.vy = fy * car.speed + latY * keep;

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  // car.speed stays the FORWARD speed (what throttle and brake drive); the
  // total speed is hypot(vx, vy). Overwriting it with the total would fold
  // the slide into forward speed and inflate it every frame while drifting.

  // Track limits: soft wall at the edge, heavy drag on the grass. The wall
  // slides the car along it (killing only the outward velocity) instead of
  // crushing speed every frame, so a brush with the edge never stalls a car.
  const near = nearestSample(car.x, car.y, car.sampleIndex);
  car.sampleIndex = near.index;
  car.lateral = near.lateral;
  const half = TRACK_HALF_WIDTH;
  car.offTrack = Math.abs(near.lateral) > half;
  if (Math.abs(near.lateral) > half + 26) {
    const p = near.point;
    const nx = -Math.sin(p.angle);
    const ny = Math.cos(p.angle);
    const over = Math.abs(near.lateral) - (half + 26);
    const sign = near.lateral > 0 ? 1 : -1;
    car.x -= nx * sign * over;
    car.y -= ny * sign * over;
    // Remove the velocity component pointing into the wall, keep the rest.
    const outward = car.vx * nx * sign + car.vy * ny * sign;
    if (outward > 0) {
      car.vx -= nx * sign * outward;
      car.vy -= ny * sign * outward;
    }
    car.vx *= 0.985;
    car.vy *= 0.985;
    car.speed *= 0.985;
    if (emit) emit('wall', car);
  } else if (car.offTrack) {
    car.vx *= 1 - 0.55 * dt;
    car.vy *= 1 - 0.55 * dt;
    car.speed *= 1 - 0.55 * dt;
    if (emit && absSpeed > 200) emit('dust', car);
  }

  // Drifting: big slip angle at speed. Skid marks only for a real slide
  // (slip over ~17 degrees), so normal cornering never paints the track.
  const slipAngle = Math.abs(angleDelta(car.angle, Math.atan2(car.vy, car.vx)));
  car.drifting = absSpeed > 240 && slipAngle > 0.24;
  car.skid = car.drifting ? clamp(slipAngle * 2.2, 0.3, 1) : 0;
  if (car.drifting && emit && slipAngle > 0.3) emit('skid', car);
  if (car.drifting && emit && car.aiSeed() < 0.3) emit('smoke', car);

  // Progress along the centreline (sample steps, wrapped).
  let dIdx = near.index - car._prevIndex;
  if (dIdx > SAMPLE_COUNT / 2) dIdx -= SAMPLE_COUNT;
  if (dIdx < -SAMPLE_COUNT / 2) dIdx += SAMPLE_COUNT;
  if (Math.abs(dIdx) < SAMPLE_COUNT / 4) {
    car.progress += dIdx;
  }
  car._prevIndex = near.index;
  return near;
}

// --- AI -------------------------------------------------------------------

// How fast this driver wants to go right now, from the road ahead: brake
// early for a sharp corner, flat out on the straight. Rubber-banding nudges
// the target so the pack stays close to the player.
export function aiTargetSpeed(car, playerProgress, time) {
  const def = car.def;
  const ahead = 26 + Math.floor(Math.abs(car.speed) / 14);
  const curve = maxCurveAhead(car.sampleIndex, ahead);
  let cornerSpeed = def.topSpeed;
  if (curve > 0.0004) {
    // v = sqrt(a_lat / curvature); nerve scales the lateral g they accept.
    cornerSpeed = Math.sqrt(1500 * def.corner / curve);
  }
  let target = Math.min(def.topSpeed, cornerSpeed);
  if (playerProgress !== null) {
    const gap = playerProgress - car.progress; // >0: player ahead
    const nudge = clamp(gap * 0.004, -0.05, 0.09);
    target *= 1 + nudge;
  }
  return target;
}

export function aiInput(car, cars, playerProgress, dt, time) {
  const def = car.def;
  const look = 18 + Math.abs(car.speed) / 10;
  const target = sampleAt(car.sampleIndex + Math.floor(look));

  // Racing line: hug the inside of the next corner, drift wide before it.
  const curveAhead = curvatureAhead(car.sampleIndex, 30);
  const want = clamp(-curveAhead * 18000, -36, 36) * def.aggression;
  car.targetOffset = clamp(want, -56, 56);
  car.lineOffset = lerp(car.lineOffset, car.targetOffset, clamp(dt * 1.2, 0, 1));

  // Overtaking: if a slower car is right ahead, offset to pass it. The
  // total lateral target stays inside the asphalt (half width minus a car).
  let avoid = 0;
  for (const other of cars) {
    if (other === car || other.finished) continue;
    const gap = other.progress - car.progress;
    if (gap > 0 && gap < 90) {
      const side = other.lateral >= car.lateral ? -1 : 1;
      avoid = side * 46;
      break;
    }
  }
  const lateral = clamp(car.lineOffset + avoid, -(TRACK_HALF_WIDTH - 30), TRACK_HALF_WIDTH - 30);
  const nx = -Math.sin(target.angle);
  const ny = Math.cos(target.angle);
  const tx = target.x + nx * lateral;
  const ty = target.y + ny * lateral;
  const wantAngle = Math.atan2(ty - car.y, tx - car.x);
  const steer = clamp(angleDelta(car.angle, wantAngle) * 1.4, -0.7, 0.7);

  const targetSpeed = aiTargetSpeed(car, playerProgress, time);
  const speed = Math.abs(car.speed);
  let throttle = 0;
  let brake = 0;
  if (speed < targetSpeed) throttle = 1;
  else if (speed > targetSpeed + 24) brake = 1;
  else throttle = 0.35;

  // Unstick: if barely moving for a while, reverse briefly.
  if (speed < 30) {
    car.stuckTimer += dt;
    if (car.stuckTimer > 1.4) {
      return { steer: -steer, throttle: 0, brake: 0.7, handbrake: false, reverse: true };
    }
  } else {
    car.stuckTimer = 0;
  }
  return { steer, throttle, brake, handbrake: false, reverse: false };
}

export function resetProgressTracking(car) {
  car._prevIndex = car.sampleIndex;
  car.progress = 0;
}

export { clampIndex };
