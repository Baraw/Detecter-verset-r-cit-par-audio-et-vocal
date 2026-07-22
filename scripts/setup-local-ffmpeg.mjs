import { createWriteStream, existsSync } from "node:fs";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { resolve } from "node:path";
import { spawn } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const apiRoot = resolve(root, "apps/local-api");
const binDir = resolve(apiRoot, "bin");
const executableName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";
const outputPath = resolve(binDir, executableName);
const markerPath = resolve(binDir, ".qaa-ffmpeg.json");
const releaseTag = "b6.1.1";
const skip = /^(1|true|yes)$/i.test(process.env.QAA_SKIP_LOCAL_FFMPEG ?? "");
const force = /^(1|true|yes)$/i.test(process.env.QAA_FORCE_LOCAL_FFMPEG ?? "");

if (skip) {
  console.log("FFmpeg local ignoré (QAA_SKIP_LOCAL_FFMPEG=1). L’API utilisera QAA_FFMPEG_PATH ou le PATH système.");
  process.exit(0);
}

function assetName() {
  const key = `${process.platform}-${process.arch}`;
  const assets = {
    "win32-x64": "ffmpeg-win32-x64.gz",
    "linux-x64": "ffmpeg-linux-x64.gz",
    "linux-ia32": "ffmpeg-linux-ia32.gz",
    "linux-arm": "ffmpeg-linux-arm.gz",
    "linux-arm64": "ffmpeg-linux-arm64.gz",
    "darwin-x64": "ffmpeg-darwin-x64.gz",
    "darwin-arm64": "ffmpeg-darwin-arm64.gz"
  };
  const value = assets[key];
  if (!value) throw new Error(`Plateforme FFmpeg non prise en charge automatiquement : ${key}. Définissez QAA_FFMPEG_PATH.`);
  return value;
}

function run(path, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(path, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("close", (code) => {
      if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(stderr || stdout || `FFmpeg a retourné ${code}.`));
    });
  });
}

async function isUsable(path) {
  if (!existsSync(path)) return false;
  try {
    const result = await run(path, ["-version"]);
    return /ffmpeg version/i.test(`${result.stdout}\n${result.stderr}`);
  } catch {
    return false;
  }
}

async function download(url, destination) {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": "quran-audio-aligner/0.2.5" }
  });
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status} pour ${url}`);
  await pipeline(
    Readable.fromWeb(response.body),
    createGunzip(),
    createWriteStream(destination, { mode: 0o755 })
  );
}

if (!force && await isUsable(outputPath)) {
  console.log(`✓ FFmpeg local déjà prêt : ${outputPath}`);
  process.exit(0);
}

await mkdir(binDir, { recursive: true });
const asset = assetName();
const temporary = `${outputPath}.part`;
await rm(temporary, { force: true });

const customBase = process.env.QAA_FFMPEG_BINARIES_URL?.replace(/\/$/, "");
const bases = [
  customBase,
  `https://github.com/eugeneware/ffmpeg-static/releases/download/${releaseTag}`,
  `https://cdn.npmmirror.com/binaries/ffmpeg-static/${releaseTag}`
].filter(Boolean);

let downloadedFrom = "";
let lastError = null;
for (const base of bases) {
  const url = `${base}/${asset}`;
  try {
    console.log(`Téléchargement de FFmpeg ${releaseTag} pour ${process.platform}/${process.arch}…`);
    await download(url, temporary);
    downloadedFrom = url;
    break;
  } catch (error) {
    lastError = error;
    await rm(temporary, { force: true });
    console.warn(`Échec depuis ${base} : ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (!downloadedFrom) {
  throw new Error(`Impossible de télécharger FFmpeg. ${lastError instanceof Error ? lastError.message : ""}\nDéfinissez QAA_FFMPEG_PATH vers un ffmpeg.exe existant ou relancez avec une connexion Internet.`);
}

await rm(outputPath, { force: true });
await rename(temporary, outputPath);
if (process.platform !== "win32") await chmod(outputPath, 0o755);

if (!await isUsable(outputPath)) {
  await rm(outputPath, { force: true });
  throw new Error("Le binaire FFmpeg téléchargé est invalide ou ne peut pas être exécuté.");
}

const version = (await run(outputPath, ["-version"])).stdout.split(/\r?\n/)[0] ?? "";
await writeFile(markerPath, JSON.stringify({
  releaseTag,
  asset,
  downloadedFrom,
  installedAt: new Date().toISOString(),
  version
}, null, 2));
console.log(`✓ FFmpeg local prêt : ${outputPath}`);
