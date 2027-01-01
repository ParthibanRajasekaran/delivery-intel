// @vitest-environment node
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { CANARY_FINE_GRAINED, CANARY_TOKEN } from "./support/hostileText";

const scanner = resolve(__dirname, "../../tools/scan-secrets.mjs");

function scan(files: Record<string, string>): { code: number; err: string } {
  const dir = mkdtempSync(join(tmpdir(), "secrets-"));
  try {
    execFileSync("git", ["init", "-q"], { cwd: dir });
    for (const [name, content] of Object.entries(files)) {
      writeFileSync(join(dir, name), content);
    }
    execFileSync("git", ["add", "-A"], { cwd: dir });
    execFileSync(process.execPath, [scanner, dir], { stdio: "pipe" });
    return { code: 0, err: "" };
  } catch (e) {
    const x = e as { status: number; stderr: Buffer };
    return { code: x.status, err: x.stderr.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Built at runtime so this file holds no literal credential.
const aws = "AKIA" + "ABCDEFGHIJKLMNOP";
const pem = "-----BEGIN " + "RSA PRIVATE KEY-----";
const anthropic = "sk-ant-" + "a".repeat(30);

describe("scan-secrets", () => {
  it("passes ordinary files", () => {
    expect(scan({ "a.txt": "hello world", "b.json": '{"login":"contributor-a"}' }).code).toBe(0);
  });

  it.each([
    ["GitHub token", CANARY_TOKEN],
    ["fine-grained token", CANARY_FINE_GRAINED],
    ["AWS key", aws],
    ["private key", pem],
    ["Anthropic key", anthropic],
  ])("flags a %s", (_name, value) => {
    const r = scan({ "leak.txt": `value = ${value}` });
    expect(r.code).toBe(1);
    expect(r.err).toContain("leak.txt");
  });

  it("never prints the matched value", () => {
    const r = scan({ "leak.txt": CANARY_TOKEN });
    expect(r.err).not.toContain(CANARY_TOKEN);
  });
});
