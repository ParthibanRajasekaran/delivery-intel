// @vitest-environment node
import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createSanitizer, fixtureProvenance } from "./support/sanitize.js";
import {
  CANARY_TOKEN,
  CANARY_EMAIL,
  BIDI_OVERRIDE,
  HOSTILE_STRINGS,
} from "./support/hostileText.js";

const scanner = resolve(__dirname, "../../tools/scan-fixtures.mjs");

function scan(files: Record<string, string>): { code: number; err: string } {
  const dir = mkdtempSync(join(tmpdir(), "scan-"));
  try {
    for (const [rel, content] of Object.entries(files)) {
      const p = join(dir, rel);
      mkdirSync(join(p, ".."), { recursive: true });
      writeFileSync(p, content);
    }
    execFileSync(process.execPath, [scanner, dir], { stdio: "pipe" });
    return { code: 0, err: "" };
  } catch (e) {
    const x = e as { status: number; stderr: Buffer };
    return { code: x.status, err: x.stderr.toString() };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("sanitizer", () => {
  it("replaces identity fields with stable fakes and keeps the rest", () => {
    const { sanitize } = createSanitizer();
    const out = sanitize({
      number: 7,
      user: { login: "real-person" },
      author: "real-person",
      email: "real@corp.com",
      title: "Fix secret thing",
      merged_at: "2026-01-01T00:00:00Z",
    });
    expect(out.user.login).toBe(out.author);
    expect(out.author).toMatch(/^contributor-/);
    expect(out.email).toMatch(/^contributor-[a-z0-9]+@example\.invalid$/);
    expect(out.email).not.toContain("corp.com");
    expect(out.title).toBe("title 1");
    expect(out.number).toBe(7);
    expect(out.merged_at).toBe("2026-01-01T00:00:00Z");
    expect(JSON.stringify(out)).not.toContain("real-person");
  });

  it("stamps provenance", () => {
    expect(fixtureProvenance("x/y", "2026-01-01")._fixture.sanitized).toBe(true);
  });
});

describe("hostile text", () => {
  it("builds canaries at runtime", () => {
    expect(CANARY_TOKEN.startsWith("ghp_")).toBe(true);
    expect(HOSTILE_STRINGS.length).toBeGreaterThan(5);
  });
});

describe("scan-fixtures", () => {
  it("passes clean fixtures and ignores non-fixture paths", () => {
    expect(scan({ "src/fixtures/a.json": '{"login":"contributor-a"}' }).code).toBe(0);
    expect(scan({ "src/other.txt": CANARY_TOKEN }).code).toBe(0);
  });

  it("flags a token in a fixture", () => {
    const r = scan({ "src/fixtures/a.json": JSON.stringify({ t: CANARY_TOKEN }) });
    expect(r.code).toBe(1);
    expect(r.err).toContain("token");
  });

  it("flags a real-looking email but allows example.invalid", () => {
    expect(scan({ "x/fixtures/a.json": "a@corp.com" }).code).toBe(1);
    expect(scan({ "x/fixtures/a.json": CANARY_EMAIL }).code).toBe(0);
  });

  it("flags bidi control characters and scans docs/examples", () => {
    const r = scan({ "docs/examples/r.json": `"${BIDI_OVERRIDE}x"` });
    expect(r.code).toBe(1);
    expect(r.err).toContain("bidi");
  });
});
