import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth, requireSessionProfile, type SessionUser } from "./auth";
import { assertAdmin } from "./guards";
import { AppError, withSecurity } from "./security";
import { getCustomerRecords, discoverPipelineSheets, readSheetRows, HR_INTERVIEWS_TAB } from "./google-sheets";
import { StudentSourceError } from "@/lib/student-source";
import { findStudentCompanyApplications } from "./company-applications";
import { getCollection } from "./mongo";
import { parseMockSheet, SHEET9_HEADERS, detectMockColumns, isMissingMockValue } from "@/lib/mock-sheet";
import { parseHrInterviewRows } from "@/lib/hr-interviews";
import { headerKey, normalizeSheetText } from "@/lib/sheet-quality";
import { studentIdentityMatch, sameStudentSelection, type StudentIdentity } from "@/lib/student-identity";

const selectionSchema=z.object({sheetName:z.string().min(1).max(200),rowNumber:z.number().int().positive(),name:z.string().max(2000),email:z.string().max(2000),phone:z.string().max(2000)});
type Selection=z.infer<typeof selectionSchema>;
type Match="verified"|"name-only";
type Placement={key:string;company:string;stage:string;date:string;time:string;interviewer:string;feedback:string;nextAction:string;source:string;match:Match;name:string;submittedAt?:string};
type MockDetail={key:string;name:string;phone:string;email:string;date:string;time:string;status:string;feedback:string;reason:string;interviewer:string;score:string;cvReceived:string;source:string;match:Match};
const key=normalizeSheetText;
const clean=(value:string)=>isMissingMockValue(value)?"":value.trim();
function col(headers:string[],...aliases:string[]){
 const keys=new Set(aliases.map(headerKey));
 const hits=headers.map((v,i)=>keys.has(headerKey(v))?i:-1).filter(i=>i>=0);
 return hits.length===1?hits[0]!:-1;
}
function reader(headers:string[],values:string[]){
 return (...aliases:string[])=>clean(values[col(headers,...aliases)]??"");
}
async function mockDetails(student:StudentIdentity):Promise<MockDetail[]>{
 const docs=await (await getCollection<{_id:string;cells:string[]}>("crm_mock_interviews")).find({},{projection:{cells:1}}).limit(5001).toArray();
 if(docs.length>5000)throw new AppError("Mock dataset exceeds lookup limit",400);
 return docs.flatMap(doc=>parseMockSheet("Sheet9",[[...SHEET9_HEADERS],doc.cells]).records.flatMap(r=>{
  const match=studentIdentityMatch(student,r);
  if(match==="none")return [];
  return [{key:doc._id,name:r.name,phone:r.phone,email:r.email,date:r.date,time:r.timeSlot,status:r.status||r.interviewState,feedback:r.feedback,reason:r.cancellationReason,interviewer:r.interviewer,score:r.score,cvReceived:r.cvReceived,source:"MongoDB · Sheet9",match}];
 }));
}

async function sheetDetails(student:StudentIdentity){
 const discovery=await discoverPipelineSheets();
 const existing=new Set(discovery.tabs.map(t=>t.name));
 const sourceNames=[...new Set([discovery.names.candidates,...discovery.candidateTabs.map(t=>t.name)])].filter(n=>existing.has(n)&&n!==HR_INTERVIEWS_TAB);
 const masterReads=await Promise.allSettled(sourceNames.map(name=>readSheetRows(null,name)));
 const warnings:string[]=[];
 const master:{id:string;identity:StudentIdentity;match:ReturnType<typeof studentIdentityMatch>}[]=[];
 const mocks:MockDetail[]=[];
 for(const [i,result] of masterReads.entries()){
  const source=sourceNames[i]!;
  if(result.status==="rejected"){warnings.push("Could not read candidate source "+source+".");continue;}
  const table=result.value;
  // Only recognized candidate headers; never infer identity from unrelated tabs.
  const map=detectMockColumns(table.headers);
  if(map.name===undefined||(map.phone===undefined&&map.email===undefined))continue;
  if(source===discovery.names.applications||source===discovery.names.companies||source===discovery.names.reschedules||source===discovery.names.assignments)continue;
  for(const row of table.rows){
   const get=(field:keyof typeof map)=>clean(row.values[map[field]??-1]??"");
   const identity={name:get("name"),phone:get("phone"),email:get("email")};
   const match=studentIdentityMatch(student,identity);
   const id=reader(table.headers,row.values)("Candidate ID","Student ID");
   if(id)master.push({id:key(id),identity,match});
   if(match==="none")continue;
   const date=get("date"),status=get("status"),feedback=get("feedback"),interviewer=get("interviewer"),score=get("score");
   if(![date,status,feedback,interviewer,score].some(Boolean))continue;
   mocks.push({key:"sheet:"+source+":"+row.rowNumber,...identity,date,time:get("timeSlot"),status,feedback,reason:get("cancellationReason"),interviewer,score,cvReceived:get("cvReceived"),source:"Google Sheets · "+source,match});
  }
 }
 const idMatches=new Map<string,typeof master>();
 for(const row of master){const matches=idMatches.get(row.id)??[];matches.push(row);idMatches.set(row.id,matches);}
 const verifiedIds=new Set([...idMatches.entries()].filter(([,rows])=>rows.some(r=>r.match==="verified")&&rows.every(r=>r.match!=="none")).map(([id])=>id));
 const placements:Placement[]=[];
 if(!existing.has(discovery.names.applications))warnings.push("Company application sheet was not found.");
 else{
  try{
   const table=await readSheetRows(null,discovery.names.applications);
   const nameCol=col(table.headers,"Candidate Name","Student Name","Name"),companyCol=col(table.headers,"Company Name","Company");
   if(nameCol<0||companyCol<0||["Interview Stage","Stage","Interview Date","Call Status"].every(label=>col(table.headers,label)<0)){
    warnings.push("Company application sheet headers could not be recognized.");
   }else{
    for(const row of table.rows){
     const read=reader(table.headers,row.values);
     const name=clean(row.values[nameCol]??""),company=clean(row.values[companyCol]??"");
     if(!company)continue;
     const identity={name,email:read("Candidate Email","Student Email","Email","Email id","Email address"),phone:read("Candidate Phone","Student Phone","Phone","Phn no","Phone number","Mobile","Mobile number")};
     const candidateId=key(read("Candidate ID","Student ID"));
     let match=studentIdentityMatch(student,identity);
     // A candidate ID can establish identity only if verified in the master.
     if(candidateId){
      if(verifiedIds.has(candidateId)&&(!identity.email&&!identity.phone||match!=="none"))match="verified";
      else if(idMatches.get(candidateId)?.some(r=>r.match==="none"))continue;
     }
     if(match==="none")continue;
     placements.push({key:"application:"+row.rowNumber,company,stage:read("Interview Stage","Stage","Interview Status","Status"),date:read("Interview Date","Scheduled Date"),time:read("Interview Time","Time slot"),interviewer:read("Interviewer","HR Interviewer"),feedback:read("Call Feedback","Interview Feedback"),nextAction:read("Next Action","Next Step"),source:"Google Sheets · "+table.sheetName,match,name});
    }
   }
  }catch{warnings.push("Company applications could not be loaded.");}
 }
 if(existing.has(HR_INTERVIEWS_TAB)){
  try{
   const table=await readSheetRows(null,HR_INTERVIEWS_TAB);
   for(const row of parseHrInterviewRows(table.headers,table.rows)){
    if(!row.companyName||studentIdentityMatch(student,{name:row.candidateName,email:"",phone:""})==="none")continue;
    // The legacy scheduling sheet has no candidate phone/email/ID.
    placements.push({key:"hr:"+row.rowNumber,company:row.companyName,stage:row.status,date:row.date,time:row.time,interviewer:row.interviewer,feedback:row.notes,nextAction:"",source:"Google Sheets · HR Interviews",match:"name-only",name:row.candidateName});
   }
  }catch{warnings.push("HR interview schedule could not be loaded.");}
 }
 return {placements,mocks,warnings};
}

export const getStudentProfile=createServerFn({method:"GET"}).middleware([requireAuth]).validator(selectionSchema).handler(withSecurity(async ({context,data}:{context:{user?:SessionUser;userId?:string};data:Selection})=>{
 const profile=await requireSessionProfile(context);
 // The current getCustomers endpoint is admin-only. Do not extend data access.
 assertAdmin(profile);
 const overview=await getCustomerRecords().catch(error=>{if(error instanceof StudentSourceError)throw new AppError(error.message,422);throw error;});
 const student=overview.students.find(r=>r.sheetName===data.sheetName&&r.rowNumber===data.rowNumber);
 if(!student||!sameStudentSelection(student,data))throw new AppError("Student record changed. Refresh the Students list and select the student again.",409);
 const [mongo,sheets,companyApplications]=await Promise.allSettled([mockDetails(student),sheetDetails(student),findStudentCompanyApplications(student)]);
 const warnings:string[]=[];
 const mocks:MockDetail[]=[];
 const placements:Placement[]=[];
 if(mongo.status==="fulfilled")mocks.push(...mongo.value);else warnings.push("MongoDB mock interview records could not be loaded.");
 if(sheets.status==="fulfilled"){mocks.push(...sheets.value.mocks);placements.push(...sheets.value.placements);warnings.push(...sheets.value.warnings);}else warnings.push("Google Sheets company and mock interview sources could not be loaded.");
 if(companyApplications.status==="fulfilled")placements.push(...companyApplications.value);else warnings.push("MongoDB company application records could not be loaded.");
 return {student,placements,mocks,warnings,generatedAt:new Date().toISOString()};
}));
