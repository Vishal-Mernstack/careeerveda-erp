import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAuth,requireSessionProfile,type SessionUser,type UserDoc } from "./auth";
import { assertAdmin } from "./guards";
import { AppError,requireSameOrigin,withSecurity } from "./security";
import type { Filter } from "mongodb";
import { getCollection,parseObjectId } from "./mongo";
import { logActivity } from "./activity";
import { applicationIdentity,companyKeyFor,companyFields,validateCompanyRow,cleanCompanyValue,type CompanyImportRow,type CompanyField } from "@/lib/company-import";
import { normalizePhone,normalizeSheetText } from "@/lib/sheet-quality";
import { studentIdentityMatch,type StudentIdentity } from "@/lib/student-identity";
import { companyAccess,canEditCompanyField,visibleCompanyGrants,COMPANY_IDENTITY_FIELDS,type CompanyGrant } from "@/lib/company-permissions";
type Context={user?:SessionUser;userId?:string};
type Doc={_id:string;companyKey:string;companyName:string;applicant:{name:string;email:string;phone:string;registrationNumber:string;city:string;qualification:string;experienceType:string};emailKey:string;phoneKey:string;nameKey:string;status:string;feedback:string;submittedAtRaw:string;interviewDate:string;interviewTime:string;sourceFields:{resumeRaw:string;photographRaw:string};importedAt:Date;importedBy:string;version?:number;grants?:CompanyGrant[];updatedAt?:Date;updatedBy?:string};
const collection=()=>getCollection<Doc>("crm_company_applications");
const shape=Object.fromEntries(companyFields.map(k=>[k,z.string().max(k==="feedback"||k==="resumeRaw"||k==="photographRaw"?2000:300)])) as Record<keyof CompanyImportRow,z.ZodString>;
const rowSchema=z.object(shape);
const regexEscape=(value:string)=>value.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&");
async function ensureIndexes(){
 const c=await collection();
 await Promise.all([c.createIndex({companyKey:1,_id:1}),c.createIndex({emailKey:1}),c.createIndex({phoneKey:1}),c.createIndex({nameKey:1})]);
 return c;
}
export const importCompanyApplications=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(z.object({rows:z.array(rowSchema).min(1).max(25)})).handler(withSecurity(async({context,data}:{context:Context;data:{rows:CompanyImportRow[]}})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const {createHash}=await import("node:crypto");
 const docs=data.rows.map((input,i)=>{
  const r=Object.fromEntries(companyFields.map(k=>[k,cleanCompanyValue(input[k])])) as CompanyImportRow;
  try{validateCompanyRow(r);}catch(e){throw new AppError("Batch row "+(i+1)+": "+(e instanceof Error?e.message:"Invalid record"),400);}
  const doc:Doc={_id:createHash("sha256").update(applicationIdentity(r)).digest("hex"),companyKey:companyKeyFor(r.company),companyName:r.company,applicant:{name:r.name,email:r.email,phone:r.phone,registrationNumber:r.registrationNumber,city:r.city,qualification:r.qualification,experienceType:r.experienceType},emailKey:normalizeSheetText(r.email),phoneKey:normalizePhone(r.phone),nameKey:normalizeSheetText(r.name),status:r.status,feedback:r.feedback,submittedAtRaw:r.timestamp,interviewDate:r.interviewDate,interviewTime:r.interviewTime,sourceFields:{resumeRaw:r.resumeRaw,photographRaw:r.photographRaw},importedAt:new Date(),importedBy:profile.id,version:0,grants:[]};
  return doc;
 });
 const c=await ensureIndexes();
 const result=await c.bulkWrite(docs.map(doc=>({updateOne:{filter:{_id:doc._id},update:{$setOnInsert:doc},upsert:true}})),{ordered:true});
 await logActivity({actorId:profile.id,action:"company_applications_imported",entityType:"company_applications",details:{inserted:result.upsertedCount,existing:result.matchedCount}});
 return {inserted:result.upsertedCount,existing:result.matchedCount};
}));
// Apply the same scope to both counts and rows. Never trust a client-supplied recipient ID.
function scope(profile:SessionUser):Filter<Doc>{
 if(!profile.active)throw new AppError("Unauthorized",401);
 if(profile.role==="admin")return {};
 if(profile.role!=="member")throw new AppError("Forbidden",403);
 return {grants:{$elemMatch:{userId:profile.id,department:profile.department,permission:{$in:["view","edit"]}}}};
}
const serialize=(r:Doc,profile:SessionUser)=>{
 const access=companyAccess(profile,r.grants??[]);
 if(access==="none")return null;
 const admin=access==="admin";
 return {id:r._id,company:r.companyName,applicant:admin?r.applicant:{name:r.applicant.name,email:"",phone:"",registrationNumber:"",city:"",qualification:"",experienceType:""},status:r.status,feedback:r.feedback,timestamp:r.submittedAtRaw,interviewDate:r.interviewDate,interviewTime:r.interviewTime,sourceFields:admin?r.sourceFields:{resumeRaw:"",photographRaw:""},access,version:r.version??0,grants:visibleCompanyGrants(profile,r.grants??[]),updatedAt:r.updatedAt instanceof Date?r.updatedAt.toISOString():null};
};

export const listCompanyDirectory=createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async({context}:{context:Context})=>{
 const profile=await requireSessionProfile(context);
 const filter=scope(profile);
 const c=await collection();
 const companies=await c.aggregate<{_id:string;name:string;submissions:number;rejected:number}>([{$match:filter},{$group:{_id:"$companyKey",name:{$first:"$companyName"},submissions:{$sum:1},rejected:{$sum:{$cond:[{$in:[{$toLower:"$status"},["reject","rejected"]]},1,0]}}}},{$sort:{name:1}}]).toArray();
 return companies.map(({_id,...r})=>({key:_id,...r}));
}));
export const listCompanyApplications=createServerFn({method:"GET"}).middleware([requireAuth]).validator(z.object({company:z.string().max(300),search:z.string().trim().max(200).default(""),page:z.number().int().min(0).max(100000),limit:z.number().int().min(1).max(100).default(50)})).handler(withSecurity(async({context,data}:{context:Context;data:{company:string;search:string;page:number;limit:number}})=>{
 const profile=await requireSessionProfile(context);
 const search=normalizeSheetText(data.search);
 const rx={$regex:regexEscape(search),$options:"i"};
 const searchFields=profile.role==="admin"?[{nameKey:rx},{emailKey:rx},{"applicant.phone":rx},{"applicant.registrationNumber":rx},{companyName:rx},{status:rx}]:[{nameKey:rx},{companyName:rx},{status:rx}];
 const filter:Filter<Doc>={...scope(profile),...(data.company?{companyKey:data.company}:{}),...(search?{$or:searchFields}:{})};
 const c=await collection();
 const [docs,total]=await Promise.all([c.find(filter).sort({_id:1}).skip(data.page*data.limit).limit(data.limit).toArray(),c.countDocuments(filter)]);
 return {rows:docs.flatMap(doc=>{const row=serialize(doc,profile);return row?[row]:[];}),total};
}));
const idSchema=z.string().regex(/^[a-f0-9]{64}$/);
const versionSchema=z.number().int().min(0).max(Number.MAX_SAFE_INTEGER-1);
const versionFilter=(doc:Doc):Filter<Doc>=>doc.version===undefined?{version:{$exists:false}}:{version:doc.version};
const editSchema=z.object({id:idSchema,version:versionSchema,changes:z.array(z.object({field:z.enum(companyFields),value:z.string().max(2000)}).strict()).min(1).max(companyFields.length)}).strict();
function toImportRow(doc:Doc):CompanyImportRow{
 return {company:doc.companyName,name:doc.applicant.name,email:doc.applicant.email,phone:doc.applicant.phone,registrationNumber:doc.applicant.registrationNumber,city:doc.applicant.city,qualification:doc.applicant.qualification,experienceType:doc.applicant.experienceType,status:doc.status,feedback:doc.feedback,timestamp:doc.submittedAtRaw,interviewDate:doc.interviewDate,interviewTime:doc.interviewTime,resumeRaw:doc.sourceFields.resumeRaw,photographRaw:doc.sourceFields.photographRaw};
}
export const updateCompanyApplication=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(editSchema).handler(withSecurity(async({context,data}:{context:Context;data:z.infer<typeof editSchema>})=>{
 const profile=await requireSessionProfile(context),accessScope=scope(profile),c=await collection();
 const doc=await c.findOne({_id:data.id,...accessScope});
 const access=companyAccess(profile,doc?.grants??[]);
 if(!doc||(access!=="admin"&&access!=="edit"))throw new AppError("Forbidden: Application edit permission required",403);
 if((doc.version??0)!==data.version)throw new AppError("Application changed. Refresh and reopen the editor.",409);
 const original=toImportRow(doc),row={...original},seen=new Set<CompanyField>();
 for(const {field,value} of data.changes){
  if(seen.has(field))throw new AppError("Duplicate edit field",400);
  seen.add(field);
  if(!canEditCompanyField(access,field))throw new AppError("Forbidden: This application field is admin-only",403);
  row[field]=cleanCompanyValue(value);
 }
 if((doc.grants??[]).length&&COMPANY_IDENTITY_FIELDS.some(field=>row[field]!==original[field]))throw new AppError("Revoke existing shares before changing applicant identity or company.",409);
 try{validateCompanyRow(row);}catch(e){throw new AppError(e instanceof Error?e.message:"Invalid application",400);}
 const updated=await c.updateOne({_id:doc._id,...accessScope,...versionFilter(doc)},{$set:{companyKey:companyKeyFor(row.company),companyName:row.company,applicant:{name:row.name,email:row.email,phone:row.phone,registrationNumber:row.registrationNumber,city:row.city,qualification:row.qualification,experienceType:row.experienceType},emailKey:normalizeSheetText(row.email),phoneKey:normalizePhone(row.phone),nameKey:normalizeSheetText(row.name),status:row.status,feedback:row.feedback,submittedAtRaw:row.timestamp,interviewDate:row.interviewDate,interviewTime:row.interviewTime,sourceFields:{resumeRaw:row.resumeRaw,photographRaw:row.photographRaw},updatedAt:new Date(),updatedBy:profile.id},$inc:{version:1}});
 if(!updated.matchedCount)throw new AppError("Application or permissions changed. Refresh and retry.",409);
 await logActivity({actorId:profile.id,action:"company_application_updated",entityType:"company_application",entityId:doc._id,details:{fields:[...seen]}});
 return {ok:true};
}));
export const listCompanyShareRecipients=createServerFn({method:"GET"}).middleware([requireAuth]).handler(withSecurity(async({context}:{context:Context})=>{
 assertAdmin(await requireSessionProfile(context));
 const users=await (await getCollection<UserDoc>("users")).find({role:"member",active:{$ne:false}},{projection:{fullName:1,department:1}}).sort({fullName:1}).limit(1000).toArray();
 return users.map(u=>({id:String(u._id),name:u.fullName,department:u.department??null}));
}));
const shareSchema=z.object({applications:z.array(z.object({id:idSchema,version:versionSchema}).strict()).min(1).max(50),recipients:z.array(z.object({userId:z.string().regex(/^[a-f0-9]{24}$/),permission:z.enum(["view","edit"])}).strict()).max(100),message:z.string().trim().max(2000),mode:z.enum(["replace","add"])}).strict();
export const shareCompanyApplications=createServerFn({method:"POST"}).middleware([requireAuth,requireSameOrigin]).validator(shareSchema).handler(withSecurity(async({context,data}:{context:Context;data:z.infer<typeof shareSchema>})=>{
 const profile=await requireSessionProfile(context);assertAdmin(profile);
 const ids=data.recipients.map(r=>r.userId),applicationIds=data.applications.map(r=>r.id);
 if(new Set(ids).size!==ids.length||new Set(applicationIds).size!==applicationIds.length)throw new AppError("Duplicate selections",400);
 if(data.mode==="replace"&&data.applications.length!==1)throw new AppError("Replace access for one application at a time",400);
 if(data.mode==="add"&&!ids.length)throw new AppError("Select at least one teammate",400);
 if(data.message&&!ids.length)throw new AppError("Select a recipient for instructions",400);
 const objectIds=(await Promise.all(ids.map(id=>parseObjectId(id)))).filter((id):id is NonNullable<typeof id>=>id!==null);
 const members=await (await getCollection<UserDoc>("users")).find({_id:{$in:objectIds},active:{$ne:false},role:"member"},{projection:{fullName:1,department:1}}).toArray();
 if(members.length!==ids.length)throw new AppError("Only active employees can receive applications",400);
 const byId=new Map(members.map(u=>[String(u._id),u]));
 const c=await collection();
 await c.createIndex({"grants.userId":1,"grants.department":1,"grants.permission":1});
 const docs=await c.find({_id:{$in:applicationIds}}).toArray();
 const docMap=new Map(docs.map(d=>[d._id,d]));
 if(data.applications.some(a=>!docMap.has(a.id)||(docMap.get(a.id)?.version??0)!==a.version))throw new AppError("One or more applications changed. Refresh before sharing.",409);
 const saved:string[]=[],conflicts:string[]=[];
 const now=new Date();
 for(const item of data.applications){
  const doc=docMap.get(item.id)!;
  const previous=new Map((doc.grants??[]).map(g=>[g.userId,g]));
  const next=data.mode==="add"?new Map(previous):new Map<string,CompanyGrant>();
  for(const recipient of data.recipients){
   const member=byId.get(recipient.userId)!;
   const old=previous.get(recipient.userId);
   next.set(recipient.userId,{userId:recipient.userId,name:member.fullName,department:member.department??null,permission:recipient.permission,message:data.message||old?.message||"",sharedBy:profile.id,sharedAt:now.toISOString()});
  }
  if(next.size>100){conflicts.push(doc._id);continue;}
  const result=await c.updateOne({_id:doc._id,...versionFilter(doc)},{$set:{grants:[...next.values()],updatedAt:now,updatedBy:profile.id},$inc:{version:1}});
  if(!result.matchedCount){conflicts.push(doc._id);continue;}
  saved.push(doc._id);
  await logActivity({actorId:profile.id,action:"company_application_shares_updated",entityType:"company_application",entityId:doc._id,details:{recipientIds:[...next.keys()],removedIds:[...previous.keys()].filter(id=>!next.has(id)),mode:data.mode}});
 }
 return {saved,conflicts};
}));

/** Called only by the admin-authenticated Student 360 endpoint. */
export async function findStudentCompanyApplications(student:StudentIdentity){
 const email=normalizeSheetText(student.email),phone=normalizePhone(student.phone),name=normalizeSheetText(student.name);
 const clauses=[...(email&&email.includes("@")?[{emailKey:email}]:[]),...(phone.length>=10&&phone.length<=15?[{phoneKey:phone}]:[]),...(name?[{nameKey:name}]:[])];
 if(!clauses.length)return [];
 const docs=await (await collection()).find({$or:clauses}).limit(1001).toArray();
 if(docs.length>1000)throw new AppError("Too many student application matches to display",400);
 return docs.flatMap(r=>{
  const match=studentIdentityMatch(student,r.applicant);
  if(match==="none")return [];
  return [{key:"mongo-company:"+r._id,company:r.companyName,stage:r.status,date:r.interviewDate,time:r.interviewTime,interviewer:"",feedback:r.feedback,nextAction:"",source:"MongoDB · Company applications",match,name:r.applicant.name,submittedAt:r.submittedAtRaw}];
 });
}
