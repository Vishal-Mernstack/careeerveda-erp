import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listMyTasks, updateTask } from "@/lib/backend/tasks";
import { TASK_STATUSES, statusLabel, type TaskStatus } from "@/lib/domain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/app/tasks")({
  component: MyTasksPage,
});

function MyTasksPage() {
  const qc = useQueryClient();
  const { data = [], isLoading } = useQuery({
    queryKey: ["my-tasks"],
    queryFn: () => listMyTasks(),
  });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const mutation = useMutation({
    mutationFn: (input: { id: string; status?: TaskStatus; progressNote?: string }) =>
      updateTask({ data: input }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["my-tasks"] });
      toast.success("Task updated");
    },
    onError: (e) => toast.error(e.message),
  });

  if (isLoading) return <div className="text-sm text-slate-500">Loading tasks...</div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">My Tasks</h1>
        <p className="text-sm text-slate-500">Only your assigned tasks are visible here.</p>
      </div>
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Assigned tasks</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Progress note</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="max-w-md text-xs text-slate-500">{t.description}</div>
                  </TableCell>
                  <TableCell className="capitalize">{t.priority}</TableCell>
                  <TableCell>
                    <Select
                      value={t.status}
                      onValueChange={(v) => mutation.mutate({ id: t.id, status: v as TaskStatus })}
                    >
                      <SelectTrigger className="w-36">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TASK_STATUSES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {statusLabel(s)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <Textarea
                      value={notes[t.id] ?? t.progress_note ?? ""}
                      onChange={(e) => setNotes((p) => ({ ...p, [t.id]: e.target.value }))}
                      className="min-h-20 w-64"
                    />
                  </TableCell>
                  <TableCell>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        mutation.mutate({
                          id: t.id,
                          progressNote: notes[t.id] ?? t.progress_note ?? "",
                        })
                      }
                    >
                      Save
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
              {data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-slate-500">
                    No tasks assigned.
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
