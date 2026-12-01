import { createFileRoute } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const Route = createFileRoute("/_app/app/activity")({
  component: () => (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">My Activity</h1>
        <p className="text-sm text-slate-500">
          Your own login and work activity. Other employees' activity is not visible.
        </p>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Activity log</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-slate-500">
          Activity logging is scaffolded in MongoDB (`activity_logs`). Once wired, this page will
          display your own activity history only.
        </CardContent>
      </Card>
    </div>
  ),
});
