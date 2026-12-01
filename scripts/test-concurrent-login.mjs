/**
 * Verifies that 10 different users can sign in at the same time.
 * Requires `npm run dev` (or a deployed server) at APP_URL.
 *
 * Usage: npm run test:concurrent-login
 */
import fs from "node:fs";
import { createDefaultSerovalPlugins } from "@tanstack/router-core/ssr/client";
import { jwtVerify } from "jose";
import { toJSONAsync } from "seroval";
import { DEMO_ACCOUNTS } from "./demo-accounts.mjs";

const BASE_URL = process.env.APP_URL || "http://localhost:8080";

// Production build ID for loginFn; replaced by the dev-server ID when available.
const LOGIN_FN_ID = "5d7fda6c5d3d33b44124b95e0e0a055cd3954167fcde5e120d3fde4dfacf52c1";

async function discoverLoginFnId() {
  try {
    const module = await fetch(`${BASE_URL}/src/lib/backend/auth.ts`).then((r) => r.text());
    const match = module.match(
      /export const loginFn = createServerFn\([\s\S]*?createClientRpc\("([^"]+)"\)\)/,
    );
    return match?.[1] ?? LOGIN_FN_ID;
  } catch {
    return LOGIN_FN_ID;
  }
}

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((l) => /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [
        l.slice(0, i).trim(),
        l
          .slice(i + 1)
          .trim()
          .replace(/^["']|["']$/g, ""),
      ];
    }),
);

if (["1", "true"].includes(String(env.DEMO_MODE).toLowerCase())) {
  throw new Error("DEMO_MODE is enabled. Set DEMO_MODE=false in .env to use real per-user logins.");
}
if (!env.AUTH_SECRET) throw new Error("Missing AUTH_SECRET in .env");

const secret = new TextEncoder().encode(env.AUTH_SECRET);
const loginFnId = await discoverLoginFnId();
const url = `${BASE_URL}/_serverFn/${encodeURIComponent(loginFnId)}`;

async function login(account) {
  const [email, password] = account;
  const started = Date.now();
  const payload = await toJSONAsync(
    { data: { email, password } },
    { plugins: createDefaultSerovalPlugins() },
  );
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, application/x-tss-framed",
      "x-tsr-serverFn": "true",
      // TanStack Start's CSRF middleware requires a same-origin request.
      origin: BASE_URL,
    },
    body: JSON.stringify(payload),
  });
  const body = await response.text();
  return {
    email,
    status: response.status,
    ok: response.ok,
    cookie: response.headers.get("set-cookie") || "",
    body,
    ms: Date.now() - started,
  };
}

const results = await Promise.all(DEMO_ACCOUNTS.map(login));
const failures = results.filter((r) => !r.ok || !r.cookie.includes("session="));

if (failures.length) {
  console.error("Login failures:");
  for (const f of failures) console.error(`  ${f.email}: HTTP ${f.status} ${f.body.slice(0, 300)}`);
  process.exitCode = 1;
} else {
  const subjects = await Promise.all(
    results.map(async (r) => {
      const token = /session=([^;]+)/.exec(r.cookie)?.[1];
      const { payload } = await jwtVerify(decodeURIComponent(token), secret);
      return payload.sub;
    }),
  );
  const unique = new Set(subjects);
  console.log(
    `${results.length} simultaneous logins succeeded in ${Math.max(...results.map((r) => r.ms))}ms (slowest).`,
  );
  console.log(`${unique.size} distinct session identities issued.`);
  if (unique.size !== results.length) {
    console.error("Sessions are not unique per user.");
    process.exitCode = 1;
  }
}
