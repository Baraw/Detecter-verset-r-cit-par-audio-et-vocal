import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const required = [
  "packages/shared/dist/index.js",
  "packages/shared/dist/index.d.ts",
  "packages/core/dist/index.js",
  "packages/core/dist/index.d.ts"
];

for (const file of required) {
  try { await access(resolve(root, file)); }
  catch { throw new Error(`Artefact de build manquant: ${file}. Respecter l’ordre shared → core → browser.`); }
}

const runtimeConfigs = [
  "packages/browser/vite.config.ts",
  "packages/web-component/vite.config.ts",
  "apps/standalone/vite.config.ts"
];
for (const file of runtimeConfigs) {
  const text = await readFile(resolve(root, file), "utf8");
  if (/dist\/.*\.d\.ts|dist.*index\.d\.ts/.test(text)) {
    throw new Error(`Alias runtime interdit vers un .d.ts dans ${file}`);
  }
}
console.log("Workspace preflight: OK");
