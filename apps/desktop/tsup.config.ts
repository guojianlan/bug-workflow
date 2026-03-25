import { defineConfig } from "tsup";

const noExternal = [
  "@bugfix/shared-types",
  "@bugfix/local-service",
  "@bugfix/runner",
  "@bugfix/db",
  "@bugfix/config",
  "@bugfix/git-runtime",
  "@bugfix/executor",
  "@bugfix/logger",
  "@bugfix/prompt-builder",
  "@bugfix/source-adapters"
];

export default defineConfig({
  entry: ["src/main/main.ts", "src/main/preload.ts"],
  format: ["cjs"],
  outDir: "dist/main",
  target: "es2022",
  external: ["electron"],
  noExternal,
  clean: true
});
