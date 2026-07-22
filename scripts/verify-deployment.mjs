import { existsSync } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dist = resolve(root, "apps/standalone/dist");
const required = [
  "index.html",
  "assets",
  "models/manifest.resolved.json",
  "models/fastconformer_full_mixed.onnx",
  "models/optional/manifest.resolved.json",
  "models/optional/recitation-segmenter-v2/.complete.json",
  "models/optional/whisper-quran-base/.complete.json",
  "ort",
  "ffmpeg"
];

const missing = required.filter((entry) => !existsSync(resolve(dist, entry)));
if (missing.length) {
  console.error("Déploiement incomplet. Éléments absents :");
  for (const entry of missing) console.error(`- ${entry}`);
  process.exit(1);
}

async function sizeOf(path) {
  const info = await stat(path);
  if (info.isFile()) return info.size;
  let total = 0;
  for (const entry of await readdir(path)) total += await sizeOf(resolve(path, entry));
  return total;
}

const bytes = await sizeOf(dist);
console.log(`Déploiement vérifié : ${(bytes / 1024 / 1024).toFixed(1)} Mo dans apps/standalone/dist.`);
console.log("Page à publier : apps/standalone/dist/index.html");
