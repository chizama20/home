import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// convex-test runs Convex functions in the edge runtime
// (convex/_generated/ai/guidelines.md, Testing guidelines). src/ tests are
// plain logic (no DOM) and share the same runtime.
export default defineConfig({
  resolve: {
    // Mirrors tsconfig.json "paths".
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts", "src/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
    // Password hashing (scrypt in JS) makes auth-heavy convex-test cases take
    // seconds under a loaded full run; 5s default caused flaky timeouts.
    testTimeout: 20_000,
  },
});
