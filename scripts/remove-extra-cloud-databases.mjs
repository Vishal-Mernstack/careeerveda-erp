/**
 * Removes databases from the cloud cluster that are not part of this project.
 *
 * Safety: dry run by default. Pass --apply to actually drop databases.
 * The project database is read from PROJECT_DB_NAME, or from the path of the
 * MongoDB URI in .env (currently /simple_system).
 */
import fs from "node:fs";
import { MongoClient } from "mongodb";

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line))
    .map((line) => {
      const i = line.indexOf("=");
      return [
        line.slice(0, i).trim(),
        line
          .slice(i + 1)
          .trim()
          .replace(/^["']|["']$/g, ""),
      ];
    }),
);

const cloudUri = env.MONGODB_URI;
if (!cloudUri) throw new Error("MONGODB_URI is missing from .env");

const uriPath = decodeURIComponent(
  cloudUri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/)?.[1] ?? "",
);
const projectDb = process.env.PROJECT_DB_NAME || uriPath || "simple_system";
const apply = process.argv.includes("--apply");
const kept = new Set(["admin", "config", "local", projectDb]);

const client = new MongoClient(cloudUri);
await client.connect();

const infos = await client.db("admin").admin().listDatabases();
const extras = infos.databases
  .map((info) => info.name)
  .filter((name) => !kept.has(name))
  .sort();

console.log(`Project database to keep: ${projectDb}`);
console.log(`Found ${extras.length} extra database(s):`);
for (const name of extras) console.log(`  - ${name}`);

if (!extras.length) {
  console.log("Nothing to remove.");
} else if (!apply) {
  console.log("\nDry run — pass --apply to drop them.");
} else {
  for (const name of extras) {
    await client.db(name).dropDatabase();
    console.log(`Dropped ${name}`);
  }
  console.log(`\nRemoved ${extras.length} extra database(s).`);
}

const remaining = (await client.db("admin").admin().listDatabases()).databases
  .map((info) => info.name)
  .filter((name) => !["admin", "config", "local"].includes(name))
  .sort();
console.log(`\nCloud databases remaining: ${remaining.join(", ") || "(none)"}`);

await client.close();
