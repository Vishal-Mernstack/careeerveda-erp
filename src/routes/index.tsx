import { createFileRoute, redirect } from "@tanstack/react-router";
import { getSessionProfile } from "@/lib/backend/session";

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    let profile;
    try {
      profile = await getSessionProfile();
    } catch {
      throw redirect({ to: "/login" });
    }
    if (!profile) throw redirect({ to: "/login" });
    throw redirect({ to: profile.role === "admin" ? "/admin" : "/app" });
  },
  component: () => null,
});
