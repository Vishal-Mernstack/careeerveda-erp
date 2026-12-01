import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  ListChecks,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  XCircle,
} from "lucide-react";
import {
  appendHrInterview,
  getHrInterviewView,
  updateHrInterview,
} from "@/lib/backend/hr-interviews";
import {
  HR_INTERVIEW_STATUSES,
  type HrInterview,
  type HrInterviewStatus,
} from "@/lib/hr-interviews";
import { normalizeSheetText } from "@/lib/sheet-quality";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Interview = HrInterview;

type FormValues = {
  candidateName: string;
  companyName: string;
  date: string;
  time: string;
  interviewer: string;
  status: HrInterviewStatus;
  notes: string;
};

const EMPTY_FORM: FormValues = {
  candidateName: "",
  companyName: "",
  date: "",
  time: "",
  interviewer: "",
  status: "Scheduled",
  notes: "",
};

function Stat({
  label,
  value,
  hint,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-xs font-medium text-slate-500">{label}</CardTitle>
        <Icon className="h-4 w-4 text-slate-400" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold text-slate-950">{value}</div>
        <div className="mt-1 text-[11px] text-slate-400">{hint}</div>
      </CardContent>
    </Card>
  );
}

function StatusBadge({ status }: { status: string }) {
  const value = normalizeSheetText(status);
  const className =
    value === "confirmed"
      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
      : value === "completed"
        ? "border-blue-200 bg-blue-50 text-blue-700"
        : value === "cancelled"
          ? "border-red-200 bg-red-50 text-red-700"
          : value === "rescheduled"
            ? "border-amber-200 bg-amber-50 text-amber-700"
            : "border-slate-200 bg-slate-100 text-slate-700";
  return <Badge className={cn("border", className)}>{status || "Not set"}</Badge>;
}

function InterviewDialog({
  sheetName,
  interview,
  open,
  onOpenChange,
  onSaved,
}: {
  sheetName: string;
  interview: Interview | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);

  function update<K extends keyof FormValues>(key: K, value: FormValues[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function reset() {
    setForm(
      interview
        ? {
            candidateName: interview.candidateName,
            companyName: interview.companyName,
            date: interview.date,
            time: interview.time,
            interviewer: interview.interviewer,
            status: (HR_INTERVIEW_STATUSES.find(
              (status) => normalizeSheetText(status) === normalizeSheetText(interview.status),
            ) ?? "Scheduled") as HrInterviewStatus,
            notes: interview.notes,
          }
        : EMPTY_FORM,
    );
  }

  const save = useMutation({
    mutationFn: () => {
      if (!form.candidateName.trim()) throw new Error("Candidate name is required");
      if (interview) {
        return updateHrInterview({
          data: {
            rowNumber: interview.rowNumber,
            ...form,
          },
        });
      }
      return appendHrInterview({ data: form });
    },
    onSuccess: async () => {
      toast.success(interview ? "Interview updated in Google Sheets." : "Interview scheduled.");
      onOpenChange(false);
      reset();
      await onSaved();
    },
    onError: (error) => toast.error(error.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{interview ? "Edit interview" : "Schedule HR interview"}</DialogTitle>
          <DialogDescription>
            Saved to the <span className="font-medium">{sheetName || "HR Interviews"}</span> tab. HR
            can see the updated schedule immediately.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="hr-interview-candidate">Candidate name *</Label>
            <Input
              id="hr-interview-candidate"
              value={form.candidateName}
              onChange={(event) => update("candidateName", event.target.value)}
              placeholder="e.g. Aarav Sharma"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hr-interview-company">Company</Label>
            <Input
              id="hr-interview-company"
              value={form.companyName}
              onChange={(event) => update("companyName", event.target.value)}
              placeholder="e.g. TechNova Labs"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hr-interview-date">Interview date</Label>
            <Input
              id="hr-interview-date"
              type="date"
              value={form.date}
              onChange={(event) => update("date", event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hr-interview-time">Interview time</Label>
            <Input
              id="hr-interview-time"
              type="time"
              value={form.time}
              onChange={(event) => update("time", event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hr-interview-interviewer">HR interviewer</Label>
            <Input
              id="hr-interview-interviewer"
              value={form.interviewer}
              onChange={(event) => update("interviewer", event.target.value)}
              placeholder="e.g. Trivani"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hr-interview-status">Status</Label>
            <Select
              value={form.status}
              onValueChange={(value) => update("status", value as HrInterviewStatus)}
            >
              <SelectTrigger id="hr-interview-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HR_INTERVIEW_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="hr-interview-notes">Notes</Label>
            <Textarea
              id="hr-interview-notes"
              rows={3}
              value={form.notes}
              onChange={(event) => update("notes", event.target.value)}
              placeholder="Agenda, meeting link, or HR feedback"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="bg-blue-900 hover:bg-blue-800"
            disabled={save.isPending}
            onClick={() => save.mutate()}
          >
            {save.isPending ? "Saving..." : interview ? "Save changes" : "Schedule interview"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function HrInterviewsWorkspace() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Interview | null>(null);

  const viewQ = useQuery({
    queryKey: ["hr-interviews"],
    queryFn: () => getHrInterviewView(),
    refetchOnWindowFocus: true,
    refetchInterval: 15_000,
  });

  const view = viewQ.data;
  const interviews = useMemo(() => view?.interviews ?? [], [view]);
  const filtered = useMemo(() => {
    const query = normalizeSheetText(search);
    return interviews.filter((interview) => {
      const matchesStatus =
        status === "all" || normalizeSheetText(interview.status) === normalizeSheetText(status);
      const matchesQuery =
        !query ||
        [
          interview.candidateName,
          interview.companyName,
          interview.interviewer,
          interview.notes,
        ].some((value) => normalizeSheetText(value).includes(query));
      return matchesStatus && matchesQuery;
    });
  }, [interviews, search, status]);

  async function refresh() {
    await qc.invalidateQueries({ queryKey: ["hr-interviews"] });
  }

  function openAdd() {
    setEditing(null);
    setDialogOpen(true);
  }

  function openEdit(interview: Interview) {
    setEditing(interview);
    setDialogOpen(true);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">HR interviews</h1>
          <p className="text-sm text-slate-500">
            Interviews aligned by Tamanna and the HR team. Saved in the{" "}
            <span className="font-medium text-slate-700">{view?.sheetName || "HR Interviews"}</span>{" "}
            tab and refreshed live.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={refresh} disabled={viewQ.isFetching}>
            <RefreshCw className={`h-4 w-4 ${viewQ.isFetching ? "animate-spin" : ""}`} />
            {viewQ.isFetching ? "Refreshing..." : "Refresh"}
          </Button>
          <Button size="sm" className="bg-blue-900 hover:bg-blue-800" onClick={openAdd}>
            <Plus className="h-4 w-4" />
            Schedule interview
          </Button>
        </div>
      </div>

      {viewQ.isError ? (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {viewQ.error instanceof Error
            ? viewQ.error.message
            : "Could not load the HR interview sheet."}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Interviews aligned"
          value={view?.summary.aligned ?? 0}
          hint="Scheduled with a date, not completed or cancelled"
          icon={CalendarCheck2}
        />
        <Stat
          label="Upcoming"
          value={view?.summary.upcoming ?? 0}
          hint="Aligned for today or later"
          icon={Clock3}
        />
        <Stat
          label="Completed"
          value={view?.summary.completed ?? 0}
          hint="Marked completed in the sheet"
          icon={CheckCircle2}
        />
        <Stat
          label="Cancelled"
          value={view?.summary.cancelled ?? 0}
          hint="Marked cancelled in the sheet"
          icon={XCircle}
        />
      </div>

      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base text-slate-900">Interview schedule</CardTitle>
              <p className="mt-1 text-xs text-slate-500">
                {filtered.length} of {view?.summary.total ?? 0} rows
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  className="w-56 pl-8"
                  placeholder="Search candidate or company"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {HR_INTERVIEW_STATUSES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {viewQ.isLoading ? (
            <div className="py-10 text-center text-sm text-slate-500">Loading interviews...</div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-12 text-center">
              <ListChecks className="h-8 w-8 text-slate-300" />
              <div className="text-sm font-medium text-slate-700">No interviews found</div>
              <div className="max-w-md text-xs text-slate-500">
                Schedule an interview here, or edit the {view?.sheetName || "HR Interviews"} tab in
                Google Sheets. It appears on this page within 15 seconds.
              </div>
              <Button size="sm" variant="outline" onClick={openAdd}>
                <Plus className="h-4 w-4" />
                Schedule interview
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Candidate</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Date &amp; time</TableHead>
                    <TableHead>HR interviewer</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Notes</TableHead>
                    <TableHead>Added by</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((interview) => (
                    <TableRow key={interview.rowNumber} className="align-top">
                      <TableCell className="font-medium">
                        {interview.candidateName || "—"}
                      </TableCell>
                      <TableCell>{interview.companyName || "—"}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm">
                          <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                          {interview.date || "Not set"}
                        </div>
                        {interview.time ? (
                          <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                            <Clock3 className="h-3.5 w-3.5 text-slate-400" />
                            {interview.time}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>{interview.interviewer || "—"}</TableCell>
                      <TableCell>
                        <StatusBadge status={interview.status} />
                      </TableCell>
                      <TableCell className="max-w-64 whitespace-pre-wrap text-xs text-slate-600">
                        {interview.notes || "—"}
                      </TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {interview.addedBy || "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit interview for ${interview.candidateName}`}
                          onClick={() => openEdit(interview)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <InterviewDialog
        sheetName={view?.sheetName || "HR Interviews"}
        interview={editing}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSaved={refresh}
      />
    </div>
  );
}
