import { createFileRoute } from "@tanstack/react-router";
import { SheetsWorkspace } from "@/components/app/SheetsWorkspace";

// Kept as an alias so existing /admin/sheets bookmarks keep working.
export const Route = createFileRoute("/_app/admin/sheets")({
  component: SheetsWorkspace,
});
