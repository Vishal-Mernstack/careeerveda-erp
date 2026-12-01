/** Read-only check that the configured Google Sheet is reachable by the backend. */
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

const auth = new google.auth.GoogleAuth({
  scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  keyFile: env.GOOGLE_APPLICATION_CREDENTIALS,
});
const sheets = google.sheets({ version: "v4", auth });
const spreadsheetId = env.GOOGLE_SHEETS_SPREADSHEET_ID;
const meta = await sheets.spreadsheets.get({
  spreadsheetId,
  fields: "properties.title,sheets.properties.title",
});
console.log(`Spreadsheet: ${meta.data.properties?.title ?? "(untitled)"}`);
console.log(`Tabs: ${(meta.data.sheets ?? []).map((s) => s.properties?.title).join(", ")}`);
const values = await sheets.spreadsheets.values.get({
  spreadsheetId,
  range: `${env.GOOGLE_SHEETS_SHEET_NAME || "Sheet1"}!A1:Z1`,
});
console.log(`Header row: ${JSON.stringify(values.data.values?.[0] ?? [])}`);
