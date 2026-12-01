export function canAssignTasks(profile: { role: string; department: string | null }) {
  return profile.role === "admin" || profile.department === "Backend" || profile.department === "HR";
}
