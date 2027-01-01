import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    // Tests must not be disabled or focused (no eslint-plugin-vitest needed).
    files: ["**/*.test.ts", "**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "CallExpression[callee.object.name=/^(it|test|describe)$/][callee.property.name=/^(skip|only|todo)$/]",
          message: "Do not skip, focus or stub tests. Fix or delete the test.",
        },
      ],
    },
  },
  {
    rules: {
      // Enforce clean code
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports" }],
      "prefer-const": "error",
      "no-var": "error",
      eqeqeq: ["error", "always"],
      curly: ["error", "all"],
    },
  },
  {
    // Collectors report failures as values (ADR-002). A catch must bind the
    // error so it can be classified, and must not return it away as data.
    files: ["src/collectors/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { caughtErrors: "all", argsIgnorePattern: "^_" },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CatchClause[param=null]",
          message:
            "Bind the error and classify it (see collectors/github/result.ts). A bare catch hides a failed source as no data (ADR-002).",
        },
        {
          selector:
            "CatchClause > BlockStatement > ReturnStatement[argument.type='ArrayExpression'][argument.elements.length=0]",
          message:
            "Do not turn a failure into an empty list. Return unavailable(...) so the gap is visible (ADR-002).",
        },
      ],
    },
  },
  {
    // Standalone Node scripts
    files: ["tools/**/*.mjs"],
    rules: { "no-console": "off" },
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        fetch: "readonly",
        URL: "readonly",
        Request: "readonly",
      },
    },
  },
  {
    // CLI files — allow console usage
    files: ["src/cli/**/*.ts"],
    rules: {
      "no-console": "off",
    },
  },
  {
    ignores: [
      "node_modules/",
      ".next/",
      "dist/",
      "bin/",
      "*.config.js",
      "*.config.mjs",
      ".dependency-cruiser.cjs",
      "tools/egress-guard.cjs",
    ],
  },
);
