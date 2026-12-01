import { createServerFn } from "@tanstack/react-start";
import type { ObjectId } from "mongodb";
import { z } from "zod";
import { TASK_PRIORITIES, TASK_STATUSES } from "@/lib/domain";
import { logActivity } from "./activity";
import { requireAuth, requireSessionProfile } from "./auth";
import { assertAdmin } from "./guards";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { AppError, requireSameOrigin, withSecurity } from "./security";

type TaskDoc = {
  _id: ObjectId;
  title: string;
  description: string;
  assigneeId: string;
  assignedBy: string;
  deadline: string | null;
  priority: string;
  status: string;
  progressNote: string;
  createdAt: Date;
  updatedAt: Date;
};

function mapTask(t: TaskDoc) {
  return {
    id: String(t._id),
    title: t.title,
    description: t.description ?? "",
    assignee_id: t.assigneeId,
    assigned_by: t.assignedBy,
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
      const filter = profile.role === "admin" ? {} : { assigneeId: profile.id };
      const data = await tasks.find(filter).sort({ createdAt: -1 }).toArray();
      return data.map(mapTask);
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
        assertAdmin(profile);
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
          details: { assigneeId: doc.assigneeId, title: doc.title },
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
        if (!isAdmin && existing.assigneeId !== profile.id) {
          throw new AppError("Forbidden", 403);
        }

        const patch: Partial<TaskDoc> = { updatedAt: new Date() };
        if (isAdmin) {
          if (data.title !== undefined) patch.title = data.title;
          if (data.description !== undefined) patch.description = data.description;
          if (data.priority !== undefined) patch.priority = data.priority;
          if (data.deadline !== undefined) patch.deadline = data.deadline || null;
          if (data.assigneeId !== undefined) {
            const assignee = await parseObjectId(data.assigneeId);
            if (!assignee) throw new AppError("Choose a valid team member");
            patch.assigneeId = data.assigneeId;
          }
          if (data.status !== undefined) patch.status = data.status;
          if (data.progressNote !== undefined) patch.progressNote = data.progressNote;
        } else {
          if (data.status !== undefined) patch.status = data.status;
          if (data.progressNote !== undefined) patch.progressNote = data.progressNote;
        }

        await tasks.updateOne({ _id: existing._id }, { $set: patch });
        await logActivity({
          actorId: profile.id,
          action: "task_updated",
          entityType: "task",
          entityId: String(existing._id),
          details: patch,
        });
        return mapTask({ ...existing, ...patch });
      },
    ),
  );
