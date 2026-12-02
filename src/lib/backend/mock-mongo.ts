import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth, requireSessionProfile, type SessionUser, type UserDoc } from "./auth";
import { assertAdmin } from "./guards";
import { assertMockSheetAccess } from "./mock-access";
import { requireSameOrigin, withSecurity, AppError } from "./security";
import { getCollection, parseObjectId } from "./mongo";
import { logActivity } from "./activity";
import { parseMockSheet, SHEET9_HEADERS, resolveMockColumn, summarizeMockRecords, type MockField } from "@/lib/mock-sheet";
import { mergeMockAssignments, mockWorkflowError, type MockAssignment } from "@/lib/mock-workflow";
type Context={user?:SessionUser;userId?:string};
type Doc={_id:string;serial:string;cells:string[];version:number;updatedAt:Date;updatedBy:string;assignments?:MockAssignment[]};
const collection=()=>getCollection<Doc>("crm_mock_interviews");
const headers=[...SHEET9_HEADERS];
const dataset="Sheet9";
export const importMongoMockRows=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({rows:z.array(z.array(z.string().max(2000)).length(16)).min(1).max(100)})).handler(withSecurity(async ({context,data}:{context:Context;data:{rows:string[][]}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const seen=new Set<string>();
 const docs=data.rows.map(cells=>{
  const serial=cells[0]?.trim()??"";
  if(!/^[1-9][0-9]{0,8}$/.test(serial)||seen.has(serial))throw new AppError("Invalid or duplicate serial number",400);
  seen.add(serial);
  if(parseMockSheet(dataset,[headers,cells]).records.length!==1)throw new AppError("Each row needs a candidate name, phone or email",400);
  return {_id:dataset+":"+serial,serial,cells,version:1,updatedAt:new Date(),updatedBy:profile.id};
 });
 const col=await collection();
 const result=await col.bulkWrite(docs.map(doc=>({updateOne:{filter:{_id:doc._id},update:{$setOnInsert:doc},upsert:true}})),{ordered:true});
 await logActivity({actorId:profile.id,action:"mock_mongo_import",entityType:"mock_interviews",entityId:dataset,details:{inserted:result.upsertedCount,existing:result.matchedCount}});
 return {inserted:result.upsertedCount,existing:result.matchedCount};
}));
export const listMongoMockRows=createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async ({context}:{context:Context})=>{
 const profile=await requireSessionProfile(context);
 const access=await assertMockSheetAccess(profile);
 const docs=await (await collection()).find({}).sort({_id:1}).limit(5001).toArray();
 if(docs.length>5000)throw new AppError("Dataset exceeds dashboard limit; server pagination required",400);
 const records=docs.sort((a,b)=>Number(a.serial)-Number(b.serial)).flatMap(doc=>parseMockSheet(dataset,[headers,doc.cells]).records.map(record=>({...record,recordId:doc._id,version:doc.version,rowNumber:Number(doc.serial)+1,sourceVersion:"",assignments:(doc.assignments??[]).map(a=>profile.role==="admin"||a.userId===profile.id?a:{userId:a.userId,name:a.name,department:a.department,assignedBy:a.assignedBy,assignedAt:a.assignedAt})})));
 return {access,records,summary:summarizeMockRecords(records),generatedAt:new Date().toISOString()};
}));
export const updateMongoMockField=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({recordId:z.string().regex(/^Sheet9:[1-9][0-9]{0,8}$/),version:z.number().int().positive(),field:z.string().max(40),value:z.string().max(2000)})).handler(withSecurity(async ({context,data}:{context:Context;data:{recordId:string;version:number;field:string;value:string}})=>{
 const profile=await requireSessionProfile(context);await assertMockSheetAccess(profile,true);
 if(!Object.prototype.hasOwnProperty.call({name:1,phone:1,email:1,course:1,month:1,callingDate:1,message:1,callingStatus:1,callingRemark:1,date:1,timeSlot:1,status:1,cancellationReason:1,feedback:1,cvReceived:1},data.field))throw new AppError("Field is not editable",400);
 const column=resolveMockColumn(headers,data.field as MockField);
 if(column<1)throw new AppError("Field is not editable",400);
 const col=await collection();
 const doc=await col.findOne({_id:data.recordId,version:data.version});
 if(!doc)throw new AppError("Record changed; refresh before editing",409);
 const cells=[...doc.cells];cells[column]=/^(na|n\/a)$/i.test(data.value.trim())?"":data.value.trim();

 const workflowError=mockWorkflowError(profile,doc.assignments??[],doc.cells[12]??"",cells[12]??"",[data.field as MockField],cells[13]??"");
 if(workflowError)throw new AppError(workflowError,403);
 if(!parseMockSheet(dataset,[headers,cells]).records.length)throw new AppError("Keep at least one candidate identity field",400);
 const result=await col.updateOne({_id:doc._id,version:doc.version},{$set:{cells,updatedAt:new Date(),updatedBy:profile.id},$inc:{version:1}});
 if(!result.matchedCount)throw new AppError("Record changed; refresh before editing",409);
 await logActivity({actorId:profile.id,action:"mock_mongo_edit",entityType:"mock_interviews",entityId:doc._id,details:{field:data.field}});
 return {ok:true};
}));

const editableFields=["name","phone","email","course","month","callingDate","message","callingStatus","callingRemark","date","timeSlot","status","cancellationReason","feedback","cvReceived"] as const;
export const updateMongoMockRecord=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({
 recordId:z.string().regex(/^Sheet9:[1-9][0-9]{0,8}$/),version:z.number().int().positive(),
 changes:z.array(z.object({field:z.enum(editableFields),value:z.string().max(2000)})).min(1).max(15)
})).handler(withSecurity(async ({context,data}:{context:Context;data:{recordId:string;version:number;changes:{field:typeof editableFields[number];value:string}[]}})=>{
 const profile=await requireSessionProfile(context);await assertMockSheetAccess(profile,true);
 const col=await collection();
 const doc=await col.findOne({_id:data.recordId,version:data.version});
 if(!doc)throw new AppError("Record changed; refresh and reopen the editor",409);
 const cells=[...doc.cells];
 const seen=new Set<string>();
 for(const change of data.changes){
   if(seen.has(change.field))throw new AppError("Duplicate field",400);
   seen.add(change.field);
   const index=resolveMockColumn(headers,change.field);
   if(index<1)throw new AppError("Invalid editable column",400);
   cells[index]=/^(na|n\/a)$/i.test(change.value.trim())?"":change.value.trim();
 }

 const workflowError=mockWorkflowError(profile,doc.assignments??[],doc.cells[12]??"",cells[12]??"",[...seen] as MockField[],cells[13]??"");
 if(workflowError)throw new AppError(workflowError,403);
 if(!parseMockSheet(dataset,[headers,cells]).records.length)throw new AppError("Keep at least one candidate identity field",400);
 const result=await col.updateOne({_id:doc._id,version:doc.version},{$set:{cells,updatedAt:new Date(),updatedBy:profile.id},$inc:{version:1}});
 if(!result.matchedCount)throw new AppError("Record changed; refresh and reopen the editor",409);
 await logActivity({actorId:profile.id,action:"mock_mongo_edit",entityType:"mock_interviews",entityId:doc._id,details:{fields:[...seen]}});
 return {ok:true};
}));

const assignmentSchema=z.object({
 recordId:z.string().regex(/^Sheet9:[1-9][0-9]{0,8}$/),
 version:z.number().int().positive(),
 userIds:z.array(z.string().regex(/^[a-f0-9]{24}$/)).max(100),
 message:z.string().trim().max(2000).default("")
});
export const assignMongoMockCandidate=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(assignmentSchema).handler(withSecurity(async ({context,data}:{context:Context;data:z.infer<typeof assignmentSchema>})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 if(new Set(data.userIds).size!==data.userIds.length)throw new AppError("Duplicate employee selection",400);
 if(data.message&&!data.userIds.length)throw new AppError("Select at least one employee to send instructions",400);
 const col=await collection();
 const doc=await col.findOne({_id:data.recordId,version:data.version});
 if(!doc)throw new AppError("Record changed; refresh before assigning",409);
 const ids=await Promise.all(data.userIds.map(id=>parseObjectId(id)));
 const validIds=ids.filter((id):id is NonNullable<typeof id>=>Boolean(id));
 const users=await (await getCollection<UserDoc>("users")).find({_id:{$in:validIds},active:{$ne:false},role:"member",department:{$in:["HR","Backend"]}}).toArray();
 const grants=await (await getCollection<{_id:string;permission:string}>("crm_mock_interview_access")).find({_id:{$in:data.userIds},permission:"edit"}).toArray();
 const editors=new Set(grants.map(g=>g._id));
 const eligible:Pick<MockAssignment,"userId"|"name"|"department">[]=users.flatMap(u=>editors.has(String(u._id))&&(u.department==="HR"||u.department==="Backend")?[{userId:String(u._id),name:u.fullName,department:u.department}]:[]);
 let assignments:MockAssignment[];
 try{assignments=mergeMockAssignments(doc.assignments??[],data.userIds,eligible,data.message,profile.id,new Date().toISOString());}
 catch(error){throw new AppError(error instanceof Error?error.message:"Invalid assignment",400);}
 const result=await col.updateOne({_id:doc._id,version:doc.version},{$set:{assignments,updatedAt:new Date(),updatedBy:profile.id},$inc:{version:1}});
 if(!result.matchedCount)throw new AppError("Record changed; refresh before assigning",409);
 await logActivity({actorId:profile.id,action:"mock_candidate_assigned",entityType:"mock_interviews",entityId:doc._id,details:{recipientIds:data.userIds,removedIds:(doc.assignments??[]).filter(a=>!data.userIds.includes(a.userId)).map(a=>a.userId),hasMessage:Boolean(data.message)}});
 return {ok:true};
}));
