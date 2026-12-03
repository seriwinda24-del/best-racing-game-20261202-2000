// Petir Circuit v2 — the three circuits.
// Each track is a closed loop of control points plus a visual theme and a
// set of boost pads placed by progress fraction. Lengths are computed from
// the resampled centerline, so laps land near 20-30 seconds.
import { resampleLoop, makeRng } from "./util.js";

function buildTrack(def) {
  const shape = resampleLoop(def.control, 6);
  const pads = def.pads.map((f) => Math.floor(f * shape.pts.length));
  const rng = makeRng(def.seed);
  const decor = [];
  for (let i = 0; i < def.decorCount; i++) {
    const idx = Math.floor(rng() * shape.pts.length);
    const side = rng() > 0.5 ? 1 : -1;
    const gap = def.width / 2 + 60 + rng() * 420;
    const p = shape.pts[idx];
    const q = shape.pts[(idx + 3) % shape.pts.length];
    const nx = -(q.y - p.y);
    const ny = q.x - p.x;
    const nl = Math.hypot(nx, ny) || 1;
    decor.push({
      x: p.x + (nx / nl) * gap * side,
      y: p.y + (ny / nl) * gap * side,
      kind: Math.floor(rng() * def.decorKinds),
      s: 0.7 + rng() * 0.9,
    });
  }
  return {
    id: def.id,
    name: def.name,
    tagline: def.tagline,
    width: def.width,
    laps: 3,
    theme: def.theme,
    pts: shape.pts,
    cum: shape.cum,
    length: shape.length,
    pads,
    decor,
    difficulty: def.difficulty,
  };
}

export const TRACKS = [
  buildTrack({
    id: "petir",
    name: "PETIR NIGHT",
    tagline: "Lightning zig-zag under neon city lights",
    width: 150,
    seed: 101,
    decorCount: 90,
    decorKinds: 3,
    difficulty: "Medium",
    pads: [0.16, 0.47, 0.72, 0.93],
    theme: {
      ground: "#0d1030",
      groundAlt: "#111640",
      asphalt: "#232742",
      edge: "#e8ecff",
      curbA: "#ffcf3f",
      curbB: "#232742",
      center: "#8f96c9",
      glow: "#4d6bff",
      accent: "#ffd23f",
      sky: "#070818",
    },
    // A lightning bolt folded into a loop: fast kinks, one long sweeper.
    control: [
      { x: -900, y: -420 },
      { x: -350, y: -560 },
      { x: 150, y: -380 },
      { x: 620, y: -560 },
      { x: 950, y: -260 },
      { x: 700, y: 80 },
      { x: 980, y: 380 },
      { x: 520, y: 560 },
      { x: 60, y: 340 },
      { x: -320, y: 560 },
      { x: -850, y: 420 },
      { x: -980, y: 60 },
    ],
  }),
  buildTrack({
    id: "senja",
    name: "SENJA DUNES",
    tagline: "Golden sweepers through the desert dusk",
    width: 165,
    seed: 202,
    decorCount: 80,
    decorKinds: 3,
    difficulty: "Easy",
    pads: [0.2, 0.5, 0.78],
    theme: {
      ground: "#3a2410",
      groundAlt: "#452c14",
      asphalt: "#4a4038",
      edge: "#ffe9c4",
      curbA: "#ff8c42",
      curbB: "#4a4038",
      center: "#d8c49a",
      glow: "#ff9e3d",
      accent: "#ffb347",
      sky: "#2b1608",
    },
    // Wide flowing S-curves: the fastest lap of the three.
    control: [
      { x: -1000, y: -300 },
      { x: -500, y: -520 },
      { x: 100, y: -420 },
      { x: 700, y: -540 },
      { x: 1050, y: -180 },
      { x: 800, y: 220 },
      { x: 1000, y: 480 },
      { x: 400, y: 560 },
      { x: -100, y: 320 },
      { x: -600, y: 540 },
      { x: -1050, y: 300 },
      { x: -900, y: -80 },
    ],
  }),
  buildTrack({
    id: "es",
    name: "ES FROST",
    tagline: "Ice chicane and a hairpin that bites",
    width: 138,
    seed: 303,
    decorCount: 110,
    decorKinds: 3,
    difficulty: "Hard",
    pads: [0.14, 0.38, 0.62, 0.86],
    theme: {
      ground: "#0e2233",
      groundAlt: "#122a3f",
      asphalt: "#2c3e50",
      edge: "#dff4ff",
      curbA: "#7fe3ff",
      curbB: "#2c3e50",
      center: "#a8c8dc",
      glow: "#6fd8ff",
      accent: "#9beaff",
      sky: "#081420",
    },
    // Tight chicane, a hairpin, then a short straight to recover.
    control: [
      { x: -850, y: -350 },
      { x: -400, y: -480 },
      { x: -80, y: -280 },
      { x: 280, y: -480 },
      { x: 700, y: -320 },
      { x: 900, y: 40 },
      { x: 620, y: 320 },
      { x: 850, y: 520 },
      { x: 300, y: 540 },
      { x: -80, y: 300 },
      { x: -500, y: 520 },
      { x: -950, y: 240 },
    ],
  }),
];

export function trackById(id) {
  return TRACKS.find((t) => t.id === id) || TRACKS[0];
}
