import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_app/admin/activity")({
  component: () => (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Activity Logs</h1>
        <p className="text-sm text-slate-500">Admin-only audit trail.</p>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Logs</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-slate-500">
          Activity logging is scaffolded in MongoDB (`activity_logs` collection). This view can be
          wired to list logs once enabled.
        </CardContent>
      </Card>
    </div>
  ),
});
