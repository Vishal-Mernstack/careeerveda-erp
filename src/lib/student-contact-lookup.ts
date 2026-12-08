import { normalizePhone, normalizeSheetText } from "./sheet-quality";
import { studentIdentityMatch, type StudentIdentity } from "./student-identity";

const missing = (value: string) => /^(?:na|n\/a|—|–|-)$/i.test(value.trim()) || !value.trim();
const validEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? value.trim() : "";
const phoneKey = (value: string) => {
  const phone = normalizePhone(value);
  return phone.length >= 10 && phone.length <= 15 ? phone : "";
};

export type StudentContactIndex = {
  byPhone: Map<string, StudentIdentity[]>;
};

/**
 * Index the student register by verified phone number. A name alone is never
 * used to resolve contact details: two people can share a name, so a name match
 * could disclose the wrong person's email.
 */
export function buildStudentContactIndex(students: StudentIdentity[]): StudentContactIndex {
  const byPhone = new Map<string, StudentIdentity[]>();
  for (const student of students) {
    const phone = phoneKey(student.phone);
    if (phone) byPhone.set(phone, [...(byPhone.get(phone) ?? []), student]);
  }
  return { byPhone };
}

function uniqueEmails(students: StudentIdentity[]): string[] {
  const seen = new Map<string, string>();
  for (const student of students) {
    const email = validEmail(student.email);
    if (email && !seen.has(normalizeSheetText(email))) seen.set(normalizeSheetText(email), email);
  }
  return [...seen.values()];
}

/**
 * Return the email a candidate row should inherit from the student register.
 * Only fills a missing candidate email, only on a verified phone match, and
 * never guesses when matches conflict.
 */
export function findStudentEmail(candidate: StudentIdentity, index: StudentContactIndex): string {
  if (!missing(candidate.email) && validEmail(candidate.email)) return "";

  const phone = phoneKey(candidate.phone);
  if (!phone) return "";

  const verified = (index.byPhone.get(phone) ?? []).filter(
    (student) => studentIdentityMatch(candidate, student) === "verified",
  );
  const emails = uniqueEmails(verified);
  return emails.length === 1 ? emails[0]! : "";
}
