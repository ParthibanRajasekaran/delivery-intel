// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadPolicyConfig,
  MAX_CONFIG_BYTES,
  parsePolicyConfig,
  resolvePolicyThresholds,
  resolveRegressionOptions,
} from "../cli/policyConfig.js";
import { DEFAULT_THRESHOLDS } from "../domain/policy.js";

const directories: string[] = [];
function temporaryDirectory() {
  const path = mkdtempSync(join(tmpdir(), "delivery-config-test-"));
  directories.push(path);
  return path;
}
afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("explicit policy configuration", () => {
  it("accepts minimal settings and preserves built-in defaults without sharing references", () => {
    const config = parsePolicyConfig({ schemaVersion: 1 });
    expect(config).toEqual({ schemaVersion: 1 });
    expect(resolvePolicyThresholds()).toEqual(DEFAULT_THRESHOLDS);
    const resolved = resolvePolicyThresholds(config);
    expect(resolved).toEqual(DEFAULT_THRESHOLDS);
    expect(resolved).not.toBe(DEFAULT_THRESHOLDS);
    expect(resolveRegressionOptions()).toEqual({ minimumSeverity: "high" });
  });

  it("exposes every supported policy with exact numeric and boolean values", () => {
    const policy = {
      blockBelowScore: 50,
      warnPipelineFailureRate: 0,
      blockPipelineFailureRate: 100,
      warnChangeFailRate: 12.5,
      warnRecoveryHours: 0,
      warnLeadTimeHours: 1_000_000,
      blockOnCriticalVulns: true,
      warnOnHighVulns: false,
    };
    const input = { schemaVersion: 1, policy, regression: { minimumSeverity: "critical" } };
    const config = parsePolicyConfig(input);
    expect(config.policy).toEqual(policy);
    expect(config.policy).not.toBe(policy);
    expect(config.regression).not.toBe(input.regression);
    expect(resolveRegressionOptions(config)).toEqual({ minimumSeverity: "critical" });
  });

  it("resolves CLI precedence without modifying file settings or enabling policy blocking", () => {
    const config = parsePolicyConfig({
      schemaVersion: 1,
      policy: { blockBelowScore: 65, warnRecoveryHours: 12, blockOnCriticalVulns: true },
    });
    expect(resolvePolicyThresholds(config).blockBelowScore).toBe(65);
    expect(resolvePolicyThresholds(config, null).blockBelowScore).toBe(65);
    expect(resolvePolicyThresholds(config, 0)).toEqual({
      ...DEFAULT_THRESHOLDS,
      blockBelowScore: 0,
      warnRecoveryHours: 12,
      blockOnCriticalVulns: true,
    });
    expect(config.policy?.blockBelowScore).toBe(65);
    expect(config).not.toHaveProperty("blockingEnabled");
  });

  it("accepts explicit empty subsections and the high severity threshold", () => {
    expect(parsePolicyConfig({ schemaVersion: 1, policy: {}, regression: {} })).toEqual({
      schemaVersion: 1,
      policy: {},
      regression: {},
    });
    expect(
      resolveRegressionOptions(parsePolicyConfig({ schemaVersion: 1, regression: {} })),
    ).toEqual({ minimumSeverity: "high" });
    expect(
      parsePolicyConfig({ schemaVersion: 1, regression: { minimumSeverity: "high" } }).regression,
    ).toEqual({ minimumSeverity: "high" });
  });

  it.each([null, [], "json", false, 1, new Date(), Object.create({ schemaVersion: 1 })])(
    "rejects non-JSON-object config %s",
    (input) => expect(() => parsePolicyConfig(input)).toThrow(/JSON object/),
  );

  it.each([{}, { schemaVersion: 2 }, { schemaVersion: "1" }])(
    "rejects absent or unsupported schema %s",
    (input) => expect(() => parsePolicyConfig(input)).toThrow(/schemaVersion must be 1/),
  );

  it.each([
    { schemaVersion: 1, token: "secret" },
    { schemaVersion: 1, policy: { warnRecoveryHour: 10 } },
    { schemaVersion: 1, regression: { minimumSeverty: "critical" } },
    JSON.parse('{"schemaVersion":1,"__proto__":{"polluted":true}}'),
    JSON.parse('{"schemaVersion":1,"policy":{"constructor":{}}}'),
    { schemaVersion: 1, [Symbol("hidden")]: true },
  ])("rejects unknown fields, including prototype-related fields", (input) => {
    expect(() => parsePolicyConfig(input)).toThrow(/unsupported field/);
    expect({}).not.toHaveProperty("polluted");
  });

  it("rejects accessors without invoking them", () => {
    let executed = false;
    const input = {
      get schemaVersion() {
        executed = true;
        return 1;
      },
    };
    expect(() => parsePolicyConfig(input)).toThrow(/only JSON values/);
    expect(executed).toBe(false);
  });

  it.each([
    { policy: null },
    { policy: [] },
    { policy: "path.json" },
    { regression: null },
    { regression: [] },
  ])("rejects nonobject subsections %s", (sections) => {
    expect(() => parsePolicyConfig({ schemaVersion: 1, ...sections })).toThrow(/JSON object/);
  });

  it.each([
    ["blockBelowScore", -1],
    ["warnPipelineFailureRate", 101],
    ["blockPipelineFailureRate", "10"],
    ["warnChangeFailRate", Number.NaN],
    ["warnRecoveryHours", Number.POSITIVE_INFINITY],
    ["warnRecoveryHours", -1],
    ["warnLeadTimeHours", 1_000_001],
    ["warnLeadTimeHours", null],
    ["blockBelowScore", undefined],
  ])("rejects invalid numeric policy %s=%s", (key, value) => {
    expect(() => parsePolicyConfig({ schemaVersion: 1, policy: { [key]: value } })).toThrow(
      /must be a finite number/,
    );
  });

  it.each([
    ["blockOnCriticalVulns", "true"],
    ["warnOnHighVulns", 0],
  ])("rejects nonboolean policy %s", (key, value) => {
    expect(() => parsePolicyConfig({ schemaVersion: 1, policy: { [key]: value } })).toThrow(
      /must be a boolean/,
    );
  });

  it.each(["medium", "HIGH", 1, null])("rejects invalid severity %s", (minimumSeverity) => {
    expect(() => parsePolicyConfig({ schemaVersion: 1, regression: { minimumSeverity } })).toThrow(
      /must be "high" or "critical"/,
    );
  });

  it.each([-1, 101, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid CLI score override %s",
    (value) => expect(() => resolvePolicyThresholds(undefined, value)).toThrow(/--fail-below/),
  );
});

describe("bounded explicit config-file loading", () => {
  it("loads local JSON and validates the same schema", () => {
    const path = join(temporaryDirectory(), "policy.json");
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, policy: { warnRecoveryHours: 8 } }));
    expect(loadPolicyConfig(path).policy?.warnRecoveryHours).toBe(8);
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, unexpected: true }));
    expect(() => loadPolicyConfig(path)).toThrow(/unsupported field/);
  });

  it("accepts a valid JSON file exactly at the byte limit", () => {
    const path = join(temporaryDirectory(), "limit.json");
    const json = '{"schemaVersion":1}';
    writeFileSync(path, json.padEnd(MAX_CONFIG_BYTES, " "));
    expect(loadPolicyConfig(path)).toEqual({ schemaVersion: 1 });
  });

  it("rejects oversized files before parsing their content", () => {
    const path = join(temporaryDirectory(), "large.json");
    writeFileSync(path, "x".repeat(MAX_CONFIG_BYTES + 1));
    expect(() => loadPolicyConfig(path)).toThrow(/byte limit/);
  });

  it("rejects a directory and a nonexistent file with concise errors", () => {
    const directory = temporaryDirectory();
    expect(() => loadPolicyConfig(directory)).toThrow(/regular JSON file/);
    expect(() => loadPolicyConfig(join(directory, "absent.json"))).toThrow(/Could not open/);
  });

  it("does not echo malformed config contents or interpolate environment-like values", () => {
    const path = join(temporaryDirectory(), "broken.json");
    writeFileSync(path, '{"token":"secret-token-do-not-print"');
    expect(() => loadPolicyConfig(path)).toThrow("Config must contain valid JSON.");
    writeFileSync(path, '{"schemaVersion":1,"policy":{"warnRecoveryHours":"${HOURS}"}}');
    expect(() => loadPolicyConfig(path)).toThrow(/finite number/);
  });
});
