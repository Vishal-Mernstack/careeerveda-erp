// Local operator only. Never expose this script through a web endpoint.
// Run: node --env-file=.env scripts/reset-account-password.mjs <existing-account-email>
import { MongoClient } from "mongodb";
import bcrypt from "bcryptjs";
import { randomBytes, randomUUID } from "node:crypto";
const email=process.argv[2]?.trim().toLowerCase();
if(!email||!process.env.MONGODB_URI){console.error("Usage: node --env-file=.env scripts/reset-account-password.mjs <existing-account-email>");process.exit(1);}
const client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
try{
 await client.connect();
 const db=client.db(process.env.MONGODB_DB||"simple_system"),users=db.collection("users");
 const matches=await users.find({email}).limit(2).toArray();
 if(matches.length!==1||matches[0].active===false)throw new Error("Expected exactly one active existing account. No changes made.");
 const user=matches[0],password="Aa7!"+randomBytes(24).toString("base64url");
 const passwordHash=await bcrypt.hash(password,12);
 const changed=await users.updateOne({_id:user._id,passwordHash:user.passwordHash},{$set:{passwordHash,authVersion:randomUUID(),requiresPasswordReset:false,updatedAt:new Date()}});
 if(changed.matchedCount!==1)throw new Error("Account changed concurrently. Retry.");
 // Version check already invalidates old sessions even if cleanup fails.
 try{await db.collection("auth_sessions").deleteMany({userId:String(user._id)});}catch{console.warn("Old session cleanup failed; version check still rejects them.");}
 console.log("Password rotated for",email,"in database",db.databaseName);
 console.log("New password (store privately):",password);
}catch(error){console.error("Password reset failed:",error instanceof Error?error.message:"Unknown error");process.exitCode=1;}
finally{await client.close();}
