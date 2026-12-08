// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MongoClient } from "mongodb";
import { mongoClientOptions } from "./mongo";

describe("mongo client options", () => {
  it("uses a production option set the driver accepts", () => {
    // Regression: combining `tlsInsecure` with the allow-invalid flags throws
    // MongoAPIError at construction time, which broke every DB call in prod.
    expect(() =>
      new MongoClient("mongodb://example.invalid:27017/app", mongoClientOptions(true)),
    ).not.toThrow();
  });

  it("keeps TLS off outside production", () => {
    expect(mongoClientOptions(false)).not.toHaveProperty("tls");
  });
});
