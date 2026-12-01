import { createFileRoute, redirect } from "@tanstack/react-router";
import { HrInterviewsWorkspace } from "@/components/app/HrInterviewsWorkspace";
import { canAccessHrInterviews } from "@/lib/crm-policy";

// HR, admins, and named scheduling owners (e.g. Tamanna) may use this page.
export const Route = createFileRoute("/_app/hr-interviews")({
  beforeLoad: ({ context }) => {
    if (!canAccessHrInterviews(context.profile)) {
      throw redirect({ to: "/app" });
    }
  },
  component: HrInterviewsWorkspace,
});
