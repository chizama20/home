import { defineConfig } from "vitest/config";

// convex-test runs Convex functions in the edge runtime
// (convex/_generated/ai/guidelines.md, Testing guidelines).
export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["convex/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
