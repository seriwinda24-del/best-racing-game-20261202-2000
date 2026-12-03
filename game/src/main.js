// Petir Circuit v2 — bootstrap and game loop.
// Reads ?shot=select|race|boost|finish to jump straight to a fixed,
// deterministic showcase state for the screenshots. In normal play the
// game opens on the track + car select menu.
import { Race } from "./race.js";
import { Renderer } from "./render.js";
import { Input } from "./input.js";
import { RaceAudio } from "./audio.js";

const canvas = document.getElementById("game");
const audio = new RaceAudio();
const race = new Race(audio);
const input = new Input(canvas);
const renderer = new Renderer(canvas);
race.buildField();

const params = new URLSearchParams(window.location.search);
const shot = params.get("shot");
if (shot) race.applyShot(shot);

canvas.addEventListener("mousedown", () => audio.unlock());
window.addEventListener("keydown", () => audio.unlock());

let last = performance.now();
function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.05) dt = 0.05;
  if (dt <= 0) dt = 0.001;
  // Showcase states are frozen tableaux: render them once, exactly.
  if (!shot) race.update(dt, input);
  renderer.draw(race, input, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
