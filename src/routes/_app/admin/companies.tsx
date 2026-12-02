import { createFileRoute } from "@tanstack/react-router";
import { CompanyApplications } from "@/components/app/CompanyApplications";

// The parent /admin route is admin-only. Company APIs independently enforce per-record grants for the employee inbox.
export const Route = createFileRoute("/_app/admin/companies")({
 component: CompanyApplications,
});
