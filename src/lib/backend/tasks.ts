import { createServerFn } from "@tanstack/react-start";
import type { ObjectId } from "mongodb";
import { z } from "zod";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/domain";
import { logActivity } from "./activity";
import { requireAuth, requireSessionProfile, type UserDoc } from "./auth";
import { canAssignTasks } from "@/lib/crm-policy";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { AppError, requireSameOrigin, withSecurity } from "./security";

type TaskDoc = {
  _id: ObjectId;
  title: string;
  description: string;
  assigneeId: string;
  assignedBy: string;
  assignedByName?: string;
  assignedByRole?: string;
  deadline: string | null;
  priority: string;
  status: string;
  progressNote: string;
  createdAt: Date;
  updatedAt: Date;
};

function mapTask(t: TaskDoc, creator?: UserDoc) {
  return {
    id: String(t._id),
    title: t.title,
    description: t.description ?? "",
    assignee_id: t.assigneeId,
    assigned_by: t.assignedBy,
    assigned_by_name: t.assignedByName || creator?.fullName || "Unknown former employee",
    assigned_by_role: t.assignedByRole || creator?.role || null,
    deadline: t.deadline ?? null,
    priority: t.priority,
    status: t.status,
    progress_note: t.progressNote ?? "",
    created_at: t.createdAt.toISOString(),
    updated_at: t.updatedAt.toISOString(),
  };
}

const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(5000).optional().default(""),
  assigneeId: z.string().min(1).max(100),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
    .nullable()
    .optional(),
  priority: z.enum(TASK_PRIORITIES).default("normal"),
  status: z.enum(TASK_STATUSES).default("assigned"),
});

type AuthContext = { user?: { id: string }; userId?: string };

export const listMyTasks = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: AuthContext }) => {
      const profile = await requireSessionProfile(context);
      const tasks = await getCollection<TaskDoc>("tasks");
      const filter = profile.role === "admin" ? {} : { $or: [{ assigneeId: profile.id }, { assignedBy: profile.id }] };
      const data = await tasks.find(filter).sort({ createdAt: -1 }).toArray();
      const ids = (await Promise.all([...new Set(data.map(t=>t.assignedBy))].map(id=>parseObjectId(id)))).filter((id): id is ObjectId => Boolean(id));
      const users = await getCollection<UserDoc>("users");
      const creators = await users
        .find({ _id: { $in: ids } }, { projection: { fullName: 1, role: 1 } })
        .toArray();
      const byId = new Map(creators.map(u=>[String(u._id),u]));
      return data.map(t=>mapTask(t,byId.get(t.assignedBy)));
    }),
  );

export const createTask = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(createTaskSchema)
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: AuthContext;
        data: z.infer<typeof createTaskSchema>;
      }) => {
        const profile = await requireSessionProfile(context);
        if (!canAssignTasks(profile)) throw new AppError("Forbidden", 403);
        // The assignee must be an existing, active user (prevents assigning to
        // arbitrary ids and leaking whether an id exists through behaviour).
        const assignee = await parseObjectId(data.assigneeId);
        if (!assignee) throw new AppError("Choose a valid team member");
        const users = await getCollection<{ active: boolean }>("users");
        const target = await users.findOne({ _id: assignee });
        if (!target || target.active === false) {
          throw new AppError("That team member is not available");
        }

        const tasks = await getCollection<TaskDoc>("tasks");
        const now = new Date();
        const doc: TaskDoc = {
          _id: await newObjectId(),
          title: data.title,
          description: data.description ?? "",
          assigneeId: data.assigneeId,
          assignedBy: profile.id,
          assignedByName: profile.fullName,
          assignedByRole: profile.role,
          deadline: data.deadline || null,
          priority: data.priority,
          status: data.status,
          progressNote: "",
          createdAt: now,
          updatedAt: now,
        };
        await tasks.insertOne(doc);
        await logActivity({
          actorId: profile.id,
          action: "task_created",
          entityType: "task",
          entityId: String(doc._id),
          details: { assigneeId: doc.assigneeId, title: doc.title, assignedByName: doc.assignedByName, assignedByRole: doc.assignedByRole },
        });
        return {
          id: String(doc._id),
          assignee_id: doc.assigneeId,
          title: doc.title,
          status: doc.status,
        };
      },
    ),
  );

const updateTaskSchema = z.object({
  id: z.string().min(1).max(100),
  status: z.enum(TASK_STATUSES).optional(),
  progressNote: z.string().max(5000).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().max(5000).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
    .nullable()
    .optional(),
  assigneeId: z.string().max(100).optional(),
});

export const updateTask = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(updateTaskSchema)
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: AuthContext;
        data: z.infer<typeof updateTaskSchema>;
      }) => {
        const profile = await requireSessionProfile(context);
        const tasks = await getCollection<TaskDoc>("tasks");
        const taskId = await parseObjectId(data.id);
        if (!taskId) throw new AppError("Task not found", 404);
        const existing = await tasks.findOne({ _id: taskId });
        if (!existing) throw new AppError("Task not found", 404);
        const isAdmin = profile.role === "admin";
        if (!isAdmin && existing.assigneeId !== profile.id && existing.assignedBy !== profile.id) {
          throw new AppError("Forbidden", 403);
        }

        const patch: Partial<TaskDoc> = { updatedAt: new Date() };
        if (isAdmin || existing.assignedBy === profile.id) {
          if (data.title !== undefined) patch.title = data.title;
          if (data.description !== undefined) patch.description = data.description;
          if (data.priority !== undefined) patch.priority = data.priority;
          if (data.deadline !== undefined) patch.deadline = data.deadline || null;
          if (data.assigneeId !== undefined) {
            const assignee = await parseObjectId(data.assigneeId);
            if (!assignee) throw new AppError("Choose a valid team member");
            const users = await getCollection<UserDoc>("users");
            if (!(await users.findOne({ _id: assignee, active: { $ne: false } }))) throw new AppError("That team member is not available");
            patch.assigneeId = data.assigneeId;
          }
          if (data.status !== undefined) patch.status = data.status;
          if (data.progressNote !== undefined) patch.progressNote = data.progressNote;
        } else {
          if (data.status !== undefined) patch.status = data.status;
          if (data.progressNote !== undefined) patch.progressNote = data.progressNote;
        }

        const updated=await tasks.updateOne({_id:existing._id,assigneeId:existing.assigneeId,assignedBy:existing.assignedBy,updatedAt:existing.updatedAt},{$set:patch});
        if(!updated.matchedCount)throw new AppError("Task changed; refresh before editing",409);
        await logActivity({
          actorId: profile.id,
          action: "task_updated",
          entityType: "task",
          entityId: String(existing._id),
          details: {fields:Object.keys(patch)},
        });
        return mapTask({ ...existing, ...patch });
      },
    ),
  );

export const listTaskRecipients = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(withSecurity(async ({ context }: { context: AuthContext }) => {
    const profile = await requireSessionProfile(context);
    if (!canAssignTasks(profile)) throw new AppError("Forbidden", 403);
    const users = await getCollection<UserDoc>("users");
    const rows = await users
      .find({ active: { $ne: false } }, { projection: { fullName: 1, department: 1 } })
      .sort({ fullName: 1 })
      .toArray();
    return rows.map(u => ({ id: String(u._id), fullName: u.fullName, department: u.department }));
  }));
