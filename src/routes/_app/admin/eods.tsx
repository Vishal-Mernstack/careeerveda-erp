import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { getAdminEmployeeEodReports, listAdminEodReports } from "@/lib/backend/eod";
import { todayIsoDate } from "@/lib/domain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type AdminEod = {
  id: string;
  user_id: string;
  report_date: string;
  completed_work: string;
  in_progress: string;
  blockers: string;
  tomorrow_plan: string;
  additional_notes: string;
  submitted_at: string;
  updated_at: string;
  employee_name: string;
  department: string | null;
};

export const Route = createFileRoute("/_app/admin/eods")({
  component: AdminEodsPage,
});

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-slate-200 px-3 py-2">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 whitespace-pre-wrap text-sm text-slate-700">{value || "—"}</div>
    </div>
  );
}

function EodReportDialog({ report, onClose }: { report: AdminEod | null; onClose: () => void }) {
  const [current, setCurrent] = useState<AdminEod | null>(report);

  useEffect(() => {
    setCurrent(report);
  }, [report]);

  const historyQ = useQuery({
    queryKey: ["admin-employee-eods", report?.user_id ?? ""],
    queryFn: () => getAdminEmployeeEodReports({ data: { userId: report!.user_id } }),
    enabled: Boolean(report),
  });
  const history = historyQ.data ?? [];

  return (
    <Dialog
      open={Boolean(report)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        {current ? (
          <>
            <DialogHeader>
              <DialogTitle>{current.employee_name}</DialogTitle>
              <DialogDescription>
                {current.department || "No department"} · EOD report details and history
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_220px]">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {current.report_date}
                  </span>
                  <span className="text-xs text-slate-500">
                    Submitted {new Date(current.submitted_at).toLocaleString()} · Updated{" "}
                    {new Date(current.updated_at).toLocaleString()}
                  </span>
                </div>
                <DetailField label="Completed" value={current.completed_work} />
                <DetailField label="In progress" value={current.in_progress} />
                <DetailField label="Blockers" value={current.blockers} />
                <DetailField label="Tomorrow's plan" value={current.tomorrow_plan} />
                <DetailField label="Additional notes" value={current.additional_notes} />
              </div>
              <div className="md:border-l md:border-slate-200 md:pl-4">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  All reports ({history.length})
                </div>
                <div className="max-h-[55vh] space-y-1 overflow-y-auto pr-1">
                  {historyQ.isLoading ? (
                    <p className="text-sm text-slate-500">Loading history...</p>
                  ) : historyQ.error ? (
                    <p className="text-sm text-red-600">{(historyQ.error as Error).message}</p>
                  ) : history.length === 0 ? (
                    <p className="text-sm text-slate-500">No reports yet.</p>
                  ) : (
                    history.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCurrent(item)}
                        className={`w-full rounded-md border px-3 py-2 text-left transition-colors ${
                          item.id === current.id
                            ? "border-blue-900 bg-blue-50"
                            : "border-slate-200 hover:bg-slate-50"
                        }`}
                      >
                        <div className="text-sm font-medium text-slate-900">{item.report_date}</div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">
                          {item.completed_work}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AdminEodsPage() {
  const [date, setDate] = useState(todayIsoDate);
  const [searchInput, setSearchInput] = useState("");
  const [employee, setEmployee] = useState("");
  const [selected, setSelected] = useState<AdminEod | null>(null);

  useEffect(() => {
    const handle = window.setTimeout(() => setEmployee(searchInput.trim()), 250);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  const eodsQ = useQuery({
    queryKey: ["admin-eods", date, employee],
    queryFn: () => listAdminEodReports({ data: { date, employee } }),
  });
  const eods = eodsQ.data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">EOD Reports</h1>
        <p className="text-sm text-slate-500">
          Daily employee EOD reports. Pick a date and search by employee name. Admin-only
          visibility.
        </p>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base">Reports</CardTitle>
            <p className="text-xs text-slate-500">
              {eods.length} report(s) for {date}
              {employee ? ` · matching "${employee}"` : ""} · click a row for full details
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Input
              type="date"
              aria-label="Report date"
              className="w-[165px]"
              value={date}
              onChange={(event) => setDate(event.target.value || todayIsoDate())}
            />
            <Button type="button" variant="outline" onClick={() => setDate(todayIsoDate())}>
              Today
            </Button>
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                aria-label="Search employee name"
                className="pl-8"
                placeholder="Search employee name..."
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {eodsQ.isLoading ? (
            <p className="text-sm text-slate-500">Loading reports...</p>
          ) : eodsQ.error ? (
            <p className="text-sm text-red-600">
              Failed to load reports: {(eodsQ.error as Error).message}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>Blockers</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {eods.map((r) => (
                  <TableRow
                    key={r.id}
                    tabIndex={0}
                    className="cursor-pointer transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-slate-400"
                    onClick={() => setSelected(r)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelected(r);
                      }
                    }}
                  >
                    <TableCell>{r.report_date}</TableCell>
                    <TableCell>
                      <div className="font-medium">{r.employee_name}</div>
                      <div className="text-xs text-slate-500">{r.department || ""}</div>
                    </TableCell>
                    <TableCell className="max-w-md whitespace-pre-wrap text-sm text-slate-600">
                      {r.completed_work}
                    </TableCell>
                    <TableCell className="max-w-xs whitespace-pre-wrap text-sm text-slate-600">
                      {r.blockers || "—"}
                    </TableCell>
                  </TableRow>
                ))}
                {eods.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-slate-500">
                      No EOD reports found for this date.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      <EodReportDialog report={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
