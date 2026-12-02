import { createFileRoute, redirect } from "@tanstack/react-router";
import { SheetsWorkspace } from "@/components/app/SheetsWorkspace";

// Legacy spreadsheet access is admin-only.
export const Route = createFileRoute("/_app/sheets")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin") {
      throw redirect({ to: "/app" });
    }
  },
  component: SheetsWorkspace,
});
