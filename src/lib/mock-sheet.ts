import { headerKey, normalizeSheetText } from "./sheet-quality";
const fields = {
  name: ["name","candidate name","student name","full name","customer name"],
  email: ["email","email id","email address","candidate email","student email"],
  phone: ["phone","mobile","phone number","mobile number","contact number"],
  date: ["mock date","mock interview date","interview date","scheduled date","date"],
  interviewer: ["mock interviewer","interviewer","interviewer name","hr","taken by"],
  score: ["mock score","mock interview score","score","rating","marks"],
  feedback: ["mock feedback","mock interview feedback","interview feedback","feedback","remarks"],
  status: ["mock status","mock interview status","interview status","status","result"],
  id: ["mock interview id","interview id"],
} as const;
type Field = keyof typeof fields;
export type MockRecord = Record<Field,string> & { sheetName:string; rowNumber:number };
export function parseMockSheet(sheetName:string, rows:string[][]) {
  const records:MockRecord[] = [];
  let mapping: Partial<Record<Field,number>> | undefined;
  let headerCount = 0;
  let skipped = 0;
  for (const [index,row] of rows.entries()) {
    if (!row.some(v=>v.trim())) continue;
    const keys = row.map(headerKey);
    const next:Partial<Record<Field,number>> = {};
    for (const field of Object.keys(fields) as Field[]) {
      const matches = keys.map((key,i)=>fields[field].some(alias=>headerKey(alias)===key)?i:-1).filter(i=>i>=0);
      if(matches.length===1) next[field]=matches[0];
    }
    const explicitMock = keys.some(key=>key.startsWith("mock") && key.length>4);
    const mockTab = /mock/i.test(sheetName);
    if ((next.name!==undefined || next.email!==undefined) && (explicitMock || mockTab) && [next.date,next.interviewer,next.score,next.feedback,next.status].filter(v=>v!==undefined).length>=2) {
      mapping=next; headerCount++; continue;
    }
    if(!mapping) { skipped++; continue; }
    const value = (field:Field)=>row[mapping?.[field] ?? -1]?.trim() ?? "";
    const record = Object.fromEntries((Object.keys(fields) as Field[]).map(field=>[field,value(field)])) as Record<Field,string>;
    if (!(record.name || record.email || record.phone) || !(record.date || record.interviewer || record.score || record.feedback || record.status)) { skipped++; continue; }
    records.push({...record,sheetName,rowNumber:index+1});
  }
  return {records,headerCount,skipped};
}
export function uniqueMockRecords(records:MockRecord[]) {
  const seen=new Set<string>();
  return records.filter(record=>{
    // Without a stable interview ID, identical-looking attempts may be legitimate.
    if(!record.id) return true;
    const key=JSON.stringify((Object.keys(fields) as Field[]).map(field=>normalizeSheetText(record[field])));
    if(seen.has(key)) return false;
    seen.add(key); return true;
  });
}
