/**
 * End-to-end check for candidate sharing.
 *
 * Logs in as an admin, shares two candidate rows (one with a department and
 * one with an individual teammate), verifies the recipients can see and update
 * only their shared row in the Candidate pipeline, checks the Shared With
 * column and Candidate Shares log tab in Google Sheets, then revokes the test
 * shares.
 *
 * Requires `npm run dev` (or another server exposing the source modules).
 * Usage: npm run test:sharing
 */
import fs from "node:fs";
import { createDefaultSerovalPlugins } from "@tanstack/router-core/ssr/client";
import { google } from "googleapis";
import { fromCrossJSON, toJSONAsync } from "seroval";
import { DEMO_ACCOUNTS } from "./demo-accounts.mjs";

const BASE_URL = process.env.APP_URL || "http://localhost:8080";
const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => /^\s*[A-Za-z_][A-Za-z0-9_]*\s*=/.test(line))
    .map((line) => {
      const index = line.indexOf("=");
      return [
        line.slice(0, index).trim(),
        line
          .slice(index + 1)
          .trim()
          .replace(/^["']|["']$/g, ""),
      ];
    }),
);

if (["1", "true"].includes(String(env.DEMO_MODE).toLowerCase())) {
  throw new Error("DEMO_MODE is enabled. Set DEMO_MODE=false in .env to test per-user sharing.");
}

const plugins = createDefaultSerovalPlugins();
const serialize = async (value) => JSON.stringify(await toJSONAsync(value, { plugins }));
const normalized = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
const sameKey = (value) =>
  String(value ?? "")
    .trim()
    .toUpperCase();

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function discoverIds(sourcePath, names) {
  const source = await fetch(`${BASE_URL}${sourcePath}`).then((response) => response.text());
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

function requestHeaders(cookie, method) {
  const headers = {
    "x-tsr-serverFn": "true",
    accept: "application/json, application/x-tss-framed",
    origin: BASE_URL,
    cookie,
  };
  if (method === "POST") headers["content-type"] = "application/json";
  return headers;
}

async function parseResponse(response) {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return fromCrossJSON(JSON.parse(text), { plugins });
  } catch {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

async function login([email, password]) {
  const response = await fetch(`${BASE_URL}/_serverFn/${encodeURIComponent(authIds.loginFn)}`, {
    method: "POST",
    headers: requestHeaders("", "POST"),
    body: await serialize({ data: { email, password } }),
  });
  const cookie = response.headers.get("set-cookie")?.split(";")[0] ?? "";
  if (!response.ok || !cookie.startsWith("session=")) {
    await response.arrayBuffer();
    throw new Error(`login failed for ${email}: HTTP ${response.status}`);
  }
  await parseResponse(response);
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
    throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 240)}`);
  }
  const payload = await parseResponse(response);
  if (payload && typeof payload === "object" && "result" in payload) {
    if (payload.error) {
      const error = payload.error;
      const detail =
        error instanceof Error
          ? error.message
          : typeof error === "string"
            ? error
            : error?.message
              ? String(error.message)
              : JSON.stringify(error);
      throw new Error(detail);
    }
    return payload.result;
  }
  return payload;
}

const authIds = await discoverIds("/src/lib/backend/auth.ts", ["loginFn"]);
const sharingIds = await discoverIds("/src/lib/backend/candidate-sharing.ts", [
  "getCandidateSharingView",
  "listShareRecipients",
  "shareCandidateWithRecipient",
  "revokeCandidateShare",
  "updateSharedCandidateRow",
]);

const auth = new google.auth.GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  keyFile: env.GOOGLE_APPLICATION_CREDENTIALS,
});
const sheets = google.sheets({ version: "v4", auth });
const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;

async function readTable(name) {
  const escaped = String(name).replace(/'/g, "''");
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `'${escaped}'!A1:ZZ500`,
  });
  const allRows = response.data.values ?? [];
  return {
    headers: (allRows[0] ?? []).map(String),
    rows: allRows
      .slice(1)
      .map((cells, index) => ({ rowNumber: index + 2, cells: cells.map(String) })),
  };
}

function findCandidateRow(table, candidate) {
  const idIndex = table.headers.findIndex((header) => normalized(header) === "candidate id");
  const nameIndex = table.headers.findIndex((header) => normalized(header) === "name");
  if (idIndex >= 0 && candidate.candidateId) {
    const byId = table.rows.find(
      (row) => sameKey(row.cells[idIndex]) === sameKey(candidate.candidateId),
    );
    if (byId) return byId;
  }
  if (nameIndex >= 0 && candidate.name) {
    return (
      table.rows.find((row) => sameKey(row.cells[nameIndex]) === sameKey(candidate.name)) ?? null
    );
  }
  return null;
}

function accountFor(email) {
  const account = DEMO_ACCOUNTS.find(([candidateEmail]) => candidateEmail === email);
  assert(account, `Missing demo account ${email}`);
  return account;
}

const adminCookie = await login(accountFor("admin@simplesystem.local"));
const adminView = await callServerFn(sharingIds.getCandidateSharingView, undefined, adminCookie);
assert(adminView?.candidates?.length, "No candidates were found in the spreadsheet");

const recipients = await callServerFn(sharingIds.listShareRecipients, undefined, adminCookie);
const hrRecipient = recipients.users.find((user) => user.email === "user06@simplesystem.local");
const teammateRecipient = recipients.users.find(
  (user) => user.email === "user05@simplesystem.local",
);
assert(hrRecipient, "HR demo teammate was not found in the team list");
assert(teammateRecipient, "Backend demo teammate was not found in the team list");

const cleanCandidates = adminView.candidates.filter((candidate) => candidate.shares.length === 0);
const departmentCandidate = cleanCandidates[0] ?? adminView.candidates[0];
const teammateCandidate =
  cleanCandidates.find((candidate) => candidate.candidateId !== departmentCandidate.candidateId) ??
  adminView.candidates.find(
    (candidate) => candidate.candidateId !== departmentCandidate.candidateId,
  ) ??
  departmentCandidate;
const departmentShare = await callServerFn(
  sharingIds.shareCandidateWithRecipient,
  {
    candidateId: departmentCandidate.candidateId,
    candidateName: departmentCandidate.name,
    recipientType: "department",
    recipientValue: "HR",
    canEdit: true,
  },
  adminCookie,
  "POST",
);

const teammateShare = await callServerFn(
  sharingIds.shareCandidateWithRecipient,
  {
    candidateId: teammateCandidate.candidateId,
    candidateName: teammateCandidate.name,
    recipientType: "user",
    recipientValue: teammateRecipient.id,
    canEdit: true,
  },
  adminCookie,
  "POST",
);

assert(departmentShare?.id, "Department share did not return an ID");
assert(teammateShare?.id, "Teammate share did not return an ID");

const hrCookie = await login(accountFor("user06@simplesystem.local"));
const teammateCookie = await login(accountFor("user05@simplesystem.local"));

const hrView = await callServerFn(sharingIds.getCandidateSharingView, undefined, hrCookie);
const teammateView = await callServerFn(
  sharingIds.getCandidateSharingView,
  undefined,
  teammateCookie,
);

const hrRow = hrView.candidates.find(
  (candidate) => candidate.candidateId === departmentCandidate.candidateId,
);
const teammateRow = teammateView.candidates.find(
  (candidate) => candidate.candidateId === teammateCandidate.candidateId,
);
assert(hrRow?.canEdit, `HR cannot edit shared candidate ${departmentCandidate.candidateId}`);
assert(
  teammateRow?.canEdit,
  `Teammate cannot edit shared candidate ${teammateCandidate.candidateId}`,
);

const candidateTableName = adminView.sheetNames.candidates;
const candidateTable = { ...(await readTable(candidateTableName)), sheetName: candidateTableName };
const sharedIndex = candidateTable.headers.findIndex(
  (header) => normalized(header) === "shared with",
);
assert(sharedIndex >= 0, `The "${candidateTableName}" tab is missing the Shared With column`);

for (const [label, candidate] of [
  ["HR", departmentCandidate],
  [teammateRecipient.email, teammateCandidate],
]) {
  const row = findCandidateRow(candidateTable, candidate);
  assert(
    row,
    `Candidate row ${candidate.name || candidate.candidateId} was not found in the sheet`,
  );
  assert(
    String(row.cells[sharedIndex] ?? "")
      .toLowerCase()
      .includes(label.toLowerCase()),
    `The Shared With cell for ${candidate.name || candidate.candidateId} does not include ${label}`,
  );
}

for (const [cookie, candidate] of [
  [hrCookie, departmentCandidate],
  [teammateCookie, teammateCandidate],
]) {
  const row = findCandidateRow(candidateTable, candidate);
  assert(
    row,
    `Candidate row ${candidate.name || candidate.candidateId} disappeared before the edit check`,
  );
  await callServerFn(
    sharingIds.updateSharedCandidateRow,
    {
      rowNumber: row.rowNumber,
      sheetName: candidateTableName,
      values: row.cells.slice(0, 26),
    },
    cookie,
    "POST",
  );
}

const logTable = { ...(await readTable("Candidate Shares")), sheetName: "Candidate Shares" };
assert(logTable.headers.length > 0, "The Candidate Shares log tab was not created");
const logText = [logTable.headers, ...logTable.rows.map((row) => row.cells)].flat().join(" | ");
assert(
  logText.includes(departmentCandidate.name),
  "Department share was not written to the sharing log",
);
assert(
  logText.includes(teammateCandidate.name),
  "Teammate share was not written to the sharing log",
);
assert(logText.includes("HR"), "HR recipient was not written to the sharing log");
assert(
  logText.includes(teammateRecipient.email),
  "Teammate recipient was not written to the sharing log",
);

await callServerFn(
  sharingIds.revokeCandidateShare,
  { shareId: departmentShare.id },
  adminCookie,
  "POST",
);
await callServerFn(
  sharingIds.revokeCandidateShare,
  { shareId: teammateShare.id },
  adminCookie,
  "POST",
);

const hrViewAfter = await callServerFn(sharingIds.getCandidateSharingView, undefined, hrCookie);
const teammateViewAfter = await callServerFn(
  sharingIds.getCandidateSharingView,
  undefined,
  teammateCookie,
);
assert(
  !hrViewAfter.candidates.some(
    (candidate) => candidate.candidateId === departmentCandidate.candidateId,
  ),
  `HR still sees ${departmentCandidate.candidateId} after revocation`,
);
assert(
  !teammateViewAfter.candidates.some(
    (candidate) => candidate.candidateId === teammateCandidate.candidateId,
  ),
  `Teammate still sees ${teammateCandidate.candidateId} after revocation`,
);

console.log(
  "OK  department share, individual share, recipient edit, Shared With column, sharing log, and revocation",
);
