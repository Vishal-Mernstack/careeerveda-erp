import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listTeamProfiles } from "@/lib/backend/admin";
import { createTask, listMyTasks } from "@/lib/backend/tasks";
import {
  DEPARTMENTS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  statusLabel,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/domain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/admin/tasks")({
  component: AdminTasksPage,
});

function AdminTasksPage() {
  const qc = useQueryClient();
  const teamQ = useQuery({ queryKey: ["team-profiles"], queryFn: () => listTeamProfiles() });
  const tasksQ = useQuery({ queryKey: ["admin-tasks"], queryFn: () => listMyTasks(), refetchInterval: 15000 });
  const [form, setForm] = useState({
    title: "",
    description: "",
    assigneeId: "",
    department: "",
    deadline: "",
    priority: "normal" as TaskPriority,
    status: "assigned" as TaskStatus,
  });
  const create = useMutation({
    mutationFn: () =>
      createTask({
        data: {
          title: form.title,
          description: form.description,
          assigneeId: form.assigneeId,
          deadline: form.deadline || null,
          priority: form.priority,
          status: form.status,
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin-tasks"] });
      await qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
      toast.success("Task assigned");
      setForm({
        title: "",
        description: "",
        assigneeId: "",
        department: "",
        deadline: "",
        priority: "normal",
        status: "assigned",
      });
    },
    onError: (e) => toast.error(e.message),
  });

  const members = (teamQ.data ?? []).filter((p) => p.active);

  const [creatorFilter,setCreatorFilter]=useState("");
  const visibleTasks=(tasksQ.data??[]).filter(t=>!creatorFilter||t.assigned_by===creatorFilter);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Tasks</h1>
        <p className="text-sm text-slate-500">Assign and monitor work across the team.</p>
      </div>
      <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
        <Card className="border-slate-200 shadow-none">
          <CardHeader>
            <CardTitle className="text-base">Create task</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Task title</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Description</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Assigned employee</Label>
              <Select
                value={form.assigneeId}
                onValueChange={(v) => setForm({ ...form, assigneeId: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select employee" />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.fullName} {m.department ? `(${m.department})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Priority</Label>
                <Select
                  value={form.priority}
                  onValueChange={(v) => setForm({ ...form, priority: v as TaskPriority })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TASK_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <Select
                  value={form.status}
                  onValueChange={(v) => setForm({ ...form, status: v as TaskStatus })}
                >
                  <SelectTrigger>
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
              </div>
            </div>
            <div className="space-y-2">
              <Label>Deadline</Label>
              <Input
                type="date"
                value={form.deadline}
                onChange={(e) => setForm({ ...form, deadline: e.target.value })}
              />
            </div>
            <Button
              className="w-full bg-blue-900 hover:bg-blue-800"
              disabled={create.isPending || !form.title || !form.assigneeId}
              onClick={() => create.mutate()}
            >
              {create.isPending ? "Assigning..." : "Assign task"}
            </Button>
          </CardContent>
        </Card>
        <Card className="border-slate-200 shadow-none">
          <CardHeader>
            <CardTitle className="text-base">All tasks</CardTitle>
            <label className="text-sm">Assigned by<select className="block w-full rounded border p-2" value={creatorFilter} onChange={e=>setCreatorFilter(e.target.value)}><option value="">All assigners</option>{[...new Map((tasksQ.data??[]).map(t=>[t.assigned_by,t.assigned_by_name])).entries()].map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></label>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Task</TableHead>
                  <TableHead>Assignee</TableHead><TableHead>Assigned by</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Priority</TableHead>
                  <TableHead>Deadline</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleTasks.map((t) => {
                  const assignee = (teamQ.data ?? []).find((p) => p.id === t.assignee_id);
                  return (
                    <TableRow key={t.id}>
                      <TableCell>
                        <div className="font-medium">{t.title}</div>
                        <div className="text-xs text-slate-500">{t.description}</div>
                      </TableCell>
                      <TableCell>{assignee?.fullName || t.assignee_id}</TableCell><TableCell>{t.assigned_by_name}<div className="text-xs capitalize">{t.assigned_by_role}</div></TableCell>
                      <TableCell className="capitalize">{t.status.replace("_", " ")}</TableCell>
                      <TableCell className="capitalize">{t.priority}</TableCell>
                      <TableCell>{t.deadline || "—"}</TableCell>
                    </TableRow>
                  );
                })}
                {visibleTasks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-slate-500">
                      No tasks yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
