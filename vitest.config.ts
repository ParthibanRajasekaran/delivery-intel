import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Tests must not depend on the machine time zone (flaky-test policy).
process.env.TZ = "UTC";

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    passWithNoTests: false,
    environment: "jsdom",
    setupFiles: ["./src/__tests__/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "text-summary", "lcov", "html", "json-summary"],
      include: [
        "src/domain/**",
        "src/normalize/**",
        "src/metrics/**",
        "src/scoring/**",
        "src/collectors/**",
        "src/security/**",
        "src/shared/**",
        "src/aidt/**",
        "src/cli/**",
        "src/lib/**",
        "src/jittest/**",
      ],
      exclude: [
        "src/**/__tests__/**",
        "src/cli/index.ts", // CLI entry point: side-effect-heavy, exercised by the CLI baseline subprocess matrix
        "src/cli/scanSequence.ts", // spinner I/O: not unit-testable
        "src/lib/cache.ts", // Redis integration
        "src/lib/github.ts", // Octokit integration
        "src/lib/vulnerabilities.ts", // OSV.dev integration
        "src/jittest/cli.ts", // CLI entry point: side-effect-heavy
      ],
      thresholds: {
        // Coarse safety net. The ratchet (tools/coverage-ratchet.mjs,
        // coverage-baseline.json) holds the exact, rising floors.
        statements: 81,
        branches: 70,
        functions: 84,
        lines: 81,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
