// Petir Circuit: the track. A closed Catmull-Rom spline through control points
// shaped like a lightning bolt: one long start/finish straight, a 180-degree
// hairpin, an S-curve, a fast sweeper and a tightening chicane. The spline is
// sampled into a dense polyline; cars, laps and the minimap all read it.
import { clamp } from './util.js';

// Control points (world units, x right, y down). The loop runs clockwise.
const CONTROL = [
  [600, 1400], // start/finish straight, heading east
  [1100, 1400],
  [1850, 1380], // end of the long straight, braking zone
  [2200, 1200], // T1: turn north
  [2280, 900], // hairpin, east side
  [2100, 640], // hairpin top, now heading west
  [1700, 560],
  [1450, 760], // S-curve dips south
  [1150, 560], // S-curve back north
  [850, 700],
  [550, 900], // west side descends
  [300, 1100], // southbound leg
  [388, 1312], // closing arc: a true quarter-circle into the straight,
]; // so the last turn is spread over the arc, never a cusp at one point

export const TRACK_HALF_WIDTH = 88;
const SAMPLES_PER_SEGMENT = 48;

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Dense centreline samples: {x, y, angle, curve} where curve is signed curvature.
function buildSamples() {
  const pts = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s++) {
      pts.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  const m = pts.length;
  const samples = [];
  let length = 0;
  for (let i = 0; i < m; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % m];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const seg = Math.hypot(dx, dy);
    const prev = pts[(i - 1 + m) % m];
    const next = pts[(i + 1) % m];
    const a1 = Math.atan2(a[1] - prev[1], a[0] - prev[0]);
    const a2 = Math.atan2(next[1] - a[1], next[0] - a[0]);
    let d = a2 - a1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d <= -Math.PI) d += Math.PI * 2;
    const curve = seg > 0.001 ? d / seg : 0;
    samples.push({ x: a[0], y: a[1], angle: a2, curve, s: length });
    length += seg;
  }
  return { samples, length };
}

const { samples, length } = buildSamples();
export const TRACK_LENGTH = length;
export const SAMPLE_COUNT = samples.length;
export const START_INDEX = 0; // sample 0 sits on the start/finish straight

// World bounds of the whole circuit, for the minimap and decoration.
export const TRACK_BOUNDS = (() => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of samples) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
})();

export function sampleAt(i) {
  return samples[((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT];
}

// Nearest centreline sample to a point. A coarse grid keeps it cheap; the
// caller seeds it with the car's last index so the search stays local.
export function nearestSample(x, y, hint) {
  let best = hint;
  let bestD = Infinity;
  const window = 60;
  for (let k = -window; k <= window; k++) {
    const i = ((hint + k) % SAMPLE_COUNT + SAMPLE_COUNT) % SAMPLE_COUNT;
    const p = samples[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  // If the hint was stale (teleport / staging), fall back to a full scan.
  if (bestD > 400 * 400) {
    for (let i = 0; i < SAMPLE_COUNT; i++) {
      const p = samples[i];
      const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
  }
  const p = samples[best];
  const dx = x - p.x;
  const dy = y - p.y;
  const nx = -Math.sin(p.angle);
  const ny = Math.cos(p.angle);
  const lateral = dx * nx + dy * ny;
  return { index: best, dist: Math.sqrt(bestD), lateral, point: p };
}

// Signed curvature a few samples ahead of an index (positive = turning left).
export function curvatureAhead(index, ahead) {
  return sampleAt(index + ahead).curve;
}

// How sharp the road gets in the next `ahead` samples: the largest |curve|.
export function maxCurveAhead(index, ahead) {
  let m = 0;
  for (let k = 0; k < ahead; k += 4) {
    const c = Math.abs(sampleAt(index + k).curve);
    if (c > m) m = c;
  }
  return m;
}

// Distance along the centreline from sample `from` to sample `to` (forward).
export function forwardDistance(from, to) {
  let d = (to - from) % SAMPLE_COUNT;
  if (d < 0) d += SAMPLE_COUNT;
  return (d / SAMPLE_COUNT) * TRACK_LENGTH;
}

// Grid slot for the start: two columns, rows behind the line.
export function gridSlot(position) {
  const row = Math.floor(position / 2);
  const col = position % 2; // 0 = left, 1 = right
  const back = 26 + row * 62;
  const side = col === 0 ? -44 : 44;
  const s = sampleAt(START_INDEX);
  const nx = -Math.sin(s.angle);
  const ny = Math.cos(s.angle);
  return {
    x: s.x - Math.cos(s.angle) * back + nx * side,
    y: s.y - Math.sin(s.angle) * back + ny * side,
    angle: s.angle,
  };
}

// Corner names for the track map / HUD flavour.
export const CORNERS = [
  { index: 144, name: 'T1 PETIR' },
  { index: 192, name: 'HAIRPIN' },
  { index: 336, name: 'ULAR S' },
  { index: 432, name: 'SWEEPER' },
  { index: 480, name: 'CHICANE' },
];

export function cornerNameNear(index) {
  let best = null;
  let bestD = Infinity;
  for (const c of CORNERS) {
    let d = Math.abs(index - c.index);
    d = Math.min(d, SAMPLE_COUNT - d);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return bestD < 40 ? best.name : null;
}

export function clampIndex(i) {
  return ((i % SAMPLE_COUNT) + SAMPLE_COUNT) % SAMPLE_COUNT;
}

export { clamp };
