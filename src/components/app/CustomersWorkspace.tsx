import { useMemo, useState } from "react";
import { normalizeSheetText, normalizePhone } from "@/lib/sheet-quality";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarDays, Mail, Phone, RefreshCw, Search, Users } from "lucide-react";
import { StudentProfile } from "@/components/app/StudentProfile";
import { useSessionProfile } from "@/lib/auth/session-context";
import { getCustomers, getStudentSourceOptions, saveStudentSource } from "@/lib/backend/sheets";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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

type Customer = Awaited<ReturnType<typeof getCustomers>>["students"][number];

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <Card className="border-slate-200 shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-medium text-slate-500">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="truncate text-2xl font-semibold text-slate-950">{value}</div>
        {hint ? <div className="mt-1 text-[11px] text-slate-400">{hint}</div> : null}
      </CardContent>
    </Card>
  );
}

export function CustomersWorkspace() {
  const qc = useQueryClient();
  const profile=useSessionProfile();
  const [selectedStudent,setSelectedStudent]=useState<Customer|null>(null);
  const [showSources,setShowSources]=useState(false);
  const [sourceId,setSourceId]=useState("");
  const studentsQ = useQuery({
    queryKey: ["students",profile.id],
    queryFn: () => getCustomers(),
    // The spreadsheet can be edited outside this portal, so keep the view live.
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: query => query.state.error ? false : 15_000,
  });

  const [search, setSearch] = useState("");
  const [course, setCourse] = useState("all");
  const [month, setMonth] = useState("all");
  const [sheet, setSheet] = useState("all");

  const sourcesQ=useQuery({queryKey:["student-source-options",profile.id],queryFn:()=>getStudentSourceOptions(),enabled:profile.role==="admin"&&(showSources||!!studentsQ.error),retry:false,refetchOnWindowFocus:false,staleTime:60000});
  const saveSource=useMutation({mutationFn:()=>saveStudentSource({data:{sheetId:Number(sourceId)}}),onSuccess:async()=>{
    setShowSources(true);setSelectedStudent(null);setSheet("all");setCourse("all");setMonth("all");setSearch("");
    await Promise.all([qc.invalidateQueries({queryKey:["students"]}),qc.invalidateQueries({queryKey:["student-profile"]}),qc.invalidateQueries({queryKey:["student-source-options"]})]);
  }});
  const overview = studentsQ.error?undefined:studentsQ.data;
  const students = useMemo(() => overview?.students ?? [], [overview]);
  const sheets = useMemo(() => overview?.sheetNames ?? [], [overview]);

  const courses = useMemo(
    () =>
      [...new Set(students.map((item) => item.course).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [students],
  );
  const months = useMemo(
    () =>
      [...new Set(students.map((item) => item.month).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [students],
  );

  const filtered = useMemo(() => {
    const query = normalizeSheetText(search);
    return students.filter((item) => {
      const matchesCourse = course === "all" || normalizeSheetText(item.course) === normalizeSheetText(course);
      const matchesMonth = month === "all" || normalizeSheetText(item.month) === normalizeSheetText(month);
      const matchesSheet = sheet === "all" || item.sheetName === sheet;
      const matchesQuery =
        !query || (/^[+\d\s()-]+$/.test(query) && normalizePhone(query).length > 0 && normalizePhone(item.phone).includes(normalizePhone(query))) ||
        [item.name, item.email, item.phone, item.course, item.month, item.sheetName].some((value) =>
          normalizeSheetText(value).includes(query),
        );
      return matchesCourse && matchesMonth && matchesSheet && matchesQuery;
    });
  }, [students, course, month, search, sheet]);

  const topCourse = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of students) {
      if (!item.course) continue;
      counts.set(item.course, (counts.get(item.course) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
  }, [students]);

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["students"] }),
      qc.invalidateQueries({ queryKey: ["google-sheet-tabs"] }),
      qc.invalidateQueries({ queryKey: ["student-profile"] }),
    ]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950">Students</h1>
          <p className="text-sm text-slate-500">
            Live student records from{" "}
            <span className="font-medium text-slate-700">
              {sheets.length ? sheets.join(", ") : sourcesQ.data?.selected||"configured source (default Sheet7)"}
            </span>{" "}
            .
            {overview?.spreadsheetTitle ? ` Workbook: ${overview.spreadsheetTitle}.` : ""}
            {overview?.generatedAt ? ` Last live read: ${new Date(overview.generatedAt).toLocaleString()}.` : ""}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={refresh} disabled={studentsQ.isFetching}>
          <RefreshCw className={`h-4 w-4 ${studentsQ.isFetching ? "animate-spin" : ""}`} />
          {studentsQ.isFetching ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {profile.role==="admin"&&<Card className="border-slate-200 shadow-none">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2"><div><CardTitle className="text-base">Student Data Source</CardTitle><p className="text-xs text-muted-foreground">Choose the live student register in the connected workbook. A source change applies to all admins and Student 360.</p></div><Button variant="outline" size="sm" onClick={()=>setShowSources(v=>!v)}>{showSources?"Hide source settings":"Inspect workbook tabs"}</Button></CardHeader>
        {(showSources||!!studentsQ.error)&&<CardContent className="space-y-3">
          {sourcesQ.isLoading&&<p role="status" className="text-sm">Inspecting workbook tabs…</p>}
          {sourcesQ.error&&<p role="alert" className="text-sm text-red-700">{sourcesQ.error.message}</p>}
          {sourcesQ.data&&!sourcesQ.error&&<>
            <p className="text-sm">Connected workbook: <strong>{sourcesQ.data.workbook||"Untitled workbook"}</strong> · Current source: <strong>{sourcesQ.data.selected||"Not configured"}</strong></p>
            <p className="text-xs text-muted-foreground">Counts below are samples from the first 51 rows, not full student totals. Choose the actual current student register, not an older snapshot.</p>
            <div className="overflow-x-auto rounded-md border"><Table><TableHeader><TableRow><TableHead>Tab</TableHead><TableHead>Sample populated rows</TableHead><TableHead>Sample student records</TableHead><TableHead>Detected fields</TableHead></TableRow></TableHeader><TableBody>{sourcesQ.data.options.map(o=><TableRow key={o.sheetId}><TableCell>{o.name}{o.name===sourcesQ.data?.selected?" (current)":""}</TableCell><TableCell>{o.samplePopulatedRows}</TableCell><TableCell>{o.eligible?o.sampleStudentRows:"Not recognized"}</TableCell><TableCell>{o.recognizedFields.join(", ")||"—"}</TableCell></TableRow>)}</TableBody></Table></div>
            <label className="block space-y-1 text-sm font-medium">Actual student register
              <select className="block w-full rounded-md border bg-background p-2" value={sourceId} onChange={e=>{setSourceId(e.target.value);saveSource.reset();}} disabled={saveSource.isPending}><option value="">Select the correct tab</option>{sourcesQ.data.options.map(o=><option key={o.sheetId} value={String(o.sheetId)}>{o.name}{o.eligible?" · student sample recognized":" · requires full validation"}</option>)}</select>
            </label>
            <div className="flex flex-wrap gap-2"><Button disabled={!sourceId||!sourcesQ.data.options.some(o=>String(o.sheetId)===sourceId)||saveSource.isPending||sourcesQ.isFetching} onClick={()=>saveSource.mutate()}>{saveSource.isPending?"Validating complete sheet…":"Validate and use this source"}</Button><Button variant="outline" disabled={sourcesQ.isFetching||saveSource.isPending} onClick={()=>sourcesQ.refetch()}>Rescan tabs</Button></div>
            {saveSource.error&&<p role="alert" className="text-sm text-red-700">{saveSource.error.message}</p>}
            {saveSource.data&&<p role="status" className="text-sm text-emerald-700">Saved {saveSource.data.sheetName}: {saveSource.data.count} records read from the complete source.</p>}
          </>}
          <p className="text-xs text-muted-foreground">If the correct register is absent from this list, check the spreadsheet ID configured on the server. Source settings do not edit spreadsheet cells.</p>
        </CardContent>}
      </Card>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Student records" value={studentsQ.error?"Unavailable":studentsQ.isLoading?"Loading":students.length} hint="Live records from the selected source" />
        <Stat label="Courses" value={studentsQ.error?"—":courses.length} hint="Distinct courses" />
        <Stat label="Months" value={studentsQ.error?"—":months.length} hint="Distinct intake months" />
        <Stat label="Top course" value={topCourse} hint="Most students enrolled" />
      </div>

      <Card className="border-slate-200 shadow-none">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <div><CardTitle className="text-base">Student directory</CardTitle><p className="mt-1 text-xs text-muted-foreground">Search a student by name, phone or email and open their Student 360 profile to check company interview alignment and mock feedback.</p></div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {studentsQ.error?"Source unavailable":`Showing ${filtered.length} of ${students.length}`}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="customer-search">Search</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  id="customer-search"
                  className="pl-8"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Enter student name, email or phone..."
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-course">Course</Label>
              <Select value={course} onValueChange={setCourse}>
                <SelectTrigger id="customer-course">
                  <SelectValue placeholder="All courses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All courses</SelectItem>
                  {courses.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-month">Month</Label>
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger id="customer-month">
                  <SelectValue placeholder="All months" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All months</SelectItem>
                  {months.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="customer-sheet">Sheet tab</Label>
              <Select value={sheet} onValueChange={setSheet}>
                <SelectTrigger id="customer-sheet">
                  <SelectValue placeholder="All tabs" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All tabs</SelectItem>
                  {sheets.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {studentsQ.isLoading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading students...</div>
          ) : null}
          {studentsQ.error ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <p className="font-semibold">Unable to read student source</p><p>{(studentsQ.error as Error).message}</p><p className="mt-2 text-xs">Use Student Data Source above to identify the correct live tab. Automatic polling is paused until a successful read.</p>
            </div>
          ) : null}
          {!studentsQ.isLoading && !studentsQ.error && students.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No customer rows found in {sheets.length ? sheets.join(", ") : "the customer"} tabs
              yet.
            </div>
          ) : null}
          {!studentsQ.isLoading &&
          !studentsQ.error &&
          students.length > 0 &&
          filtered.length === 0 ? (
            <div className="py-8 text-center text-sm text-slate-500">
              No students match these filters.
            </div>
          ) : null}

          {profile.role==="admin"&&search.trim()&&filtered.length===1&&<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3"><div><p className="text-sm font-medium">{filtered[0]?.name||"Matching student"}</p><p className="text-xs text-muted-foreground">One matching student. Open the profile to see interviews and feedback.</p></div><Button onClick={()=>setSelectedStudent(filtered[0]??null)}>View student profile</Button></div>}
          {filtered.length ? (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Sheet</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Course</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Sheet row</TableHead>
                    {profile.role==="admin"&&<TableHead>Student 360</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((item) => (
                    <TableRow key={`${item.sheetName}-${item.rowNumber}-${item.email}`}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4 shrink-0 text-slate-400" />
                          <span className="font-medium text-slate-900">{item.name || "—"}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {item.sheetName}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {item.email ? (
                          <a
                            className="flex items-center gap-1.5 text-blue-800 hover:underline"
                            href={`mailto:${item.email}`}
                          >
                            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            {item.email}
                          </a>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.phone ? (
                          <span className="flex items-center gap-1.5">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            {item.phone}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.course ? (
                          <Badge
                            variant="secondary"
                            className="bg-blue-100 text-blue-800 hover:bg-blue-100"
                          >
                            <BookOpen className="mr-1 h-3 w-3" />
                            {item.course}
                          </Badge>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {item.month ? (
                          <span className="flex items-center gap-1.5">
                            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            {item.month}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right text-xs text-slate-400">
                        {item.rowNumber}
                      </TableCell>
                      {profile.role==="admin"&&<TableCell><Button size="sm" variant="outline" onClick={()=>setSelectedStudent(item)}>View profile</Button></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <StudentProfile student={selectedStudent} onClose={()=>setSelectedStudent(null)}/>
    </div>
  );
}
