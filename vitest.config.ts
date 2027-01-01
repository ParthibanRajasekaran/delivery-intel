import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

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
      reporter: ["text", "text-summary", "lcov", "html"],
      include: ["src/lib/**", "src/cli/**", "src/jittest/**"],
      exclude: [
        "src/__tests__/setup.ts",
        "src/cli/index.ts", // CLI entry point — side-effect-heavy, tested via E2E
        "src/cli/scanSequence.ts", // spinner I/O — not unit-testable
        "src/cli/analyzer.ts", // integration with Octokit APIs
        "src/cli/analyzerV2.ts", // integration orchestrator — calls collectors/normaliser
        "src/cli/prCommentRenderer.ts", // Markdown output formatting
        "src/cli/verdictRenderer.ts", // terminal output formatting
        "src/lib/cache.ts", // Redis integration
        "src/lib/github.ts", // Octokit integration
        "src/lib/vulnerabilities.ts", // OSV.dev integration
        "src/jittest/cli.ts", // CLI entry point — side-effect-heavy
      ],
      thresholds: {
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
