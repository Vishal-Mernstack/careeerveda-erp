import { describe, expect, it } from "vitest";
import { canAssignTasks } from "./crm-policy";
describe("CRM assignment policy", () => {
  it("allows admin and operations departments", () => {
    expect(canAssignTasks({role:"admin", department:null})).toBe(true);
    for (const department of ["HR","Backend"]) expect(canAssignTasks({role:"member",department})).toBe(true);
  });
  it("denies unrelated departments", () => {
    for (const department of ["Developer","Designer",null]) expect(canAssignTasks({role:"member",department})).toBe(false);
  });
});
