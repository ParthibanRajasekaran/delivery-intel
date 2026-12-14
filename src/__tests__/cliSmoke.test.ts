import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import packageJson from "../../package.json";
import cliConfig from "../../tsconfig.cli.json";

// ---------------------------------------------------------------------------
// CLI smoke tests — verifies: help output, version flag, missing-repo error
//
// These tests spawn the CLI as a subprocess so they exercise the real entry
// point (bin/delivery-intel.js → dist/cli/index.js) without needing network
// access (they never reach the GitHub API).
//
// The CLI bin requires the built dist/ artefact. When it is absent (e.g. in a
// CI unit-test step that runs before `build:cli`), the suite is skipped.
//
// Uses execFileSync (no shell) to avoid command-injection hotspots.
// The node executable is referenced by its absolute path (process.execPath)
// so child_process never searches PATH for it (S4036).
// ---------------------------------------------------------------------------

const BIN = path.resolve(__dirname, "../../bin/delivery-intel.js");
const DIST_ENTRY = path.resolve(__dirname, "../../dist/cli/index.js");
const CLI_BUILT = fs.existsSync(DIST_ENTRY);

/** Absolute path to the current Node.js binary – avoids PATH look-up. */
const NODE = process.execPath;

function run(args: string[]): { stdout: string; code: number } {
  try {
    const stdout = execFileSync(NODE, [BIN, ...args], {
      encoding: "utf-8",
      timeout: 15_000,
      env: { NODE_ENV: "test", PATH: "" },
    });
    return { stdout, code: 0 };
  } catch (err: unknown) {
    const e = err as { stdout?: string; stderr?: string; status?: number };
    return { stdout: (e.stdout ?? "") + (e.stderr ?? ""), code: e.status ?? 1 };
  }
}

const npmCli = process.env.npm_execpath ?? "";
const isNpm = npmCli !== "" && process.env.npm_config_user_agent?.startsWith("npm/");

it.skipIf(!isNpm)("includes the CLI and its sibling modules in the npm package", () => {
  const directory = fs.mkdtempSync(path.join(tmpdir(), "delivery-intel-pack-"));
  try {
    const outDir = cliConfig.compilerOptions.outDir;
    const artifacts = [
      path.posix.normalize(packageJson.bin["delivery-intel"]),
      path.posix.join(outDir, "cli/index.js"),
      path.posix.join(outDir, "shared/parsers.js"),
    ];
    fs.writeFileSync(path.join(directory, "package.json"), JSON.stringify(packageJson));
    for (const artifact of artifacts) {
      const file = path.join(directory, artifact);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "");
    }

    const output = execFileSync(
      NODE,
      [npmCli, "pack", "--dry-run", "--json", "--ignore-scripts", "--offline"],
      {
        cwd: directory,
        encoding: "utf-8",
        timeout: 15_000,
        env: {
          NODE_ENV: "test",
          HOME: directory,
          PATH: "",
          npm_config_cache: path.join(directory, ".npm"),
        },
      },
    );
    const [pack] = JSON.parse(output) as { files: { path: string }[] }[];
    expect(pack.files.map((file) => file.path)).toEqual(expect.arrayContaining(artifacts));
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe.skipIf(!CLI_BUILT)("CLI smoke tests", () => {
  it("prints help text when invoked with --help", () => {
    const { stdout, code } = run(["--help"]);

    expect(code).toBe(0);
    expect(stdout).toContain("delivery-intel");
    expect(stdout).toContain("USAGE");
    expect(stdout).toContain("OPTIONS");
  });

  it("prints help text when invoked with no arguments", () => {
    const { stdout, code } = run([]);

    expect(code).toBe(0);
    expect(stdout).toContain("delivery-intel");
    expect(stdout).toContain("USAGE");
  });

  it("prints version when invoked with --version", () => {
    const { stdout, code } = run(["--version"]);

    expect(code).toBe(0);
    expect(stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("exits with error when repo has no token available", () => {
    // Run without any GitHub token to test auth-failure path
    const result = (() => {
      try {
        const stdout = execFileSync(NODE, [BIN, "owner/repo", "--no-spinner"], {
          encoding: "utf-8",
          timeout: 15_000,
          env: {
            GITHUB_TOKEN: "",
            GH_TOKEN: "",
            NODE_ENV: "test",
            HOME: process.env.HOME ?? "",
            PATH: "",
          },
        });
        return { stdout, code: 0 };
      } catch (err: unknown) {
        const e = err as { stdout?: string; stderr?: string; status?: number };
        return {
          stdout: (e.stdout ?? "") + (e.stderr ?? ""),
          code: e.status ?? 1,
        };
      }
    })();

    // Should exit non-zero because no token is available
    expect(result.code).not.toBe(0);
  });
});
