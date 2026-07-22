import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

export const root = resolve(import.meta.dirname, "..");
export const stateDir = resolve(root, ".qaa");
export const buildStatePath = resolve(stateDir, "build-state.json");
export const dependencyStatePath = resolve(stateDir, "dependency-state.json");

const ignoredDirectories = new Set([
  ".git", ".qaa", ".venv", ".venv-convert", ".vite", "bin", "dist", "models", "node_modules", "release"
]);
const ignoredFiles = new Set(["package-lock.json"]);
const allowedExtensions = new Set([
  ".cjs", ".cmd", ".css", ".html", ".js", ".json", ".mjs", ".py", ".ts", ".tsx", ".txt"
]);

async function collect(directory, output) {
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory() && ignoredDirectories.has(entry.name)) continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await collect(path, output);
      continue;
    }
    if (ignoredFiles.has(entry.name)) continue;
    const dot = entry.name.lastIndexOf(".");
    const extension = dot >= 0 ? entry.name.slice(dot) : "";
    if (allowedExtensions.has(extension) || ["LICENSE"].includes(entry.name)) output.push(path);
  }
}

export async function sourceFingerprint() {
  const files = [];
  for (const entry of [
    resolve(root, "package.json"),
    resolve(root, "tsconfig.base.json"),
    resolve(root, "scripts"),
    resolve(root, "apps"),
    resolve(root, "packages"),
    resolve(root, "models/manifest.json"),
    resolve(root, "models/optional-models.json")
  ]) {
    if (!existsSync(entry)) continue;
    const info = await import("node:fs/promises").then(({ stat }) => stat(entry));
    if (info.isDirectory()) await collect(entry, files);
    else files.push(entry);
  }
  files.sort();
  const hash = createHash("sha256");
  for (const path of files) {
    hash.update(relative(root, path).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(await readFile(path));
    hash.update("\0");
  }
  return hash.digest("hex");
}

export async function lockFingerprint() {
  const path = resolve(root, "package-lock.json");
  if (!existsSync(path)) return "none";
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

export async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return null; }
}

export async function writeJson(path, value) {
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2));
}

export function requiredBuildOutputsExist() {
  return [
    resolve(root, "apps/standalone/dist/index.html"),
    resolve(root, "apps/local-api/dist/server.js")
  ].every(existsSync);
}

export function dependenciesExist() {
  return [
    resolve(root, "node_modules/vite/package.json"),
    resolve(root, "node_modules/tsx/package.json"),
    resolve(root, "node_modules/typescript/package.json")
  ].every(existsSync);
}

export async function writeCurrentBuildState() {
  const state = {
    version: 1,
    sourceFingerprint: await sourceFingerprint(),
    lockFingerprint: await lockFingerprint(),
    builtAt: new Date().toISOString()
  };
  await writeJson(buildStatePath, state);
  return state;
}
