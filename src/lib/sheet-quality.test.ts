import { describe, expect, it } from "vitest";
import { distinctExactRows, isStudentHeader, matchSheetHeader, normalizePhone, normalizeSheetText } from "./sheet-quality";
describe("spreadsheet data quality", () => {
  it("matches reordered and inconsistent headers", () => {
    expect(matchSheetHeader(["Mobile Number", " STUDENT_NAME ", "E-mail"], "Name")).toBe(1);
    expect(matchSheetHeader(["Mobile Number", " STUDENT_NAME ", "E-mail"], "Email")).toBe(2);
    expect(isStudentHeader(["Mobile Number", " STUDENT_NAME ", "E-mail"])).toBe(true);
  });
  it("does not confuse feedback with identity columns", () => {
    expect(matchSheetHeader(["Company Name", "Mock Feedback"], "Name")).toBe(-1);
    expect(matchSheetHeader(["Last Follow-up"], "Phone")).toBe(-1);
  });
  it("removes exact normalized duplicates but retains conflicting values", () => {
    const rows = [["Asha","A@EXAMPLE.COM","Java"],[" asha ","a@example.com","Java"],["Asha","a@example.com","Python"]];
    expect(distinctExactRows(rows, row => row)).toEqual([rows[0],rows[2]]);
  });
  it("normalizes phone formatting and invisible characters", () => {
    expect(normalizePhone("+91 98765-43210")).toBe("9876543210");
    expect(normalizeSheetText("  A\u200bSHA  ")).toBe("asha");
  });
});
