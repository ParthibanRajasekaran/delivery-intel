import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { log } from "node:console";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const temporary = mkdtempSync(join(tmpdir(), "delivery-intel-package-"));
const destination = process.argv[2] ? resolve(process.argv[2]) : temporary;
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

function runNpm(args, cwd) {
  return execFileSync(npm, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

try {
  mkdirSync(destination, { recursive: true });
  // prepack builds from source, including when no dist directory exists.
  const [packed] = JSON.parse(runNpm(["pack", "--json", "--pack-destination", destination], root));
  const files = new Set(packed.files.map((file) => file.path));
  for (const file of readdirSync(join(root, "dist"), { recursive: true })) {
    if (file.endsWith(".js") || file.endsWith(".d.ts")) {
      assert(files.has(`dist/${file.replaceAll("\\", "/")}`), `Package omits dist/${file}`);
    }
  }

  const installation = join(temporary, "installation");
  mkdirSync(installation);
  const tarball = join(destination, packed.filename);
  runNpm(
    ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", tarball],
    installation,
  );
  const installedPackage = join(installation, "node_modules", "delivery-intel");
  const help = execFileSync(
    process.execPath,
    [join(installedPackage, "bin/delivery-intel.js"), "--help"],
    {
      cwd: installation,
      encoding: "utf8",
    },
  );
  assert.match(help, /usage/i);

  // Exercise the public library entry point as well as the executable.
  const manifest = JSON.parse(readFileSync(join(installedPackage, "package.json"), "utf8"));
  const version = execFileSync(
    process.execPath,
    [join(installedPackage, "bin/delivery-intel.js"), "--version"],
    { cwd: installation, encoding: "utf8" },
  );
  assert.equal(version.trim(), manifest.version);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "await import(process.argv[1])",
      pathToFileURL(join(installedPackage, manifest.main)).href,
    ],
    {
      cwd: installation,
      stdio: "inherit",
    },
  );

  // Exercise local report comparison through the installed executable. The
  // fixtures live in the checkout, while the command and its dependencies come
  // only from the packed tarball. An empty PATH and token variables ensure this
  // route cannot rely on gh or accidentally take a live-analysis path.
  const reportWork = join(installation, "reports");
  mkdirSync(reportWork);
  for (const name of ["baseline.json", "current.json", "unchanged.json"]) {
    const source = join(root, "examples", "offline", name);
    const target = join(reportWork, name);
    copyFileSync(source, target);
  }
  const cli = join(installedPackage, "bin/delivery-intel.js");
  const runReport = (args) =>
    spawnSync(process.execPath, [cli, "report", ...args], {
      cwd: reportWork,
      encoding: "utf8",
      timeout: 10_000,
      env: { ...process.env, GITHUB_TOKEN: "", GH_TOKEN: "", PATH: "" },
    });
  const unchanged = runReport([
    "unchanged.json",
    "--baseline",
    "baseline.json",
    "--fail-on-regression",
    "--json",
  ]);
  assert.equal(unchanged.error, undefined, unchanged.error?.message);
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.match(unchanged.stdout, /"status": "pass"/);
  const regression = runReport([
    "current.json",
    "--baseline",
    "baseline.json",
    "--fail-on-regression",
    "--json",
  ]);
  assert.equal(regression.error, undefined, regression.error?.message);
  assert.equal(regression.status, 2, regression.stderr);
  assert.match(regression.stdout, /"status": "fail"/);
  const descriptive = runReport(["current.json", "--baseline", "baseline.json", "--json"]);
  assert.equal(descriptive.error, undefined, descriptive.error?.message);
  assert.equal(descriptive.status, 0, descriptive.stderr);
  assert.match(descriptive.stdout, /"enabled": false/);
  log(
    "Installed offline report command passed: gate pass/fail and descriptive-only modes work without auth or network setup.",
  );
  log(
    "Package smoke test passed: all compiled modules included; installed CLI help and library import work.",
  );
  if (process.argv[2]) {
    log(`Verified tarball: ${tarball}`);
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
