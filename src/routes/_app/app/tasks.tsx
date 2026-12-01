import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useSessionProfile } from "@/lib/auth/session-context";
import { canAssignTasks } from "@/lib/crm-policy";
import { listMyTasks, updateTask, createTask, listTaskRecipients } from "@/lib/backend/tasks";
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
  const profile = useSessionProfile();
  const allowed = canAssignTasks(profile);
  const recipients = useQuery({ queryKey: ["task-recipients"], queryFn: () => listTaskRecipients(), enabled: allowed });
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [description, setDescription] = useState("");
  const assign = useMutation({
    mutationFn: () => createTask({ data: { title, assigneeId, description, priority: "normal", status: "assigned" } }),
    onSuccess: async () => {
      setTitle(""); setDescription(""); setAssigneeId("");
      await qc.invalidateQueries({ queryKey: ["my-tasks"] });
      toast.success("Task assigned");
    },
    onError: (e) => toast.error(e.message),
  });
  const { data = [], isLoading } = useQuery({
    queryKey: ["my-tasks"],
    queryFn: () => listMyTasks(),
    refetchInterval: 15000,
  });
  const [creatorFilter,setCreatorFilter]=useState("");
  const visibleTasks=data.filter(t=>!creatorFilter||t.assigned_by===creatorFilter);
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
        <p className="text-sm text-slate-500">Tasks assigned to you or created by you.</p>
      </div>
      {allowed && <Card><CardHeader><CardTitle>Assign a task</CardTitle></CardHeader><CardContent>
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); assign.mutate(); }}>
          <label className="block">Title<input className="block w-full rounded border p-2" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label className="block">Employee<select className="block w-full rounded border p-2" required value={assigneeId} onChange={e => setAssigneeId(e.target.value)}><option value="">Select employee</option>{recipients.data?.map(u => <option key={u.id} value={u.id}>{u.fullName} ({u.department ?? "Admin"})</option>)}</select></label>
          <label className="block">Description<Textarea maxLength={5000} value={description} onChange={e => setDescription(e.target.value)} /></label>
          <Button type="submit" disabled={assign.isPending || !title.trim() || !assigneeId}>Assign task</Button>
        </form>
      </CardContent></Card>}
      <Card className="border-slate-200 shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Assigned tasks</CardTitle>
          <label className="text-sm">Assigned by<select className="block w-full rounded border p-2" value={creatorFilter} onChange={e=>setCreatorFilter(e.target.value)}><option value="">All assigners</option>{[...new Map(data.map(t=>[t.assigned_by,t.assigned_by_name])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Task</TableHead>
                <TableHead>Assigned by</TableHead><TableHead>Priority</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Progress note</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleTasks.map((t) => (
                <TableRow key={t.id}>
                  <TableCell>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="text-xs text-slate-500">{t.assignee_id === profile.id ? "Assigned to me" : "Assigned by me"}</div>
                    <div className="max-w-md text-xs text-slate-500">{t.description}</div>
                  </TableCell>
                  <TableCell>{t.assigned_by_name}<div className="text-xs capitalize">{t.assigned_by_role}</div></TableCell><TableCell className="capitalize">{t.priority}</TableCell>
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
              {visibleTasks.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-slate-500">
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
