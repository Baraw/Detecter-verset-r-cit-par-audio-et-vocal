import { readdir, rm } from "node:fs/promises";
import { extname, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const preservedDeclarations = new Set([
  resolve(root, "packages/web-component/src/vite-env.d.ts")
]);

async function removeGeneratedSourceArtifacts(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await removeGeneratedSourceArtifacts(path);
      continue;
    }

    const generated =
      entry.name.endsWith(".d.ts") ||
      entry.name.endsWith(".d.ts.map") ||
      entry.name.endsWith(".js") ||
      entry.name.endsWith(".js.map");

    if (generated && !preservedDeclarations.has(path)) {
      await rm(path, { force: true });
    }
  }
}

for (const workspace of ["packages", "apps"]) {
  const base = resolve(root, workspace);
  for (const name of await readdir(base, { withFileTypes: true }).catch(() => [])) {
    if (!name.isDirectory()) continue;
    const workspaceRoot = resolve(base, name.name);
    await rm(resolve(workspaceRoot, "dist"), { recursive: true, force: true });
    await rm(resolve(workspaceRoot, ".vite"), { recursive: true, force: true });
    await removeGeneratedSourceArtifacts(resolve(workspaceRoot, "src"));
  }
}

await rm(resolve(root, "release"), { recursive: true, force: true });
console.log("Nettoyage terminé.");
