import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildStatePath,
  dependenciesExist,
  dependencyStatePath,
  lockFingerprint,
  readJson,
  requiredBuildOutputsExist,
  root,
  sourceFingerprint,
  writeCurrentBuildState,
  writeJson
} from "./project-state.mjs";
import { createNpmInvocation } from "./process-command.mjs";

const children = new Set();
const launcherLogPath = resolve(root, ".qaa", "launcher-error.log");
let shuttingDown = false;

function run(command, args, options = {}) {
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    const child = spawn(command, args, {
      cwd: options.cwd ?? root,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: options.stdio ?? "inherit",
      windowsHide: false
    });

    child.once("error", (error) => {
      if (settled) return;
      settled = true;
      const code = error && typeof error === "object" && "code" in error
        ? ` (${String(error.code)})`
        : "";
      reject(new Error(`Impossible de lancer ${options.display ?? command}${code} : ${error.message}`));
    });

    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) resolvePromise();
      else reject(new Error(`${options.display ?? `${command} ${args.join(" ")}`} a échoué avec le code ${code}.`));
    });
  });
}

function runNpm(args, options = {}) {
  const invocation = createNpmInvocation(args);
  return run(invocation.command, invocation.args, {
    ...options,
    display: invocation.display
  });
}

async function ensureDependencies() {
  const currentLock = await lockFingerprint();
  const state = await readJson(dependencyStatePath);
  if (dependenciesExist() && state?.lockFingerprint === currentLock) return;
  console.log("Installation ou mise à jour des dépendances npm…");
  await runNpm(["install", "--no-audit", "--no-fund"]);
  await writeJson(dependencyStatePath, {
    lockFingerprint: await lockFingerprint(),
    installedAt: new Date().toISOString()
  });
}

async function ensureBuild() {
  const [fingerprint, currentLock, state] = await Promise.all([
    sourceFingerprint(),
    lockFingerprint(),
    readJson(buildStatePath)
  ]);
  const stale = !requiredBuildOutputsExist() ||
    state?.sourceFingerprint !== fingerprint ||
    state?.lockFingerprint !== currentLock;
  if (!stale) {
    console.log(`✓ Build déjà à jour (${state.builtAt ?? "date inconnue"}).`);
    return false;
  }
  console.log("Sources nouvelles, dépendances modifiées ou build absent : lancement automatique de npm run build…");
  await runNpm(["run", "build"]);
  await writeCurrentBuildState();
  return true;
}

function spawnService(label, npmArgs) {
  console.log(`Démarrage : ${label}`);
  const invocation = createNpmInvocation(npmArgs);
  const child = spawn(invocation.command, invocation.args, {
    cwd: root,
    env: process.env,
    stdio: "inherit",
    windowsHide: false
  });
  children.add(child);

  child.once("error", (error) => {
    children.delete(child);
    if (!shuttingDown) {
      console.error(`Impossible de démarrer ${label} : ${error.message}`);
      void shutdown(1);
    }
  });

  child.once("exit", (code) => {
    children.delete(child);
    if (!shuttingDown && code && code !== 0) {
      console.error(`${label} s’est arrêté avec le code ${code}.`);
      void shutdown(1);
    }
  });
  return child;
}

async function endpointReady(url, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (response.ok) return true;
    } catch {
      // Serveur pas encore prêt.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 800));
  }
  return false;
}

async function terminateWindowsPort(port) {
  if (process.platform !== "win32") return;
  const output = await new Promise((resolvePromise) => {
    const child = spawn("netstat", ["-ano", "-p", "tcp"], {
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true
    });
    let text = "";
    child.stdout.on("data", (chunk) => { text += chunk; });
    child.once("close", () => resolvePromise(text));
    child.once("error", () => resolvePromise(""));
  });
  const pids = new Set();
  for (const line of String(output).split(/\r?\n/)) {
    if (!/LISTENING/i.test(line)) continue;
    const columns = line.trim().split(/\s+/);
    const local = columns[1] ?? "";
    if (!local.endsWith(`:${port}`)) continue;
    const pid = Number(columns.at(-1));
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) pids.add(pid);
  }
  for (const pid of pids) {
    await new Promise((resolvePromise) => {
      const killer = spawn("taskkill", ["/PID", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true
      });
      killer.once("close", resolvePromise);
      killer.once("error", resolvePromise);
    });
  }
}

function openBrowser(url) {
  const [command, args] = process.platform === "win32"
    ? [process.env.ComSpec || process.env.COMSPEC || "cmd.exe", ["/d", "/s", "/c", `start "" "${url}"`]]
    : process.platform === "darwin"
      ? ["open", [url]]
      : ["xdg-open", [url]];
  const child = spawn(command, args, {
    detached: true,
    stdio: "ignore",
    windowsHide: true
  });
  child.unref();
}

async function killTree(child) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    await new Promise((resolvePromise) => {
      const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true
      });
      killer.once("close", resolvePromise);
      killer.once("error", resolvePromise);
    });
  } else {
    child.kill("SIGTERM");
  }
}

async function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("\nArrêt des serveurs…");
  await Promise.all([...children].map(killTree));
  process.exit(code);
}

async function writeFailureLog(error) {
  const message = error instanceof Error ? error.message : String(error);
  const details = error instanceof Error && error.stack ? error.stack : message;
  try {
    await mkdir(resolve(root, ".qaa"), { recursive: true });
    await writeFile(launcherLogPath, [
      `Date : ${new Date().toISOString()}`,
      `Node : ${process.version}`,
      `Plateforme : ${process.platform} ${process.arch}`,
      `Projet : ${root}`,
      "",
      details,
      ""
    ].join("\r\n"));
    return launcherLogPath;
  } catch {
    return null;
  }
}

process.on("SIGINT", () => void shutdown(0));
process.on("SIGTERM", () => void shutdown(0));
process.on("uncaughtException", async (error) => {
  console.error(error);
  const path = await writeFailureLog(error);
  if (path) console.error(`Journal complet : ${path}`);
  void shutdown(1);
});

try {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if ((major ?? 0) < 20 || ((major ?? 0) === 20 && (minor ?? 0) < 11)) {
    throw new Error(`Node.js 20.11+ requis. Version détectée : ${process.versions.node}`);
  }

  await ensureDependencies();
  const rebuilt = await ensureBuild();

  const apiUrl = process.env.QAA_API_URL ?? "http://127.0.0.1:17863";
  const webUrl = process.env.QAA_WEB_URL ?? "http://127.0.0.1:4173";

  if (rebuilt) {
    await terminateWindowsPort(Number(new URL(apiUrl).port || 17863));
    await terminateWindowsPort(Number(new URL(webUrl).port || 4173));
  }

  let apiStarted = false;
  if (!await endpointReady(`${apiUrl}/v1/health`, 1500)) {
    spawnService("API locale", ["run", "start", "-w", "@quran-aligner/local-api"]);
    apiStarted = true;
  } else {
    console.log("✓ API locale déjà active.");
  }

  let webStarted = false;
  if (!await endpointReady(webUrl, 1500)) {
    spawnService("application web", [
      "run", "preview", "-w", "@quran-aligner/standalone", "--",
      "--host", "127.0.0.1", "--port", "4173", "--strictPort"
    ]);
    webStarted = true;
  } else {
    console.log("✓ Serveur web déjà actif.");
  }

  const [apiReady, webReady] = await Promise.all([
    endpointReady(`${apiUrl}/v1/health`),
    endpointReady(webUrl)
  ]);
  if (!apiReady) throw new Error(`L’API locale n’a pas répondu : ${apiUrl}`);
  if (!webReady) throw new Error(`L’application web n’a pas répondu : ${webUrl}`);

  console.log(`\n✓ API : ${apiUrl}`);
  console.log(`✓ Application : ${webUrl}`);
  console.log("La fenêtre peut rester ouverte. Ctrl+C arrête les serveurs lancés par ce script.\n");
  openBrowser(webUrl);

  if (!apiStarted && !webStarted) {
    console.log("Les deux services étaient déjà actifs. Fermeture du lanceur.");
    process.exit(0);
  }
  await new Promise(() => undefined);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`\nÉCHEC : ${message}`);
  const path = await writeFailureLog(error);
  if (path) console.error(`Journal complet : ${path}`);
  await shutdown(1);
}
