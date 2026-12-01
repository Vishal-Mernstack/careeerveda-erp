export const DEPARTMENTS = ["Developer", "Designer", "Backend", "HR"] as const;
export type Department = (typeof DEPARTMENTS)[number];

export const NAV_PERMISSIONS = ["shared", "candidates", "sheets"] as const;
export type NavPermission = (typeof NAV_PERMISSIONS)[number];
export type NavPermissions = Record<NavPermission, boolean>;

export const NAV_PERMISSION_LABELS: Record<NavPermission, string> = {
  shared: "Shared With Me",
  candidates: "Candidates",
  sheets: "Google Sheets",
};

export function normalizeNavPermissions(
  value: Partial<NavPermissions> | null | undefined,
): NavPermissions {
  return {
    shared: value?.shared === true,
    candidates: value?.candidates === true,
    sheets: value?.sheets === true,
  };
}

export const TASK_PRIORITIES = ["low", "normal", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_STATUSES = ["assigned", "in_progress", "completed"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const VISIBILITIES = ["private", "shared"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

export const APP_ROLES = ["admin", "member"] as const;
export type AppRole = (typeof APP_ROLES)[number];

export function formatDepartment(value: string | null | undefined): string {
  return value || "Unassigned";
}

export function statusLabel(status: TaskStatus) {
  if (status === "in_progress") return "In Progress";
  if (status === "completed") return "Completed";
  return "Assigned";
}

export function priorityLabel(priority: TaskPriority) {
  return priority.charAt(0).toUpperCase() + priority.slice(1);
}

export function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}
