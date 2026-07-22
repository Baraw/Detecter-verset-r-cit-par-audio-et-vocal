import { mkdir, rm, cp } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { execFileSync } from "node:child_process";

const root = resolve(import.meta.dirname, "..");
const releaseDir = resolve(root, "release");
const releaseName = "quran-audio-aligner-v0.2.4";
const stage = resolve(releaseDir, releaseName);
await rm(releaseDir, { recursive: true, force: true });
await mkdir(stage, { recursive: true });

const excludedParts = new Set([
  "node_modules", "dist", ".venv", ".venv-convert", ".git", "release"
]);
const excludedDownloadedModels = [
  `models${sep}optional`,
  `apps${sep}local-api${sep}models${sep}optional`,
  `apps${sep}standalone${sep}public${sep}models${sep}optional`
];

function includeSource(source) {
  const path = relative(root, source);
  const parts = path.split(sep);
  if (parts.some((part) => excludedParts.has(part))) return false;
  return !excludedDownloadedModels.some((prefix) => path === prefix || path.startsWith(`${prefix}${sep}`));
}

for (const item of [
  "apps", "packages", "scripts", "models", "docs", "examples", "skills",
  "package.json", "package-lock.json", "tsconfig.base.json", "README.md",
  "ARCHITECTURE_AI_GUIDE.md", "CAHIER_DES_CHARGES.md", "DOCUMENTATION_COMPLETE.md",
  "LICENSE", "THIRD_PARTY_NOTICES.md", "MODEL_LICENSES.md", "DATA_SOURCES.md",
  "VALIDATION_REPORT.md", "README_PATCH_V0.2.4.md"
]) {
  await cp(resolve(root, item), resolve(stage, item), {
    recursive: true,
    filter: includeSource
  });
}

execFileSync("zip", ["-qr", `${releaseName}-source.zip`, releaseName], {
  cwd: releaseDir,
  stdio: "inherit"
});
console.log(resolve(releaseDir, `${releaseName}-source.zip`));
