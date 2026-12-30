import * as fs from "node:fs";
import * as path from "node:path";
import { loadPolicyConfig, resolveRegressionOptions } from "./policyConfig.js";
import { compareReportStrings, loadSavedReport } from "./savedReport.js";
import { compareSavedReports, renderReportComparison } from "./reportComparison.js";

export const REPORT_HELP = `Compare saved v2 reports locally; no authentication or network requests.

USAGE
  delivery-intel report current.json --baseline previous.json [options]

OPTIONS
  --config <file>       Explicit JSON config (regression settings only on this path)
  --json                Emit a machine-readable comparison
  --output <file>       Save JSON without overwriting any input
  --fail-on-regression  Gate new or escalated high/critical findings (configurable)
  --help                Show this help

EXIT CODES
  0 completed; 1 invalid or inconclusive required evidence; 2 defined regression
Score deltas are descriptive and never gate. A pass concerns only scanned inputs.`;

interface ReportArguments {
  current: string;
  baseline: string;
  config?: string;
  output?: string;
  json: boolean;
  failOnRegression: boolean;
}

function parseReportArguments(args: string[]): ReportArguments {
  const seen = new Set<string>();
  const paths: Record<string, string> = {};
  let current: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("-")) {
      if (!["--baseline", "--config", "--output", "--json", "--fail-on-regression"].includes(arg)) {
        throw new Error("Unknown report option. Use: delivery-intel report --help");
      }
      if (seen.has(arg)) {
        throw new Error(`Duplicate report option: ${arg}`);
      }
      seen.add(arg);
      if (["--baseline", "--config", "--output"].includes(arg)) {
        const value = args[++i];
        if (!value || value.startsWith("-")) {
          throw new Error(`${arg} requires a local file path.`);
        }
        paths[arg] = value;
      }
    } else {
      if (current) {
        throw new Error("Report comparison accepts exactly one current report path.");
      }
      current = arg;
    }
  }
  if (!current || !paths["--baseline"]) {
    throw new Error("Use: delivery-intel report current.json --baseline previous.json");
  }
  return {
    current,
    baseline: paths["--baseline"],
    config: paths["--config"],
    output: paths["--output"],
    json: seen.has("--json"),
    failOnRegression: seen.has("--fail-on-regression"),
  };
}

function canonicalOutput(output: string): string {
  if (fs.existsSync(output)) {
    return fs.realpathSync(output);
  }
  return path.join(fs.realpathSync(path.dirname(path.resolve(output))), path.basename(output));
}

function protectInputs(output: string | undefined, inputs: string[]): void {
  if (!output) {
    return;
  }
  const destination = canonicalOutput(output);
  const outStat = fs.existsSync(destination) ? fs.statSync(destination) : undefined;
  for (const input of inputs) {
    const source = fs.realpathSync(input);
    const inStat = fs.statSync(source);
    if (
      source === destination ||
      (outStat && outStat.dev === inStat.dev && outStat.ino === inStat.ino)
    ) {
      throw new Error("Comparison output must not overwrite a report or configuration input.");
    }
  }
}

function writeComparison(output: string, inputs: string[], json: string): void {
  const flags =
    fs.constants.O_WRONLY |
    fs.constants.O_CREAT |
    fs.constants.O_NONBLOCK |
    (fs.constants.O_NOFOLLOW ?? 0);
  const descriptor = fs.openSync(output, flags, 0o600);
  try {
    const destination = fs.fstatSync(descriptor);
    if (!destination.isFile()) {
      throw new Error("Comparison output must be a regular file.");
    }
    for (const input of inputs) {
      const source = fs.statSync(input);
      if (source.dev === destination.dev && source.ino === destination.ino) {
        throw new Error("Comparison output must not overwrite a report or configuration input.");
      }
    }
    // Truncate only after the opened descriptor is confirmed distinct from all inputs.
    fs.ftruncateSync(descriptor, 0);
    fs.writeFileSync(descriptor, json + "\n", "utf8");
  } finally {
    fs.closeSync(descriptor);
  }
}

/** Local-file-only route. Called before token resolution or any live analysis. */
export function executeReportCommand(args: string[]): { output: string; exitCode: 0 | 1 | 2 } {
  if (args.length === 1 && args[0] === "--help") {
    return { output: REPORT_HELP, exitCode: 0 };
  }
  const options = parseReportArguments(args);
  const config = options.config ? loadPolicyConfig(options.config) : undefined;
  const baseline = loadSavedReport(options.baseline);
  const current = loadSavedReport(options.current);
  protectInputs(options.output, [
    options.current,
    options.baseline,
    ...(options.config ? [options.config] : []),
  ]);
  const comparison = compareSavedReports(baseline, current, {
    ...resolveRegressionOptions(config),
    failOnRegression: options.failOnRegression,
  });
  if (config?.policy && Object.keys(config.policy).length > 0) {
    comparison.warnings.push(
      "Offline comparison does not re-evaluate supplied live policy thresholds; it compares saved evidence and applies only regression settings.",
    );
    comparison.warnings.sort(compareReportStrings);
  }
  const json = JSON.stringify(comparison, null, 2);
  if (options.output) {
    writeComparison(
      options.output,
      [options.current, options.baseline, ...(options.config ? [options.config] : [])],
      json,
    );
  }
  return {
    output: options.json ? json : renderReportComparison(comparison),
    exitCode: comparison.exitCode,
  };
}
