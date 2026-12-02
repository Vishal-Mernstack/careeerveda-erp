// Stop cascading compiler errors after an interrupted or incomplete npm install.
// This check reads package metadata only; it never changes dependencies or data.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const manifest = readJson(join(root, "package.json"));
const lock = readJson(join(root, "package-lock.json"));
const required = { ...manifest.dependencies, ...manifest.devDependencies };
const missing = [], mismatched = [];
for (const name of Object.keys(required).sort()) {
  const expected = lock.packages?.["node_modules/"+name]?.version;
  try {
    const actual = readJson(join(root, "node_modules", name, "package.json"));
    if (!expected || actual.name !== name || actual.version !== expected) {
      mismatched.push(name+": installed "+(actual.version ?? "unknown")+", locked "+(expected ?? "missing"));
    }
  } catch {
    missing.push(name);
  }
}
if (missing.length || mismatched.length) {
  console.error("\nDependency installation is incomplete or differs from package-lock.json.");
  if (missing.length) console.error("Missing/unreadable packages:", missing.join(", "));
  if (mismatched.length) console.error("Version mismatches:\n" + mismatched.join("\n"));
  console.error("Stop the running dev server and run npm ci --include=dev successfully before continuing.");
  if (process.platform === "win32" && /(?:^|[\\/])OneDrive(?:[\\/]|\s|$)/i.test(root)) {
    console.error("This checkout is inside OneDrive. If EPERM persists, clone to a directory outside OneDrive.");
  }
  console.error("Do not disable TypeScript checks or remove the lockfile.");
  process.exitCode = 1;
} else {
  console.log("Dependency preflight: "+Object.keys(required).length+" direct packages match the lockfile. Run the full tests/build for verification.");
}
