import {createServerFn} from "@tanstack/react-start";
import {z} from "zod";
import {requireAuth,requireSessionProfile,type SessionUser,type UserDoc} from "./auth";
import {assertAdmin} from "./guards";
import {withSecurity} from "./security";
import {getCollection,parseObjectId} from "./mongo";
type Context={user?:SessionUser;userId?:string};
type Event={actorId:string;action:string;entityType?:string|null;entityId?:string|null;createdAt:Date};
let indexPromise:Promise<unknown>|undefined;
export const getSecurityEvents=createServerFn({method:"GET"}).middleware([requireAuth]).validator(z.object({securityOnly:z.boolean(),page:z.number().int().min(0).max(1000)}).strict()).handler(withSecurity(async({context,data}:{context:Context;data:{securityOnly:boolean;page:number}})=>{
 assertAdmin(await requireSessionProfile(context));
 const c=await getCollection<Event>("activity_logs");
 indexPromise??=Promise.all([c.createIndex({createdAt:-1}),c.createIndex({action:1,createdAt:-1})]).catch(e=>{indexPromise=undefined;throw e;});
 await indexPromise;
 const filter=data.securityOnly?{action:{$regex:"^security_"}}:{};
 const since=new Date(Date.now()-86400000);
 const [rows,total,counts]=await Promise.all([
  c.find(filter,{projection:{actorId:1,action:1,entityType:1,entityId:1,createdAt:1}}).sort({createdAt:-1,_id:-1}).skip(data.page*50).limit(50).toArray(),
  c.countDocuments(filter),
  c.aggregate<{_id:string;count:number}>([{$match:{createdAt:{$gte:since},action:{$regex:"^security_"}}},{$group:{_id:"$action",count:{$sum:1}}}]).toArray(),
 ]);
 const ids=(await Promise.all([...new Set(rows.map(r=>r.actorId))].filter(id=>/^[a-f0-9]{24}$/i.test(id)).map(id=>parseObjectId(id)))).filter((id):id is NonNullable<typeof id>=>id!==null);
 const users=await (await getCollection<UserDoc>("users")).find({_id:{$in:ids}},{projection:{fullName:1}}).toArray();
 const names=new Map(users.map(u=>[String(u._id),u.fullName]));
 const count=(action:string)=>counts.find(c=>c._id===action)?.count??0;
 const failed=count("security_login_failed")+count("security_mfa_failed");
 const denials=count("security_access_denied"),limits=count("security_login_rate_limited")+count("security_api_rate_limited");
 return {total,summary:{failed,denials,limits,successful:count("security_login_success"),enrollmentRequired:count("security_mfa_enrollment_required")},events:rows.map(r=>({id:String(r._id),actor:names.get(r.actorId)??(r.actorId==="anonymous"?"Anonymous":r.actorId==="local-operator"?"Local operator":"Former or unknown account"),action:r.action,entityType:r.entityType??"",entityId:r.entityId??"",createdAt:r.createdAt instanceof Date?r.createdAt.toISOString():""})),alerts:[...(failed>=10?["At least 10 failed password or authenticator attempts in 24 hours. Review account activity."]:[]),...(denials>=10?["At least 10 authorization denials in 24 hours. Review sharing permissions."]:[]),...(limits>0?["Request-rate thresholds were exceeded. Review hosting firewall events."]:[])]};
}));
