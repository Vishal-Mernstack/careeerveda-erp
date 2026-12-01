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

const uri = env.MONGODB_URI;
if (!uri) throw new Error("MONGODB_URI is missing from .env");

const client = new MongoClient(uri);
await client.connect();
console.log(`Connected to configured MongoDB (default DB: ${client.db().databaseName})`);

const admin = client.db("admin");
const dbs = await admin.admin().listDatabases();
for (const info of dbs.databases) {
  if (["admin", "config", "local"].includes(info.name)) continue;
  const db = client.db(info.name);
  const collections = await db.listCollections().toArray();
  console.log(`\nDatabase: ${info.name}`);
  for (const collection of collections) {
    const count = await db.collection(collection.name).countDocuments();
    console.log(`  ${collection.name}: ${count} documents`);
  }
}
await client.close();
