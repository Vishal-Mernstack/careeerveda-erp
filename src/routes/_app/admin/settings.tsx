import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_app/admin/settings")({
  component: () => (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Settings</h1>
        <p className="text-sm text-slate-500">System configuration.</p>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Configuration</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-slate-500">
          Manage departments, roles, and integrations through environment configuration and MongoDB.
          No secrets are stored in the repo.
        </CardContent>
      </Card>
    </div>
  ),
});
