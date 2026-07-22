import { createHash } from "node:crypto";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile, copyFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(import.meta.dirname, "..");
const manifestPath = resolve(root, "models/manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));

const destinations = [
  resolve(root, "apps/standalone/public/models"),
  resolve(root, "apps/local-api/models")
];

async function download(file, destination) {
  const target = resolve(destination, file.name);
  const partial = `${target}.part`;
  await mkdir(dirname(target), { recursive: true });

  if (existsSync(target)) {
    const info = await stat(target);
    if (info.size > 0) {
      console.log(`✓ ${file.name} existe déjà (${Math.round(info.size / 1024 / 1024)} Mo)`);
      return target;
    }
  }

  console.log(`↓ ${file.name}`);
  const response = await fetch(file.url, {
    redirect: "follow",
    headers: { "User-Agent": "quran-audio-aligner-assets/0.1.0" }
  });
  if (!response.ok || !response.body) {
    throw new Error(`Téléchargement impossible (${response.status}) : ${file.url}`);
  }

  await rm(partial, { force: true });
  await pipeline(Readable.fromWeb(response.body), createWriteStream(partial));
  await rm(target, { force: true });
  await import("node:fs/promises").then(({ rename }) => rename(partial, target));
  return target;
}

async function sha256(path) {
  const hash = createHash("sha256");
  const stream = (await import("node:fs")).createReadStream(path);
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest("hex");
}

await mkdir(destinations[0], { recursive: true });
const hashes = {};
for (const file of manifest.files) {
  try {
    const target = await download(file, destinations[0]);
    hashes[file.name] = await sha256(target);
  } catch (error) {
    if (file.required) throw error;
    console.warn(`Asset facultatif ignoré : ${file.name} (${error.message})`);
  }
}

for (const destination of destinations.slice(1)) {
  await mkdir(destination, { recursive: true });
  for (const file of manifest.files) {
    const source = resolve(destinations[0], file.name);
    if (existsSync(source)) await copyFile(source, resolve(destination, file.name));
  }
}

await writeFile(
  resolve(destinations[0], "manifest.resolved.json"),
  JSON.stringify({ ...manifest, hashes, downloadedAt: new Date().toISOString() }, null, 2)
);
await copyFile(
  resolve(destinations[0], "manifest.resolved.json"),
  resolve(destinations[1], "manifest.resolved.json")
);
console.log("Assets du modèle installés.");
