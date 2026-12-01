import { createDefaultSerovalPlugins } from "@tanstack/router-core/ssr/client";
import { fromJSON, toJSONAsync } from "seroval";

const BASE_URL = "http://localhost:8099";
const plugins = createDefaultSerovalPlugins();
const serialize = async (value) => JSON.stringify(await toJSONAsync(value, { plugins }));

async function discoverIds(path) {
  const source = await fetch(`${BASE_URL}${path}`).then((r) => r.text());
  const ids = {};
  const pattern = /export const (\w+) = createServerFn\([\s\S]*?createClientRpc\("([^"]+)"\)\)/g;
  for (const match of source.matchAll(pattern)) ids[match[1]] = match[2];
  return ids;
}
const ids = {
  ...(await discoverIds("/src/lib/backend/hr-interviews.ts")),
  ...(await discoverIds("/src/lib/backend/sheets.ts")),
};
console.log("Server functions:", Object.keys(ids).join(", "));

function headers(method) {
  const result = {
    "x-tsr-serverFn": "true",
    accept: "application/json, application/x-tss-framed",
    origin: BASE_URL,
  };
  if (method === "POST") result["content-type"] = "application/json";
  return result;
}

async function call(name, data, method = "GET") {
  const url = new URL(`${BASE_URL}/_serverFn/${encodeURIComponent(ids[name])}`);
  if (method === "GET" && data !== undefined) url.searchParams.set("payload", await serialize({ data }));
  const response = await fetch(url, {
    method,
    headers: headers(method),
    body: method === "POST" ? await serialize({ data }) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status} ${text.slice(0, 300)}`);
  const decoded = fromJSON(JSON.parse(text), { plugins });
  if (decoded?.error) throw new Error(`${name}: ${JSON.stringify(decoded.error)}`.slice(0, 600));
  return decoded?.result;
}

const before = await call("getHrInterviewView");
console.log("Before:", JSON.stringify({ sheetName: before?.sheetName, summary: before?.summary, rows: before?.interviews?.length }));

const added = await call("appendHrInterview", {
  data: {
    candidateName: "Smoke Test Candidate",
    companyName: "Smoke Test Co",
    date: new Date().toISOString().slice(0, 10),
    time: "12:00",
    interviewer: "Smoke Test",
    status: "Scheduled",
    notes: "Temporary smoke-test row",
  },
}, "POST");
console.log("Added:", added?.interviewId ?? JSON.stringify(added).slice(0, 200));

const during = await call("getHrInterviewView");
const row = during?.interviews?.find((item) => item.interviewId === added?.interviewId);
console.log("During:", JSON.stringify(during?.summary), "row:", row?.rowNumber ?? "not found");

if (row) {
  await call("updateHrInterview", {
    data: {
      rowNumber: row.rowNumber,
      candidateName: "Smoke Test Candidate",
      companyName: "Smoke Test Co",
      date: new Date().toISOString().slice(0, 10),
      time: "12:00",
      interviewer: "Smoke Test",
      status: "Cancelled",
      notes: "Temporary smoke-test row",
    },
  }, "POST");
  console.log("Updated row", row.rowNumber, "to Cancelled.");
  await call("updateGoogleSheetRow", {
    data: { rowNumber: row.rowNumber, sheetName: "HR Interviews", values: Array(10).fill("") },
  }, "POST");
  console.log("Cleared temporary row", row.rowNumber, "from the sheet.");
}

const after = await call("getHrInterviewView");
console.log("After:", JSON.stringify(after?.summary));
