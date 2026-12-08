import { createMiddleware, createServerFn, createServerOnlyFn } from "@tanstack/react-start";
import { getCookie, setCookie, getRequest } from "@tanstack/react-start/server";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import type { ObjectId } from "mongodb";
import { z } from "zod";
import {
  normalizeNavPermissions,
  DEPARTMENTS,
  type AppRole,
  type Department,
  type NavPermissions,
} from "@/lib/domain";
import { getCollection, parseObjectId } from "./mongo";
import { logActivity } from "./activity";
import { assertUserRateLimit } from "./api-rate-limit";
import {
  AppError,
  assertProductionSafeConfig,
  getClientIp,
  isProduction,
  requireSameOrigin,
  withSecurity,
} from "./security";

const COOKIE_NAME = "session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8;

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  department: Department | null;
  role: AppRole;
  active: boolean;
  navPermissions: NavPermissions;
  demo?: boolean;
};

export type UserDoc = {
  _id: ObjectId;
  email: string;
  passwordHash: string;
  authVersion?: string;
  __seedTag?: string;
  requiresPasswordReset?: boolean;
  mfaSecretEncrypted?: string;
  mfaLastStep?: number;
  fullName: string;
  department: Department | null;
  role: AppRole;
  active: boolean;
  navPermissions?: Partial<NavPermissions>;
  createdAt: Date;
  updatedAt: Date;
};

function secret() {
  const v = process.env["AUTH_SECRET"];
  if (!v || v.length < (isProduction()?32:16)) throw new Error("Missing or weak AUTH_SECRET");
  return new TextEncoder().encode(v);
}

function demoModeEnabled(){return false;}
export function needsCredentialRotation(doc:UserDoc){return doc.requiresPasswordReset===true||(!doc.authVersion&&(isProduction()||Boolean(doc.__seedTag)||/@simplesystem\.local$/i.test(doc.email)));}
function toSessionUser(doc: UserDoc): SessionUser {
  return {
    id: String(doc._id),
    email: doc.email,
    fullName: doc.fullName,
    department: doc.department ?? null,
    role: doc.role,
    active: doc.active !== false,
    navPermissions: normalizeNavPermissions(doc.navPermissions),
    ...(demoModeEnabled() ? { demo: true } : {}),
  };
}

type AuthSession={sid:string;userId:string;expiresAt:Date;authVersion:string;mfaVerified?:boolean};
function requiresMfa(user:UserDoc){return Boolean(user.mfaSecretEncrypted)||(isProduction()&&user.role==="admin");}
async function sign(user:UserDoc,mfaVerified:boolean){
  const userId=String(user._id),authVersion=user.authVersion??"initial-v2";
  const sid = crypto.randomUUID();
  const sessions = await getCollection<AuthSession>("auth_sessions");
  await sessions.createIndex({expiresAt:1},{expireAfterSeconds:0});
  await sessions.createIndex({sid:1},{unique:true});
  await sessions.createIndex({userId:1});
  await sessions.insertOne({sid,userId,authVersion,mfaVerified,expiresAt:new Date(Date.now()+SESSION_MAX_AGE_SECONDS*1000)});
  return new SignJWT({ sub: userId }).setJti(sid)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("simple-system")
    .setAudience("simple-system")
    .setExpirationTime("8h")
    .sign(secret());
}

const userIdFromCookie = createServerOnlyFn(async (revoke = false) => {
  const token = getCookie(COOKIE_NAME);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), {
      issuer: "simple-system",
      audience: "simple-system",
      algorithms: ["HS256"],
    });
    if(typeof payload.sub !== "string" || typeof payload.jti !== "string") return null;
    const sessions = await getCollection<AuthSession>("auth_sessions");
    const filter={sid:payload.jti,userId:payload.sub,expiresAt:{$gt:new Date()}};
    if(revoke){await sessions.deleteOne(filter);return null;}
    const session=await sessions.findOne(filter);
    return session&&typeof session.authVersion==="string"?{id:payload.sub,authVersion:session.authVersion,mfaVerified:session.mfaVerified===true}:null;
  } catch {
    return null;
  }
});

export async function getUserById(id: string) {
  const oid = await parseObjectId(id);
  if (!oid) return null;
  const users = await getCollection<UserDoc>("users");
  return users.findOne({ _id: oid });
}

/** Recipients need this page permission to open rows explicitly shared with them. */
export async function grantSharedPageAccess(
  recipientType: "user" | "department",
  recipientValue: string,
) {
  const users = await getCollection<UserDoc>("users");
  const update = { $set: { "navPermissions.shared": true, updatedAt: new Date() } };
  if (recipientType === "department") {
    const department=DEPARTMENTS.find(value=>value===recipientValue);
    if(!department)throw new AppError("Invalid department",400);
    await users.updateMany({ department, active: { $ne: false } }, update);
    return;
  }
  const oid = await parseObjectId(recipientValue);
  if (oid) await users.updateOne({ _id: oid, active: { $ne: false } }, update);
}

let legacyDepartmentMigration: Promise<void> | null = null;

function migrateLegacyDepartments() {
  legacyDepartmentMigration ??= (async () => {
    const users = await getCollection<{ department?: string | null }>("users");
    await users.updateMany(
      { department: "Backend Developer" },
      { $set: { department: "Backend" } },
    );
  })().catch((error) => {
    legacyDepartmentMigration = null;
    console.error("[department migration]",error instanceof Error?error.name:"UnknownError");
  });
  return legacyDepartmentMigration;
}

async function currentUser() {
  assertProductionSafeConfig();
  const session=await userIdFromCookie();
  if(!session)return null;
  await migrateLegacyDepartments();
  const user=await getUserById(session.id);
  if(!user||user.active===false||!["admin","member"].includes(user.role)||needsCredentialRotation(user)||(user.authVersion??"initial-v2")!==session.authVersion||(requiresMfa(user)&&(!user.mfaSecretEncrypted||!session.mfaVerified)))return null;
  return user;
}

export const requireAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const user = await currentUser();
  if (!user || user.active === false || !["admin","member"].includes(user.role)) throw new AppError("Unauthorized", 401);
  await assertUserRateLimit(String(user._id),getRequest().method);
  return next({ context: { userId: String(user._id), user: toSessionUser(user) } });
});

export const getSessionProfile = createServerFn({ method: "GET" }).handler(
  withSecurity(async () => {
    const user = await currentUser();
    if (!user || user.active === false) return null;
    return toSessionUser(user);
  }),
);

const loginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
  otp: z.string().regex(/^\d{6}$/).optional(),
});

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict",
    secure: isProduction() || (process.env["APP_BASE_URL"] || "").startsWith("https://"),
    path: "/",
  } as const;
}

export const loginFn = createServerFn({ method: "POST" })
  .middleware([requireSameOrigin])
  .validator(loginSchema)
  .handler(
    withSecurity(
      async ({ data }: { data: z.infer<typeof loginSchema> }) => {
        const request=getRequest();
        await distributedLoginLimit(request,data.email);
        const users = await getCollection<UserDoc>("users");
        const email = data.email.trim().toLowerCase();
        const user = await users.findOne({ email });
        // Always run a hash comparison so response time does not reveal whether
        // the account exists (OWASP A07 user enumeration).
        const hash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
        const ok = new TextEncoder().encode(data.password).length<=72 && await bcrypt.compare(data.password, hash);
        if (!user || user.active === false || !["admin","member"].includes(user.role) || !ok || needsCredentialRotation(user)) {
          await logActivity({actorId:user?String(user._id):"anonymous",action:"security_login_failed",entityType:"authentication"});
          throw new AppError("Invalid login credentials", 401);
        }

        let mfaVerified=false;
        if(requiresMfa(user)){
          if(!user.mfaSecretEncrypted){
            await logActivity({actorId:String(user._id),action:"security_mfa_enrollment_required",entityType:"authentication"});
            throw new AppError("Additional verification is required. Contact an administrator.",403);
          }
          if(!data.otp){
            // Password is valid, but the second factor is not submitted yet.
            // Return a challenge without creating a session or setting a cookie.
            return { ok: false as const, mfaRequired: true as const };
          }
          const {decryptTotp,matchTotp}=await import("./totp");
          const key=process.env["MFA_ENCRYPTION_KEY"]??"";
          const seed=decryptTotp(user.mfaSecretEncrypted,String(user._id),key);
          const step=matchTotp(seed,data.otp??"",Date.now(),user.mfaLastStep??-1);
          if(step===null){
            await logActivity({actorId:String(user._id),action:"security_mfa_failed",entityType:"authentication"});
            throw new AppError("Invalid or already used authenticator code",401);
          }
          const used=await users.updateOne({_id:user._id,active:{$ne:false},passwordHash:user.passwordHash,mfaSecretEncrypted:user.mfaSecretEncrypted,authVersion:user.authVersion??{$exists:false},$or:[{mfaLastStep:{$exists:false}},{mfaLastStep:{$lt:step}}]},{$set:{mfaLastStep:step}});
          if(!used.matchedCount)throw new AppError("Authenticator code already used or account changed",401);
          mfaVerified=true;
        }
        const token = await sign(user,mfaVerified);
        await logActivity({actorId:String(user._id),action:"security_login_success",entityType:"authentication"});
        setCookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: SESSION_MAX_AGE_SECONDS });
        return { ok: true as const, user: toSessionUser(user) };
      },
    ),
  );

// A valid bcrypt hash of a random string, used to keep failed logins slow and
// indistinguishable from a wrong password on an existing account.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  "not-a-real-password-" + Math.random().toString(36).slice(2),
  10,
);

export const logoutFn = createServerFn({ method: "POST" }).middleware([requireSameOrigin]).handler(
  withSecurity(async () => {
    await userIdFromCookie(true);
    setCookie(COOKIE_NAME, "", { ...cookieOptions(), maxAge: 0 });
    return { ok: true };
  }),
);

export async function requireSessionProfile(context: { user?: SessionUser | { id: string }; userId?: string }) {
  if (context.user && "email" in context.user) {
    const profile=context.user as SessionUser;
    if(!profile.active||!["admin","member"].includes(profile.role))throw new AppError("Unauthorized",401);
    return profile;
  }
  const id = context.userId ?? ("id" in (context.user ?? {}) ? (context.user as { id: string }).id : undefined);
  if (!id) throw new AppError("Unauthorized", 401);
  const user = await currentUser();
  if (!user || String(user._id)!==id) throw new AppError("Unauthorized", 401);
  return toSessionUser(user);
}

/** No automatic default users, even in development. */
export async function seedDefaultUsers(){throw new AppError("Default accounts disabled. Use the local administrator provisioning script.",403);}
async function distributedLoginLimit(request:Request,email:string) {
 const now=Date.now(), windowMs=15*60*1000, bucket=Math.floor(now/windowMs);
 const ip=getClientIp(request).slice(0,128);
 const col=await getCollection<{_id:string;count:number;expiresAt:Date}>("login_rate_limits");
 await col.createIndex({expiresAt:1},{expireAfterSeconds:0});
 for(const [key,max] of [["account:"+email.trim().toLowerCase(),10],["ip:"+ip,60]] as const){
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(key));
  const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")+":"+bucket;
  const result=await col.findOneAndUpdate({_id:id},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+1)*windowMs)}},{upsert:true,returnDocument:"after"});
  if(!result||result.count>max){
   if(result?.count===max+1)await logActivity({actorId:"anonymous",action:"security_login_rate_limited",entityType:"authentication"});
   throw new AppError("Too many login attempts. Try again later",429);
  }
 }
}
