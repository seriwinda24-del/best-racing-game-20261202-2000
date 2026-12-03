# Petir Circuit

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/seriwinda24-del/best-racing-game-20261202-2000/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/seriwinda24-del/best-racing-game-20261202-2000/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

An original top-down arcade racer for the [make.fun "Make the best racing game" bounty](https://make.fun/c/best-racing-game-20261202-2000): 3 laps, 6 cars, one lightning-shaped circuit.

## The game

**Petir Circuit** ("Lightning Circuit") is a closed loop shaped like a lightning bolt: one long start/finish straight, a 180° hairpin that rewards braking early, an S-curve ("Ular S"), a fast sweeper and a tightening chicane. You start last (P6) in the cyan open-wheeler **VOLT** and fight through five rivals, each with its own silhouette, colour and personality:

| Driver | Style |
| --- | --- |
| KOMET (red) | fastest on the straight, brakes late |
| ANGIN (green) | nimble in the corners, slow on top |
| KILAT (yellow) | aggressive overtaker |
| BATU (orange) | heavy late-braker |
| SENJA (purple) | steady, never makes a mistake |

The field stays close all race thanks to gentle rubber-banding. Drift hard and you leave skid marks and tyre smoke; run wide and the grass scrubs your speed. Lights-out start, live positions, lap times, best lap, and a minimap showing the whole circuit.

## Controls

- **W / ↑** accelerate, **S / ↓** brake / reverse, **← →** steer
- **SPACE** handbrake / drift
- **P** pause, **R** restart, **Esc** menu, **M** mute, **Enter** start

## Play it

Open `game/index.html` in desktop Chrome (serve `game/` with any static server — `node serve.ts` serves it at http://localhost:8080). No network, no build step, no accounts. All sound is synthesised with WebAudio.

Staged views for screenshots: `game/index.html?shot=start|play|drift|finish`.

## Entry

- `main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` via `buildDossier` from `vendor/makefun-game.ts`.
- Run it: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
