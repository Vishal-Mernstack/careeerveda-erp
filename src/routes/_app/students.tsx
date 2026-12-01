import { createFileRoute, redirect } from "@tanstack/react-router";
import { CustomersWorkspace } from "@/components/app/CustomersWorkspace";

// Admins always have access; members need the Google Sheets permission.
export const Route = createFileRoute("/_app/students")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin" && !context.profile.navPermissions.sheets) {
      throw redirect({ to: "/app" });
    }
  },
  component: CustomersWorkspace,
});
