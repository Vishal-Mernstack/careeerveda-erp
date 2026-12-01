/**
 * Copies every local MongoDB database (except admin/config/local) into the
 * configured cloud MongoDB cluster. Documents keep their original _id values,
 * so the copy is idempotent: re-running only upserts matching rows.
 *
 * Usage:
 *   LOCAL_MONGODB_URI='mongodb://127.0.0.1:27017' \
 *   CLOUD_MONGODB_URI='mongodb://...' node scripts/migrate-mongo-to-cloud.mjs
 *
 * Both URIs are read from the environment so credentials are never written to
 * a file. LOCAL_MONGODB_URI is required explicitly because .env is now pointed
 * at the cloud cluster after migration.
 */
import { MongoClient } from "mongodb";

const localUri = process.env.LOCAL_MONGODB_URI;
const cloudUri = process.env.CLOUD_MONGODB_URI;
if (!localUri) throw new Error("Set LOCAL_MONGODB_URI (for example mongodb://127.0.0.1:27017)");
if (!cloudUri)
  throw new Error("Set CLOUD_MONGODB_URI in the environment before running this script");

const SKIP_DATABASES = new Set(["admin", "config", "local"]);
const BATCH_SIZE = 500;

const localClient = new MongoClient(localUri);
const cloudClient = new MongoClient(cloudUri);
await Promise.all([localClient.connect(), cloudClient.connect()]);
console.log("Connected to local and cloud MongoDB");

const dbInfos = await localClient.db("admin").admin().listDatabases();
const databases = dbInfos.databases.filter((info) => !SKIP_DATABASES.has(info.name));
let totalDocuments = 0;
let copiedDocuments = 0;
const problems = [];

for (const { name: dbName } of databases) {
  const sourceDb = localClient.db(dbName);
  const targetDb = cloudClient.db(dbName);
  const collections = (await sourceDb.listCollections().toArray()).filter(
    (collection) => !collection.name.startsWith("system.") && collection.type !== "view",
  );
  console.log(`\n[${dbName}] ${collections.length} collection(s)`);

  for (const { name: collectionName } of collections) {
    const source = sourceDb.collection(collectionName);
    const exists = await targetDb.listCollections({ name: collectionName }).hasNext();
    if (!exists) {
      try {
        await targetDb.createCollection(collectionName);
      } catch (error) {
        if (!error.message.includes("already exists"))
          problems.push(`${dbName}.${collectionName}: ${error.message}`);
      }
    }
    const target = targetDb.collection(collectionName);
    const sourceCount = await source.countDocuments();
    totalDocuments += sourceCount;

    if (sourceCount > 0) {
      const cursor = source.find({});
      let batch = [];
      while (await cursor.hasNext()) {
        batch.push(await cursor.next());
        if (batch.length >= BATCH_SIZE) {
          await upsertBatch(target, batch, `${dbName}.${collectionName}`);
          copiedDocuments += batch.length;
          batch = [];
        }
      }
      if (batch.length) {
        await upsertBatch(target, batch, `${dbName}.${collectionName}`);
        copiedDocuments += batch.length;
      }
      await cursor.close();
    }

    // Mirror indexes so queries behave the same in the cloud copy.
    for (const index of await source.indexes()) {
      if (index.name === "_id_") continue;
      try {
        const { key, name, v, ns, ...options } = index;
        await target.createIndex(key, { ...options, name });
      } catch (error) {
        problems.push(`${dbName}.${collectionName} index ${index.name}: ${error.message}`);
      }
    }

    const targetCount = await target.countDocuments();
    const status =
      targetCount === sourceCount ? "ok" : `MISMATCH (${targetCount} vs ${sourceCount})`;
    if (targetCount !== sourceCount) problems.push(`${dbName}.${collectionName}: ${status}`);
    console.log(`  ${collectionName}: ${sourceCount} -> ${targetCount} [${status}]`);
  }
}

async function upsertBatch(target, docs, label) {
  const operations = docs.map((doc) => {
    const { _id, ...fields } = doc;
    return { replaceOne: { filter: { _id }, replacement: fields, upsert: true } };
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await target.bulkWrite(operations, { ordered: false });
      return;
    } catch (error) {
      if (attempt === 2) {
        problems.push(`${label} batch: ${error.message}`);
        return;
      }
    }
  }
}

await localClient.close();
await cloudClient.close();

console.log(
  `\nCopied ${copiedDocuments} / ${totalDocuments} documents across ${databases.length} database(s).`,
);
if (problems.length) {
  console.log("\nIssues:");
  for (const problem of problems) console.log(`  - ${problem}`);
  process.exitCode = 1;
} else {
  console.log("All counts match. Migration complete.");
}
