// Render: everything the player sees. The static world (grass, trees,
// grandstands, asphalt, curbs, start line, corner names) is painted once
// onto an offscreen canvas; each frame draws the visible slice of it, then
// skid marks, particles, the six cars (each with its own silhouette), and
// the HUD: lap counter, speed readout, position, times and a minimap that
// shows the whole lightning-shaped circuit at a glance.
import { clamp, lerp, mulberry32 } from './util.js';
import {
  TRACK_HALF_WIDTH, SAMPLE_COUNT, sampleAt, TRACK_BOUNDS, TRACK_LENGTH,
  cornerNameNear,
} from './track.js';
import { TOTAL_LAPS, PHASE, LIGHT_STEPS, formatTime, formatGap, playerPosition, gapToAhead } from './race.js';
import { CAR_LENGTH, CAR_WIDTH } from './cars.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const WORLD_W = 2600;
const WORLD_H = 1800;
const WORLD_OX = 60;
const WORLD_OY = 60;

// --- static background -----------------------------------------------------

function trackPath(ctx) {
  ctx.beginPath();
  for (let i = 0; i <= SAMPLE_COUNT; i++) {
    const p = sampleAt(i % SAMPLE_COUNT);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function buildBackground() {
  const cv = document.createElement('canvas');
  cv.width = WORLD_W + WORLD_OX * 2;
  cv.height = WORLD_H + WORLD_OY * 2;
  const ctx = cv.getContext('2d');
  ctx.translate(WORLD_OX, WORLD_OY);
  const rnd = mulberry32(20261202);

  // Grass.
  ctx.fillStyle = '#2e6b34';
  ctx.fillRect(-WORLD_OX, -WORLD_OY, cv.width, cv.height);
  for (let i = 0; i < 900; i++) {
    const x = rnd() * WORLD_W;
    const y = rnd() * WORLD_H;
    const r = 12 + rnd() * 46;
    ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)';
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.6, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  // Mown stripes across the infield.
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < WORLD_W; x += 160) {
    ctx.fillRect(x, 0, 80, WORLD_H);
  }

  // Gravel runoff outside the hairpin and T1.
  for (const [cx, cy, r] of [[2230, 1080, 190], [2280, 800, 150], [1500, 700, 130]]) {
    ctx.fillStyle = '#8a7d5f';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    for (let i = 0; i < 40; i++) {
      ctx.beginPath();
      ctx.arc(cx + (rnd() - 0.5) * r * 1.8, cy + (rnd() - 0.5) * r * 1.8, 3 + rnd() * 7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Trees, kept clear of the asphalt.
  for (let i = 0; i < 90; i++) {
    const x = rnd() * WORLD_W;
    const y = rnd() * WORLD_H;
    let clear = true;
    for (let s = 0; s < SAMPLE_COUNT; s += 8) {
      const p = sampleAt(s);
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy < (TRACK_HALF_WIDTH + 110) * (TRACK_HALF_WIDTH + 110)) {
        clear = false;
        break;
      }
    }
    if (!clear) continue;
    const r = 14 + rnd() * 16;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(x + 5, y + 7, r, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = rnd() < 0.5 ? '#1d4d24' : '#27632d';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.beginPath();
    ctx.arc(x - r * 0.25, y - r * 0.3, r * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Grandstand beside the start/finish straight.
  ctx.fillStyle = '#3f4a5a';
  ctx.fillRect(700, 1560, 700, 90);
  ctx.fillStyle = '#5b6b82';
  for (let i = 0; i < 14; i++) ctx.fillRect(710 + i * 49, 1572, 40, 66);
  ctx.fillStyle = '#e8e8e8';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PETIR GRANDSTAND', 1050, 1600);

  // Curbs: a dashed red/white band slightly wider than the asphalt.
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  trackPath(ctx);
  ctx.strokeStyle = '#d43d2a';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 12;
  ctx.setLineDash([34, 34]);
  ctx.stroke();
  ctx.strokeStyle = '#f2f2f2';
  ctx.lineDashOffset = 34;
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;

  // Asphalt.
  trackPath(ctx);
  ctx.strokeStyle = '#3a3f46';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2;
  ctx.stroke();
  trackPath(ctx);
  ctx.strokeStyle = '#41464f';
  ctx.lineWidth = TRACK_HALF_WIDTH * 2 - 16;
  ctx.stroke();

  // Rubbered-in racing line: darker arcs through the corners.
  trackPath(ctx);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 26;
  ctx.setLineDash([90, 260]);
  ctx.lineDashOffset = 40;
  ctx.stroke();
  ctx.setLineDash([]);

  // Centre dashes.
  trackPath(ctx);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 4;
  ctx.setLineDash([26, 34]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Edge lines.
  trackPath(ctx);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Start/finish: a checkered band across the straight.
  const s = sampleAt(0);
  const fx = Math.cos(s.angle);
  const fy = Math.sin(s.angle);
  const nx = -fy;
  const ny = fx;
  const cell = TRACK_HALF_WIDTH * 2 / 8;
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 8; col++) {
      ctx.fillStyle = (row + col) % 2 === 0 ? '#111111' : '#f5f5f5';
      const cx = s.x + fx * (row * 14 - 14) + nx * (-TRACK_HALF_WIDTH + col * cell);
      const cy = s.y + fy * (row * 14 - 14) + ny * (-TRACK_HALF_WIDTH + col * cell);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(s.angle);
      ctx.fillRect(0, 0, 14, cell);
      ctx.restore();
    }
  }

  // Braking boards before the hairpin.
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.textAlign = 'center';
  for (const [idx, label] of [[150, '100'], [168, '50']]) {
    const p = sampleAt(idx);
    const bx = p.x - Math.sin(p.angle) * (TRACK_HALF_WIDTH + 34);
    const by = p.y + Math.cos(p.angle) * (TRACK_HALF_WIDTH + 34);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(bx - 26, by - 20, 52, 40);
    ctx.fillStyle = '#111111';
    ctx.fillText(label, bx, by + 11);
  }

  // Corner names painted on the grass, on the OUTSIDE of each corner.
  ctx.font = 'bold 34px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  const names = [[144, 'T1 PETIR'], [192, 'HAIRPIN'], [336, 'ULAR S'], [432, 'SWEEPER'], [480, 'CHICANE']];
  for (const [idx, name] of names) {
    const p = sampleAt(idx);
    const out = p.curve >= 0 ? 1 : -1; // outside = away from the turn
    const lx = p.x + Math.sin(p.angle) * out * 230;
    const ly = p.y - Math.cos(p.angle) * out * 230;
    ctx.fillText(name, lx, ly);
  }

  // Tyre stacks guarding the hairpin outside.
  for (let i = 0; i < 7; i++) {
    const p = sampleAt(196 + i * 3);
    const tx = p.x - Math.sin(p.angle) * (TRACK_HALF_WIDTH + 22);
    const ty = p.y + Math.cos(p.angle) * (TRACK_HALF_WIDTH + 22);
    ctx.fillStyle = '#151515';
    ctx.beginPath();
    ctx.arc(tx, ty, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c62828';
    ctx.beginPath();
    ctx.arc(tx, ty, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  return cv;
}

let background = null;
export function getBackground() {
  if (!background) background = buildBackground();
  return background;
}

// --- cars ------------------------------------------------------------------

function drawCarBody(ctx, car) {
  const def = car.def;
  const L = CAR_LENGTH;
  const W = CAR_WIDTH;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle);

  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(3, 4, L * 0.55, W * 0.62, 0, 0, Math.PI * 2);
  ctx.fill();

  // Wheels.
  ctx.fillStyle = '#0d0d0d';
  const wheelW = 12;
  const wheelH = 6;
  for (const [wx, wy] of [[-L * 0.32, -W / 2 - 2], [-L * 0.32, W / 2 - 4], [L * 0.3, -W / 2 - 2], [L * 0.3, W / 2 - 4]]) {
    ctx.fillRect(wx - wheelW / 2, wy, wheelW, wheelH);
  }

  // Body silhouette, one per shape.
  ctx.fillStyle = def.color;
  ctx.strokeStyle = def.dark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  if (def.body === 'open') {
    // Open-wheel: narrow nose, wide cockpit, big rear wing.
    ctx.moveTo(L / 2, 0);
    ctx.lineTo(L * 0.28, -W * 0.28);
    ctx.lineTo(-L * 0.1, -W * 0.32);
    ctx.lineTo(-L * 0.42, -W * 0.26);
    ctx.lineTo(-L / 2, -W * 0.18);
    ctx.lineTo(-L / 2, W * 0.18);
    ctx.lineTo(-L * 0.42, W * 0.26);
    ctx.lineTo(-L * 0.1, W * 0.32);
    ctx.lineTo(L * 0.28, W * 0.28);
    ctx.closePath();
  } else if (def.body === 'wedge') {
    ctx.moveTo(L / 2, 0);
    ctx.lineTo(L * 0.18, -W * 0.5);
    ctx.lineTo(-L * 0.42, -W * 0.46);
    ctx.lineTo(-L / 2, -W * 0.3);
    ctx.lineTo(-L / 2, W * 0.3);
    ctx.lineTo(-L * 0.42, W * 0.46);
    ctx.lineTo(L * 0.18, W * 0.5);
    ctx.closePath();
  } else if (def.body === 'sleek') {
    ctx.moveTo(L / 2, 0);
    ctx.quadraticCurveTo(L * 0.2, -W * 0.55, -L * 0.3, -W * 0.42);
    ctx.quadraticCurveTo(-L / 2, -W * 0.2, -L / 2, 0);
    ctx.quadraticCurveTo(-L / 2, W * 0.2, -L * 0.3, W * 0.42);
    ctx.quadraticCurveTo(L * 0.2, W * 0.55, L / 2, 0);
  } else {
    // boxy
    ctx.moveTo(L * 0.46, -W * 0.32);
    ctx.lineTo(L / 2, 0);
    ctx.lineTo(L * 0.46, W * 0.32);
    ctx.lineTo(-L * 0.42, W * 0.42);
    ctx.lineTo(-L / 2, W * 0.3);
    ctx.lineTo(-L / 2, -W * 0.3);
    ctx.lineTo(-L * 0.42, -W * 0.42);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Rear wing.
  const wingW = def.wing === 'big' ? 8 : def.wing === 'mid' ? 6 : 4;
  ctx.fillStyle = def.dark;
  ctx.fillRect(-L / 2 - 2, -W / 2 - 2, wingW, W + 4);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.fillRect(-L / 2 - 2, -W / 2 - 2, 2, W + 4);

  // Cockpit + nose stripe.
  ctx.fillStyle = '#101418';
  ctx.beginPath();
  ctx.ellipse(L * 0.05, 0, 9, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(L * 0.18, -2, L * 0.26, 4);

  // Number.
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 13px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.index + 1), -L * 0.22, 0);
  ctx.restore();
}

// --- HUD helpers -----------------------------------------------------------

function panel(ctx, x, y, w, h, alpha = 0.72) {
  ctx.fillStyle = `rgba(8,12,18,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawMinimap(ctx, race, x, y, w, h) {
  panel(ctx, x, y, w, h, 0.78);
  const b = TRACK_BOUNDS;
  const pad = 14;
  const sx = (w - pad * 2) / (b.maxX - b.minX);
  const sy = (h - pad * 2 - 16) / (b.maxY - b.minY);
  const s = Math.min(sx, sy);
  const ox = x + pad + ((w - pad * 2) - (b.maxX - b.minX) * s) / 2;
  const oy = y + pad + ((h - pad * 2 - 16) - (b.maxY - b.minY) * s) / 2;
  const px = (wx) => ox + (wx - b.minX) * s;
  const py = (wy) => oy + (wy - b.minY) * s;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(px(sampleAt(0).x), py(sampleAt(0).y));
  for (let i = 1; i <= SAMPLE_COUNT; i += 2) {
    const p = sampleAt(i % SAMPLE_COUNT);
    ctx.lineTo(px(p.x), py(p.y));
  }
  ctx.closePath();
  ctx.strokeStyle = '#9aa3ad';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#3a3f46';
  ctx.lineWidth = 3;
  ctx.stroke();
  // Start line tick.
  const st = sampleAt(0);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(px(st.x) - 4, py(st.y));
  ctx.lineTo(px(st.x) + 4, py(st.y));
  ctx.stroke();
  // Cars, player on top with a white ring.
  const order = [...race.cars].sort((a, c) => (a.def.player ? 1 : 0) - (c.def.player ? 1 : 0));
  for (const car of order) {
    ctx.fillStyle = car.def.color;
    ctx.beginPath();
    ctx.arc(px(car.x), py(car.y), car.def.player ? 5 : 3.5, 0, Math.PI * 2);
    ctx.fill();
    if (car.def.player) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = 'bold 11px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('PETIR CIRCUIT', x + 10, y + h - 6);
}

// --- main frame ------------------------------------------------------------

export function drawFrame(ctx, race, fx, input, time) {
  const player = race.player;
  const zoom = race.shotZoom || clamp(lerp(0.68, 0.54, clamp(Math.abs(player.speed) / 640, 0, 1)), 0.5, 0.72);
  const camX = clamp(player.x, VIEW_W / 2 / zoom, WORLD_W + WORLD_OX * 2 - VIEW_W / 2 / zoom);
  const camY = clamp(player.y, VIEW_H / 2 / zoom, WORLD_H + WORLD_OY * 2 - VIEW_H / 2 / zoom);

  ctx.save();
  ctx.clearRect(0, 0, VIEW_W, VIEW_H);
  ctx.scale(zoom, zoom);
  ctx.translate(VIEW_W / 2 / zoom - camX, VIEW_H / 2 / zoom - camY);

  // Static world.
  ctx.drawImage(getBackground(), -WORLD_OX, -WORLD_OY);

  // Skid marks (dark, fading).
  for (const m of fx.skids) {
    ctx.strokeStyle = `rgba(12,12,14,${m.alpha * 0.55})`;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2, m.y2);
    ctx.stroke();
  }

  // Particles.
  for (const p of fx.particles) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.kind === 'smoke'
      ? `rgba(230,230,230,${a * 0.4})`
      : `rgba(190,170,130,${a * 0.5})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r * (1 + (1 - a) * 1.6), 0, Math.PI * 2);
    ctx.fill();
  }

  // Cars, player last (on top).
  const drawOrder = [...race.cars].sort((a, b) => (a.def.player ? 1 : 0) - (b.def.player ? 1 : 0));
  for (const car of drawOrder) {
    drawCarBody(ctx, car);
    if (!car.def.player) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = 'bold 13px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(car.def.name, car.x, car.y - 30);
    }
  }
  // Player marker chevron.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(player.x, player.y - 34);
  ctx.lineTo(player.x - 8, player.y - 46);
  ctx.lineTo(player.x + 8, player.y - 46);
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // Speed lines at the screen edge when flat out.
  const speedNorm = clamp(Math.abs(player.speed) / 640, 0, 1);
  if (speedNorm > 0.72 && race.phase === PHASE.RACING) {
    ctx.save();
    ctx.strokeStyle = `rgba(255,255,255,${(speedNorm - 0.72) * 1.4})`;
    ctx.lineWidth = 2;
    const rnd = mulberry32(Math.floor(time * 24) + 7);
    for (let i = 0; i < 14; i++) {
      const edge = rnd();
      const along = rnd() * VIEW_H;
      const len = 30 + rnd() * 60;
      ctx.beginPath();
      if (edge < 0.5) {
        ctx.moveTo(0, along);
        ctx.lineTo(len, along);
      } else {
        ctx.moveTo(VIEW_W, along);
        ctx.lineTo(VIEW_W - len, along);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawHud(ctx, race, input, time);
}

function drawHud(ctx, race, input, time) {
  const player = race.player;
  const phase = race.phase;
  ctx.textBaseline = 'alphabetic';

  // Top-left: lap + times.
  panel(ctx, 16, 14, 208, 96);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px Arial, sans-serif';
  ctx.textAlign = 'left';
  const lapText = phase === PHASE.MENU ? `LAP -/${TOTAL_LAPS}` : `LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
  ctx.fillText(lapText, 30, 48);
  ctx.font = '15px Arial, sans-serif';
  ctx.fillStyle = '#c7d0da';
  const cur = phase === PHASE.RACING || phase === PHASE.FINISHED ? race.time - player.lapStart : 0;
  ctx.fillText(`LAP  ${formatTime(cur)}`, 30, 74);
  ctx.fillText(`BEST ${formatTime(player.bestLapTime || race.bestLapEver)}`, 30, 96);

  // Top-centre: position.
  const pos = playerPosition(race);
  panel(ctx, VIEW_W / 2 - 78, 14, 156, 96);
  ctx.textAlign = 'center';
  ctx.fillStyle = pos === 1 ? '#facc15' : '#ffffff';
  ctx.font = 'bold 40px Arial, sans-serif';
  ctx.fillText(`P${pos}`, VIEW_W / 2, 58);
  ctx.fillStyle = '#c7d0da';
  ctx.font = '15px Arial, sans-serif';
  ctx.fillText(`of 6  •  ${pos === 1 ? 'LEADER' : formatGap(gapToAhead(race)) + ' ahead'}`, VIEW_W / 2, 84);
  if (race.lapFlash > 0) {
    ctx.fillStyle = `rgba(250,204,21,${0.5 + 0.5 * Math.sin(time * 10)})`;
    ctx.font = 'bold 16px Arial, sans-serif';
    ctx.fillText('FINAL LAP', VIEW_W / 2, 106 + 0);
  }

  // Top-right: speed.
  panel(ctx, VIEW_W - 224, 14, 208, 96);
  const kmh = Math.round(Math.abs(player.speed) * 0.5);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 44px Arial, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(kmh), VIEW_W - 66, 62);
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillStyle = '#c7d0da';
  ctx.fillText('km/h', VIEW_W - 30, 62);
  // Speed bar.
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(VIEW_W - 208, 78, 176, 10);
  ctx.fillStyle = kmh > 260 ? '#ef4444' : kmh > 180 ? '#facc15' : '#22d3ee';
  ctx.fillRect(VIEW_W - 208, 78, 176 * clamp(kmh / 320, 0, 1), 10);
  ctx.fillStyle = '#c7d0da';
  ctx.font = '13px Arial, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(player.offTrack ? 'OFF TRACK — SLOW' : player.drifting ? 'DRIFT!' : '', VIEW_W - 208, 104);

  // Bottom-left: minimap.
  drawMinimap(ctx, race, 16, VIEW_H - 158, 216, 142);

  // Bottom-right: controls hint (racing only).
  if (phase === PHASE.RACING || phase === PHASE.COUNTDOWN) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '13px Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('WASD / Arrows drive  •  SPACE drift  •  P pause  •  M mute', VIEW_W - 16, VIEW_H - 16);
  }

  // Countdown lights.
  if (phase === PHASE.COUNTDOWN) {
    const cx = VIEW_W / 2;
    const cy = 170;
    panel(ctx, cx - 120, cy - 46, 240, 92, 0.8);
    for (let i = 0; i < LIGHT_STEPS; i++) {
      const lit = i < race.lights;
      ctx.fillStyle = lit ? '#ef4444' : '#3f1d1d';
      ctx.beginPath();
      ctx.arc(cx - 70 + i * 70, cy, 26, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.fillStyle = 'rgba(239,68,68,0.35)';
        ctx.beginPath();
        ctx.arc(cx - 70 + i * 70, cy, 33, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LIGHTS OUT — GO ON GREEN', cx, cy + 68);
  }

  // Centre message.
  if (race.message && phase === PHASE.RACING) {
    ctx.save();
    ctx.font = 'bold 54px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(race.message, VIEW_W / 2 + 3, 303);
    ctx.fillStyle = '#facc15';
    ctx.fillText(race.message, VIEW_W / 2, 300);
    ctx.restore();
  }

  // Corner callout when approaching a named corner.
  if (phase === PHASE.RACING) {
    const name = cornerNameNear(player.sampleIndex);
    if (name) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.font = 'bold 15px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`▸ ${name}`, VIEW_W / 2, VIEW_H - 34);
    }
  }
}

// --- screens ---------------------------------------------------------------

export function menuButtons() {
  return {
    start: { x: VIEW_W / 2 - 150, y: 480, w: 300, h: 64 },
  };
}

export function drawMenu(ctx, race, input, time) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,16,0.72)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#facc15';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.fillText('MAKE.FUN  •  ORIGINAL ARCADE RACER', VIEW_W / 2, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px Arial, sans-serif';
  ctx.fillText('PETIR CIRCUIT', VIEW_W / 2, 178);
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 24px Arial, sans-serif';
  ctx.fillText('3 LAPS  •  6 CARS  •  ONE LIGHTNING TRACK', VIEW_W / 2, 216);

  // The field.
  ctx.font = '16px Arial, sans-serif';
  const rows = [
    ['VOLT', '#22d3ee', 'YOU — balanced, big rear wing'],
    ['KOMET', '#ef4444', 'fastest on the straight, brakes late'],
    ['ANGIN', '#4ade80', 'nimble in the corners, slow on top'],
    ['KILAT', '#facc15', 'aggressive overtaker'],
    ['BATU', '#fb923c', 'heavy late-braker'],
    ['SENJA', '#c084fc', 'steady, never makes a mistake'],
  ];
  let y = 258;
  for (const [name, color, desc] of rows) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(VIEW_W / 2 - 235, y - 5, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.font = 'bold 17px Arial, sans-serif';
    ctx.fillText(name, VIEW_W / 2 - 218, y);
    ctx.fillStyle = '#c7d0da';
    ctx.font = '15px Arial, sans-serif';
    ctx.fillText(desc, VIEW_W / 2 - 118, y);
    y += 30;
  }

  // Start button.
  const b = menuButtons().start;
  const hover = input.mouse.x >= b.x && input.mouse.x <= b.x + b.w
    && input.mouse.y >= b.y && input.mouse.y <= b.y + b.h;
  ctx.fillStyle = hover ? '#fde047' : '#facc15';
  ctx.beginPath();
  ctx.roundRect(b.x, b.y, b.w, b.h, 12);
  ctx.fill();
  ctx.fillStyle = '#111111';
  ctx.font = 'bold 26px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('▶  START RACE', VIEW_W / 2, b.y + 42);

  ctx.fillStyle = '#c7d0da';
  ctx.font = '15px Arial, sans-serif';
  ctx.fillText('W / ↑ accelerate   •   S / ↓ brake   •   ← → steer   •   SPACE drift   •   Enter also starts', VIEW_W / 2, 578);
  ctx.fillText('Brake early for the hairpin. The field stays close — fight for every place.', VIEW_W / 2, 604);
  ctx.restore();
}

export function resultButtons() {
  return {
    restart: { x: VIEW_W / 2 - 310, y: 588, w: 290, h: 56 },
    menu: { x: VIEW_W / 2 + 20, y: 588, w: 290, h: 56 },
  };
}

export function drawResults(ctx, race, input, time) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,16,0.78)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  const pos = playerPosition(race);
  ctx.fillStyle = pos === 1 ? '#facc15' : '#ffffff';
  ctx.font = 'bold 56px Arial, sans-serif';
  ctx.fillText(pos === 1 ? '🏆 YOU WIN!' : `FINISH — P${pos} OF 6`, VIEW_W / 2, 96);
  ctx.fillStyle = '#c7d0da';
  ctx.font = '18px Arial, sans-serif';
  ctx.fillText(`Winner: ${race.winnerName}   •   Your best lap ${formatTime(race.player.bestLapTime)}`, VIEW_W / 2, 128);

  // Results table.
  const x0 = VIEW_W / 2 - 330;
  const y0 = 168;
  panel(ctx, x0, y0, 660, 380, 0.85);
  ctx.font = 'bold 15px Arial, sans-serif';
  ctx.fillStyle = '#8b98a5';
  ctx.textAlign = 'left';
  ctx.fillText('POS', x0 + 24, y0 + 30);
  ctx.fillText('DRIVER', x0 + 110, y0 + 30);
  ctx.fillText('BEST LAP', x0 + 330, y0 + 30);
  ctx.fillText('TOTAL / GAP', x0 + 480, y0 + 30);
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  ctx.beginPath();
  ctx.moveTo(x0 + 16, y0 + 42);
  ctx.lineTo(x0 + 644, y0 + 42);
  ctx.stroke();

  const rows = race.results || [];
  let y = y0 + 78;
  rows.forEach((r, i) => {
    ctx.fillStyle = r.player ? '#facc15' : '#ffffff';
    ctx.font = 'bold 20px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`P${r.pos}`, x0 + 24, y);
    ctx.fillStyle = r.color;
    ctx.beginPath();
    ctx.arc(x0 + 88, y - 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = r.player ? '#facc15' : '#ffffff';
    ctx.font = 'bold 19px Arial, sans-serif';
    ctx.fillText(r.name + (r.player ? '  (YOU)' : ''), x0 + 110, y);
    ctx.font = '17px Arial, sans-serif';
    ctx.fillStyle = '#c7d0da';
    ctx.fillText(formatTime(r.best), x0 + 330, y);
    const gap = i === 0 ? formatTime(r.total) : (r.total ? formatGap(r.total - rows[0].total) : `LAP ${r.laps}/${TOTAL_LAPS}`);
    ctx.fillText(gap, x0 + 480, y);
    y += 46;
  });

  const btns = resultButtons();
  for (const [key, b] of Object.entries(btns)) {
    const hover = input.mouse.x >= b.x && input.mouse.x <= b.x + b.w
      && input.mouse.y >= b.y && input.mouse.y <= b.y + b.h;
    ctx.fillStyle = key === 'restart' ? (hover ? '#fde047' : '#facc15') : (hover ? '#3a4552' : '#2a333f');
    ctx.beginPath();
    ctx.roundRect(b.x, b.y, b.w, b.h, 12);
    ctx.fill();
    ctx.fillStyle = key === 'restart' ? '#111111' : '#ffffff';
    ctx.font = 'bold 22px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(key === 'restart' ? '↻  RACE AGAIN  (R)' : 'MENU  (Esc)', b.x + b.w / 2, b.y + 37);
  }
  ctx.restore();
}

export function drawPaused(ctx) {
  ctx.save();
  ctx.fillStyle = 'rgba(6,10,16,0.6)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px Arial, sans-serif';
  ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
  ctx.fillStyle = '#c7d0da';
  ctx.font = '18px Arial, sans-serif';
  ctx.fillText('P to resume  •  R to restart  •  Esc for menu', VIEW_W / 2, VIEW_H / 2 + 30);
  ctx.restore();
}

export { TRACK_LENGTH };
