import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const allowed = new Set([
  resolve(root, "packages/web-component/src/vite-env.d.ts")
]);
const violations = [];

async function inspect(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await inspect(path);
      continue;
    }
    if (
      (entry.name.endsWith(".d.ts") || entry.name.endsWith(".d.ts.map") ||
        entry.name.endsWith(".js") || entry.name.endsWith(".js.map")) &&
      !allowed.has(path)
    ) {
      violations.push(path.replace(`${root}/`, ""));
    }
  }
}

for (const workspace of ["packages", "apps"]) {
  const base = resolve(root, workspace);
  for (const entry of await readdir(base, { withFileTypes: true }).catch(() => [])) {
    if (entry.isDirectory()) await inspect(resolve(base, entry.name, "src"));
  }
}

if (violations.length > 0) {
  throw new Error(`Artefacts générés interdits dans src/:\n- ${violations.join("\n- ")}`);
}
console.log("Source tree preflight: OK");
