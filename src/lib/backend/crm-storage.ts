import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth, requireSessionProfile, type SessionUser } from "./auth";
import { assertAdmin } from "./guards";
import { AppError, requireSameOrigin, withSecurity } from "./security";
import { getDb } from "./mongo";
import { getPipelineOverview, type CandidateDetail, type CompanySummary, type CandidateApplication } from "./google-sheets";
import { logActivity } from "./activity";
type Context={user?:SessionUser;userId?:string};
const normalize=(s:string)=>s.trim().toUpperCase();
type Candidate=Omit<CandidateDetail,"applications">;
type Stored<T>={sourceKey:string;workbook:string;data:T;updatedAt:Date};
export const importCrmPipeline=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).handler(withSecurity(async({context}:{context:Context})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const source=await getPipelineOverview();
 const db=await getDb();
 const candidates=db.collection<Stored<Candidate>>("crm_candidates");
 const companies=db.collection<Stored<CompanySummary>>("crm_companies");
 const applications=db.collection<Stored<CandidateApplication>>("crm_applications");
 await Promise.all([candidates,companies,applications].map(c=>c.createIndex({sourceKey:1},{unique:true})));
 await applications.createIndex({workbook:1,"data.companyId":1,"data.appId":1});
 await applications.createIndex({workbook:1,"data.candidateId":1});
 const workbook=source.spreadsheetId,updatedAt=new Date();
 const counts={candidates:0,companies:0,applications:0,skipped:0};
 const candidateIds=new Map<string,number>(),companyIds=new Map<string,number>(),appIds=new Map<string,number>();
 const count=(m:Map<string,number>,s:string)=>{const k=normalize(s);if(k)m.set(k,(m.get(k)??0)+1);};
 for(const c of source.candidates){count(candidateIds,c.candidateId);for(const a of c.applications)count(appIds,a.appId);}
 for(const c of source.companies)count(companyIds,c.companyId);
 const candidateRows:Stored<Candidate>[]=[],companyRows:Stored<CompanySummary>[]=[],applicationRows:Stored<CandidateApplication>[]=[];
 for(const {applications:apps,...data} of source.candidates){
  const id=normalize(data.candidateId);
  if(!id||candidateIds.get(id)!==1){counts.skipped++;continue;}
  candidateRows.push({sourceKey:JSON.stringify([workbook,source.sheetNames.candidates,id]),workbook,data,updatedAt});
  for(const a of apps){
   const aid=normalize(a.appId),cid=normalize(a.companyId);
   if(!aid||appIds.get(aid)!==1||!cid||companyIds.get(cid)!==1||normalize(a.candidateId)!==id){counts.skipped++;continue;}
   applicationRows.push({sourceKey:JSON.stringify([workbook,a.sheetName,aid]),workbook,data:a,updatedAt});
  }
 }
 for(const data of source.companies){const id=normalize(data.companyId);if(!id||companyIds.get(id)!==1){counts.skipped++;continue;}companyRows.push({sourceKey:JSON.stringify([workbook,data.sheetName,id]),workbook,data,updatedAt});}
 async function save<T>(name:string,rows:Stored<T>[]){const col=db.collection<Stored<T>>(name);for(let i=0;i<rows.length;i+=250){await col.bulkWrite(rows.slice(i,i+250).map(row=>({updateOne:{filter:{sourceKey:row.sourceKey},update:{$set:row},upsert:true}})),{ordered:false});}return rows.length;}
 counts.candidates=await save("crm_candidates",candidateRows);
 counts.companies=await save("crm_companies",companyRows);
 counts.applications=await save("crm_applications",applicationRows);
 await logActivity({actorId:profile.id,action:"crm_pipeline_imported",details:counts});
 return counts;
}));
export const listStoredCrmRecords=createServerFn({method:"GET"}).middleware([requireAuth]).validator(z.object({kind:z.enum(["candidates","companies","applications"]),after:z.string().max(1000).optional(),limit:z.number().int().min(1).max(100).default(50)})).handler(withSecurity(async({context,data}:{context:Context;data:{kind:"candidates"|"companies"|"applications";after?:string|undefined;limit:number}})=>{
 assertAdmin(await requireSessionProfile(context));
 const workbook=process.env["GOOGLE_SHEETS_SPREADSHEET_ID"];
 if(!workbook)throw new AppError("Workbook configuration missing",503);
 const db=await getDb();
 const rows=await db.collection<Stored<Candidate|CompanySummary|CandidateApplication>>("crm_"+data.kind).find({workbook,...(data.after?{sourceKey:{$gt:data.after}}:{})}).sort({sourceKey:1}).limit(data.limit+1).toArray();
 const page=rows.slice(0,data.limit);
 return {rows:page.map(({sourceKey,data,updatedAt})=>({sourceKey,data,updatedAt:updatedAt.toISOString()})),next:rows.length>data.limit?(page.at(-1)?.sourceKey??null):null};
}));
