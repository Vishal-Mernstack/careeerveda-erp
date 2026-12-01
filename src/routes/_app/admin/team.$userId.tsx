import { createFileRoute } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { requireAuth, requireSessionProfile } from "@/lib/backend/auth";
import { assertAdmin } from "@/lib/backend/guards";
import { getCollection } from "@/lib/backend/mongo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const getEmployeeDetail = createServerFn({ method: "GET" })
  .middleware([requireAuth])
  .validator(z.object({ userId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    const profile = await requireSessionProfile(context);
    assertAdmin(profile);
    if (!ObjectId.isValid(data.userId)) throw new Error("Employee not found");
    const users = await getCollection<any>("users");
    const tasksCol = await getCollection<any>("tasks");
    const eodsCol = await getCollection<any>("eod_reports");
    const oid = new ObjectId(data.userId);
    const [u, tasks, eods] = await Promise.all([
      users.findOne({ _id: oid }),
      tasksCol.find({ assigneeId: data.userId }).sort({ createdAt: -1 }).toArray(),
      eodsCol.find({ userId: data.userId }).sort({ reportDate: -1 }).toArray(),
    ]);
    if (!u) throw new Error("Employee not found");
    return {
      profile: {
        id: String(u._id),
        full_name: u.fullName,
        department: u.department ?? null,
        created_at: (u.createdAt as Date).toISOString(),
      },
      role: u.role ?? "member",
      tasks: tasks.map((t: any) => ({
        id: String(t._id),
        title: t.title,
        status: t.status,
        priority: t.priority,
        deadline: t.deadline ?? null,
        progress_note: t.progressNote ?? "",
        created_at: t.createdAt?.toISOString?.() ?? "",
        updated_at: t.updatedAt?.toISOString?.() ?? "",
      })),
      eods: eods.map((r: any) => ({
        id: String(r._id),
        report_date: r.reportDate,
        completed_work: r.completedWork,
        in_progress: r.inProgress ?? "",
        blockers: r.blockers ?? "",
        tomorrow_plan: r.tomorrowPlan ?? "",
        submitted_at: r.submittedAt?.toISOString?.() ?? "",
        updated_at: r.updatedAt?.toISOString?.() ?? "",
      })),
    };
  });

export const Route = createFileRoute("/_app/admin/team/$userId")({
  component: EmployeeDetailPage,
});

function EmployeeDetailPage() {
  const { userId } = Route.useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["employee-detail", userId],
    queryFn: () => getEmployeeDetail({ data: { userId } }),
  });
  if (isLoading) return <div className="text-sm text-slate-500">Loading...</div>;
  if (error || !data)
    return <div className="text-sm text-red-600">Failed: {(error as Error)?.message}</div>;
  const { profile, role, tasks, eods } = data;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">
          {profile.full_name}
        </h1>
        <p className="text-sm text-slate-500">
          {profile.department || "No department"} · <span className="capitalize">{role}</span>
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-slate-200 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-500">Tasks</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{tasks.length}</CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-500">Completed</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">
            {tasks.filter((t) => t.status === "completed").length}
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-500">EOD reports</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold">{eods.length}</CardContent>
        </Card>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Tasks</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {tasks.map((t) => (
            <div key={t.id} className="rounded-md border border-slate-200 px-3 py-2">
              <div className="font-medium">{t.title}</div>
              <div className="text-xs text-slate-500 capitalize">
                {t.status.replace("_", " ")} · {t.priority} · {t.deadline || "No deadline"}
              </div>
            </div>
          ))}
          {tasks.length === 0 ? <div className="text-sm text-slate-500">No tasks.</div> : null}
        </CardContent>
      </Card>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">EOD reports</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {eods.map((r) => (
            <div key={r.id} className="rounded-md border border-slate-200 px-3 py-2">
              <div className="font-medium">{r.report_date}</div>
              <div className="text-sm whitespace-pre-wrap text-slate-600">{r.completed_work}</div>
            </div>
          ))}
          {eods.length === 0 ? <div className="text-sm text-slate-500">No EOD reports.</div> : null}
        </CardContent>
      </Card>
    </div>
  );
}
