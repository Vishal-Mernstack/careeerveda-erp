import { createServerFn } from "@tanstack/react-start";
import { requireAuth, requireSessionProfile, type SessionUser } from "./auth";
import { assertAdmin } from "./guards";
import { withSecurity } from "./security";
import { readMockInterviewWorkbook } from "./google-sheets";
import { parseMockSheet, uniqueMockRecords } from "@/lib/mock-sheet";
export const getAdminMockInterviews = createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async ({context}:{context:{user?:SessionUser;userId?:string}})=>{
  const profile=await requireSessionProfile(context);
  assertAdmin(profile);
  const tabs=await readMockInterviewWorkbook();
  const parsed=tabs.map(tab=>({tab,parsed:parseMockSheet(tab.sheetName,tab.rows)}));
  const relevant=parsed.filter(item=>item.parsed.headerCount>0 || /mock/i.test(item.tab.sheetName));
  const records=uniqueMockRecords(relevant.flatMap(item=>item.parsed.records));
  return {records, sources:relevant.map(({tab,parsed})=>({sheetName:tab.sheetName,basicFilter:tab.basicFilter,filterViews:tab.filterViews,headerCount:parsed.headerCount,skipped:parsed.skipped,rows:parsed.records.length})), scannedTabs:tabs.length, generatedAt:new Date().toISOString()};
}));
