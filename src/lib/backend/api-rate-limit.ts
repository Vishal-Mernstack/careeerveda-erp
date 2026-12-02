import {getCollection} from "./mongo";
import {AppError} from "./security";
import {logActivity} from "./activity";
type Bucket={_id:string;count:number;expiresAt:Date};
let indexPromise:Promise<unknown>|undefined;
export async function assertUserRateLimit(userId:string,method:string){
 const col=await getCollection<Bucket>("api_rate_limits");
 indexPromise??=col.createIndex({expiresAt:1},{expireAfterSeconds:0}).catch(error=>{indexPromise=undefined;throw error;});
 await indexPromise;
 const minute=Math.floor(Date.now()/60000),write=!["GET","HEAD","OPTIONS"].includes(method.toUpperCase());
 const id=userId+":"+(write?"write":"read")+":"+minute;
 const row=await col.findOneAndUpdate({_id:id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((minute+2)*60000)}},{upsert:true,returnDocument:"after"});
 const limit=write?240:300;
 if(!row||row.count>limit){
  if(row?.count===limit+1)await logActivity({actorId:userId,action:"security_api_rate_limited",entityType:"authorization"});
  throw new AppError("Too many requests. Try again in a minute.",429);
 }
}
