import { describe, it, expect } from "vitest";
import { buildStudentContactIndex, findStudentEmail } from "./student-contact-lookup";

const register = [
  { name: "Rupesh Pal Singh", phone: "7045885383", email: "pro.rupesh@gmail.com" },
  { name: "Duplicate Student", phone: "9876543210", email: "same@example.test" },
  { name: "Duplicate Student", phone: "9876543210", email: "same@example.test" },
  { name: "Ambiguous Name", phone: "9000000001", email: "first@example.test" },
  { name: "Ambiguous Name", phone: "9000000002", email: "second@example.test" },
];
const index = buildStudentContactIndex(register);

describe("candidate email lookup from the student register", () => {
  it("fills a missing candidate email from a matching phone", () => {
    expect(findStudentEmail({ name: "Rupesh", phone: "7045885383", email: "" }, index)).toBe(
      "pro.rupesh@gmail.com",
    );
    expect(findStudentEmail({ name: "", phone: "7045885383", email: "NA" }, index)).toBe(
      "pro.rupesh@gmail.com",
    );
  });

  it("never overwrites an existing candidate email", () => {
    expect(
      findStudentEmail(
        { name: "Rupesh Pal Singh", phone: "7045885383", email: "own@example.test" },
        index,
      ),
    ).toBe("");
  });

  it("never fills an email from a name alone", () => {
    expect(findStudentEmail({ name: "Rupesh Pal Singh", phone: "", email: "" }, index)).toBe("");
    expect(findStudentEmail({ name: "Duplicate Student", phone: "", email: "" }, index)).toBe("");
  });

  it("does not guess when names or contact details conflict", () => {
    expect(findStudentEmail({ name: "Ambiguous Name", phone: "", email: "" }, index)).toBe("");
    expect(
      findStudentEmail({ name: "Rupesh Pal Singh", phone: "9999999999", email: "" }, index),
    ).toBe("");
    expect(findStudentEmail({ name: "Unrelated Candidate", phone: "", email: "" }, index)).toBe("");
  });
});
