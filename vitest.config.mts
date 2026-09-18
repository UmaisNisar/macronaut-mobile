import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

/**
 * The rules of the app — targets, scoring, the week budget, the offline
 * estimator — are plain TypeScript with no React in them, so they are tested
 * in Node rather than through a simulator. These are the website's own tests,
 * carried over unchanged: they are the specification both apps answer to, and
 * the first thing that would tell us the two have drifted.
 */
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
  },
});
