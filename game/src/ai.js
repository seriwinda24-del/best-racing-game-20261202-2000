// Petir Circuit v2 — rival drivers.
// Each rival follows the racing line with its own lateral offset and a
// corner-speed sense, then a rubber band keeps the field close: a rival
// far ahead eases off, one far behind finds extra pace. Rivals also spend
// nitro on straights, so boost is not a player-only trick.
import { clamp, angleDiff, headingAt, cornerAhead } from "./util.js";

export function makeRival(seed) {
  return {
    line: (seed % 5) * 0.22 - 0.44,
    wobble: seed * 0.37,
    patience: 0.5 + (seed % 7) * 0.09,
  };
}

// Returns a control object { up, down, left, right, boost } for this rival.
export function driveRival(car, brain, track, player, dt, elapsed) {
  const pts = track.pts;
  const n = pts.length;
  const ahead = (car.seg + 26) % n;
  const tx = pts[ahead].x;
  const ty = pts[ahead].y;
  // Aim at a point on the racing line, offset sideways by this rival's
  // preferred line plus a slow weave so rivals do not stack perfectly.
  const h = headingAt(track, ahead);
  const weave = Math.sin(elapsed * 0.6 + brain.wobble) * 14;
  const lat = (brain.line * track.width * 0.55 + weave) * -1;
  const gx = tx + Math.cos(h + Math.PI / 2) * lat;
  const gy = ty + Math.sin(h + Math.PI / 2) * lat;
  const want = Math.atan2(gy - car.y, gx - car.x);
  const turn = angleDiff(car.angle, want);
  const ctl = { up: true, down: false, left: false, right: false, boost: false };

  // Brake for the corner ahead: the tighter it is, the earlier we lift.
  const corner = cornerAhead(track, car.seg, 30);
  const myTop = car.def.top * (1 + rubberBand(car, player));
  const cornerSpeed = clamp(430 - corner * 3400, 210, 430);
  const target = Math.min(myTop, cornerSpeed);
  if (car.speed > target + 25) {
    ctl.up = false;
    ctl.down = car.speed > target + 90;
  }
  if (turn < -0.1) ctl.left = true;
  else if (turn > 0.1) ctl.right = true;
  // Spend nitro on a straight when the tank is full and we are behind.
  if (car.nitro > 85 && corner < 0.012 && car.speed > 240 && car.dist < player.dist + 120) {
    ctl.boost = true;
  }
  return ctl;
}

// Rubber band in fractions of top speed: +22% when far behind the player,
// -15% when far ahead. Player progress is the reference.
function rubberBand(car, player) {
  if (!player) return 0;
  const gap = player.dist - car.dist;
  return clamp(gap / 1800, -0.15, 0.22);
}
