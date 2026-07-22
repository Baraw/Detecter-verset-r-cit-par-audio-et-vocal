import { createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = resolve(import.meta.dirname, "..");
const configPath = resolve(root, "models/optional-models.json");
const config = JSON.parse(await readFile(configPath, "utf8"));
const skip = /^(1|true|yes)$/i.test(process.env.QAA_SKIP_OPTIONAL_MODELS ?? "");
const force = /^(1|true|yes)$/i.test(process.env.QAA_FORCE_OPTIONAL_MODELS ?? "");

if (skip) {
  console.log("Modèles optionnels ignorés (QAA_SKIP_OPTIONAL_MODELS=1).");
  process.exit(0);
}

const canonicalRoot = resolve(root, "models/optional");
const deploymentRoots = {
  standalone: resolve(root, "apps/standalone/public/models/optional"),
  "local-api": resolve(root, "apps/local-api/models/optional")
};

function safePath(base, relative) {
  const target = resolve(base, relative);
  if (!(target === base || target.startsWith(`${base}${sep}`))) {
    throw new Error(`Chemin de modèle non sûr : ${relative}`);
  }
  return target;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    redirect: "follow",
    headers: { "User-Agent": "quran-audio-aligner-assets/0.2.4" }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} pour ${url}`);
  return response.json();
}

async function downloadWithResume(url, target) {
  const partial = `${target}.part`;
  await mkdir(dirname(target), { recursive: true });
  let offset = 0;
  if (existsSync(partial)) offset = (await stat(partial)).size;

  const headers = { "User-Agent": "quran-audio-aligner-assets/0.2.4" };
  if (offset > 0) headers.Range = `bytes=${offset}-`;

  let response = await fetch(url, { redirect: "follow", headers });
  if (offset > 0 && response.status !== 206) {
    await rm(partial, { force: true });
    offset = 0;
    response = await fetch(url, {
      redirect: "follow",
      headers: { "User-Agent": "quran-audio-aligner-assets/0.2.4" }
    });
  }
  if (!response.ok || !response.body) {
    throw new Error(`Téléchargement impossible (${response.status}) : ${url}`);
  }

  const total = Number(response.headers.get("content-length") ?? 0) + offset;
  let received = offset;
  let lastReport = Date.now();
  const source = Readable.fromWeb(response.body);
  source.on("data", (chunk) => {
    received += chunk.length;
    const now = Date.now();
    if (now - lastReport >= 5000) {
      const progress = total > 0 ? ` ${Math.round(received / total * 100)} %` : "";
      process.stdout.write(`\r  ${(received / 1024 / 1024).toFixed(1)} Mo${progress}`);
      lastReport = now;
    }
  });

  await pipeline(source, createWriteStream(partial, { flags: offset > 0 ? "a" : "w" }));
  process.stdout.write("\r");
  await rm(target, { force: true });
  await rename(partial, target);
}

function selectedFiles(metadata, model) {
  const includeFiles = Array.isArray(model.includeFiles) ? new Set(model.includeFiles) : null;
  const files = (metadata.siblings ?? [])
    .map((entry) => entry.rfilename)
    .filter((name) => typeof name === "string")
    .filter((name) => !name.startsWith("."))
    .filter((name) => !name.includes("/refs/"))
    .filter((name) => !name.startsWith("runs/"))
    .filter((name) => !["training_args.bin", "all_results.json", "eval_results.json", "train_results.json"].includes(name));
  return includeFiles ? files.filter((name) => includeFiles.has(name)) : files;
}

async function isComplete(directory, model) {
  if (force) return false;
  const marker = resolve(directory, ".complete.json");
  if (!existsSync(marker)) return false;
  try {
    const body = JSON.parse(await readFile(marker, "utf8"));
    if (body.repository !== model.repository) return false;
    return (body.files ?? []).every((name) => existsSync(safePath(directory, name)));
  } catch {
    return false;
  }
}

async function installModel(model) {
  const directory = resolve(canonicalRoot, model.destination);
  if (await isComplete(directory, model)) {
    console.log(`✓ ${model.id} déjà installé.`);
    return directory;
  }

  console.log(`\nTéléchargement de ${model.id} depuis ${model.repository}…`);
  const metadata = await fetchJson(`https://huggingface.co/api/models/${model.repository}`);
  const revision = metadata.sha || model.revision || "main";
  const files = selectedFiles(metadata, model);
  if (!files.length) throw new Error(`Aucun fichier trouvé pour ${model.repository}.`);

  await mkdir(directory, { recursive: true });
  for (const name of files) {
    const target = safePath(directory, name);
    if (existsSync(target) && (await stat(target)).size > 0 && !force) {
      console.log(`✓ ${model.id}/${name}`);
      continue;
    }
    console.log(`↓ ${model.id}/${name}`);
    const encoded = name.split("/").map(encodeURIComponent).join("/");
    const url = `https://huggingface.co/${model.repository}/resolve/${revision}/${encoded}?download=true`;
    await downloadWithResume(url, target);
  }

  await writeFile(resolve(directory, ".complete.json"), JSON.stringify({
    id: model.id,
    repository: model.repository,
    revision,
    license: model.license,
    purpose: model.purpose,
    downloadedAt: new Date().toISOString(),
    files
  }, null, 2));
  return directory;
}

await mkdir(canonicalRoot, { recursive: true });
const resolvedModels = [];
for (const model of config.models) {
  const directory = await installModel(model);
  resolvedModels.push({ ...model, directory: model.destination });
  const targets = new Set(model.targets ?? ["standalone", "local-api"]);
  for (const [target, deploymentRoot] of Object.entries(deploymentRoots)) {
    if (!targets.has(target)) continue;
    const destination = resolve(deploymentRoot, model.destination);
    await rm(destination, { recursive: true, force: true });
    await mkdir(dirname(destination), { recursive: true });
    await cp(directory, destination, { recursive: true, force: true });
  }
}

const resolvedManifest = {
  schemaVersion: config.schemaVersion,
  downloadedAt: new Date().toISOString(),
  models: resolvedModels
};
await writeFile(resolve(canonicalRoot, "manifest.resolved.json"), JSON.stringify(resolvedManifest, null, 2));
for (const deploymentRoot of Object.values(deploymentRoots)) {
  await mkdir(deploymentRoot, { recursive: true });
  await writeFile(resolve(deploymentRoot, "manifest.resolved.json"), JSON.stringify(resolvedManifest, null, 2));
}
console.log("\nModèles optionnels installés et copiés dans les applications.");
