import { createServerFn } from "@tanstack/react-start";
import type { Filter, ObjectId } from "mongodb";
import { z } from "zod";
import { todayIsoDate } from "@/lib/domain";
import { logActivity } from "./activity";
import { requireAuth, requireSessionProfile, type UserDoc } from "./auth";
import { assertAdmin } from "./guards";
import { getCollection, newObjectId, parseObjectId } from "./mongo";
import { AppError, requireSameOrigin, withSecurity } from "./security";

type EodDoc = {
  _id: ObjectId;
  userId: string;
  reportDate: string;
  completedWork: string;
  inProgress: string;
  blockers: string;
  tomorrowPlan: string;
  additionalNotes: string;
  submittedAt: Date;
  updatedAt: Date;
};

function mapEod(r: EodDoc) {
  return {
    id: String(r._id),
    user_id: r.userId,
    report_date: r.reportDate,
    completed_work: r.completedWork,
    in_progress: r.inProgress,
    blockers: r.blockers,
    tomorrow_plan: r.tomorrowPlan,
    additional_notes: r.additionalNotes,
    submitted_at: r.submittedAt.toISOString(),
    updated_at: r.updatedAt.toISOString(),
  };
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
  .refine((value) => !Number.isNaN(Date.parse(value)), "Enter a valid date");

const eodSchema = z.object({
  reportDate: isoDate.optional(),
  completedWork: z.string().trim().min(1, "Completed work is required").max(5000),
  inProgress: z.string().max(5000).optional().default(""),
  blockers: z.string().max(5000).optional().default(""),
  tomorrowPlan: z.string().max(5000).optional().default(""),
  additionalNotes: z.string().max(5000).optional().default(""),
});

type AuthContext = { user?: { id: string }; userId?: string };

export const listMyEodReports = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: AuthContext }) => {
      const profile = await requireSessionProfile(context);
      const col = await getCollection<EodDoc>("eod_reports");
      const filter = profile.role === "admin" ? {} : { userId: profile.id };
      const data = await col.find(filter).sort({ reportDate: -1, updatedAt: -1 }).toArray();
      return data.map(mapEod);
    }),
  );

const adminEodFilterSchema = z.object({
  date: isoDate,
  employee: z.string().trim().max(100).default(""),
});

export const listAdminEodReports = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator(adminEodFilterSchema)
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: AuthContext;
        data: z.infer<typeof adminEodFilterSchema>;
      }) => {
        const profile = await requireSessionProfile(context);
        assertAdmin(profile);
        const employee = data.employee.trim();
        const usersCol = await getCollection<UserDoc>("users");
        const users = employee
          ? await usersCol
              .find(
                { fullName: { $regex: escapeRegex(employee), $options: "i" } },
                { projection: { fullName: 1, department: 1 } },
              )
              .toArray()
          : await usersCol.find({}, { projection: { fullName: 1, department: 1 } }).toArray();
        const usersById = new Map(users.map((user) => [String(user._id), user]));

        const filter: Filter<EodDoc> = { reportDate: data.date };
        if (employee) filter.userId = { $in: [...usersById.keys()] };

        const eodsCol = await getCollection<EodDoc>("eod_reports");
        const reports = await eodsCol
          .find(filter)
          .sort({ submittedAt: -1, updatedAt: -1 })
          .toArray();

        return reports.map((report) => {
          const user = usersById.get(report.userId);
          return {
            ...mapEod(report),
            employee_name: user?.fullName ?? report.userId,
            department: user?.department ?? null,
          };
        });
      },
    ),
  );

export const getAdminEmployeeEodReports = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator(z.object({ userId: z.string().regex(/^[a-f\d]{24}$/i) }))
  .handler(
    withSecurity(async ({ context, data }: { context: AuthContext; data: { userId: string } }) => {
      const profile = await requireSessionProfile(context);
      assertAdmin(profile);
      const oid = await parseObjectId(data.userId);
      const usersCol = await getCollection<UserDoc>("users");
      const user = oid
        ? await usersCol.findOne({ _id: oid }, { projection: { fullName: 1, department: 1 } })
        : null;
      const col = await getCollection<EodDoc>("eod_reports");
      const reports = await col
        .find({ userId: data.userId })
        .sort({ reportDate: -1, submittedAt: -1 })
        .toArray();
      return reports.map((report) => ({
        ...mapEod(report),
        employee_name: user?.fullName ?? report.userId,
        department: user?.department ?? null,
      }));
    }),
  );

export const upsertMyEodReport = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(eodSchema)
  .handler(
    withSecurity(
      async ({ context, data }: { context: AuthContext; data: z.infer<typeof eodSchema> }) => {
        const profile = await requireSessionProfile(context);
        const col = await getCollection<EodDoc>("eod_reports");
        const reportDate = data.reportDate || todayIsoDate();
        const existing = await col.findOne({ userId: profile.id, reportDate });
        const now = new Date();
        if (existing) {
          await col.updateOne(
            { _id: existing._id, userId: profile.id },
            {
              $set: {
                completedWork: data.completedWork,
                inProgress: data.inProgress ?? "",
                blockers: data.blockers ?? "",
                tomorrowPlan: data.tomorrowPlan ?? "",
                additionalNotes: data.additionalNotes ?? "",
                updatedAt: now,
              },
            },
          );
          await logActivity({
            actorId: profile.id,
            action: "eod_edited",
            entityType: "eod_report",
            entityId: String(existing._id),
            details: { reportDate },
          });
          return {
            id: String(existing._id),
            user_id: profile.id,
            report_date: reportDate,
            submitted_at: existing.submittedAt.toISOString(),
            updated_at: now.toISOString(),
          };
        }
        const doc: EodDoc = {
          _id: await newObjectId(),
          userId: profile.id,
          reportDate,
          completedWork: data.completedWork,
          inProgress: data.inProgress ?? "",
          blockers: data.blockers ?? "",
          tomorrowPlan: data.tomorrowPlan ?? "",
          additionalNotes: data.additionalNotes ?? "",
          submittedAt: now,
          updatedAt: now,
        };
        await col.insertOne(doc);
        await logActivity({
          actorId: profile.id,
          action: "eod_submitted",
          entityType: "eod_report",
          entityId: String(doc._id),
          details: { reportDate },
        });
        return {
          id: String(doc._id),
          user_id: profile.id,
          report_date: reportDate,
          submitted_at: now.toISOString(),
          updated_at: now.toISOString(),
        };
      },
    ),
  );
