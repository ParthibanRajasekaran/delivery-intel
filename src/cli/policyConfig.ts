import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { DEFAULT_THRESHOLDS, type PolicyThresholds } from "../domain/policy.js";

export interface DeliveryIntelConfig {
  schemaVersion: 1;
  policy?: Partial<PolicyThresholds>;
  regression?: { minimumSeverity?: "high" | "critical" };
}

export const MAX_CONFIG_BYTES = 64 * 1024;
const MAX_HOURS = 1_000_000;

const PERCENTAGE_KEYS = [
  "blockBelowScore",
  "warnPipelineFailureRate",
  "blockPipelineFailureRate",
  "warnChangeFailRate",
] as const;
const HOUR_KEYS = ["warnRecoveryHours", "warnLeadTimeHours"] as const;
const BOOLEAN_KEYS = ["blockOnCriticalVulns", "warnOnHighVulns"] as const;
const POLICY_KEYS = [...PERCENTAGE_KEYS, ...HOUR_KEYS, ...BOOLEAN_KEYS];

function objectWithKeys(
  value: unknown,
  allowed: readonly string[],
  label: string,
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
  ) {
    throw new Error(`${label} must be a JSON object.`);
  }
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !allowed.includes(key)) {
      throw new Error(`${label} contains an unsupported field.`);
    }
    if (!Object.hasOwn(Object.getOwnPropertyDescriptor(value, key) ?? {}, "value")) {
      throw new Error(`${label} must contain only JSON values.`);
    }
  }
  return value as Record<string, unknown>;
}

function numberInRange(value: unknown, label: string, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) {
    throw new Error(`${label} must be a finite number between 0 and ${max}.`);
  }
  return value;
}

/** Parse inert, versioned JSON settings. Unknown fields are errors, not ignored typos. */
export function parsePolicyConfig(input: unknown): DeliveryIntelConfig {
  const raw = objectWithKeys(input, ["schemaVersion", "policy", "regression"], "Config");
  if (raw.schemaVersion !== 1) {
    throw new Error("Config.schemaVersion must be 1.");
  }

  const config: DeliveryIntelConfig = { schemaVersion: 1 };
  if (Object.hasOwn(raw, "policy")) {
    const policy = objectWithKeys(raw.policy, POLICY_KEYS, "Config.policy");
    config.policy = {};
    for (const key of PERCENTAGE_KEYS) {
      if (Object.hasOwn(policy, key)) {
        config.policy[key] = numberInRange(policy[key], `Config.policy.${key}`, 100);
      }
    }
    for (const key of HOUR_KEYS) {
      if (Object.hasOwn(policy, key)) {
        config.policy[key] = numberInRange(policy[key], `Config.policy.${key}`, MAX_HOURS);
      }
    }
    for (const key of BOOLEAN_KEYS) {
      if (Object.hasOwn(policy, key)) {
        if (typeof policy[key] !== "boolean") {
          throw new Error(`Config.policy.${key} must be a boolean.`);
        }
        config.policy[key] = policy[key];
      }
    }
  }

  if (Object.hasOwn(raw, "regression")) {
    const regression = objectWithKeys(raw.regression, ["minimumSeverity"], "Config.regression");
    config.regression = {};
    if (Object.hasOwn(regression, "minimumSeverity")) {
      const minimumSeverity = regression.minimumSeverity;
      if (minimumSeverity !== "high" && minimumSeverity !== "critical") {
        throw new Error('Config.regression.minimumSeverity must be "high" or "critical".');
      }
      config.regression.minimumSeverity = minimumSeverity;
    }
  }
  return config;
}

/** Read a bounded local file, never resolving executable or remote configuration. */
export function loadPolicyConfig(path: string): DeliveryIntelConfig {
  let descriptor: number;
  try {
    // Nonblocking open prevents an explicitly supplied FIFO/device from hanging
    // before fstat can reject it. It has no effect on regular-file reads.
    descriptor = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    throw new Error("Could not open the requested config file.");
  }
  let content: string;
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile()) {
      throw new Error("Config must be a regular JSON file.");
    }
    if (stat.size > MAX_CONFIG_BYTES) {
      throw new Error(`Config exceeds the ${MAX_CONFIG_BYTES}-byte limit.`);
    }
    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(descriptor, buffer, length, buffer.length - length, null);
      if (count === 0) {
        break;
      }
      length += count;
    }
    if (length > MAX_CONFIG_BYTES) {
      throw new Error(`Config exceeds the ${MAX_CONFIG_BYTES}-byte limit.`);
    }
    content = buffer.subarray(0, length).toString("utf8");
  } finally {
    closeSync(descriptor);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    // JSON parser messages can contain source text, including misplaced credentials.
    throw new Error("Config must contain valid JSON.");
  }
  return parsePolicyConfig(parsed);
}

/** Built-ins < explicit file < explicit CLI override. This does not enable blocking. */
export function resolvePolicyThresholds(
  config?: DeliveryIntelConfig,
  failBelow?: number | null,
): PolicyThresholds {
  const policy: PolicyThresholds = { ...DEFAULT_THRESHOLDS, ...config?.policy };
  if (failBelow !== undefined && failBelow !== null) {
    policy.blockBelowScore = numberInRange(failBelow, "--fail-below", 100);
  }
  return policy;
}

export function resolveRegressionOptions(config?: DeliveryIntelConfig): {
  minimumSeverity: "high" | "critical";
} {
  return { minimumSeverity: config?.regression?.minimumSeverity ?? "high" };
}
