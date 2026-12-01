import type { SessionProfile } from "./session";
import { AppError } from "./security";

export function assertAdmin(profile: SessionProfile) {
  if (profile.role !== "admin") {
    throw new AppError("Forbidden: Admin access required", 403);
  }
}

export function assertSelfOrAdmin(profile: SessionProfile, userId: string) {
  if (profile.role !== "admin" && profile.id !== userId) {
    throw new AppError("Forbidden: You do not have access to this resource", 403);
  }
}

/** Per-page navigation permission stored on the user (defence in depth). */
export function assertNavPermission(
  profile: SessionProfile,
  permission: "shared" | "candidates" | "sheets",
) {
  if (profile.role === "admin") return;
  if (!profile.navPermissions?.[permission]) {
    throw new AppError("Forbidden: This page is not enabled for your account", 403);
  }
}
