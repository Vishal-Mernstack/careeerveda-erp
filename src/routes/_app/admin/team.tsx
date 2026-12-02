import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { createTeamMember, listTeamProfiles, updateTeamMember, deleteTeamMember } from "@/lib/backend/admin";
import { useSessionProfile } from "@/lib/auth/session-context";
import { memberPassword } from "@/lib/member-password";
import {
  APP_ROLES,
  DEPARTMENTS,
  NAV_PERMISSIONS,
  NAV_PERMISSION_LABELS,
  type AppRole,
  type Department,
  type NavPermissions,
} from "@/lib/domain";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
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

export const Route = createFileRoute("/_app/admin/team")({
  component: AdminTeamPage,
});

type TeamMember = {
  id: string;
  fullName: string;
  email: string;
  department: Department | null;
  role: AppRole;
  active: boolean;
  navPermissions: NavPermissions;
  createdAt: string;
};

type MemberForm = {
  fullName: string;
  email: string;
  password: string;
  department: Department | "none";
  role: AppRole;
  active: boolean;
  navPermissions: NavPermissions;
};

const emptyPermissions: NavPermissions = { shared: false, candidates: false, sheets: false };

const emptyForm: MemberForm = {
  fullName: "",
  email: "",
  password: "",
  department: "none",
  role: "member",
  active: true,
  navPermissions: emptyPermissions,
};

function AdminTeamPage() {
  const qc = useQueryClient();
  const session = useSessionProfile();
  const teamQ = useQuery({ queryKey: ["team-profiles",session.id], queryFn: () => listTeamProfiles() });
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [form, setForm] = useState<MemberForm>(emptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [deleting,setDeleting]=useState<TeamMember|null>(null);
  const [confirmationEmail,setConfirmationEmail]=useState("");

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["team-profiles"] }),
      qc.invalidateQueries({ queryKey: ["admin-dashboard"] }),
      qc.invalidateQueries({ queryKey: ["mock-sheet-recipients"] }),
      qc.invalidateQueries({ queryKey: ["company-applications"] }),
      qc.invalidateQueries({ queryKey: ["task-recipients"] }),
    ]);
  }

  const save = useMutation({
    mutationFn: () => {
      const fields = {
        fullName: form.fullName,
        email: form.email,
        department: form.department === "none" ? null : form.department,
        role: form.role,
        active: form.active,
        navPermissions: form.navPermissions,
      };
      if (editing) {
        return updateTeamMember({
          data: {
            id: editing.id,
            ...fields,
            ...(form.password ? { password: form.password } : {}),
          },
        });
      }
      return createTeamMember({ data: { ...fields, password: form.password } });
    },
    onSuccess: async () => {
      await refresh();
      toast.success(editing ? "Team member updated" : "Team member created");
      setOpen(false);
    },
    onError: (error) => toast.error(error.message),
  });

  const toggle = useMutation({
    mutationFn: (member: TeamMember) =>
      updateTeamMember({
        data: {
          id: member.id,
          fullName: member.fullName,
          email: member.email,
          department: member.department,
          role: member.role,
          active: !member.active,
          navPermissions: member.navPermissions,
        },
      }),
    onSuccess: async (_data, member) => {
      await refresh();
      toast.success(member.active ? "Team member deactivated" : "Team member activated");
    },
    onError: (error) => toast.error(error.message),
  });

  const remove=useMutation({
    mutationFn:()=>{
      if(!deleting)throw new Error("Select a member");
      return deleteTeamMember({data:{id:deleting.id,confirmationEmail}});
    },
    onSuccess:async(result)=>{
      setDeleting(null);setConfirmationEmail("");
      await refresh();
      if(result.cleanupComplete)toast.success("Team member deleted");
      else toast.warning("Account deleted and login blocked. Some session cleanup remains.");
    },
    onError:error=>{toast.error(error.message);void refresh();},
  });
  function openDelete(member:TeamMember){
    remove.reset();setConfirmationEmail("");setDeleting(member);
  }
  const canDelete=!!deleting&&deleting.role==="member"&&deleting.id!==session.id&&confirmationEmail.trim().toLowerCase()===deleting.email.toLowerCase();

  function openCreate() {
    setShowPassword(false);
    setEditing(null);
    setForm({ ...emptyForm, navPermissions: { ...emptyPermissions } });
    setOpen(true);
  }

  function openEdit(member: TeamMember) {
    setShowPassword(false);
    setEditing(member);
    setForm({
      fullName: member.fullName,
      email: member.email,
      password: "",
      department: member.department ?? "none",
      role: member.role,
      active: member.active,
      navPermissions: { ...member.navPermissions },
    });
    setOpen(true);
  }

  const passwordResult = memberPassword.safeParse(form.password);
  const passwordError =
    form.password && passwordResult.error?.issues.map((issue) => issue.message).join(" ");
  const canSave =
    form.fullName.trim().length >= 2 &&
    form.email.includes("@") &&
    (passwordResult.success || (editing !== null && form.password === ""));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Team</h1>
          <p className="text-sm text-slate-500">
            Create, edit, deactivate, or permanently delete member accounts. Historical work records are retained.
          </p>
        </div>
        <Button className="bg-blue-900 hover:bg-blue-800" onClick={openCreate}>
          Add member
        </Button>
      </div>

      <Card className="border-slate-200 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Team members</CardTitle>
          <span className="text-xs text-slate-500">{teamQ.data?.length ?? 0} accounts</span>
        </CardHeader>
        <CardContent>
          {teamQ.isLoading ? <div className="text-sm text-slate-500">Loading...</div> : null}
          {teamQ.error ? (
            <div className="text-sm text-red-600">
              Failed to load team: {(teamQ.error as Error).message}
            </div>
          ) : null}
          {teamQ.data && !teamQ.error ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Panel access</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teamQ.data.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="font-medium">
                      <Link
                        to="/admin/team/$userId"
                        params={{ userId: member.id }}
                        className="text-blue-800 hover:underline"
                      >
                        {member.fullName}
                      </Link>
                    </TableCell>
                    <TableCell className="text-slate-500">{member.email}</TableCell>
                    <TableCell>{member.department || "—"}</TableCell>
                    <TableCell className="capitalize">{member.role}</TableCell>
                    <TableCell className="text-xs text-slate-600">
                      {NAV_PERMISSIONS.filter((key) => member.navPermissions[key]).length ? (
                        <div className="flex flex-wrap gap-1">
                          {NAV_PERMISSIONS.filter((key) => member.navPermissions[key]).map(
                            (key) => (
                              <span
                                key={key}
                                className="rounded-full bg-blue-50 px-2 py-0.5 text-blue-800"
                              >
                                {NAV_PERMISSION_LABELS[key]}
                              </span>
                            ),
                          )}
                        </div>
                      ) : (
                        "None"
                      )}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${member.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}
                      >
                        {member.active ? "Active" : "Inactive"}
                      </span>
                    </TableCell>
                    <TableCell className="text-slate-500">
                      {new Date(member.createdAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="space-x-2 text-right">
                      <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={() => openEdit(member)}>
                        Edit
                      </Button>
                      {session.id !== member.id ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className={member.active ? "text-red-600" : "text-emerald-700"}
                          disabled={toggle.isPending||remove.isPending}
                          onClick={() => toggle.mutate(member)}
                        >
                          {toggle.isPending
                            ? "Saving..."
                            : member.active
                              ? "Deactivate"
                              : "Activate"}
                        </Button>
                      ) : null}
                      {member.role==="member"&&member.id!==session.id&&<Button variant="ghost" size="sm" className="text-red-600 hover:text-red-700" disabled={remove.isPending||toggle.isPending||save.isPending} onClick={()=>openDelete(member)}>Delete</Button>}
                    </TableCell>
                  </TableRow>
                ))}
                {teamQ.data.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-slate-500">
                      No team members yet. Add your first member.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={!!deleting} onOpenChange={value=>{if(!value&&!remove.isPending){setDeleting(null);setConfirmationEmail("");}}}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete team member permanently?</DialogTitle>
            <DialogDescription>Remove {deleting?.fullName}'s login account from MongoDB. They will lose access immediately on subsequent authenticated requests. This cannot be undone. Tasks, EOD reports, interview records, assignment history and activity logs are retained.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <p className="text-sm break-all">Account: <strong>{deleting?.email}</strong></p>
            <Label htmlFor="delete-confirm-email">Type the account email to confirm</Label>
            <Input id="delete-confirm-email" autoComplete="off" spellCheck={false} value={confirmationEmail} disabled={remove.isPending} onChange={e=>setConfirmationEmail(e.target.value)}/>
            {remove.error&&<p role="alert" className="text-sm text-red-600">{remove.error.message}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={remove.isPending} onClick={()=>{setDeleting(null);setConfirmationEmail("");}}>Cancel</Button>
            <Button variant="destructive" disabled={!canDelete||remove.isPending||!!teamQ.error} onClick={()=>remove.mutate()}>{remove.isPending?"Deleting…":"Permanently delete"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (canSave && !save.isPending) save.mutate();
            }}
          >
            <DialogHeader>
              <DialogTitle>{editing ? "Edit team member" : "Add team member"}</DialogTitle>
              <DialogDescription>
                {editing
                  ? "Update account details. Leave the password blank to keep the current one."
                  : "Create a new account. The password is hashed before it is stored."}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="member-name">Full name</Label>
                <Input
                  id="member-name"
                  value={form.fullName}
                  onChange={(event) => setForm({ ...form, fullName: event.target.value })}
                  required
                  minLength={2}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="member-email">Email</Label>
                <Input
                  id="member-email"
                  type="email"
                  value={form.email}
                  onChange={(event) => setForm({ ...form, email: event.target.value })}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="member-department">Department</Label>
                  <Select
                    value={form.department}
                    onValueChange={(value) =>
                      setForm({ ...form, department: value as MemberForm["department"] })
                    }
                  >
                    <SelectTrigger id="member-department">
                      <SelectValue placeholder="Select department" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No department</SelectItem>
                      {DEPARTMENTS.map((department) => (
                        <SelectItem key={department} value={department}>
                          {department}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="member-role">Role</Label>
                  <Select
                    value={form.role}
                    onValueChange={(value) => setForm({ ...form, role: value as AppRole })}
                  >
                    <SelectTrigger id="member-role">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {APP_ROLES.map((role) => (
                        <SelectItem key={role} value={role}>
                          {role === "admin" ? "Super Admin" : "Team Member"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label>Panel access (members only)</Label>
                <div className="grid gap-2 rounded-md border border-slate-200 p-3 sm:grid-cols-3">
                  {NAV_PERMISSIONS.map((key) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-slate-700">
                      <Checkbox
                        checked={form.navPermissions[key]}
                        onCheckedChange={(checked) =>
                          setForm((current) => ({
                            ...current,
                            navPermissions: { ...current.navPermissions, [key]: checked === true },
                          }))
                        }
                      />
                      {NAV_PERMISSION_LABELS[key]}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  Admins always have access. Leave unchecked to hide these links from a member.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="member-password">
                  {editing ? "New password (optional)" : "Password"}
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="member-password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={(event) => setForm({ ...form, password: event.target.value })}
                    required={!editing}
                    aria-invalid={Boolean(passwordError)}
                    aria-describedby="member-password-help"
                    autoComplete="new-password"
                    spellCheck={false}
                    autoCapitalize="none"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    aria-controls="member-password"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </Button>
                </div>
                <p
                  id="member-password-help"
                  className={passwordError ? "text-xs text-red-600" : "text-xs text-slate-500"}
                >
                  {passwordError ||
                    "Use at least 15 characters, including uppercase, lowercase and a number, within the 72-byte hashing limit."}
                </p>
              </div>
              {editing ? (
                <div className="space-y-2">
                  <Label htmlFor="member-active">Account status</Label>
                  <Select
                    value={form.active ? "active" : "inactive"}
                    onValueChange={(value) => setForm({ ...form, active: value === "active" })}
                  >
                    <SelectTrigger id="member-active">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="bg-blue-900 hover:bg-blue-800"
                disabled={!canSave || save.isPending}
              >
                {save.isPending ? "Saving..." : editing ? "Save changes" : "Create member"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
