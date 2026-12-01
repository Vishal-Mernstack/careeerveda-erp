import { describe, expect, it } from "vitest";
import { canAccessHrInterviews, canAssignTasks } from "./crm-policy";
describe("CRM assignment policy", () => {
  it("allows admin and operations departments", () => {
    expect(canAssignTasks({ role: "admin", department: null })).toBe(true);
    for (const department of ["HR", "Backend"])
      expect(canAssignTasks({ role: "member", department })).toBe(true);
  });
  it("denies unrelated departments", () => {
    for (const department of ["Developer", "Designer", null])
      expect(canAssignTasks({ role: "member", department })).toBe(false);
  });
});

describe("HR interview access policy", () => {
  const base = { role: "member", department: null, email: "someone@example.com" };
  it("allows admins, HR, and named scheduling owners", () => {
    expect(canAccessHrInterviews({ ...base, role: "admin" })).toBe(true);
    expect(canAccessHrInterviews({ ...base, department: "HR" })).toBe(true);
    expect(canAccessHrInterviews({ ...base, email: " Tamanna@gmail.com " })).toBe(true);
  });
  it("denies unrelated members", () => {
    expect(canAccessHrInterviews({ ...base, department: "Backend" })).toBe(false);
    expect(canAccessHrInterviews(base)).toBe(false);
  });
});
