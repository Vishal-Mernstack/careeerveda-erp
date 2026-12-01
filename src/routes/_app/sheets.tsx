import { createFileRoute, redirect } from "@tanstack/react-router";
import { SheetsWorkspace } from "@/components/app/SheetsWorkspace";

// Members need explicit access; admins always have access.
export const Route = createFileRoute("/_app/sheets")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin" && !context.profile.navPermissions.sheets) {
      throw redirect({ to: "/app" });
    }
  },
  component: SheetsWorkspace,
});
