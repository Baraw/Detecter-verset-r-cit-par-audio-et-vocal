import { cp, mkdir, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const publicRoot = resolve(root, "apps/standalone/public");
const ortSource = resolve(root, "node_modules/onnxruntime-web/dist");
const ffmpegSource = resolve(root, "node_modules/@ffmpeg/core/dist/esm");

async function copyMatching(sourceDir, targetDir, matcher) {
  await mkdir(targetDir, { recursive: true });
  if (!existsSync(sourceDir)) {
    console.warn(`Dépendance absente, copie ignorée : ${sourceDir}`);
    return;
  }
  const files = await readdir(sourceDir);
  for (const file of files) {
    if (matcher(file)) await cp(resolve(sourceDir, file), resolve(targetDir, file), { force: true });
  }
}

await copyMatching(
  ortSource,
  resolve(publicRoot, "ort"),
  (name) => name.endsWith(".wasm") || name.endsWith(".mjs")
);

await copyMatching(
  ffmpegSource,
  resolve(publicRoot, "ffmpeg"),
  (name) => name.startsWith("ffmpeg-core.") || name === "ffmpeg-core.js"
);

console.log("Runtimes navigateur copiés.");

// Le manifeste sans hashes reste disponible avant le premier téléchargement.
await cp(resolve(root, "models/manifest.json"), resolve(publicRoot, "models/manifest.json"), { force: true });
await mkdir(resolve(root, "apps/local-api/models"), { recursive: true });
await cp(resolve(root, "models/manifest.json"), resolve(root, "apps/local-api/models/manifest.json"), { force: true });
