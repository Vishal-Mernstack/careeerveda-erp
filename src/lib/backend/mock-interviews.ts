import { createServerFn } from "@tanstack/react-start";
import { requireAuth, requireSessionProfile, type SessionUser } from "./auth";
import { assertAdmin } from "./guards";
import { withSecurity } from "./security";
import { z } from "zod";
import { listSheetTabs, readMockInterviewWorkbook } from "./google-sheets";
import { parseMockSheet, uniqueMockRecords, summarizeMockRecords } from "@/lib/mock-sheet";
type AuthContext = { user?: SessionUser; userId?: string };
export const listAdminMockSheets = createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async ({context}:{context:AuthContext})=>{
  assertAdmin(await requireSessionProfile(context));
  return (await listSheetTabs()).tabs;
}));
const selectionSchema = z.object({sheetName:z.string().min(1).max(100).optional()});
export const getAdminMockInterviews = createServerFn({method:"GET"}).middleware([requireAuth]).validator(selectionSchema).handler(withSecurity(async ({context,data}:{context:AuthContext;data:z.infer<typeof selectionSchema>})=>{
  const profile=await requireSessionProfile(context);
  assertAdmin(profile);
  const tabs=await readMockInterviewWorkbook(data.sheetName);
  const parsed=tabs.map(tab=>({tab,parsed:parseMockSheet(tab.sheetName,tab.rows)}));
  const relevant=parsed.filter(item=>Boolean(data.sheetName) || item.parsed.headerCount>0 || /mock/i.test(item.tab.sheetName));
  const records=uniqueMockRecords(relevant.flatMap(item=>item.parsed.records));
  return {records, summary:summarizeMockRecords(records), sources:relevant.map(({tab,parsed})=>({sheetName:tab.sheetName,basicFilter:tab.basicFilter,filterViews:tab.filterViews,headerCount:parsed.headerCount,skipped:parsed.skipped,rows:parsed.records.length})), scannedTabs:tabs.length, generatedAt:new Date().toISOString()};
}));
