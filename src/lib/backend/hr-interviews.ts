import { randomUUID } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  HR_INTERVIEW_HEADERS,
  HR_INTERVIEW_STATUSES,
  hrInterviewValues,
  parseHrInterviewRows,
  summarizeHrInterviews,
} from "@/lib/hr-interviews";
import { logActivity } from "./activity";
import { requireAuth, requireSessionProfile, type SessionUser } from "./auth";
import { assertHrInterviewsAccess } from "./guards";
import {
  appendSheetRow,
  ensureHrInterviewsTab,
  readSheetRows,
  updateSheetRow,
} from "./google-sheets";
import { AppError, requireSameOrigin, withSecurity } from "./security";

type HrContext = { user?: SessionUser; userId?: string };

export type HrInterviewView = {
  sheetName: string;
  interviews: ReturnType<typeof parseHrInterviewRows>;
  summary: ReturnType<typeof summarizeHrInterviews>;
  generatedAt: string;
};

const text = (max: number) => z.string().trim().max(max);
const interviewDate = z
  .string()
  .trim()
  .refine((value) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), {
    message: "Use a date in YYYY-MM-DD format",
  });
const interviewFields = {
  candidateName: text(200),
  companyName: text(200),
  date: interviewDate,
  time: text(20),
  interviewer: text(200),
  status: z.enum(HR_INTERVIEW_STATUSES),
  notes: text(2000),
};

export const getHrInterviewView = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .handler(
    withSecurity(async ({ context }: { context: HrContext }): Promise<HrInterviewView> => {
      const profile = await requireSessionProfile(context);
      assertHrInterviewsAccess(profile);
      const sheetName = await ensureHrInterviewsTab();
      const table = await readSheetRows(null, sheetName);
      const interviews = parseHrInterviewRows(table.headers, table.rows);
      return {
        sheetName,
        interviews,
        summary: summarizeHrInterviews(interviews),
        generatedAt: new Date().toISOString(),
      };
    }),
  );

export const appendHrInterview = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      ...interviewFields,
      candidateName: interviewFields.candidateName.min(1, "Candidate name is required"),
    }),
  )
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: HrContext;
        data: {
          candidateName: string;
          companyName: string;
          date: string;
          time: string;
          interviewer: string;
          status: (typeof HR_INTERVIEW_STATUSES)[number];
          notes: string;
        };
      }) => {
        const profile = await requireSessionProfile(context);
        assertHrInterviewsAccess(profile);
        const sheetName = await ensureHrInterviewsTab();
        const interviewId = randomUUID().slice(0, 12);
        const now = new Date().toISOString();
        const result = await appendSheetRow(
          hrInterviewValues({
            interviewId,
            candidateName: data.candidateName,
            companyName: data.companyName,
            date: data.date,
            time: data.time,
            interviewer: data.interviewer,
            status: data.status,
            notes: data.notes,
            addedBy: profile.fullName || profile.email,
            addedAt: now,
          }),
          sheetName,
        );
        await logActivity({
          actorId: profile.id,
          action: "hr_interview_scheduled",
          entityType: "hr_interview",
          entityId: interviewId,
          details: {
            candidateName: data.candidateName,
            companyName: data.companyName,
            date: data.date,
            status: data.status,
            sheetName,
          },
        });
        return { ...result, interviewId };
      },
    ),
  );

export const updateHrInterview = createServerFn({ method: "POST" })
  .middleware([requireAuth, requireSameOrigin])
  .validator(
    z.object({
      rowNumber: z.number().int().min(2).max(100000),
      ...interviewFields,
      candidateName: interviewFields.candidateName.min(1, "Candidate name is required"),
    }),
  )
  .handler(
    withSecurity(
      async ({
        context,
        data,
      }: {
        context: HrContext;
        data: {
          rowNumber: number;
          candidateName: string;
          companyName: string;
          date: string;
          time: string;
          interviewer: string;
          status: (typeof HR_INTERVIEW_STATUSES)[number];
          notes: string;
        };
      }) => {
        const profile = await requireSessionProfile(context);
        assertHrInterviewsAccess(profile);
        const sheetName = await ensureHrInterviewsTab();
        const table = await readSheetRows(null, sheetName);
        const current = table.rows.find((row) => row.rowNumber === data.rowNumber);
        if (!current) throw new AppError("That interview row no longer exists", 404);

        const columns = new Map(table.headers.map((header, index) => [header.trim(), index]));
        const valueAt = (label: (typeof HR_INTERVIEW_HEADERS)[number]) => {
          const index = columns.get(label);
          return index === undefined ? "" : (current.values[index] ?? "");
        };

        const result = await updateSheetRow(
          data.rowNumber,
          hrInterviewValues({
            interviewId: valueAt("Interview ID"),
            candidateName: data.candidateName,
            companyName: data.companyName,
            date: data.date,
            time: data.time,
            interviewer: data.interviewer,
            status: data.status,
            notes: data.notes,
            addedBy: valueAt("Added By"),
            addedAt: valueAt("Added At"),
          }),
          sheetName,
        );
        await logActivity({
          actorId: profile.id,
          action: "hr_interview_updated",
          entityType: "hr_interview",
          entityId: valueAt("Interview ID") || String(data.rowNumber),
          details: {
            candidateName: data.candidateName,
            companyName: data.companyName,
            date: data.date,
            status: data.status,
            sheetName,
          },
        });
        return result;
      },
    ),
  );
