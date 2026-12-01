export function normalizeSheetText(value: string): string {
  return value.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
}
export function headerKey(value: string): string {
  return normalizeSheetText(value).replace(/[^\p{L}\p{N}]/gu, "");
}
const aliases: Record<string, string[]> = {
  name: ["full name","student name","customer name","candidate name"],
  email: ["email address","e-mail","student email","customer email","candidate email","email id"],
  phone: ["phone number","mobile","mobile number","contact number","student phone","customer phone","candidate phone"],
  course: ["course name","program","program name"],
  month: ["batch month","intake month","joining month"],
  appid: ["application id"],
};
export function matchSheetHeader(headers: string[], label: string): number {
  const wanted = headerKey(label);
  const keys = headers.map(headerKey);
  const exact = keys.indexOf(wanted);
  if (exact >= 0) return exact;
  const group = Object.entries(aliases).find(([key, values]) => key === wanted || values.some(v => headerKey(v) === wanted));
  if (!group) return -1;
  const allowed = new Set([group[0], ...group[1].map(headerKey)]);
  const matches = keys.map((key, index) => allowed.has(key) ? index : -1).filter(index => index >= 0);
  return matches.length === 1 ? matches[0]! : -1;
}
export function distinctExactRows<T>(rows: T[], fields: (row: T) => string[]): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    const key = JSON.stringify(fields(row).map(normalizeSheetText));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function normalizePhone(value: string): string {
  const digits = value.replace(/[^0-9]/g, "");
  return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
}
export function isStudentHeader(values: string[]): boolean {
  return matchSheetHeader(values,"Name") >= 0 && (matchSheetHeader(values,"Email") >= 0 || matchSheetHeader(values,"Phone") >= 0);
}
