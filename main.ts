// Petir Circuit v2 — entrypoint: copies the game and its screenshots
// into the output directory and writes the dossier beside them.
// Copy-only by design: the grader mounts this repository read-only, so
// nothing is composed or generated here at grade time.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { buildDossier } from "./vendor/makefun-game.ts";

const root = fileURLToPath(new URL(".", import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

function clearInside(dir: string) {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    return;
  }
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

function main() {
  clearInside(outDir);
  cpSync(join(root, "game"), join(outDir, "game"), { recursive: true });
  cpSync(join(root, "screenshots"), join(outDir, "screenshots"), { recursive: true });
  const dossier = buildDossier(outDir, {
    text_max_bytes: 163840,
    screenshots: { max: 4, max_bytes: 262144 },
    game_max_files: 993,
    game_max_bytes: 48 * 1024 * 1024,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(outDir, "dossier.json"), dossier);
  const shotCount = readdirSync(join(outDir, "screenshots")).length;
  console.log(`Petir Circuit v2: game + ${shotCount} screenshots copied, dossier written.`);
}

main();
