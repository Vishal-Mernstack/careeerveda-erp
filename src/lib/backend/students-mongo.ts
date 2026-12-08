import { createServerFn } from "@tanstack/react-start";
import type { Filter } from "mongodb";
import { z } from "zod";
import { requireAuth,requireSessionProfile,type SessionUser } from "./auth";
import { assertAdmin } from "./guards";
import { AppError,requireSameOrigin,withSecurity } from "./security";
import { getCollection } from "./mongo";
import { logActivity } from "./activity";
import { normalizeStudentEnrollment,type StudentEnrollment,type StudentImportRow } from "@/lib/student-import";

type Context={user?:SessionUser;userId?:string};
type StudentDoc=Omit<ReturnType<typeof normalizeStudentEnrollment>,"identity">&{
 _id:string;identityHash?:string;version?:number;source:{type:string;rowNumber?:number};createdAt:Date;updatedAt:Date;importedBy?:string;updatedBy?:string;
};
const collection=()=>getCollection<StudentDoc>("crm_students");
const text=(value:unknown)=>typeof value==="string"?value:"";
async function ensureIndexes(){
 const c=await collection();
 await Promise.all([c.createIndex({emailKey:1}),c.createIndex({phoneKey:1}),c.createIndex({nameKey:1}),c.createIndex({course:1,month:1}),c.createIndex({identityHash:1})]);
 return c;
}
const versionFilter=(version:number):Filter<StudentDoc>=>version===0?{$or:[{version:0},{version:{$exists:false}}]}:{version};
async function hashIdentity(identity:string){
 const {createHash}=await import("node:crypto");
 return createHash("sha256").update(identity).digest("hex");
}
function serialize(doc:StudentDoc):StudentEnrollment{
 return {id:String(doc._id),name:text(doc.name),email:text(doc.email),phone:text(doc.phone),course:text(doc.course),month:text(doc.month),dataQuality:Array.isArray(doc.dataQuality)?doc.dataQuality.filter((v):v is string=>typeof v==="string"):[],sourceRow:typeof doc.source?.rowNumber==="number"?doc.source.rowNumber:null,version:typeof doc.version==="number"?doc.version:0};
}
export async function readMongoStudentDirectory(){
 const c=await collection();
 const docs=await c.find({}).sort({"source.rowNumber":1,_id:1}).limit(10001).toArray();
 if(docs.length>10000)throw new AppError("Student register exceeds 10,000 enrollments. Server-side pagination is required before loading this register.",422);
 return {students:docs.map(serialize),generatedAt:new Date().toISOString()};
}
export async function readMongoStudent(id:string){
 const doc=await (await collection()).findOne({_id:id});
 return doc?serialize(doc):null;
}
/** Lightweight contact list used to fill missing candidate emails from the student register. */
export async function readMongoStudentContacts(){
 // Only contact fields needed for a verified phone match; names are not used to
 // resolve an email, so they are not loaded into memory here.
 const docs=await (await collection()).find({},{projection:{email:1,phone:1}}).limit(20001).toArray();
 return docs.slice(0,20000).map(doc=>({name:text(doc.name),email:text(doc.email),phone:text(doc.phone)}));
}
export const listMongoStudents=createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async({context}:{context:Context})=>{
 assertAdmin(await requireSessionProfile(context));
 return readMongoStudentDirectory();
}));
const rowSchema=z.object({name:z.string().max(500),email:z.string().max(500),phone:z.string().max(500),course:z.string().max(500),month:z.string().max(500)});
export const importMongoStudents=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({rows:z.array(rowSchema).min(1).max(25)})).handler(withSecurity(async({context,data}:{context:Context;data:{rows:StudentImportRow[]}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const now=new Date(),docs:StudentDoc[]=[];
 const seen=new Set<string>();
 for(const [index,row] of data.rows.entries()){
  let normalized:ReturnType<typeof normalizeStudentEnrollment>;
  try{normalized=normalizeStudentEnrollment(row);}catch(e){throw new AppError("Batch row "+(index+1)+": "+(e instanceof Error?e.message:"Invalid enrollment"),400);}
  const {identity,...fields}=normalized;
  const digest=await hashIdentity(identity);
  const id="student-enrollment:"+digest;
  if(seen.has(id))throw new AppError("Duplicate enrollment in import batch.",400);
  seen.add(id);
  docs.push({_id:id,...fields,identityHash:digest,version:0,source:{type:"student_csv_import"},createdAt:now,updatedAt:now,importedBy:profile.id});
 }
 const c=await ensureIndexes();
 const result=await c.bulkWrite(docs.map(doc=>({updateOne:{filter:{_id:doc._id},update:{$setOnInsert:doc},upsert:true}})),{ordered:true});
 await logActivity({actorId:profile.id,action:"student_enrollments_imported",entityType:"student_enrollments",details:{inserted:result.upsertedCount,existing:result.matchedCount}});
 return {inserted:result.upsertedCount,existing:result.matchedCount};
}));
const idSchema=z.string().min(1).max(200);
const versionSchema=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1);
const conflictMessage="Another enrollment already uses the same name, email, phone, course and month.";
export const createMongoStudent=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({row:rowSchema}).strict()).handler(withSecurity(async({context,data}:{context:Context;data:{row:StudentImportRow}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 let normalized:ReturnType<typeof normalizeStudentEnrollment>;
 try{normalized=normalizeStudentEnrollment(data.row);}catch(e){throw new AppError(e instanceof Error?e.message:"Invalid enrollment",400);}
 const {identity,...fields}=normalized;
 const digest=await hashIdentity(identity),id="student-enrollment:"+digest;
 const c=await ensureIndexes();
 if(await c.findOne({$or:[{_id:id},{identityHash:digest}]}))throw new AppError(conflictMessage,409);
 const now=new Date();
 const doc:StudentDoc={_id:id,...fields,identityHash:digest,version:0,source:{type:"student_manual"},createdAt:now,updatedAt:now,importedBy:profile.id,updatedBy:profile.id};
 try{await c.insertOne(doc);}catch(e){if((e as {code?:number}).code===11000)throw new AppError(conflictMessage,409);throw e;}
 await logActivity({actorId:profile.id,action:"student_enrollment_created",entityType:"student_enrollment",entityId:id,details:{course:fields.course,month:fields.month}});
 return serialize(doc);
}));
export const updateMongoStudent=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({id:idSchema,version:versionSchema,row:rowSchema}).strict()).handler(withSecurity(async({context,data}:{context:Context;data:{id:string;version:number;row:StudentImportRow}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const c=await ensureIndexes();
 const doc=await c.findOne({_id:data.id});
 if(!doc)throw new AppError("Student enrollment not found. Refresh the directory.",404);
 if((doc.version??0)!==data.version)throw new AppError("Enrollment changed since it was opened. Refresh and retry.",409);
 let normalized:ReturnType<typeof normalizeStudentEnrollment>;
 try{normalized=normalizeStudentEnrollment(data.row);}catch(e){throw new AppError(e instanceof Error?e.message:"Invalid enrollment",400);}
 const {identity,...fields}=normalized;
 const digest=await hashIdentity(identity);
 const conflict=await c.findOne({$and:[{_id:{$ne:doc._id}},{$or:[{_id:"student-enrollment:"+digest},{identityHash:digest}]}]});
 if(conflict)throw new AppError(conflictMessage,409);
 const result=await c.updateOne({_id:doc._id,...versionFilter(data.version)},{$set:{...fields,identityHash:digest,updatedAt:new Date(),updatedBy:profile.id},$inc:{version:1}});
 if(!result.matchedCount)throw new AppError("Enrollment changed since it was opened. Refresh and retry.",409);
 await logActivity({actorId:profile.id,action:"student_enrollment_updated",entityType:"student_enrollment",entityId:doc._id,details:{course:fields.course,month:fields.month}});
 return {ok:true,id:doc._id};
}));
export const deleteMongoStudent=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({id:idSchema}).strict()).handler(withSecurity(async({context,data}:{context:Context;data:{id:string}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const c=await ensureIndexes();
 const doc=await c.findOneAndDelete({_id:data.id});
 if(!doc)throw new AppError("Student enrollment not found. It may already have been deleted.",404);
 await logActivity({actorId:profile.id,action:"student_enrollment_deleted",entityType:"student_enrollment",entityId:data.id,details:{name:doc.name,course:doc.course,month:doc.month}});
 return {ok:true};
}));
