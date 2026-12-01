import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { listMyEodReports } from "@/lib/backend/eod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_app/app/reports")({
  component: MyReportsPage,
});

function MyReportsPage() {
  const { data = [], isLoading } = useQuery({
    queryKey: ["my-eods"],
    queryFn: () => listMyEodReports(),
  });
  if (isLoading) return <div className="text-sm text-slate-500">Loading reports...</div>;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">My Reports</h1>
        <p className="text-sm text-slate-500">Your EOD history. Private by default.</p>
      </div>
      <div className="space-y-4">
        {data.map((r) => (
          <Card key={r.id} className="border-slate-200 shadow-none">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="text-base">{r.report_date}</CardTitle>
                <Badge variant="secondary" className="bg-slate-100 text-slate-700">
                  Private
                </Badge>
              </div>
              <div className="text-xs text-slate-500">
                Submitted {new Date(r.submitted_at).toLocaleString()} · Updated{" "}
                {new Date(r.updated_at).toLocaleString()}
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2 text-sm">
              <div>
                <div className="font-medium text-slate-900">Completed</div>
                <div className="whitespace-pre-wrap text-slate-600">{r.completed_work}</div>
              </div>
              <div>
                <div className="font-medium text-slate-900">In progress</div>
                <div className="whitespace-pre-wrap text-slate-600">{r.in_progress || "—"}</div>
              </div>
              <div>
                <div className="font-medium text-slate-900">Blockers</div>
                <div className="whitespace-pre-wrap text-slate-600">{r.blockers || "—"}</div>
              </div>
              <div>
                <div className="font-medium text-slate-900">Tomorrow's plan</div>
                <div className="whitespace-pre-wrap text-slate-600">{r.tomorrow_plan || "—"}</div>
              </div>
            </CardContent>
          </Card>
        ))}
        {data.length === 0 ? <div className="text-sm text-slate-500">No reports yet.</div> : null}
      </div>
    </div>
  );
}
