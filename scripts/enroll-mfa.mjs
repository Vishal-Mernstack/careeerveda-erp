// Run only in a private local terminal with trusted DB credentials.
// Node 24+: node --env-file=.env scripts/enroll-mfa.mjs <email> [--replace]
import { MongoClient } from "mongodb";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { generateTotpSecret, encryptTotp, matchTotp } from "../src/lib/backend/totp.ts";
const email=process.argv[2]?.trim().toLowerCase(),replace=process.argv.includes("--replace");
const key=process.env.MFA_ENCRYPTION_KEY;
if(!email||!process.env.MONGODB_URI||!key||!/^[a-f0-9]{64}$/i.test(key)){console.error("Provide an existing account email, MONGODB_URI and MFA_ENCRYPTION_KEY (64 hex characters).");process.exit(1);}
const client=new MongoClient(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
const rl=createInterface({input:process.stdin,output:process.stdout});
try{
 await client.connect();
 const db=client.db(process.env.MONGODB_DB||"simple_system"),users=db.collection("users");
 const matches=await users.find({email,active:{$ne:false}}).limit(2).toArray();
 if(matches.length!==1)throw new Error("Expected one active account");
 const user=matches[0];
 if(user.mfaSecretEncrypted&&!replace)throw new Error("Already enrolled. Use --replace only for authorized account recovery.");
 const confirmation=await rl.question("Type the account email to confirm enrollment in "+db.databaseName+": ");
 if(confirmation.trim().toLowerCase()!==email)throw new Error("Enrollment cancelled");
 const secret=generateTotpSecret();
 console.log("In your authenticator app, add a time-based account manually. Label: CareerVeda ERP / "+email);
 console.log("Secret (keep private, never paste into chat): "+secret);
 console.log("Algorithm SHA1; six digits; 30-second period.");
 const code=(await rl.question("Enter the current six-digit authenticator code: ")).trim();
 const step=matchTotp(secret,code);
 if(step===null)throw new Error("Incorrect or expired code; no account changes made");
 const result=await users.updateOne({_id:user._id,updatedAt:user.updatedAt,passwordHash:user.passwordHash},{$set:{mfaSecretEncrypted:encryptTotp(secret,String(user._id),key),mfaLastStep:step,authVersion:randomUUID(),updatedAt:new Date(),requiresPasswordReset:user.requiresPasswordReset===true||!user.authVersion}});
 if(result.matchedCount!==1)throw new Error("Account changed; retry");
 try{await db.collection("auth_sessions").deleteMany({userId:String(user._id)});}catch{console.warn("Session cleanup incomplete; version change invalidates older sessions.");}
 await db.collection("activity_logs").insertOne({actorId:"local-operator",entityType:"user",entityId:String(user._id),action:"security_mfa_enrolled",details:{replacement:replace},createdAt:new Date()}).catch(()=>console.warn("Enrollment saved; audit insert failed."));
 console.log("MFA enrolled. Wait for the next authenticator code before signing in. Password reset, if required, remains required.");
}catch(error){console.error("Enrollment failed:",error instanceof Error?error.message:"Unknown error");process.exitCode=1;}
finally{rl.close();await client.close();}
