import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAdminMockInterviews, listAdminMockSheets } from "@/lib/backend/mock-interviews";
import { normalizeSheetText } from "@/lib/sheet-quality";
import { Card,CardHeader,CardTitle,CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
export function AdminMockInterviews(){
  const [selectedSheet,setSelectedSheet]=useState("");
  const sheets=useQuery({queryKey:["admin-mock-sheet-list"],queryFn:()=>listAdminMockSheets(),refetchInterval:60000});
  const q=useQuery({queryKey:["admin-mock-interviews",selectedSheet],queryFn:()=>getAdminMockInterviews({data:{sheetName:selectedSheet||undefined}}),refetchInterval:60000,staleTime:0,refetchOnMount:"always"});
  const [search,setSearch]=useState("");
  const [filters,setFilters]=useState({status:"",interviewer:"",date:""});
  const [page,setPage]=useState(0);
  const records=q.data?.records??[];
  const filtered=records.filter(r=>Object.entries(filters).every(([key,value])=>!value||normalizeSheetText(r[key as keyof typeof filters])===value)&&(!search.trim()||Object.values(r).some(v=>normalizeSheetText(String(v)).includes(normalizeSheetText(search)))));
  const pages=Math.max(1,Math.ceil(filtered.length/50));
  const current=Math.min(page,pages-1);
  return <Card><CardHeader><CardTitle>Mock interview operations</CardTitle></CardHeader><CardContent className="space-y-4">
    <div className="flex flex-wrap items-end gap-3"><label className="flex-1 text-sm font-medium">Source worksheet<select className="block w-full rounded border p-2" value={selectedSheet} onChange={e=>{setSelectedSheet(e.target.value);setFilters({status:"",interviewer:"",date:""});setSearch("");setPage(0);}}><option value="">All detected mock interview sheets</option>{sheets.data?.map(s=><option key={s.name} value={s.name}>{s.name}</option>)}</select></label><Button variant="outline" onClick={()=>void sheets.refetch()} disabled={sheets.isFetching}>Reload sheet list</Button></div>
    {sheets.error&&<p role="alert" className="text-red-700">Sheet list: {sheets.error.message}</p>}
    <div className="flex flex-wrap items-center gap-3"><span>{records.length} interview records · {q.data?.scannedTabs??0} tabs scanned</span><Button variant="outline" disabled={q.isFetching} onClick={()=>void q.refetch()}>Refresh selected data</Button></div>
    {q.isLoading&&<p>Loading interview records...</p>}
    {q.error&&<p role="alert" className="text-red-700">{q.error.message}</p>}
    {q.data&&<>{q.data.sources.some(s=>!s.headerCount)&&<p role="alert" className="text-amber-700">No recognizable mock interview headers in one or more selected sheets. Check the source layout; unrelated rows are not treated as interviews.</p>}<p className="text-xs text-slate-500">Last successful read: {new Date(q.data.generatedAt).toLocaleString()}. Source filters do not restrict these records.</p>
    <details><summary>Source tabs and saved filters</summary>{q.data.sources.map(s=><div key={s.sheetName} className="border-b py-2 text-sm">{s.sheetName}: {s.rows} records, {s.skipped} unparsed nonblank rows, {s.headerCount} detected headers. {s.basicFilter?"Basic filter enabled. ":""}{s.filterViews.map(v=>v.title).join(", ")}{!s.headerCount&&" — Review sheet layout."}</div>)}</details>
    <Input placeholder="Search candidate, email, feedback or score" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{(Object.keys(filters) as (keyof typeof filters)[]).map(key=><label key={key} className="text-sm">{key}<select className="block w-full rounded border p-2" value={filters[key]} onChange={e=>{setFilters(prev=>({...prev,[key]:e.target.value}));setPage(0);}}><option value="">All</option>{[...new Map(records.filter(r=>r[key]).map(r=>[normalizeSheetText(r[key]),r[key]])).entries()].sort((a,b)=>a[1].localeCompare(b[1])).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>)}</div>
    <p>{filtered.length} matching records</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Candidate","Contact","Date","Interviewer","Score","Status","Feedback","Source"].map(h=><th key={h} className="p-2">{h}</th>)}</tr></thead><tbody>{filtered.slice(current*50,current*50+50).map(r=><tr key={r.sheetName+":"+r.rowNumber} className="border-t align-top"><td className="p-2">{r.name||"—"}</td><td className="p-2">{r.email}<div>{r.phone}</div></td><td className="p-2">{r.date}</td><td className="p-2">{r.interviewer}</td><td className="p-2">{r.score}</td><td className="p-2">{r.status}</td><td className="p-2 whitespace-pre-wrap min-w-48">{r.feedback}</td><td className="p-2">{r.sheetName} / {r.rowNumber}</td></tr>)}</tbody></table></div>
    {!filtered.length&&<p>No matching interview records. Review source diagnostics if data is missing.</p>}
    <div className="flex items-center gap-3"><Button variant="outline" disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button><span>{current+1} / {pages}</span><Button variant="outline" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</Button></div></>}
  </CardContent></Card>;
}
