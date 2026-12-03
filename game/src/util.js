// Petir Circuit v2 — small math + track-shape helpers.
// Every helper here is written for this game only: no library, no copied code.
export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function angleDiff(a, b) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function dist2(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return dx * dx + dy * dy;
}

// Deterministic seeded random (mulberry32) so menus, decor and shot
// states render the same way on every load.
export function makeRng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Catmull-Rom through closed control points, resampled to exact `step`
// spacing along the path. Returns { pts, cum, length } where consecutive
// points are `step` apart, so index deltas convert to distance directly.
export function resampleLoop(control, step) {
  const n = control.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n];
    const p1 = control[i];
    const p2 = control[(i + 1) % n];
    const p3 = control[(i + 2) % n];
    for (let t = 0; t < 1; t += 0.02) {
      const t2 = t * t;
      const t3 = t2 * t;
      raw.push({
        x:
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  // Walk the dense samples, emitting a point every `step` units so index
  // deltas convert to distance directly.
  const pts = [{ x: raw[0].x, y: raw[0].y }];
  const cum = [0];
  let total = 0;
  let distSince = 0;
  for (let i = 1; i <= raw.length; i++) {
    let ax = raw[i - 1].x;
    let ay = raw[i - 1].y;
    const bx = raw[i % raw.length].x;
    const by = raw[i % raw.length].y;
    let seg = Math.hypot(bx - ax, by - ay);
    total += seg;
    while (distSince + seg >= step) {
      const need = step - distSince;
      const f = seg === 0 ? 0 : need / seg;
      const px = ax + (bx - ax) * f;
      const py = ay + (by - ay) * f;
      pts.push({ x: px, y: py });
      cum.push(cum[cum.length - 1] + step);
      ax = px;
      ay = py;
      seg -= need;
      distSince = 0;
    }
    distSince += seg;
  }
  return { pts, cum, length: total };
}

// Nearest resampled point to (x, y), searching a window around a hint
// index first (cars move continuously) and falling back to a full scan.
export function nearestPoint(track, x, y, hint) {
  const pts = track.pts;
  const n = pts.length;
  let best = hint >= 0 ? hint : 0;
  let bestD = Infinity;
  const scan = (from, to) => {
    for (let i = from; i < to; i++) {
      const idx = ((i % n) + n) % n;
      const d = dist2(x, y, pts[idx].x, pts[idx].y);
      if (d < bestD) {
        bestD = d;
        best = idx;
      }
    }
  };
  if (hint >= 0) {
    scan(hint - 60, hint + 60);
    if (bestD > 400 * 400) scan(0, n);
  } else {
    scan(0, n);
  }
  return best;
}

// Heading of the centerline at resampled index i (radians).
export function headingAt(track, i) {
  const pts = track.pts;
  const n = pts.length;
  const a = pts[((i - 1 + n) % n)];
  const b = pts[(i + 1) % n];
  return Math.atan2(b.y - a.y, b.x - a.x);
}

// Curvature ahead of index i: average absolute heading change over the
// next `look` points. 0 = straight, higher = tighter corner.
export function cornerAhead(track, i, look) {
  const n = track.pts.length;
  let sum = 0;
  let prev = headingAt(track, i);
  for (let k = 1; k <= look; k++) {
    const h = headingAt(track, i + k);
    sum += Math.abs(angleDiff(prev, h));
    prev = h;
  }
  return sum / look;
}
