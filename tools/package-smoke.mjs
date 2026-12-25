import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { log } from "node:console";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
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
  log(
    "Package smoke test passed: all compiled modules included; installed CLI help and library import work.",
  );
  if (process.argv[2]) {
    log(`Verified tarball: ${tarball}`);
  }
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
