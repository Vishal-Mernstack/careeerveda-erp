import { createFileRoute, redirect } from "@tanstack/react-router";
import { CandidatesWorkspace } from "@/components/app/CandidatesWorkspace";

// Shared Sheets-backed candidate pipeline. Members need explicit access.
export const Route = createFileRoute("/_app/candidates")({
  beforeLoad: ({ context }) => {
    if (context.profile.role !== "admin" && !context.profile.navPermissions.candidates) {
      throw redirect({ to: "/app" });
    }
  },
  component: CandidatesWorkspace,
});
