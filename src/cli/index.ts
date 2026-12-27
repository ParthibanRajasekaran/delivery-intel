#!/usr/bin/env node
// ============================================================================
// delivery-intel CLI  — Cyber-Diagnostic Edition 2026
// ============================================================================
// Usage:
//   npx delivery-intel <owner/repo>
//   npx delivery-intel vercel/next.js
//   npx delivery-intel https://github.com/facebook/react
//   npx delivery-intel vercel/next.js --json
//   npx delivery-intel vercel/next.js --json --output report.json
// ============================================================================

import { analyze } from "./analyzer.js";
import type { AnalysisResult } from "./analyzer.js";
import { analyzeV2 } from "./analyzerV2.js";
import { compareRepos } from "./compareEngine.js";
import { renderCyberReport } from "./cyberRenderer.js";
import { renderVerdict } from "./verdictRenderer.js";
import { renderPRComment } from "./prCommentRenderer.js";
import { renderAidtResult } from "./aidtRenderer.js";
import { withScanSequence } from "./scanSequence.js";
import { writeStepSummary } from "./stepSummary.js";
import { computeRiskScore, type RiskBreakdown } from "./riskEngine.js";
import { generateNarrativeSummary, generateFallbackNarrative } from "./narrativeSummary.js";
import { evaluatePolicies } from "../domain/policy.js";
import { loadPolicyConfig, resolvePolicyThresholds } from "./policyConfig.js";
import { createReportProvenance } from "./reportProvenance.js";
import { executeReportCommand } from "./reportCommand.js";
import type { AnalysisMode } from "../domain/forensics.js";
import { ANALYSIS_MODES } from "../domain/forensics.js";
import { runAidt } from "../aidt/index.js";
import chalk from "chalk";
import * as fs from "node:fs";
import { execFileSync } from "node:child_process";

// Resolve absolute path of a binary from a fixed set of known safe directories.
// Using an absolute path eliminates PATH lookup entirely (S4036).
const SAFE_DIRS = ["/usr/local/bin", "/usr/bin", "/bin", "/opt/homebrew/bin", "/opt/local/bin"];
function resolveAbsPath(bin: string): string {
  for (const dir of SAFE_DIRS) {
    const full = `${dir}/${bin}`;
    if (fs.existsSync(full)) {
      return full;
    }
  }
  return bin; // fallback — binary not found in safe dirs
}

// ---------------------------------------------------------------------------
// Secure token resolution
// ---------------------------------------------------------------------------
// Priority order:
//   1. --token flag (explicit, least recommended)
//   2. GITHUB_TOKEN env var
//   3. gh auth token (GitHub CLI — recommended, token stays in OS keychain)
// ---------------------------------------------------------------------------

function resolveTokenFromGHCli(): string | null {
  try {
    // Use absolute path so no PATH lookup occurs — eliminates S4036.
    const token = execFileSync(resolveAbsPath("gh"), ["auth", "token"], {
      encoding: "utf-8",
      timeout: 5000,
      stdio: ["pipe", "pipe", "pipe"],
    }).trim();
    return token ?? null;
  } catch {
    return null;
  }
}

function resolveToken(explicitToken: string | null): {
  token: string;
  source: string;
} | null {
  if (explicitToken) {
    return { token: explicitToken, source: "--token flag" };
  }
  if (process.env.GITHUB_TOKEN) {
    return { token: process.env.GITHUB_TOKEN, source: "GITHUB_TOKEN env var" };
  }
  const ghToken = resolveTokenFromGHCli();
  if (ghToken) {
    return { token: ghToken, source: "GitHub CLI (gh auth token)" };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Palette shortcuts
// ---------------------------------------------------------------------------

const cyan = chalk.hex("#00f2fe");
const green = chalk.hex("#39ff14");
const red = chalk.hex("#ff073a");
const dim = chalk.gray;
const bold = chalk.bold.white;

// ---------------------------------------------------------------------------
// Help & Version
// ---------------------------------------------------------------------------

const VERSION: string = JSON.parse(
  fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version;

function printHelp(): void {
  console.log(`
${bold("delivery-intel")} ${dim(`v${VERSION}`)}
${cyan("Instant delivery health check for any GitHub repo.")}
${dim("Tell me, with evidence, whether this repo ships well, fails safely, and is getting better.")}

${bold("USAGE")}
  ${cyan("npx delivery-intel")} <owner/repo> [options]

${bold("EXAMPLES")}
  ${cyan("npx delivery-intel")} vercel/next.js                   ${dim("# evidence-backed health verdict")}
  ${cyan("npx delivery-intel")} vercel/next.js ${dim("--v2")}              ${dim("# v2 engine: grade + confidence + policy")}
  ${cyan("npx delivery-intel")} vercel/next.js ${dim("--v2 --pr-comment")} ${dim("# PR guardrail comment")}
  ${cyan("npx delivery-intel")} vercel/next.js ${dim("--json")}            ${dim("# raw JSON output")}
  ${cyan("npx delivery-intel")} vercel/next.js ${dim("--risk --narrative")}
  ${cyan("npx delivery-intel")} ${dim("--compare")} react/react vercel/next.js ${dim("# side-by-side trust comparison")}

${bold("OPTIONS")}
  ${chalk.hex("#ffbe0b")("--v2")}              ${bold("← New")} Use the evidence-driven v2 engine (grade, confidence, policy)
  ${chalk.hex("#ffbe0b")("--mode <mode>")}     Analysis mode: oss, adopt, pr, exec, platform (implies --v2)
  ${chalk.hex("#ffbe0b")("--config <file>")}   Explicit versioned JSON policy (implies --v2)
  ${chalk.hex("#ffbe0b")("--pr-comment")}      Write a guardrail comment file (use with --v2)
  ${chalk.hex("#ffbe0b")("--fail-below N")}    Exit code 2 if delivery score is below N (default: none)
  ${chalk.hex("#ffbe0b")("--block")}           Enable blocking violations (use with --v2 --fail-below)
  ${chalk.hex("#ffbe0b")("--json")}            Output raw JSON instead of formatted report
  ${chalk.hex("#ffbe0b")("--output <file>")}   Write JSON output to a file
  ${chalk.hex("#ffbe0b")("--token <token>")}   GitHub token (not recommended — prefer gh auth)
  ${chalk.hex("#ffbe0b")("--no-spinner")}      Disable the scanning animation
  ${chalk.hex("#ffbe0b")("--trend")}           Compare last 30 days vs prior 30 days (score deltas)
  ${chalk.hex("#ffbe0b")("--risk")}            Include workflow strain analysis
  ${chalk.hex("#ffbe0b")("--narrative")}       Generate executive narrative summary (LLM or fallback)
  ${chalk.hex("#ffbe0b")("--compare")}         Compare two repos side-by-side (trust engine)
  ${chalk.hex("#ffbe0b")("--aidt")}            ${bold("← New")} Canary trust scoring (AI authorship + review density)
  ${chalk.hex("#ffbe0b")("--pr <number>")}     PR number to analyse with --aidt
  ${chalk.hex("#ffbe0b")("--help")}            Show this help message
  ${chalk.hex("#ffbe0b")("--version")}         Show version number

${bold("AUTHENTICATION")} ${dim("(token is resolved in this order)")}
  Offline: delivery-intel report current.json --baseline previous.json --json
  Add --fail-on-regression to gate new high/critical findings; report --help for details.
  ${green("1. gh auth login")}   ${bold("← Recommended")} (token stays in OS keychain, never exposed)
                      Install: https://cli.github.com
  ${chalk.hex("#ffbe0b")("2. GITHUB_TOKEN")}    Environment variable (OK for CI — use secrets)
  ${red("3. --token")}         Inline flag (avoid — visible in shell history & ps)

${bold("LLM NARRATIVE")} ${dim("(env vars for AI-powered summary)")}
  ${chalk.hex("#ffbe0b")("DELIVERY_INTEL_LLM_API_KEY")}    API key (required for LLM mode)
  ${chalk.hex("#ffbe0b")("DELIVERY_INTEL_LLM_BASE_URL")}   Base URL (default: OpenAI)
  ${chalk.hex("#ffbe0b")("DELIVERY_INTEL_LLM_MODEL")}      Model name (default: gpt-4o-mini)
  ${dim("Without an API key, --narrative uses a template-based fallback.")}

${bold("WHAT IT MEASURES")}
  ${bold("Deploy Frequency")}       How often code ships to production
  ${bold("Change Lead Time")}       Commit → production (or PR open → merge as fallback)
  ${bold("Change Fail Rate")}       % of deployments that required rollback or recovery
  ${bold("Recovery Time")}          Time from failed deployment to successful recovery
  ${bold("Pipeline Failure Rate")}  CI workflow run reliability (separate from change fail rate)
  ${bold("Workflow Strain")}        Velocity and stability deltas — signals of delivery pressure
  ${bold("Vulnerabilities")}        OSV.dev batch scan across 7 manifest ecosystems

  Every metric shows: source · sample size · lookback window · confidence level
`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
// Arg parsing (extracted to reduce main() cognitive complexity)
// ---------------------------------------------------------------------------

interface CliArgs {
  jsonMode: boolean;
  noSpinner: boolean;
  riskMode: boolean;
  narrativeMode: boolean;
  trendMode: boolean;
  v2Mode: boolean;
  prComment: boolean;
  blockingEnabled: boolean;
  compareMode: boolean;
  aidtMode: boolean;
  failBelow: number | null;
  prNumber: number | null;
  outputFile: string | null;
  configFile: string | null;
  token: string | null;
  repo: string | null;
  compareRepoB: string | null;
  mode: AnalysisMode | null;
}

function parseCliArgs(argv: string[]): CliArgs {
  const jsonMode = argv.includes("--json");
  const noSpinner = argv.includes("--no-spinner");
  const riskMode = argv.includes("--risk");
  const narrativeMode = argv.includes("--narrative");
  const trendMode = argv.includes("--trend");
  let v2Mode = argv.includes("--v2");
  const prComment = argv.includes("--pr-comment");
  const blockingEnabled = argv.includes("--block");
  const compareMode = argv.includes("--compare");
  const aidtMode = argv.includes("--aidt");
  let outputFile: string | null = null;
  let configFile: string | null = null;
  let token: string | null = null;
  let repo: string | null = null;
  let compareRepoB: string | null = null;
  let failBelow: number | null = null;
  let prNumber: number | null = null;
  let mode: AnalysisMode | null = null;
  const valuedOptions = new Set<string>();

  if (compareMode) {
    v2Mode = true;
  }

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--config") {
      if (configFile !== null) {
        throw new Error("--config may only be supplied once.");
      }
      const value = argv[++i];
      if (!value || value.startsWith("-")) {
        throw new Error("--config requires a local JSON file path.");
      }
      configFile = value;
      v2Mode = true;
    } else if (
      argv[i] === "--baseline" ||
      argv[i] === "--current" ||
      argv[i] === "--fail-on-regression"
    ) {
      throw new Error(
        "Saved-report options require: delivery-intel report current.json --baseline previous.json",
      );
    } else if (["--output", "--token", "--pr", "--mode"].includes(argv[i])) {
      const option = argv[i];
      if (valuedOptions.has(option)) {
        throw new Error(`${option} may only be supplied once.`);
      }
      valuedOptions.add(option);
      const value = argv[++i];
      if (!value || value.startsWith("--")) {
        throw new Error(`${option} requires a value.`);
      }
      if (option === "--output") {
        outputFile = value;
      } else if (option === "--token") {
        token = value;
      } else if (option === "--pr") {
        const n = Number(value);
        if (!Number.isSafeInteger(n) || n < 1) {
          throw new Error("--pr must be a positive integer.");
        }
        prNumber = n;
      } else {
        if (!Object.hasOwn(ANALYSIS_MODES, value)) {
          throw new Error("--mode must be one of: oss, adopt, pr, exec, platform.");
        }
        mode = value as AnalysisMode;
        v2Mode = true;
      }
    } else if (argv[i] === "--fail-below") {
      const value = argv[++i];
      const n = value === undefined || value.trim() === "" ? Number.NaN : Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 100) {
        throw new Error("--fail-below must be a number between 0 and 100.");
      }
      if (failBelow !== null) {
        throw new Error("--fail-below may only be supplied once.");
      }
      failBelow = n;
    } else if (!argv[i].startsWith("--")) {
      if (compareMode && repo) {
        compareRepoB = argv[i];
      } else {
        repo = argv[i];
      }
    } else if (
      ![
        "--json",
        "--no-spinner",
        "--risk",
        "--narrative",
        "--trend",
        "--v2",
        "--pr-comment",
        "--block",
        "--compare",
        "--aidt",
      ].includes(argv[i])
    ) {
      throw new Error("Unknown option.");
    }
  }

  return {
    jsonMode,
    noSpinner,
    riskMode,
    narrativeMode,
    trendMode,
    v2Mode,
    prComment,
    blockingEnabled,
    compareMode,
    aidtMode,
    failBelow,
    prNumber,
    outputFile,
    configFile,
    token,
    repo,
    compareRepoB,
    mode,
  };
}

function protectConfigOutput(configPath: string | null, outputPath: string | null): void {
  if (!configPath || !outputPath || !fs.existsSync(outputPath)) {
    return;
  }
  const configStats = fs.statSync(configPath);
  const outputStats = fs.statSync(outputPath);
  if (
    fs.realpathSync(configPath) === fs.realpathSync(outputPath) ||
    (configStats.dev === outputStats.dev && configStats.ino === outputStats.ino)
  ) {
    throw new Error("Report output must not overwrite the policy configuration file.");
  }
}

// ---------------------------------------------------------------------------
// Auth feedback
// ---------------------------------------------------------------------------

function printAuthFeedback(resolved: { source: string } | null): void {
  console.log();
  if (resolved) {
    console.log("  " + dim(`Auth: ${resolved.source}`));
  } else {
    console.log(
      "  " +
        chalk.hex("#ffbe0b")(
          "⚠  No token — using unauthenticated mode (60 req/hr, public repos only)",
        ),
    );
    console.log(
      "  " +
        dim("Tip: run ") +
        cyan("gh auth login") +
        dim(" for 5,000 req/hr + private repo access"),
    );
  }
  console.log();
}

// ---------------------------------------------------------------------------
// Narrative resolution
// ---------------------------------------------------------------------------

async function resolveNarrative(
  result: AnalysisResult,
  risk: RiskBreakdown | undefined,
  jsonMode: boolean,
): Promise<{ narrative: string; model: string }> {
  let narrative: string | undefined;
  let model = "template";

  try {
    const llmResult = await generateNarrativeSummary({ analysis: result, risk });
    if (llmResult) {
      narrative = llmResult.narrative;
      model = llmResult.model;
    }
  } catch (llmErr: unknown) {
    if (!jsonMode) {
      const llmMsg = llmErr instanceof Error ? llmErr.message : String(llmErr);
      console.log(
        "  " +
          chalk.hex("#ffbe0b")("⚠  LLM narrative failed, using template fallback: ") +
          dim(llmMsg),
      );
    }
  }

  if (!narrative) {
    narrative = generateFallbackNarrative({ analysis: result, risk });
    model = "template";
  }

  return { narrative, model };
}

// ---------------------------------------------------------------------------
// Output handling
// ---------------------------------------------------------------------------

/** Writes serialised JSON to a file and/or stdout based on the active flags. */
function emitJsonOutput(json: string, outputFile: string | null, jsonMode: boolean): void {
  if (outputFile) {
    fs.writeFileSync(outputFile, json, "utf-8");
    if (!jsonMode) {
      console.log("  " + green("✓") + " Report saved to " + bold(outputFile));
    }
  }
  if (jsonMode) {
    console.log(json);
  }
}

function handleOutput(
  result: AnalysisResult,
  opts: {
    jsonMode: boolean;
    outputFile: string | null;
    risk?: RiskBreakdown;
    narrative?: string;
    narrativeModel?: string;
  },
): void {
  if (opts.jsonMode || opts.outputFile) {
    const output = {
      ...result,
      ...(opts.risk ? { riskScore: opts.risk } : {}),
      ...(opts.narrative ? { narrative: opts.narrative } : {}),
    };
    emitJsonOutput(JSON.stringify(output, null, 2), opts.outputFile, opts.jsonMode);
  } else {
    console.log(
      renderCyberReport(result, {
        risk: opts.risk,
        narrative: opts.narrative,
        narrativeModel: opts.narrativeModel,
      }),
    );
  }

  if (process.env.GITHUB_ACTIONS) {
    const wrote = writeStepSummary(result);
    if (wrote && !opts.jsonMode) {
      console.log("  " + green("✓") + " Step Summary written (SVG health ring attached)");
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args[0] === "report") {
    const report = executeReportCommand(args.slice(1));
    console.log(report.output);
    process.exitCode = report.exitCode;
    return;
  }

  if (args.includes("--help") || args.includes("-h") || args.length === 0) {
    printHelp();
    process.exit(0);
  }

  if (args.includes("--version") || args.includes("-v")) {
    console.log(VERSION);
    process.exit(0);
  }

  const cli = parseCliArgs(args);
  const config = cli.configFile ? loadPolicyConfig(cli.configFile) : undefined;
  const thresholds = resolvePolicyThresholds(config, cli.failBelow);
  if (cli.configFile && (cli.compareMode || (cli.aidtMode && cli.prNumber === null))) {
    throw new Error(
      "--config applies to one-repository v2 analysis or the offline report command, not --compare or incomplete --aidt requests.",
    );
  }
  protectConfigOutput(cli.configFile, cli.outputFile);
  const resolved = resolveToken(cli.token);
  const token = resolved?.token ?? null;

  if (!cli.repo) {
    console.error(red("Error:") + " No repository specified.");
    console.error(dim("Usage: npx delivery-intel <owner/repo>"));
    process.exit(1);
  }

  if (!cli.jsonMode) {
    printAuthFeedback(resolved);
  }

  try {
    // ── aidt standalone path ─────────────────────────────────────────────────
    if (cli.aidtMode && !cli.v2Mode) {
      if (cli.prNumber === null) {
        console.error(red("Error:") + " --aidt requires --pr <number>");
        process.exit(1);
      }
      const [owner, repo] = (cli.repo ?? "").split("/");
      if (!owner || !repo) {
        console.error(red("Error:") + " Invalid repository format. Use owner/repo.");
        process.exit(1);
      }
      const aidtResult = await runAidt({
        owner,
        repo,
        prNumber: cli.prNumber,
        token: token ?? undefined,
        copilotOrgToken: process.env.COPILOT_ORG_TOKEN,
      });
      if (cli.jsonMode || cli.outputFile) {
        const json = JSON.stringify(aidtResult, null, 2);
        emitJsonOutput(json, cli.outputFile, cli.jsonMode);
      } else {
        console.log(renderAidtResult(aidtResult));
      }
      return;
    }

    // ── compare path ─────────────────────────────────────────────────────────
    if (cli.compareMode) {
      if (!cli.compareRepoB) {
        console.error(
          red("Error:") + " --compare requires two repos: --compare owner/repoA owner/repoB",
        );
        process.exit(1);
      }
      const modeForCompare = cli.mode ?? "adopt";
      const [resultA, resultB] = await Promise.all([
        analyzeV2(cli.repo, token ?? undefined, { mode: modeForCompare }),
        analyzeV2(cli.compareRepoB, token ?? undefined, { mode: modeForCompare }),
      ]);
      const comparison = compareRepos(resultA, resultB);

      if (cli.jsonMode || cli.outputFile) {
        const json = JSON.stringify(comparison, null, 2);
        emitJsonOutput(json, cli.outputFile, cli.jsonMode);
      } else {
        console.log();
        console.log(
          bold("  COMPARE: ") + cyan(comparison.repoA) + dim(" vs ") + cyan(comparison.repoB),
        );
        console.log();
        if (comparison.trustScoreA !== null && comparison.trustScoreB !== null) {
          console.log(
            "  " +
              bold("Trust Score: ") +
              `${comparison.trustScoreA}` +
              dim(" vs ") +
              `${comparison.trustScoreB}` +
              dim(` → Winner: ${comparison.winner}`),
          );
          console.log(
            "  " +
              bold("Trust Level: ") +
              `${comparison.trustLevelA}` +
              dim(" vs ") +
              `${comparison.trustLevelB}`,
          );
          console.log();
        }
        if (comparison.dimensions.length > 0) {
          console.log(bold("  DIMENSIONS"));
          for (const d of comparison.dimensions) {
            const bar = d.winner === "a" ? green("◀") : d.winner === "b" ? red("▶") : dim("=");
            console.log(
              `    ${bar} ${d.name.padEnd(28)} ${String(d.repoA).padStart(3)} vs ${String(d.repoB).padStart(3)}`,
            );
          }
          console.log();
        }
        console.log(bold("  METRICS"));
        for (const m of comparison.metrics) {
          const bar = m.winner === "a" ? green("◀") : m.winner === "b" ? red("▶") : dim("=");
          console.log(
            `    ${bar} ${m.name.padEnd(28)} ${m.tierA.padStart(7)} vs ${m.tierB.padStart(7)}`,
          );
        }
        console.log();
        console.log("  " + dim(comparison.headline));
        console.log("  " + dim(comparison.narrative));
        console.log();
      }
      return;
    }

    // ── v2 path ──────────────────────────────────────────────────────────────
    if (cli.v2Mode) {
      const v2Task = analyzeV2(cli.repo, token ?? undefined, { mode: cli.mode });
      const result =
        !cli.jsonMode && !cli.noSpinner ? await withScanSequence(v2Task) : await v2Task;

      // Apply policy thresholds — blockBelowScore if --fail-below is set
      result.provenance = createReportProvenance(
        VERSION,
        cli.mode ?? "oss",
        thresholds,
        cli.blockingEnabled,
      );
      const policy = evaluatePolicies(
        result.metrics,
        result.vulnerabilities,
        result.scores.delivery,
        thresholds,
        cli.blockingEnabled,
      );

      // Fetch AIDT result if requested (before emitting any output so JSON is combined)
      let aidtPayload: Awaited<ReturnType<typeof runAidt>> | undefined;
      if (cli.aidtMode && cli.prNumber !== null) {
        const [aidtOwner, aidtRepo] = (cli.repo ?? "").split("/");
        if (aidtOwner && aidtRepo) {
          aidtPayload = await runAidt({
            owner: aidtOwner,
            repo: aidtRepo,
            prNumber: cli.prNumber,
            token: token ?? undefined,
            copilotOrgToken: process.env.COPILOT_ORG_TOKEN,
          });
        }
      }

      if (cli.jsonMode || cli.outputFile) {
        const output = aidtPayload
          ? { ...result, policy, aidt: aidtPayload }
          : { ...result, policy };
        const json = JSON.stringify(output, null, 2);
        if (cli.outputFile) {
          fs.writeFileSync(cli.outputFile, json, "utf-8");
        }
        if (cli.jsonMode) {
          console.log(json);
        }
      } else {
        console.log(renderVerdict(result, policy));
        if (aidtPayload) {
          console.log(renderAidtResult(aidtPayload));
        }
      }

      // PR comment — write to a file and optionally post via gh CLI
      if (cli.prComment || process.env.GITHUB_ACTIONS) {
        const comment = renderPRComment(result, policy);
        if (process.env.GITHUB_STEP_SUMMARY) {
          fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, comment + "\n");
        }
        if (cli.prComment) {
          // Write to a file so the workflow can post it via gh pr comment
          fs.writeFileSync("delivery-intel-pr-comment.md", comment, "utf-8");
          if (!cli.jsonMode) {
            console.log("  " + green("✓") + " PR comment saved to delivery-intel-pr-comment.md");
          }
        }
      }

      if (policy.shouldBlock) {
        process.exit(2);
      }
      if (cli.failBelow !== null && result.scores.delivery.score < cli.failBelow) {
        process.exit(2);
      }
      return;
    }

    // ── v1 path (unchanged) ──────────────────────────────────────────────────
    const analysisTask = analyze(cli.repo, token ?? undefined, { withTrend: cli.trendMode });
    const result =
      !cli.jsonMode && !cli.noSpinner ? await withScanSequence(analysisTask) : await analysisTask;

    const risk = cli.riskMode ? computeRiskScore({ doraMetrics: result.doraMetrics }) : undefined;

    let narrative: string | undefined;
    let narrativeModel = "template";
    if (cli.narrativeMode) {
      const nr = await resolveNarrative(result, risk, cli.jsonMode);
      narrative = nr.narrative;
      narrativeModel = nr.model;
    }

    handleOutput(result, {
      jsonMode: cli.jsonMode,
      outputFile: cli.outputFile,
      risk,
      narrative,
      narrativeModel,
    });

    if (result.overallScore < 25) {
      process.exit(2);
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(red.bold("Error:") + " " + msg);
    process.exit(1);
  }
}

await main().catch((err: unknown) => {
  console.error(
    red.bold("Error:") + " " + (err instanceof Error ? err.message : "Invalid command."),
  );
  process.exitCode = 1;
});
