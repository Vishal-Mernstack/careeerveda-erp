import { describe, expect, it } from "vitest";
import { isCandidateIntakeTab, isCandidatePipelineHeaders } from "@/lib/backend/google-sheets";

describe("candidate sheet detection", () => {
  it("recognizes a standard candidate pipeline", () => {
    expect(isCandidatePipelineHeaders(["Name", "Phone", "Mock Status"])).toBe(true);
    expect(
      isCandidatePipelineHeaders(["Customer Name", "Customer Email", "Customer Phone", "Course"]),
    ).toBe(false);
  });

  it("recognizes the two candidate intake tabs", () => {
    expect(isCandidateIntakeTab("Sheet7")).toBe(true);
    expect(isCandidateIntakeTab("sheet8")).toBe(true);
    expect(isCandidateIntakeTab("Sheet3")).toBe(false);
    expect(isCandidateIntakeTab("Sheet7", ["Assignment ID", "Candidate Name"])).toBe(false);
    expect(isCandidateIntakeTab("Sheet8", ["Share ID", "Candidate Name"])).toBe(false);
    expect(isCandidateIntakeTab("candidates_details", ["Customer Name", "Customer Email"])).toBe(true);
  });
});
