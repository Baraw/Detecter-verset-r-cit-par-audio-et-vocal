import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

const source = (relativePath: string): string =>
  fileURLToPath(new URL(relativePath, import.meta.url));

const workspaceAliases = {
  "@quran-aligner/browser": source("../browser/src/index.ts"),
  "@quran-aligner/core": source("../core/src/index.ts"),
  "@quran-aligner/shared": source("../shared/src/index.ts")
};

export default defineConfig({
  base: "./",
  resolve: {
    alias: workspaceAliases,
    preserveSymlinks: false
  },
  build: {
    target: "es2022",
    lib: {
      entry: "src/index.ts",
      formats: ["es"],
      fileName: "index"
    },
    sourcemap: true,
    minify: false
  },
  worker: { format: "es" }
});
