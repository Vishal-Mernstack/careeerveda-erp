import { describe, expect, it } from "vitest";
import {
  HR_INTERVIEW_HEADERS,
  hrInterviewValues,
  parseHrInterviewRows,
  summarizeHrInterviews,
} from "./hr-interviews";

const headers = [...HR_INTERVIEW_HEADERS];

describe("HR interview sheet parsing", () => {
  it("parses rows and skips blank rows", () => {
    const interviews = parseHrInterviewRows(headers, [
      {
        rowNumber: 2,
        values: [
          "ID-1",
          "Aarav",
          "TechNova",
          "2026-12-05",
          "11:30",
          "Trivani",
          "Scheduled",
          "Round 1",
          "Tamanna",
          "2026-12-01",
        ],
      },
      { rowNumber: 3, values: Array(10).fill("") },
      {
        rowNumber: 4,
        values: [
          "ID-2",
          "Neha",
          "CloudPulse",
          "",
          "",
          "",
          "Cancelled",
          "",
          "Tamanna",
          "2026-12-01",
        ],
      },
    ]);
    expect(interviews).toHaveLength(2);
    expect(interviews[0]).toMatchObject({
      rowNumber: 2,
      interviewId: "ID-1",
      candidateName: "Aarav",
      companyName: "TechNova",
      date: "2026-12-05",
      time: "11:30",
      interviewer: "Trivani",
      status: "Scheduled",
    });
    expect(interviews[1]?.rowNumber).toBe(4);
  });

  it("accepts reordered and renamed columns", () => {
    const interviews = parseHrInterviewRows(
      ["Status", "Candidate", "Interview Date", "Interviewer", "Company"],
      [{ rowNumber: 2, values: ["Confirmed", "Kabir", "2026-12-02", "Trivani", "FinEdge"] }],
    );
    expect(interviews[0]).toMatchObject({
      candidateName: "Kabir",
      companyName: "FinEdge",
      date: "2026-12-02",
      interviewer: "Trivani",
      status: "Confirmed",
    });
  });

  it("writes values in the tab header order", () => {
    expect(
      hrInterviewValues({
        interviewId: "ID-1",
        candidateName: "Aarav",
        companyName: "TechNova",
        date: "2026-12-05",
        time: "11:30",
        interviewer: "Trivani",
        status: "Scheduled",
        notes: "Round 1",
        addedBy: "Tamanna",
        addedAt: "2026-12-01T00:00:00.000Z",
      }),
    ).toEqual([
      "ID-1",
      "Aarav",
      "TechNova",
      "2026-12-05",
      "11:30",
      "Trivani",
      "Scheduled",
      "Round 1",
      "Tamanna",
      "2026-12-01T00:00:00.000Z",
    ]);
  });
});

describe("HR interview summary", () => {
  const interviews = parseHrInterviewRows(headers, [
    { rowNumber: 2, values: ["1", "A", "X", "2026-12-01", "", "", "Scheduled", "", "", ""] },
    { rowNumber: 3, values: ["2", "B", "X", "2026-12-05", "", "", "Confirmed", "", "", ""] },
    { rowNumber: 4, values: ["3", "C", "X", "2026-11-01", "", "", "Completed", "", "", ""] },
    { rowNumber: 5, values: ["4", "D", "X", "2026-12-09", "", "", "Cancelled", "", "", ""] },
    { rowNumber: 6, values: ["5", "E", "X", "", "", "", "", "", "", ""] },
  ]);

  it("counts aligned, upcoming, completed, and cancelled interviews", () => {
    expect(summarizeHrInterviews(interviews, "2026-12-01")).toEqual({
      total: 5,
      aligned: 2,
      upcoming: 2,
      completed: 1,
      cancelled: 1,
    });
  });

  it("does not count interviews without a date as aligned", () => {
    expect(summarizeHrInterviews([interviews[4]!], "2026-12-01").aligned).toBe(0);
  });
});
