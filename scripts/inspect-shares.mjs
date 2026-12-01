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

const client = new MongoClient(env.MONGODB_URI);
await client.connect();
const db = client.db(env.MONGODB_DB || "simple_system");
const docs = await db.collection("candidate_shares").find({}).toArray();
console.log("candidate_shares:", docs.length);
for (const doc of docs) {
  console.log({
    candidateId: doc.candidateId,
    candidateKey: doc.candidateKey,
    candidateName: doc.candidateName,
    rowNumber: doc.rowNumber,
    recipientType: doc.recipientType,
    recipientValue: doc.recipientValue,
    active: doc.active,
  });
}
await client.close();
