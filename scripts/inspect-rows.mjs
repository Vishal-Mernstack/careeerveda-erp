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
const names = ["Sheet2", "Sheet3", "Sheet4", "Sheet5", "Sheet6"];
const res = await sheets.spreadsheets.values.batchGet({
  spreadsheetId,
  ranges: names.map((name) => `'${name}'!A1:Z4`),
});
res.data.valueRanges?.forEach((range, index) => {
  console.log(`\n[${names[index]}]`);
  (range.values ?? []).forEach((row, rowIndex) => {
    console.log(rowIndex + 1, JSON.stringify(row));
  });
});
