import fs from "node:fs";
import { google } from "googleapis";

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

for (const key of [
  "MONGODB_URI",
  "GOOGLE_SHEETS_SPREADSHEET_ID",
  "GOOGLE_SHEETS_SHEET_NAME",
  "GOOGLE_SERVICE_ACCOUNT_BASE64",
  "GOOGLE_SERVICE_ACCOUNT_EMAIL",
  "GOOGLE_APPLICATION_CREDENTIALS",
]) {
  console.log(key, env[key] ? `set (len ${env[key].length})` : "empty");
}

const credentials = env.GOOGLE_SERVICE_ACCOUNT_JSON
  ? JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON)
  : env.GOOGLE_SERVICE_ACCOUNT_BASE64
    ? JSON.parse(Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8"))
    : undefined;

const auth = new google.auth.GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  credentials,
  ...(env.GOOGLE_APPLICATION_CREDENTIALS ? { keyFile: env.GOOGLE_APPLICATION_CREDENTIALS } : {}),
});
const sheets = google.sheets({ version: "v4", auth });
const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;

const meta = await sheets.spreadsheets.get({ spreadsheetId });
console.log("Spreadsheet:", meta.data.properties?.title);
const names = meta.data.sheets?.map((s) => s.properties?.title) ?? [];
console.log("Tabs:", names.join(", "));
const res = await sheets.spreadsheets.values.batchGet({
  spreadsheetId,
  ranges: names.map((name) => `'${name}'!A1:Z1`),
});
res.data.valueRanges?.forEach((range, index) => {
  console.log(`\n[${names[index]}]`);
  console.log((range.values?.[0] ?? []).join(" | "));
});
