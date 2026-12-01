import { createFileRoute, redirect } from "@tanstack/react-router";
import { SharedWithMe } from "@/components/app/SharedWithMe";

export const Route = createFileRoute("/_app/app/shared")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin" && !context.profile.navPermissions.shared) {
      throw redirect({ to: "/app" });
    }
  },
  component: SharedWithMe,
});
