// Petir Circuit v2 — all canvas drawing: world, cars, HUD, menus.
// No text is ever drawn in world space except car tags that travel with
// the camera, so nothing can clip at the frame edge.
import { clamp, headingAt } from "./util.js";
import { TRACKS } from "./tracks.js";
import { CARS } from "./cars.js";
import { TOTAL_LAPS } from "./race.js";

const W = 1280;
const H = 720;

function fmtTime(t) {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ":" + (s < 10 ? "0" : "") + s.toFixed(2);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext("2d");
    this.particles = [];
    this.mapCache = new Map();
  }

  minimapBox(track) {
    if (this.mapCache.has(track.id)) return this.mapCache.get(track.id);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of track.pts) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const box = { minX, minY, maxX, maxY };
    this.mapCache.set(track.id, box);
    return box;
  }

  draw(race, input, dt) {
    const ctx = this.ctx;
    input.beginDraw();
    this.updateParticles(dt);
    ctx.clearRect(0, 0, W, H);
    if (race.state === "menu") {
      this.drawMenu(race, input);
      return;
    }
    this.drawWorld(race);
    this.drawHud(race, input);
    if (race.state === "countdown") this.drawCountdown(race);
    if (race.state === "finish") this.drawFinish(race, input);
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += dt * 14;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    if (this.particles.length > 240) this.particles.splice(0, this.particles.length - 240);
  }

  spawnSmoke(x, y) {
    this.particles.push({ x, y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, r: 6, life: 0.7, kind: "smoke" });
  }

  spawnFlame(x, y, a) {
    this.particles.push({ x, y, vx: -Math.cos(a) * 120, vy: -Math.sin(a) * 120, r: 9, life: 0.28, kind: "flame" });
  }

  drawWorld(race) {
    const ctx = this.ctx;
    const track = race.track;
    const th = track.theme;
    const p = race.player();
    const zoom = 0.82;
    const look = 90;
    const cx = p.x + Math.cos(p.angle) * look;
    const cy = p.y + Math.sin(p.angle) * look;
    const shx = race.shake > 0 ? (Math.random() - 0.5) * race.shake * 22 : 0;
    const shy = race.shake > 0 ? (Math.random() - 0.5) * race.shake * 22 : 0;
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cx + shx, -cy + shy);
    // Ground.
    ctx.fillStyle = th.ground;
    ctx.fillRect(cx - W, cy - H, W * 2, H * 2);
    // Trackside decor (deterministic per track).
    for (const d of track.decor) {
      this.drawDecor(d, th);
    }
    // Asphalt.
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.beginPath();
    track.pts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = th.asphalt;
    ctx.lineWidth = track.width;
    ctx.stroke();
    // Curbs: alternating ticks along both edges.
    const n = track.pts.length;
    for (let i = 0; i < n; i += 7) {
      const pt = track.pts[i];
      const h = headingAt(track, i);
      const nx = Math.cos(h + Math.PI / 2);
      const ny = Math.sin(h + Math.PI / 2);
      const col = (i / 7) % 2 === 0 ? th.curbA : th.curbB;
      ctx.fillStyle = col;
      for (const s of [-1, 1]) {
        const ex = pt.x + nx * s * (track.width / 2 - 4);
        const ey = pt.y + ny * s * (track.width / 2 - 4);
        ctx.save();
        ctx.translate(ex, ey);
        ctx.rotate(h);
        ctx.fillRect(-9, -4, 18, 8);
        ctx.restore();
      }
    }
    // Center dashes.
    ctx.beginPath();
    track.pts.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = th.center;
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 34]);
    ctx.globalAlpha = 0.7;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    // Start / finish checker line.
    const s0 = track.pts[0];
    const sh = headingAt(track, 0);
    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(sh);
    for (let r = -3; r < 3; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "#f2f2f2" : "#161616";
        ctx.fillRect(-8 + c * 16, r * 22, 16, 22);
      }
    }
    ctx.restore();
    // Boost pads: glowing chevrons across the asphalt.
    const pulse = 0.65 + Math.sin(performance.now() / 240) * 0.35;
    for (const pad of track.pads) {
      const pt = track.pts[pad];
      const h = headingAt(track, pad);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(h);
      ctx.globalAlpha = pulse;
      ctx.fillStyle = th.accent;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(k * 26 - 12, -track.width / 2 + 14);
        ctx.lineTo(k * 26 + 12, -track.width / 2 + 14);
        ctx.lineTo(k * 26, -track.width / 2 + 44);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // Skid marks.
    for (const car of race.cars) {
      ctx.strokeStyle = "rgba(10,10,14,0.5)";
      ctx.lineWidth = 7;
      ctx.lineCap = "round";
      for (const s of car.skid) {
        ctx.globalAlpha = s.life * 0.65;
        ctx.beginPath();
        ctx.moveTo(s.x - Math.cos(s.a) * 14, s.y - Math.sin(s.a) * 14);
        ctx.lineTo(s.x + Math.cos(s.a) * 14, s.y + Math.sin(s.a) * 14);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Particles.
    for (const pt of this.particles) {
      ctx.globalAlpha = clamp(pt.life * 1.6, 0, 0.75);
      ctx.fillStyle = pt.kind === "flame" ? "#ff9e2c" : "#cfd2da";
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Cars, sorted so the player draws last (on top).
    const order = [...race.cars].sort((a, b) => (a.isPlayer ? 1 : b.isPlayer ? -1 : 0));
    for (const car of order) {
      if (car.finished && race.state === "finish") continue;
      this.drawCar(car, race);
      if (car.drift > 0.4 && Math.abs(car.speed) > 200) {
        this.spawnSmoke(car.x - Math.cos(car.angle) * 22, car.y - Math.sin(car.angle) * 22);
      }
      if (car.boosting) {
        this.spawnFlame(car.x - Math.cos(car.angle) * 26, car.y - Math.sin(car.angle) * 26, car.angle);
      }
    }
    ctx.restore();
    // Speed streaks at the screen edge when the player is flat out.
    const spd = Math.abs(p.speed);
    if (spd > 300 && race.state === "racing") {
      ctx.save();
      ctx.globalAlpha = clamp((spd - 300) / 220, 0, 0.5);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      for (let i = 0; i < 10; i++) {
        const y = ((i * 137) % H) + 20;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(46 + ((i * 53) % 40), y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(W, H - y);
        ctx.lineTo(W - 46 - ((i * 29) % 40), H - y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  drawDecor(d, th) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.scale(d.s, d.s);
    if (d.kind === 0) {
      // A pine / palm / cactus silhouette by theme accent.
      ctx.fillStyle = th.glow;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(0, -26);
      ctx.lineTo(16, 14);
      ctx.lineTo(-16, 14);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = th.groundAlt;
      ctx.fillRect(-4, 10, 8, 12);
    } else if (d.kind === 1) {
      ctx.fillStyle = th.groundAlt;
      ctx.beginPath();
      ctx.arc(0, 0, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(12, 8, 11, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // A light post: pole + glow dot.
      ctx.strokeStyle = th.edge;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -30);
      ctx.stroke();
      ctx.fillStyle = th.accent;
      ctx.globalAlpha = 0.95;
      ctx.beginPath();
      ctx.arc(0, -32, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawCar(car, race) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.beginPath();
    ctx.ellipse(2, 4, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    const c = car.def.color;
    const a = car.def.accent;
    if (car.def.shape === 0) {
      // Wedge nose.
      ctx.fillStyle = c;
      ctx.beginPath();
      ctx.moveTo(28, 0);
      ctx.lineTo(6, -11);
      ctx.lineTo(-24, -11);
      ctx.lineTo(-24, 11);
      ctx.lineTo(6, 11);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = a;
      ctx.fillRect(-20, -13, 8, 26);
      ctx.fillStyle = "#101018";
      ctx.fillRect(-2, -7, 14, 14);
    } else if (car.def.shape === 1) {
      // GT coupe.
      ctx.fillStyle = c;
      roundRect(ctx, -26, -12, 52, 24, 8);
      ctx.fill();
      ctx.fillStyle = "#101018";
      roundRect(ctx, -6, -8, 20, 16, 5);
      ctx.fill();
      ctx.fillStyle = a;
      ctx.fillRect(18, -12, 6, 24);
    } else {
      // Long nose + big wing.
      ctx.fillStyle = c;
      roundRect(ctx, -30, -10, 58, 20, 7);
      ctx.fill();
      ctx.fillStyle = a;
      ctx.fillRect(-32, -14, 6, 28);
      ctx.fillStyle = "#101018";
      ctx.fillRect(2, -6, 14, 12);
    }
    // Wheels.
    ctx.fillStyle = "#0a0a0e";
    ctx.fillRect(-16, -14, 12, 5);
    ctx.fillRect(8, -14, 12, 5);
    ctx.fillRect(-16, 9, 12, 5);
    ctx.fillRect(8, 9, 12, 5);
    // Boost flame at the tail: a long orange tongue with a yellow core.
    if (car.boosting) {
      ctx.fillStyle = "#ff9e2c";
      ctx.beginPath();
      ctx.moveTo(-26, -7);
      ctx.lineTo(-54, 0);
      ctx.lineTo(-26, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#ffe27a";
      ctx.beginPath();
      ctx.moveTo(-26, -4);
      ctx.lineTo(-42, 0);
      ctx.lineTo(-26, 4);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    // Tags above the car: player ring + YOU, rivals get a position badge.
    ctx.save();
    ctx.translate(car.x, car.y - 34);
    if (car.isPlayer) {
      ctx.strokeStyle = "#ffd23f";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 8, 30, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 15px Arial";
      ctx.textAlign = "center";
      ctx.fillText("YOU", 0, -24);
    } else {
      const pos = race.positionOf(car);
      ctx.fillStyle = "rgba(8,8,14,0.75)";
      roundRect(ctx, -13, -30, 26, 20, 6);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 13px Arial";
      ctx.textAlign = "center";
      ctx.fillText("P" + pos, 0, -15);
    }
    ctx.restore();
  }

  drawHud(race, input) {
    const ctx = this.ctx;
    const p = race.player();
    const pos = race.positionOf(p);
    const th = race.track.theme;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    // Top-left: lap + time.
    ctx.fillStyle = "rgba(8,8,16,0.72)";
    roundRect(ctx, 16, 14, 196, 64, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 26px Arial";
    ctx.fillText("LAP " + p.lap + " / " + TOTAL_LAPS, 30, 42);
    ctx.font = "16px Arial";
    ctx.fillStyle = "#c9cde8";
    ctx.fillText(fmtTime(race.time), 30, 66);
    // Top-center: position.
    ctx.fillStyle = "rgba(8,8,16,0.72)";
    roundRect(ctx, W / 2 - 78, 14, 156, 64, 10);
    ctx.fill();
    ctx.fillStyle = pos <= 3 ? "#ffd23f" : "#ffffff";
    ctx.font = "bold 34px Arial";
    ctx.textAlign = "center";
    ctx.fillText("P" + pos, W / 2, 52);
    ctx.fillStyle = "#c9cde8";
    ctx.font = "15px Arial";
    ctx.fillText("of 8  •  " + race.track.name, W / 2, 70);
    ctx.textAlign = "left";
    // Flash message under the position.
    if (race.msgT > 0) {
      ctx.globalAlpha = clamp(race.msgT, 0, 1);
      ctx.fillStyle = "#ffd23f";
      ctx.font = "bold 24px Arial";
      ctx.textAlign = "center";
      ctx.fillText(race.msg, W / 2, 116);
      ctx.textAlign = "left";
      ctx.globalAlpha = 1;
    }
    // Top-right: speed arc gauge.
    const gx = W - 118;
    const gy = 58;
    ctx.fillStyle = "rgba(8,8,16,0.72)";
    roundRect(ctx, W - 216, 14, 200, 96, 10);
    ctx.fill();
    const kmh = Math.round(Math.abs(p.speed) * 0.9);
    ctx.strokeStyle = "#2c2f45";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(gx, gy, 34, Math.PI * 0.85, Math.PI * 2.15);
    ctx.stroke();
    ctx.strokeStyle = p.boosting ? "#ff9e2c" : th.accent;
    ctx.beginPath();
    ctx.arc(gx, gy, 34, Math.PI * 0.85, Math.PI * 0.85 + (Math.PI * 1.3 * clamp(Math.abs(p.speed) / 480, 0, 1)));
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 26px Arial";
    ctx.textAlign = "center";
    ctx.fillText(String(kmh), gx, gy + 8);
    ctx.font = "12px Arial";
    ctx.fillStyle = "#c9cde8";
    ctx.fillText("km/h", gx, gy + 26);
    ctx.textAlign = "left";
    // Bottom-left: nitro + slipstream.
    ctx.fillStyle = "rgba(8,8,16,0.72)";
    roundRect(ctx, 16, H - 96, 260, 80, 10);
    ctx.fill();
    ctx.fillStyle = "#c9cde8";
    ctx.font = "bold 13px Arial";
    ctx.fillText("NITRO  [SPACE]", 30, H - 70);
    ctx.fillStyle = "#2c2f45";
    roundRect(ctx, 30, H - 60, 232, 14, 7);
    ctx.fill();
    ctx.fillStyle = p.nitro > 20 ? "#ff9e2c" : "#ff5a5a";
    if (p.nitro > 0) {
      roundRect(ctx, 30, H - 60, 232 * (p.nitro / 100), 14, 7);
      ctx.fill();
    }
    ctx.fillStyle = "#c9cde8";
    ctx.fillText("SLIPSTREAM", 30, H - 32);
    ctx.fillStyle = "#2c2f45";
    roundRect(ctx, 30, H - 26, 232, 12, 6);
    ctx.fill();
    if (p.slip > 0) {
      ctx.fillStyle = p.slip >= 60 ? "#7dff9e" : "#4d9fff";
      roundRect(ctx, 30, H - 26, 232 * (p.slip / 100), 12, 6);
      ctx.fill();
    }
    if (p.slip >= 60) {
      ctx.fillStyle = "#7dff9e";
      ctx.font = "bold 13px Arial";
      ctx.fillText("SLIPSTREAM ACTIVE +8%", 148, H - 32);
    }
    // Bottom-right: minimap.
    const box = this.minimapBox(race.track);
    const mw = 210;
    const mh = 132;
    const mx = W - mw - 16;
    const my = H - mh - 16;
    ctx.fillStyle = "rgba(8,8,16,0.72)";
    roundRect(ctx, mx - 8, my - 8, mw + 16, mh + 16, 10);
    ctx.fill();
    const sx = mw / (box.maxX - box.minX);
    const sy = mh / (box.maxY - box.minY);
    const sc = Math.min(sx, sy) * 0.94;
    const ox = mx + (mw - (box.maxX - box.minX) * sc) / 2;
    const oy = my + (mh - (box.maxY - box.minY) * sc) / 2;
    ctx.strokeStyle = th.edge;
    ctx.lineWidth = 7;
    ctx.lineJoin = "round";
    ctx.beginPath();
    race.track.pts.forEach((pt, i) => {
      const x = ox + (pt.x - box.minX) * sc;
      const y = oy + (pt.y - box.minY) * sc;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
    for (const car of race.cars) {
      const x = ox + (car.x - box.minX) * sc;
      const y = oy + (car.y - box.minY) * sc;
      ctx.fillStyle = car.isPlayer ? "#ffd23f" : car.def.color;
      ctx.beginPath();
      ctx.arc(x, y, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawCountdown(race) {
    const ctx = this.ctx;
    const n = Math.floor(race.countT / 0.5);
    const label = n < 3 ? String(3 - n) : "GO!";
    ctx.fillStyle = "rgba(8,8,16,0.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = n < 3 ? "#ffffff" : "#7dff9e";
    ctx.font = "bold 120px Arial";
    ctx.fillText(label, W / 2, H / 2 + 40);
    ctx.font = "bold 22px Arial";
    ctx.fillStyle = "#c9cde8";
    ctx.fillText("3 LAPS  •  8 CARS  •  " + race.track.name, W / 2, H / 2 + 92);
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i < n ? "#ff5a5a" : "#3a3d55";
      ctx.beginPath();
      ctx.arc(W / 2 - 56 + i * 56, H / 2 - 110, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.textAlign = "left";
  }

  drawMenu(race, input) {
    const ctx = this.ctx;
    const th = race.track.theme;
    ctx.fillStyle = "#070818";
    ctx.fillRect(0, 0, W, H);
    // Faint track outline as a backdrop.
    ctx.save();
    ctx.globalAlpha = 0.07;
    ctx.strokeStyle = th.glow;
    ctx.lineWidth = 16;
    ctx.lineJoin = "round";
    ctx.beginPath();
    const box = this.minimapBox(race.track);
    const sc = Math.min(1180 / (box.maxX - box.minX), 560 / (box.maxY - box.minY));
    const ox = 50 - box.minX * sc;
    const oy = 130 - box.minY * sc;
    race.track.pts.forEach((pt, i) => {
      const x = ox + pt.x * sc;
      const y = oy + pt.y * sc;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
    // Title.
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd23f";
    ctx.font = "bold 64px Arial";
    ctx.fillText("PETIR CIRCUIT", W / 2, 78);
    ctx.fillStyle = "#c9cde8";
    ctx.font = "20px Arial";
    ctx.fillText("3 tracks  •  8 cars  •  nitro, slipstream and drift — 3 laps to glory", W / 2, 112);
    // Track cards.
    const cw = 360;
    const gap = 28;
    const x0 = (W - (cw * 3 + gap * 2)) / 2;
    TRACKS.forEach((t, i) => {
      const x = x0 + i * (cw + gap);
      const y = 140;
      const sel = i === race.trackIdx;
      ctx.fillStyle = sel ? "rgba(255,210,63,0.16)" : "rgba(10,10,20,0.78)";
      roundRect(ctx, x, y, cw, 176, 12);
      ctx.fill();
      ctx.strokeStyle = sel ? "#ffd23f" : "#3a3d55";
      ctx.lineWidth = sel ? 3 : 1;
      roundRect(ctx, x, y, cw, 176, 12);
      ctx.stroke();
      // Mini track shape.
      const b = this.minimapBox(t);
      const s2 = Math.min(300 / (b.maxX - b.minX), 84 / (b.maxY - b.minY));
      const ox2 = x + (cw - (b.maxX - b.minX) * s2) / 2;
      const oy2 = y + 14 + (84 - (b.maxY - b.minY) * s2) / 2;
      ctx.strokeStyle = t.theme.glow;
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      ctx.beginPath();
      t.pts.forEach((pt, j) => {
        const px = ox2 + (pt.x - b.minX) * s2;
        const py = oy2 + (pt.y - b.minY) * s2;
        if (j === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 22px Arial";
      ctx.fillText(t.name, x + cw / 2, y + 126);
      ctx.fillStyle = "#c9cde8";
      ctx.font = "14px Arial";
      ctx.fillText(t.tagline, x + cw / 2, y + 146);
      ctx.fillText((t.length / 1000).toFixed(1) + " km  •  " + t.difficulty, x + cw / 2, y + 164);
      input.register("track-" + i, x, y, cw, 176);
    });
    // Car cards with stat bars.
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 18px Arial";
    ctx.fillText("PICK YOUR CAR", W / 2, 340);
    const ccw = 140;
    const cgap = 12;
    const cx0 = (W - (ccw * 8 + cgap * 7)) / 2;
    CARS.forEach((c, i) => {
      const x = cx0 + i * (ccw + cgap);
      const y = 352;
      const sel = i === race.carIdx;
      ctx.fillStyle = sel ? "rgba(255,210,63,0.16)" : "rgba(10,10,20,0.78)";
      roundRect(ctx, x, y, ccw, 118, 10);
      ctx.fill();
      ctx.strokeStyle = sel ? "#ffd23f" : "#3a3d55";
      ctx.lineWidth = sel ? 3 : 1;
      roundRect(ctx, x, y, ccw, 118, 10);
      ctx.stroke();
      // Car swatch.
      ctx.fillStyle = c.color;
      roundRect(ctx, x + 14, y + 14, 34, 18, 6);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 16px Arial";
      ctx.fillText(c.name, x + ccw / 2, y + 52);
      const bars = [
        ["SPD", c.top / 450],
        ["ACC", c.accel / 320],
        ["GRP", c.grip / 1.1],
      ];
      bars.forEach((b, bi) => {
        const by = y + 66 + bi * 14;
        ctx.fillStyle = "#c9cde8";
        ctx.font = "11px Arial";
        ctx.textAlign = "left";
        ctx.fillText(b[0], x + 12, by);
        ctx.fillStyle = "#2c2f45";
        ctx.fillRect(x + 46, by - 9, 82, 8);
        ctx.fillStyle = c.color;
        ctx.fillRect(x + 46, by - 9, 82 * clamp(b[1], 0, 1), 8);
      });
      ctx.textAlign = "center";
      input.register("car-" + i, x, y, ccw, 118);
    });
    // Start button.
    const bw = 320;
    const bx = W / 2 - bw / 2;
    const by = 500;
    const hov = input.hover("start");
    ctx.fillStyle = hov ? "#ffe27a" : "#ffd23f";
    roundRect(ctx, bx, by, bw, 64, 12);
    ctx.fill();
    ctx.fillStyle = "#161616";
    ctx.font = "bold 28px Arial";
    ctx.fillText("START RACE", W / 2, by + 42);
    input.register("start", bx, by, bw, 64);
    // Controls footer.
    ctx.fillStyle = "#c9cde8";
    ctx.font = "16px Arial";
    ctx.fillText("Drive:  ↑ / W throttle   •   ← → / A D steer   •   ↓ / S brake   •   SPACE boost   •   M mute", W / 2, 600);
    ctx.fillText("Boost pads refill nitro  •  tuck behind a rival to build slipstream  •  drift to earn nitro", W / 2, 628);
    ctx.fillText("Click a track or a car to pick it — or press ENTER to race", W / 2, 656);
    ctx.textAlign = "left";
  }

  drawFinish(race, input) {
    const ctx = this.ctx;
    const p = race.player();
    const pos = race.positionOf(p);
    ctx.fillStyle = "rgba(6,6,14,0.88)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = pos <= 3 ? "#ffd23f" : "#ffffff";
    ctx.font = "bold 54px Arial";
    ctx.fillText(pos === 1 ? "VICTORY!" : "FINISH — P" + pos + " OF 8", W / 2, 82);
    ctx.fillStyle = "#c9cde8";
    ctx.font = "19px Arial";
    ctx.fillText(race.track.name + "  •  " + fmtTime(race.time) + "  •  best lap " + fmtTime(p.bestLap || race.time / 3), W / 2, 116);
    // Podium top 3.
    const order = [...race.results].sort((a, b) => a.finishTime - b.finishTime);
    const heights = [86, 62, 48];
    const pw = 150;
    const px0 = W / 2 - pw * 1.5 - 12;
    [1, 0, 2].forEach((place, k) => {
      const c = order[place];
      if (!c) return;
      const x = px0 + k * (pw + 12);
      const hgt = heights[place];
      const y = 250 - hgt;
      ctx.fillStyle = place === 0 ? "#ffd23f" : place === 1 ? "#c9cde8" : "#e09a5a";
      roundRect(ctx, x, y, pw, hgt + 60, 8);
      ctx.fill();
      ctx.fillStyle = "#161616";
      ctx.font = "bold 30px Arial";
      ctx.fillText(String(place + 1), x + pw / 2, y + 38);
      ctx.font = "bold 16px Arial";
      ctx.fillText(c.def.name, x + pw / 2, y + hgt + 22);
      ctx.font = "13px Arial";
      ctx.fillText(fmtTime(c.finishTime), x + pw / 2, y + hgt + 42);
    });
    // Results table.
    const tx = W / 2 - 330;
    const ty = 330;
    ctx.fillStyle = "rgba(10,10,20,0.85)";
    roundRect(ctx, tx, ty, 660, 250, 10);
    ctx.fill();
    ctx.textAlign = "left";
    order.forEach((c, i) => {
      const ry = ty + 34 + i * 26;
      if (c.isPlayer) {
        ctx.fillStyle = "rgba(255,210,63,0.14)";
        ctx.fillRect(tx + 8, ry - 20, 644, 26);
      }
      ctx.fillStyle = i < 3 ? "#ffd23f" : "#ffffff";
      ctx.font = "bold 16px Arial";
      ctx.fillText(String(i + 1), tx + 22, ry);
      ctx.fillStyle = c.def.color;
      ctx.beginPath();
      ctx.arc(tx + 62, ry - 5, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.fillText(c.def.name + (c.isPlayer ? "  (YOU)" : ""), tx + 82, ry);
      ctx.fillStyle = "#c9cde8";
      ctx.font = "15px Arial";
      ctx.fillText(fmtTime(c.finishTime), tx + 330, ry);
      ctx.fillText("best " + fmtTime(c.bestLap || c.finishTime / 3), tx + 470, ry);
    });
    // Buttons.
    const bw = 260;
    const by = 606;
    const hovA = input.hover("again");
    ctx.fillStyle = hovA ? "#ffe27a" : "#ffd23f";
    roundRect(ctx, W / 2 - bw - 14, by, bw, 52, 10);
    ctx.fill();
    ctx.fillStyle = "#161616";
    ctx.font = "bold 22px Arial";
    ctx.textAlign = "center";
    ctx.fillText("RACE AGAIN", W / 2 - bw / 2 - 14, by + 35);
    input.register("again", W / 2 - bw - 14, by, bw, 52);
    ctx.fillStyle = "#2c2f45";
    roundRect(ctx, W / 2 + 14, by, bw, 52, 10);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText("CHANGE TRACK", W / 2 + bw / 2 + 14, by + 35);
    input.register("change", W / 2 + 14, by, bw, 52);
    ctx.textAlign = "left";
  }
}
