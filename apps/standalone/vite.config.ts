import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";

const source = (relativePath: string): string =>
  fileURLToPath(new URL(relativePath, import.meta.url));

const workspaceAliases = {
  "@quran-aligner/browser": source("../../packages/browser/src/index.ts"),
  "@quran-aligner/local-client": source("../../packages/local-client/src/index.ts"),
  "@quran-aligner/core": source("../../packages/core/src/index.ts"),
  "@quran-aligner/shared": source("../../packages/shared/src/index.ts")
};

export default defineConfig({
  base: "./",
  resolve: {
    alias: workspaceAliases,
    preserveSymlinks: false
  },
  build: {
    target: "es2022",
    sourcemap: true,
    outDir: "dist"
  },
  worker: { format: "es" },
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  },
  preview: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp"
    }
  }
});
