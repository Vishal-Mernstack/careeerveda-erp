/**
 * Verifies that every seeded account can sign in and use the Google Sheets
 * server functions (status, tab listing, row read and row update).
 *
 * Requires `npm run dev` (or another server exposing the source modules).
 * Usage: npm run test:sheets-access
 */
import fs from "node:fs";
import { createDefaultSerovalPlugins } from "@tanstack/router-core/ssr/client";
import { google } from "googleapis";
import { toJSONAsync } from "seroval";
import { DEMO_ACCOUNTS } from "./demo-accounts.mjs";

const BASE_URL = process.env.APP_URL || "http://localhost:8080";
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

if (["1", "true"].includes(String(env.DEMO_MODE).toLowerCase())) {
  throw new Error("DEMO_MODE is enabled. Set DEMO_MODE=false in .env to test per-user access.");
}

const sheetName = env.GOOGLE_SHEETS_SHEET_NAME || "overview";
const plugins = createDefaultSerovalPlugins();
const serialize = async (value) => JSON.stringify(await toJSONAsync(value, { plugins }));

async function discoverIds(sourcePath, names) {
  const source = await fetch(`${BASE_URL}${sourcePath}`).then((r) => r.text());
  const ids = {};
  const pattern = /export const (\w+) = createServerFn\([\s\S]*?createClientRpc\("([^"]+)"\)\)/g;
  for (const match of source.matchAll(pattern)) {
    if (names.includes(match[1])) ids[match[1]] = match[2];
  }
  const missing = names.filter((name) => !ids[name]);
  if (missing.length) {
    throw new Error(
      `Could not discover server functions from ${sourcePath}: ${missing.join(", ")}. Is the dev server running?`,
    );
  }
  return ids;
}

const authIds = await discoverIds("/src/lib/backend/auth.ts", ["loginFn"]);
const sheetIds = await discoverIds("/src/lib/backend/sheets.ts", [
  "getGoogleSheetsStatus",
  "listGoogleSheetsTabs",
  "readGoogleSheet",
  "updateGoogleSheetRow",
]);

function requestHeaders(cookie, method) {
  const result = {
    "x-tsr-serverFn": "true",
    accept: "application/json, application/x-tss-framed",
    origin: BASE_URL,
    cookie,
  };
  if (method === "POST") result["content-type"] = "application/json";
  return result;
}

async function login([email, password]) {
  const response = await fetch(`${BASE_URL}/_serverFn/${encodeURIComponent(authIds.loginFn)}`, {
    method: "POST",
    headers: requestHeaders("", "POST"),
    body: await serialize({ data: { email, password } }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  if (!response.ok || !cookie.startsWith("session=")) {
    throw new Error(
      `login failed for ${email}: HTTP ${response.status} ${(await response.text()).slice(0, 160)}`,
    );
  }
  return cookie;
}

async function callServerFn(id, data, cookie, method = "GET") {
  const url = new URL(`${BASE_URL}/_serverFn/${encodeURIComponent(id)}`);
  if (method === "GET" && data !== undefined) {
    url.searchParams.set("payload", await serialize({ data }));
  }
  const response = await fetch(url, {
    method,
    headers: requestHeaders(cookie, method),
    body: method === "POST" ? await serialize({ data }) : undefined,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  }
  await response.arrayBuffer();
}

// Find a non-candidate tab with real rows (the default "overview" tab is a
// single-cell dashboard). Candidate rows are governed by the sharing rules, so
// this check uses a regular sheet tab. Every account writes one row back
// unchanged, so the write check is idempotent.
const auth = new google.auth.GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  keyFile: env.GOOGLE_APPLICATION_CREDENTIALS,
});
const sheets = google.sheets({ version: "v4", auth });
const meta = await sheets.spreadsheets.get({
  spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
  fields: "sheets.properties.title",
});
const tabs = (meta.data.sheets ?? []).map((tab) => tab.properties?.title ?? "").filter(Boolean);

let writeSheet = null;
let rowNumber = 2;
let values = [];
const normalized = (value) => String(value).trim().toLowerCase();
for (const tab of tabs) {
  const escaped = tab.replace(/'/g, "''");
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: env.GOOGLE_SHEETS_SPREADSHEET_ID,
    range: `'${escaped}'!A1:Z200`,
  });
  const sheetRows = result.data.values ?? [];
  const headers = (sheetRows[0] ?? []).map(String);
  const isCandidateTab =
    headers.some((header) => normalized(header) === "candidate id") &&
    headers.some((header) => normalized(header) === "mock status");
  const index = sheetRows
    .slice(1)
    .findIndex((row) => row.some((cell) => String(cell).trim() !== ""));
  if (index >= 0 && !isCandidateTab) {
    writeSheet = tab;
    rowNumber = index + 2;
    values = (sheetRows[index + 1] ?? []).map(String).slice(0, 26);
    break;
  }
}
if (!writeSheet)
  throw new Error("No non-candidate tab with a non-empty data row was found; nothing to update.");

async function openSheetsPage(cookie) {
  const response = await fetch(`${BASE_URL}/sheets`, { headers: { cookie }, redirect: "manual" });
  if (response.status !== 200) {
    throw new Error(
      `page HTTP ${response.status}${response.headers.get("location") ? ` -> ${response.headers.get("location")}` : ""}`,
    );
  }
  await response.arrayBuffer();
}

const checks = [
  ["open /sheets", openSheetsPage],
  ["status", (cookie) => callServerFn(sheetIds.getGoogleSheetsStatus, undefined, cookie)],
  ["list tabs", (cookie) => callServerFn(sheetIds.listGoogleSheetsTabs, undefined, cookie)],
  [
    "read rows",
    (cookie) => callServerFn(sheetIds.readGoogleSheet, { limit: 5, sheetName }, cookie),
  ],
  [
    "update row",
    (cookie) =>
      callServerFn(
        sheetIds.updateGoogleSheetRow,
        { rowNumber, sheetName: writeSheet, values },
        cookie,
        "POST",
      ),
  ],
];

const failures = [];
for (const account of DEMO_ACCOUNTS) {
  const [email] = account;
  try {
    const cookie = await login(account);
    for (const [label, check] of checks) {
      await check(cookie);
    }
    console.log(`OK  ${email}`);
  } catch (error) {
    failures.push(`${email}: ${error.message}`);
    console.error(`FAIL ${email}: ${error.message}`);
  }
}

if (failures.length) process.exitCode = 1;
else console.log(`${DEMO_ACCOUNTS.length} accounts can read and update the Google Sheet.`);
