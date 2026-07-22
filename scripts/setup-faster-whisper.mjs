import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { delimiter, resolve } from "node:path";
import { spawn } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const skip = /^(1|true|yes)$/i.test(process.env.QAA_SKIP_FASTER_WHISPER ?? "") ||
  /^(1|true|yes)$/i.test(process.env.QAA_SKIP_OPTIONAL_MODELS ?? "");
if (skip) {
  console.log("Faster-Whisper ignoré (QAA_SKIP_FASTER_WHISPER=1 ou QAA_SKIP_OPTIONAL_MODELS=1).");
  process.exit(0);
}

const apiRoot = resolve(root, "apps/local-api");
const pythonRoot = resolve(apiRoot, "python");
const runtimeVenv = resolve(apiRoot, ".venv");
const conversionVenv = resolve(apiRoot, ".venv-convert");
const sourceModel = resolve(root, "models/optional/whisper-quran-base-source");
const outputModel = resolve(apiRoot, "models/optional/faster-whisper-base-ar-quran-ct2");
const runtimeRequirements = resolve(pythonRoot, "requirements.txt");
const conversionRequirements = resolve(pythonRoot, "requirements-conversion.txt");
const modelMarker = resolve(outputModel, ".qaa-converted.json");
const force = /^(1|true|yes)$/i.test(process.env.QAA_FORCE_FASTER_WHISPER ?? "");
const keepConversionEnvironment = /^(1|true|yes)$/i.test(process.env.QAA_KEEP_CONVERSION_ENV ?? "");

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: options.env ?? process.env,
      stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
      windowsHide: true
    });
    let stdout = "";
    let stderr = "";
    if (options.capture) {
      child.stdout?.on("data", (chunk) => { stdout += chunk; });
      child.stderr?.on("data", (chunk) => { stderr += chunk; });
    }
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolvePromise({ stdout, stderr });
      else reject(new Error(`${command} ${args.join(" ")} a échoué (${code}).\n${stderr || stdout}`));
    });
  });
}

async function detectPython() {
  const candidates = [];
  if (process.env.QAA_PYTHON) candidates.push([process.env.QAA_PYTHON, []]);
  if (process.platform === "win32") candidates.push(["py", ["-3"]], ["python", []]);
  else candidates.push(["python3", []], ["python", []]);

  for (const [command, prefix] of candidates) {
    try {
      const result = await run(command, [...prefix, "-c", "import sys; print(sys.executable); print('.'.join(map(str, sys.version_info[:3])))"], { capture: true });
      const [executable, version] = result.stdout.trim().split(/\r?\n/);
      const [major, minor] = String(version).split(".").map(Number);
      if (major > 3 || (major === 3 && minor >= 9)) return { command, prefix, executable, version };
    } catch {
      // Essayer le candidat suivant.
    }
  }
  throw new Error("Python 3.9 ou supérieur est requis. Installez Python puis relancez npm run build.");
}

function venvPython(venvRoot) {
  return process.platform === "win32"
    ? resolve(venvRoot, "Scripts/python.exe")
    : resolve(venvRoot, "bin/python");
}

async function digestFiles(paths) {
  const hash = createHash("sha256");
  for (const path of paths) hash.update(await readFile(path));
  return hash.digest("hex");
}

async function ensureEnvironment(detected, venvRoot, requirements, label) {
  const executable = venvPython(venvRoot);
  const markerPath = resolve(venvRoot, ".qaa-requirements.json");
  if (!existsSync(executable)) {
    console.log(`Création de l’environnement Python ${label} avec Python ${detected.version}…`);
    await run(detected.command, [...detected.prefix, "-m", "venv", venvRoot]);
  }

  const requirementsHash = await digestFiles([requirements]);
  let marker = null;
  try { marker = JSON.parse(await readFile(markerPath, "utf8")); } catch { /* absent */ }
  if (force || marker?.requirementsHash !== requirementsHash) {
    console.log(`Installation des dépendances ${label}…`);
    await run(executable, ["-m", "pip", "install", "--upgrade", "pip", "wheel"]);
    await run(executable, ["-m", "pip", "install", "-r", requirements]);
    await writeFile(markerPath, JSON.stringify({
      requirementsHash,
      installedAt: new Date().toISOString(),
      python: detected.version
    }, null, 2));
  } else {
    console.log(`✓ Environnement ${label} déjà installé.`);
  }
  return executable;
}

async function sourceFingerprint() {
  const marker = resolve(sourceModel, ".complete.json");
  const configPath = resolve(sourceModel, "config.json");
  const modelPath = resolve(sourceModel, "pytorch_model.bin");
  for (const path of [configPath, modelPath]) {
    if (!existsSync(path)) throw new Error(`Fichier source Whisper manquant : ${path}`);
  }
  const hash = createHash("sha256");
  if (existsSync(marker)) hash.update(await readFile(marker));
  hash.update(await readFile(configPath));
  const modelStat = await stat(modelPath);
  hash.update(`${modelStat.size}:${Math.round(modelStat.mtimeMs)}`);
  return hash.digest("hex");
}

async function convertedModelIsCurrent(fingerprint) {
  if (force || !existsSync(resolve(outputModel, "model.bin")) || !existsSync(modelMarker)) return false;
  try {
    const marker = JSON.parse(await readFile(modelMarker, "utf8"));
    return marker.sourceFingerprint === fingerprint && marker.model === "tarteel-ai/whisper-base-ar-quran";
  } catch {
    return false;
  }
}

async function ensureConvertedModel(detected) {
  if (!existsSync(sourceModel)) {
    throw new Error(`Source Whisper Quran absente : ${sourceModel}. Exécutez npm run assets:optional-models.`);
  }
  const fingerprint = await sourceFingerprint();
  if (await convertedModelIsCurrent(fingerprint)) {
    console.log("✓ Modèle Faster-Whisper Quran CTranslate2 déjà converti.");
    return;
  }

  const conversionPython = await ensureEnvironment(
    detected,
    conversionVenv,
    conversionRequirements,
    "temporaire de conversion CTranslate2"
  );
  console.log("Conversion de tarteel-ai/whisper-base-ar-quran vers CTranslate2 float32…");
  const temporary = `${outputModel}.tmp`;
  await rm(temporary, { recursive: true, force: true });
  await run(conversionPython, [
    resolve(pythonRoot, "convert_whisper_model.py"),
    "--source", sourceModel,
    "--output", temporary,
    "--quantization", "float32"
  ], {
    env: {
      ...process.env,
      PATH: `${resolve(conversionVenv, process.platform === "win32" ? "Scripts" : "bin")}${delimiter}${process.env.PATH ?? ""}`
    }
  });
  await rm(outputModel, { recursive: true, force: true });
  await mkdir(resolve(outputModel, ".."), { recursive: true });
  await rename(temporary, outputModel);
  await writeFile(modelMarker, JSON.stringify({
    model: "tarteel-ai/whisper-base-ar-quran",
    sourceFingerprint: fingerprint,
    conversionQuantization: "float32",
    convertedAt: new Date().toISOString(),
    runtimeComputeTypes: ["cpu:int8", "cpu:int8_float32", "cuda:float16", "cuda:int8_float16"]
  }, null, 2));
  console.log("✓ Modèle CTranslate2 prêt pour CPU INT8 et CUDA float16/int8_float16.");

  if (!keepConversionEnvironment) {
    await rm(conversionVenv, { recursive: true, force: true });
    console.log("✓ Environnement temporaire de conversion supprimé.");
  }
}

const detected = await detectPython();
await ensureEnvironment(detected, runtimeVenv, runtimeRequirements, "Faster-Whisper d’exécution");
await ensureConvertedModel(detected);
console.log(`Faster-Whisper prêt : ${outputModel}`);
