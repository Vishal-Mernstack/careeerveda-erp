import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { upsertMyEodReport } from "@/lib/backend/eod";
import { todayIsoDate } from "@/lib/domain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/app/submit-eod")({
  component: SubmitEodPage,
});

function SubmitEodPage() {
  const qc = useQueryClient();
  const [form, setForm] = useState({
    reportDate: todayIsoDate(),
    completedWork: "",
    inProgress: "",
    blockers: "",
    tomorrowPlan: "",
    additionalNotes: "",
  });
  const mutation = useMutation({
    mutationFn: () => upsertMyEodReport({ data: form }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["my-eods"] });
      toast.success("EOD report saved");
      setForm((f) => ({
        ...f,
        completedWork: "",
        inProgress: "",
        blockers: "",
        tomorrowPlan: "",
        additionalNotes: "",
      }));
    },
    onError: (e) => toast.error(e.message),
  });

  function set<K extends keyof typeof form>(key: K, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Submit EOD</h1>
        <p className="text-sm text-slate-500">
          Private by default. Only you and Super Admin can view this report unless you explicitly
          share it.
        </p>
      </div>
      <Card className="max-w-3xl border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Daily EOD report</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Report date</Label>
            <Input
              type="date"
              value={form.reportDate}
              onChange={(e) => set("reportDate", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Completed today *</Label>
            <Textarea
              value={form.completedWork}
              onChange={(e) => set("completedWork", e.target.value)}
              className="min-h-28"
            />
          </div>
          <div className="space-y-2">
            <Label>In progress</Label>
            <Textarea value={form.inProgress} onChange={(e) => set("inProgress", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Blockers</Label>
            <Textarea value={form.blockers} onChange={(e) => set("blockers", e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Tomorrow's plan</Label>
            <Textarea
              value={form.tomorrowPlan}
              onChange={(e) => set("tomorrowPlan", e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Additional notes</Label>
            <Textarea
              value={form.additionalNotes}
              onChange={(e) => set("additionalNotes", e.target.value)}
            />
          </div>
          <Button
            className="bg-blue-900 hover:bg-blue-800"
            disabled={mutation.isPending}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Saving..." : "Save EOD Report"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
