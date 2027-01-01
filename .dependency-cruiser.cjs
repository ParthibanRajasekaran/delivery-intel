/**
 * Architecture boundaries for delivery-intel.
 *
 * Direction of dependencies, from the leaf upward:
 *   domain  <-  normalize, metrics, scoring, security, collectors  <-  cli
 *
 * Every rule is severity "error". Run with `npm run arch`.
 * See docs/architecture.md for the reasoning behind each rule.
 */
const CORE = "^src/(domain|normalize|metrics|scoring)/";
const UPWARD = "^src/(cli|aidt|collectors|security|shared|app|components|lib|types|jittest)/";
const DASHBOARD = "^src/(app|components|lib|types)/";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-cycle",
      comment: "Circular dependencies make load order and tests fragile.",
      severity: "error",
      from: { pathNot: "\\.test\\.ts$|/__tests__/" },
      to: { circular: true },
    },
    {
      name: "domain-leaf",
      comment:
        "src/domain is a dependency-free leaf: it imports nothing else in src and no npm packages.",
      severity: "error",
      from: { path: "^src/domain/" },
      to: {
        pathNot: "^src/domain/",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "domain-leaf-types",
      comment: "Even type-only imports must stay inside src/domain.",
      severity: "error",
      from: { path: "^src/domain/" },
      to: { path: "^src/", pathNot: "^src/domain/" },
    },
    {
      name: "core-no-upward",
      comment:
        "Core layers (domain, normalize, metrics, scoring) must not import adapters, the CLI or the dashboard.",
      severity: "error",
      from: { path: CORE, pathNot: "\\.test\\.ts$|/__tests__/" },
      to: { path: UPWARD },
    },
    {
      name: "no-network-in-core",
      comment: "Network access belongs in adapters (collectors, security), never in core.",
      severity: "error",
      from: { path: CORE },
      to: {
        path: "node_modules/(@octokit|octokit|undici|node-fetch)|^(node:)?https?$",
        dependencyTypes: ["npm", "npm-dev", "npm-optional", "npm-peer", "core"],
      },
    },
    {
      name: "adapters-isolated",
      comment:
        "Collectors and security are adapters: they may use domain and shared, not each other, core or the CLI.",
      severity: "error",
      from: { path: "^src/(collectors|security)/", pathNot: "\\.test\\.ts$|/__tests__/" },
      to: { path: "^src/(cli|aidt|normalize|metrics|scoring|app|components|lib|types)/" },
    },
    {
      name: "cli-graph-no-dashboard",
      comment: "The CLI, core and adapters must not import the Next.js dashboard code.",
      severity: "error",
      from: {
        path: "^src/(cli|aidt|domain|normalize|metrics|scoring|collectors|security|shared)/",
      },
      to: { path: DASHBOARD },
    },
    {
      name: "no-cli-entry-import",
      comment: "Nothing imports the CLI entry point; it is only executed via bin/.",
      severity: "error",
      from: { pathNot: "^src/cli/index\\.ts$" },
      to: { path: "^src/cli/index\\.ts$" },
    },
    {
      name: "no-dev-deps-in-shipped-code",
      comment: "Published code must not import devDependencies.",
      severity: "error",
      from: {
        path: "^src/(cli|aidt|domain|normalize|metrics|scoring|collectors|security|shared)/",
        pathNot: "\\.test\\.ts$|/__tests__/",
      },
      to: { dependencyTypes: ["npm-dev"] },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    exclude: { path: "\\.test\\.ts$|/__tests__/" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types", "typings"],
    },
    reporterOptions: { text: { highlightFocused: true } },
  },
};
