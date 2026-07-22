import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "apps/web",
  publicDir: "../../public",
  server: { fs: { allow: ["../.."] } },
  build: { outDir: "../../dist/web", emptyOutDir: true },
  test: { environment: "jsdom", setupFiles: ["../../test/setup.ts"], include: ["../../test/web/**/*.vitest.ts", "../../test/web/**/*.vitest.tsx"] },
});
