import { normalizeSheetText } from "./sheet-quality";

/** Columns of the HR interview scheduling tab. */
export const HR_INTERVIEW_HEADERS = [
  "Interview ID",
  "Candidate Name",
  "Company Name",
  "Interview Date",
  "Interview Time",
  "HR Interviewer",
  "Status",
  "Notes",
  "Added By",
  "Added At",
] as const;

export const HR_INTERVIEW_STATUSES = [
  "Scheduled",
  "Confirmed",
  "Rescheduled",
  "Completed",
  "Cancelled",
] as const;

export type HrInterviewStatus = (typeof HR_INTERVIEW_STATUSES)[number];

export type HrInterview = {
  rowNumber: number;
  interviewId: string;
  candidateName: string;
  companyName: string;
  date: string;
  time: string;
  interviewer: string;
  status: string;
  notes: string;
  addedBy: string;
  addedAt: string;
};

export type HrInterviewSummary = {
  total: number;
  aligned: number;
  upcoming: number;
  completed: number;
  cancelled: number;
};

type InterviewField = Exclude<keyof HrInterview, "rowNumber">;

const COLUMN_LABELS: Record<InterviewField, string[]> = {
  interviewId: ["Interview ID", "ID"],
  candidateName: ["Candidate Name", "Name", "Candidate"],
  companyName: ["Company Name", "Company"],
  date: ["Interview Date", "Date", "Scheduled Date"],
  time: ["Interview Time", "Time"],
  interviewer: ["HR Interviewer", "Interviewer", "HR"],
  status: ["Interview Status", "Status"],
  notes: ["Notes", "Feedback", "Remarks"],
  addedBy: ["Added By", "Created By"],
  addedAt: ["Added At", "Created At", "Timestamp"],
};

function key(value: string): string {
  return normalizeSheetText(value).replace(/[^\p{L}\p{N}]/gu, "");
}

function findColumns(headers: string[]): Record<InterviewField, number> {
  const keys = headers.map(key);
  const result = {} as Record<InterviewField, number>;
  for (const field of Object.keys(COLUMN_LABELS) as InterviewField[]) {
    let index = -1;
    for (const label of COLUMN_LABELS[field]) {
      const found = keys.indexOf(key(label));
      if (found >= 0) {
        index = found;
        break;
      }
    }
    result[field] = index;
  }
  return result;
}

function cell(values: string[], index: number): string {
  return index >= 0 ? (values[index] ?? "").trim() : "";
}

/** Parse the scheduling tab into rows, tolerating renamed/reordered columns. */
export function parseHrInterviewRows(
  headers: string[],
  rows: Array<{ rowNumber: number; values: string[] }>,
): HrInterview[] {
  const columns = findColumns(headers);
  const interviews: HrInterview[] = [];

  for (const row of rows) {
    const candidateName = cell(row.values, columns.candidateName);
    const companyName = cell(row.values, columns.companyName);
    const date = cell(row.values, columns.date);
    const time = cell(row.values, columns.time);
    const interviewer = cell(row.values, columns.interviewer);
    const notes = cell(row.values, columns.notes);
    if (!candidateName && !companyName && !date && !time && !interviewer && !notes) continue;

    interviews.push({
      rowNumber: row.rowNumber,
      interviewId: cell(row.values, columns.interviewId),
      candidateName,
      companyName,
      date,
      time,
      interviewer,
      status: cell(row.values, columns.status),
      notes,
      addedBy: cell(row.values, columns.addedBy),
      addedAt: cell(row.values, columns.addedAt),
    });
  }

  return interviews;
}

function statusIs(status: string, expected: HrInterviewStatus): boolean {
  return normalizeSheetText(status) === normalizeSheetText(expected);
}

/** An interview is "aligned" when a date is set and it is not completed/cancelled. */
export function isAlignedInterview(interview: HrInterview): boolean {
  return (
    Boolean(interview.date) &&
    !statusIs(interview.status, "Completed") &&
    !statusIs(interview.status, "Cancelled")
  );
}

export function summarizeHrInterviews(
  interviews: HrInterview[],
  today: string = new Date().toISOString().slice(0, 10),
): HrInterviewSummary {
  const aligned = interviews.filter(isAlignedInterview);
  return {
    total: interviews.length,
    aligned: aligned.length,
    upcoming: aligned.filter((interview) => interview.date >= today).length,
    completed: interviews.filter((interview) => statusIs(interview.status, "Completed")).length,
    cancelled: interviews.filter((interview) => statusIs(interview.status, "Cancelled")).length,
  };
}

export function hrInterviewValues(
  interview: Pick<
    HrInterview,
    | "interviewId"
    | "candidateName"
    | "companyName"
    | "date"
    | "time"
    | "interviewer"
    | "status"
    | "notes"
    | "addedBy"
    | "addedAt"
  >,
): string[] {
  return HR_INTERVIEW_HEADERS.map((_, index) => {
    switch (index) {
      case 0:
        return interview.interviewId;
      case 1:
        return interview.candidateName;
      case 2:
        return interview.companyName;
      case 3:
        return interview.date;
      case 4:
        return interview.time;
      case 5:
        return interview.interviewer;
      case 6:
        return interview.status;
      case 7:
        return interview.notes;
      case 8:
        return interview.addedBy;
      default:
        return interview.addedAt;
    }
  });
}
