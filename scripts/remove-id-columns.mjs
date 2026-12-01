/**
 * Removes the legacy ID columns from the live Google Sheet:
 *   - Candidates tab:    Candidate ID
 *   - Companies tab:     Company ID
 *   - Applications tab:  App ID, Candidate ID, Company ID
 *   - Reschedule log:    App ID
 *   - Assignments tab:   Candidate ID, Company ID, App Reference ID
 *   - Candidate Shares:  Candidate ID
 *
 * The app now matches rows by name, so these columns are no longer needed.
 * Existing shares keep working because the sharing view also matches rows by
 * candidate name.
 *
 * Usage:
 *   node scripts/remove-id-columns.mjs           # dry run, shows what changes
 *   node scripts/remove-id-columns.mjs --apply   # deletes the columns
 */
import fs from "node:fs";
import { google } from "googleapis";

const APPLY = process.argv.includes("--apply");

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

function authOptions() {
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    return { credentials: JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON) };
  }
  if (env.GOOGLE_SERVICE_ACCOUNT_BASE64) {
    return {
      credentials: JSON.parse(
        Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8"),
      ),
    };
  }
  if (env.GOOGLE_APPLICATION_CREDENTIALS) {
    return { keyFile: env.GOOGLE_APPLICATION_CREDENTIALS };
  }
  return {};
}

const auth = new google.auth.GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  ...authOptions(),
});
const sheets = google.sheets({ version: "v4", auth });
const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;
if (!spreadsheetId) throw new Error("Missing GOOGLE_SHEETS_SPREADSHEET_ID");

const normalize = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const meta = await sheets.spreadsheets.get({ spreadsheetId });
const tabs = (meta.data.sheets ?? []).map((sheet) => ({
  title: sheet.properties?.title ?? "",
  sheetId: sheet.properties?.sheetId ?? -1,
}));

const headerResponse = await sheets.spreadsheets.values.batchGet({
  spreadsheetId,
  ranges: tabs.map((tab) => `'${tab.title.replace(/'/g, "''")}'!A1:ZZ1`),
});

const plan = [];
tabs.forEach((tab, index) => {
  const headers = (headerResponse.data.valueRanges?.[index]?.values?.[0] ?? []).map(String);
  const has = (label) => headers.some((header) => normalize(header) === normalize(label));
  const hasIncluding = (label) =>
    headers.some((header) => normalize(header).includes(normalize(label)));
  const remove = [];

  const isCandidates = has("Mock Status") && (has("Name") || has("Candidate ID"));
  const isCompanies = has("Company Status") && (has("Company Name") || has("Company ID"));
  const isApplications = hasIncluding("Interview Stage") && has("Candidate Name");
  const isReschedules = has("Log ID") && has("Candidate Name") && has("New Date");
  const isAssignments = has("Assignment ID") && has("Sync Status");
  const isShareLog = normalize(tab.title) === "candidate shares";

  if (isCandidates) remove.push("Candidate ID");
  if (isCompanies) remove.push("Company ID");
  if (isApplications) remove.push("App ID", "Candidate ID", "Company ID");
  if (isReschedules) remove.push("App ID");
  if (isAssignments) remove.push("Candidate ID", "Company ID", "App Reference ID");
  if (isShareLog) remove.push("Candidate ID");

  const targets = remove
    .map((label) => ({
      label,
      index: headers.findIndex((header) => normalize(header) === normalize(label)),
    }))
    .filter((target) => target.index >= 0);

  if (targets.length) plan.push({ tab, headers, targets });
});

if (!plan.length) {
  console.log("No legacy ID columns found. Nothing to remove.");
  process.exit(0);
}

console.log(APPLY ? "Removing ID columns:" : "Dry run — ID columns that would be removed:");
for (const { tab, headers, targets } of plan) {
  console.log(`\n[${tab.title}]`);
  console.log("  before:", headers.join(" | "));
  for (const target of [...targets].sort((a, b) => a.index - b.index)) {
    console.log(`  remove column ${target.index + 1}: ${target.label}`);
  }
}

if (!APPLY) {
  console.log("\nRun with --apply to delete these columns from the live sheet.");
  process.exit(0);
}

for (const { tab, targets } of plan) {
  const requests = [...targets]
    .sort((a, b) => b.index - a.index)
    .map((target) => ({
      deleteDimension: {
        range: {
          sheetId: tab.sheetId,
          dimension: "COLUMNS",
          startIndex: target.index,
          endIndex: target.index + 1,
        },
      },
    }));
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests },
  });
  console.log(`Removed ${targets.map((target) => target.label).join(", ")} from [${tab.title}]`);
}

const after = await sheets.spreadsheets.values.batchGet({
  spreadsheetId,
  ranges: tabs.map((tab) => `'${tab.title.replace(/'/g, "''")}'!A1:ZZ1`),
});
console.log("\nUpdated headers:");
tabs.forEach((tab, index) => {
  const headers = after.data.valueRanges?.[index]?.values?.[0] ?? [];
  console.log(`[${tab.title}] ${headers.join(" | ")}`);
});
