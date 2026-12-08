import { createServerFn } from "@tanstack/react-start";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { memberPassword } from "@/lib/member-password";
import { APP_ROLES, DEPARTMENTS, normalizeNavPermissions, todayIsoDate } from "@/lib/domain";
import { requireAuth, requireSessionProfile, needsCredentialRotation, type UserDoc } from "./auth";
import { logActivity } from "./activity";
import { assertAdmin } from "./guards";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { AppError, requireSameOrigin, withSecurity } from "./security";

function serializeUser(user: UserDoc) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    email: user.email,
    department: user.department ?? null,
    role: user.role,
    active: user.active !== false,
    navPermissions: normalizeNavPermissions(user.navPermissions),
    createdAt: (user.createdAt instanceof Date ? user.createdAt : new Date()).toISOString(),
  };
}

type DashboardTask = {
  assigneeId?: string | null;
  status?: string;
  deadline?: string;
  createdAt?: Date;
  updatedAt?: Date;
};

type DashboardEod = {
  userId: string;
  reportDate: string;
  updatedAt?: Date;
};

const navPermissionsSchema = z.object({
  shared: z.boolean(),
  candidates: z.boolean(),
  sheets: z.boolean(),
});

const memberFields = {
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(200),
  department: z.enum(DEPARTMENTS).nullable(),
  role: z.enum(APP_ROLES),
  navPermissions: navPermissionsSchema.optional(),
};

type AuthContext = { user?: { id: string }; userId?: string };

export const getAdminDashboard = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: AuthContext }) => {
      const profile = await requireSessionProfile(context);
      assertAdmin(profile);
      const users = await getCollection<UserDoc>("users");
      const tasks = await getCollection<DashboardTask>("tasks");
      const eods = await getCollection<DashboardEod>("eod_reports");
      const [allUsers, allTasks, allEods] = await Promise.all([
        users.find({}, { projection: { passwordHash: 0, mfaSecretEncrypted: 0 } }).toArray(),
        tasks.find({}).toArray(),
        eods.find({}).toArray(),
      ]);
      const today = todayIsoDate();
      const todayTasks = allTasks.filter(
        (t) => String(t.createdAt?.toISOString?.().slice(0, 10)) === today || t.deadline === today,
      );
      const todayEods = allEods.filter((e) => e.reportDate === today);
      const eodUserIds = new Set(todayEods.map((e) => String(e.userId)));
      const team = allUsers.map((u) => {
        const id = String(u._id);
        const memberTasks = allTasks.filter((t) => String(t.assigneeId) === id);
        const lastEod = allEods
          .filter((e) => String(e.userId) === id)
          .slice()
          .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
        const lastActivity = [
          memberTasks.at(-1)?.updatedAt,
          lastEod?.updatedAt,
          u.updatedAt,
          u.createdAt,
        ]
          .filter((value): value is Date => Boolean(value))
          .sort()
          .at(-1);
        return {
          id,
          fullName: u.fullName,
          department: u.department ?? null,
          role: u.role,
          taskCount: memberTasks.length,
          completedCount: memberTasks.filter((t) => t.status === "completed").length,
          pendingCount: memberTasks.filter((t) => t.status !== "completed").length,
          eodStatus: eodUserIds.has(id) ? "submitted" : "pending",
          lastActivity: (lastActivity ?? new Date(0)).toISOString(),
        };
      });
      return {
        stats: {
          totalEmployees: allUsers.length,
          tasksAssignedToday: todayTasks.length,
          completedTasks: allTasks.filter((t) => t.status === "completed").length,
          pendingTasks: allTasks.filter((t) => t.status === "assigned").length,
          inProgressTasks: allTasks.filter((t) => t.status === "in_progress").length,
          eodSubmitted: todayEods.length,
          eodNotSubmitted: Math.max(allUsers.length - todayEods.length, 0),
        },
        team,
      };
    }),
  );

export const listTeamProfiles = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: AuthContext }) => {
      const profile = await requireSessionProfile(context);
      assertAdmin(profile);
      const users = await getCollection<UserDoc>("users");
      const data = await users
        .find({}, { projection: { passwordHash: 0, mfaSecretEncrypted: 0 } })
        .sort({ fullName: 1 })
        .toArray();
      return data.map(serializeUser);
    }),
  );

export const createTeamMember = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(z.object({ ...memberFields, password: memberPassword }))
  .handler(
    withSecurity(
      async ({
        data,
        context,
      }: {
        context: AuthContext;
        data: z.infer<typeof memberSchema>;
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const users = await getCollection<UserDoc>("users");
        const email = data.email.toLowerCase();
        if (await users.findOne({ email })) {
          throw new AppError("A user with this email already exists", 409);
        }

        const now = new Date();
        const user: UserDoc = {
          _id: await newObjectId(),
          email,
          passwordHash: await bcrypt.hash(data.password, 12),
          authVersion:crypto.randomUUID(),
          fullName: data.fullName,
          department: data.department,
          role: data.role,
          active: true,
          navPermissions: normalizeNavPermissions(data.navPermissions),
          createdAt: now,
          updatedAt: now,
        };
        await users.createIndex({email:1},{unique:true});
        await users.insertOne(user);
        await logActivity({actorId:profile.id,action:"security_account_created",entityType:"user",entityId:String(user._id)});
        return serializeUser(user);
      },
    ),
  );

const memberSchema = z.object({ ...memberFields, password: memberPassword });

export const updateTeamMember = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      id: z.string().regex(/^[a-f\d]{24}$/i),
      ...memberFields,
      active: z.boolean(),
      password: memberPassword.optional(),
    }),
  )
  .handler(
    withSecurity(
      async ({
        data,
        context,
      }: {
        context: AuthContext;
        data: {
          id: string;
          active: boolean;
          password?: string | undefined;
        } & Omit<z.infer<typeof memberSchema>, "password">;
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const users = await getCollection<UserDoc>("users");
        const targetId = await parseObjectId(data.id);
        if (!targetId) throw new AppError("Invalid team member id");
        const target = await users.findOne({ _id: targetId });
        if (!target) throw new AppError("Team member not found", 404);

        const email = data.email.toLowerCase();
        if (await users.findOne({ email, _id: { $ne: targetId } })) {
          throw new AppError("A user with this email already exists", 409);
        }

        if (String(target._id) === profile.id) {
          if (!data.active) throw new AppError("You cannot deactivate your own account");
          if (data.role !== "admin") throw new AppError("You cannot remove your own admin role");
        }
        if (target.role === "admin" && (data.role !== "admin" || !data.active)) {
          const activeAdmins = await users.countDocuments({
            role: "admin",
            active: { $ne: false },
          });
          if (activeAdmins <= 1) throw new AppError("At least one active admin must remain");
        }

        const update: Partial<UserDoc> = {
          fullName: data.fullName,
          email,
          department: data.department,
          role: data.role,
          active: data.active,
          updatedAt: new Date(),
        };
        if (data.navPermissions) {
          update.navPermissions = normalizeNavPermissions(data.navPermissions);
        }
        if (data.password) {
          update.passwordHash=await bcrypt.hash(data.password,12);
          update.authVersion=crypto.randomUUID();
          update.requiresPasswordReset=false;
        }
        const navChanged=Boolean(data.navPermissions)&&JSON.stringify(normalizeNavPermissions(data.navPermissions))!==JSON.stringify(normalizeNavPermissions(target.navPermissions));
        const sensitiveChange=Boolean(data.password)||target.email!==email||target.role!==data.role||target.department!==data.department||(target.active!==false)!==data.active||navChanged;
        // Existing seeded accounts remain blocked until a password is actually reset.
        const blocked=needsCredentialRotation(target);
        if(blocked&&!data.password)update.requiresPasswordReset=true;
        if(sensitiveChange)update.authVersion=crypto.randomUUID();
        await users.createIndex({email:1},{unique:true});
        const changed=await users.updateOne({_id:targetId,updatedAt:target.updatedAt},{$set:update});
        if(!changed.matchedCount)throw new AppError("Account changed; refresh and retry",409);
        if(sensitiveChange)await (await getCollection<{userId:string}>("auth_sessions")).deleteMany({userId:String(targetId)});
        await logActivity({actorId:profile.id,action:"security_account_updated",entityType:"user",entityId:String(targetId),details:{sessionsRevoked:sensitiveChange,passwordChanged:Boolean(data.password)}});
        const updated = await users.findOne({ _id: targetId });
        if (!updated) throw new AppError("Team member not found after update", 404);
        return serializeUser(updated);
      },
    ),
  );


const deleteMemberSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i),
  confirmationEmail: z.string().trim().email().max(200),
}).strict();

/** Remove the login account, not the historical CRM records linked to its ID. */
export const deleteTeamMember = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(deleteMemberSchema)
  .handler(withSecurity(async ({ context, data }: {
    context: AuthContext;
    data: z.infer<typeof deleteMemberSchema>;
  }) => {
    const profile = await requireSessionProfile(context);
    assertAdmin(profile);
    const targetId = await parseObjectId(data.id);
    if (!targetId) throw new AppError("Invalid team member id", 400);
    const targetKey = String(targetId);
    if (targetKey === profile.id) throw new AppError("You cannot delete your own account", 403);
    const users = await getCollection<UserDoc>("users");
    const target = await users.findOne({ _id: targetId });
    if (!target) throw new AppError("Team member not found", 404);
    // Protect ALL admin accounts, even inactive ones. Only member accounts
    // can be permanently removed through this endpoint.
    if (target.role !== "member") throw new AppError("Administrator accounts cannot be deleted here", 403);
    if (target.email.toLowerCase() !== data.confirmationEmail.toLowerCase()) {
      throw new AppError("Confirmation email does not match this account", 400);
    }
    // Compare the role and account snapshot again atomically to prevent
    // deleting an account that was promoted or edited after confirmation.
    const result = await users.deleteOne({
      _id: targetId, role: "member", email: target.email, updatedAt: target.updatedAt,
    });
    if (result.deletedCount !== 1) throw new AppError("Account changed. Refresh and confirm again.", 409);

    // Auth middleware resolves the user from MongoDB on every protected
    // request, so a missing user already invalidates every old session.
    // Cleanup is best-effort and must not report a completed deletion as failed.
    let cleanupComplete = true;
    try {
      await (await getCollection<{userId:string}>("auth_sessions")).deleteMany({ userId: targetKey });
      await (await getCollection<{_id:string}>("crm_mock_interview_access")).deleteOne({ _id: targetKey });
    } catch {
      cleanupComplete = false;
      console.warn("[account deletion] Session or legacy grant cleanup incomplete");
    }
    await logActivity({
      actorId: profile.id,
      action: "security_account_deleted",
      entityType: "user",
      entityId: targetKey,
      details: { accountRole: "member", wasActive: target.active !== false, cleanupComplete },
    });
    return { ok: true, cleanupComplete };
  }));
