import { MongoClient } from "mongodb";

const uri = process.env.CLOUD_MONGODB_URI;
if (!uri) throw new Error("Set CLOUD_MONGODB_URI before running this script");

const client = new MongoClient(uri);
await client.connect();
console.log("Connected to cloud MongoDB");

const dbs = await client.db("admin").admin().listDatabases();
for (const info of dbs.databases) {
  const db = client.db(info.name);
  const collections = await db.listCollections().toArray();
  console.log(`\nDatabase: ${info.name}`);
  for (const collection of collections) {
    const count = await db.collection(collection.name).countDocuments();
    console.log(`  ${collection.name}: ${count} documents`);
  }
}
await client.close();
