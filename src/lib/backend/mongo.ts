import type { Collection, Db, MongoClient, ObjectId } from "mongodb";

declare global {
  // eslint-disable-next-line no-var
  var __mongoClientPromise: Promise<MongoClient> | undefined;
}

function uri() {
  const value = process.env["MONGODB_URI"];
  if (!value) throw new Error("Missing MONGODB_URI");
  return value;
}

// The MongoDB driver is Node-only. Server functions are also imported on the
// client as stubs, so load the driver dynamically to keep it out of the browser
// bundle (a static import makes the page crash during hydration).
/**
 * Connection options shared by every runtime. The driver rejects
 * `tlsInsecure` when it is combined with `tlsAllowInvalidCertificates` /
 * `tlsAllowInvalidHostnames` (even when all are `false`), so strict TLS is
 * expressed with the two allow-invalid flags only.
 */
export function mongoClientOptions(production: boolean) {
  return {
    maxPoolSize: 10,
    minPoolSize: 0,
    maxIdleTimeMS: 60000,
    serverSelectionTimeoutMS: 10000,
    ...(production
      ? { tls: true, tlsAllowInvalidCertificates: false, tlsAllowInvalidHostnames: false }
      : {}),
  };
}

export async function getMongoClient() {
  if (!globalThis.__mongoClientPromise) {
    const pending = (async () => {
      const { MongoClient: Client } = await import("mongodb");
      const production=process.env["NODE_ENV"]==="production"||process.env["VERCEL"]==="1"||process.env["RENDER"]==="true";
      const client = new Client(uri(), mongoClientOptions(production));
      try { return await client.connect(); }
      catch (error) { await client.close().catch(() => {}); throw error; }
    })();
    globalThis.__mongoClientPromise = pending;
    void pending.catch(() => {
      if (globalThis.__mongoClientPromise === pending) globalThis.__mongoClientPromise = undefined;
    });
  }
  return globalThis.__mongoClientPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  const dbName = process.env["MONGODB_DB"] || "simple_system";
  return client.db(dbName);
}

export async function getCollection<T extends Record<string, any>>(
  name: string,
): Promise<Collection<T>> {
  const db = await getDb();
  return db.collection<T>(name);
}

export async function newObjectId(): Promise<ObjectId> {
  const { ObjectId: Id } = await import("mongodb");
  return new Id();
}

export async function parseObjectId(id: string): Promise<ObjectId | null> {
  const { ObjectId: Id } = await import("mongodb");
  return Id.isValid(id) ? new Id(id) : null;
}
