import {createFileRoute} from "@tanstack/react-router";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getSecurityEvents} from "@/lib/backend/security-events";
import {useSessionProfile} from "@/lib/auth/session-context";
import {Card,CardContent,CardHeader,CardTitle} from "@/components/ui/card";
import {Button} from "@/components/ui/button";

export const Route=createFileRoute("/_app/admin/activity")({component:ActivityPage});
function ActivityPage(){
 const profile=useSessionProfile();
 const [securityOnly,setSecurityOnly]=useState(true),[page,setPage]=useState(0);
 const q=useQuery({queryKey:["security-events",profile.id,securityOnly,page],queryFn:()=>getSecurityEvents({data:{securityOnly,page}}),enabled:profile.role==="admin",retry:false,refetchInterval:30000,refetchOnWindowFocus:true});
 const data=q.error?undefined:q.data;
 return <div className="space-y-5">
 <div className="flex flex-wrap justify-between gap-2"><div><h1 className="text-2xl font-semibold">Activity &amp; Security Logs</h1><p className="text-sm text-muted-foreground">Admin-only audit trail and recorded security indicators for the last 24 hours.</p></div><Button variant="outline" disabled={q.isFetching} onClick={()=>void q.refetch()}>Refresh</Button></div>
 {q.error&&<p role="alert" className="text-sm text-red-700">{q.error.message}</p>}
 <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[["Failed logins / MFA",data?.summary.failed],["Authorization denials",data?.summary.denials],["Rate-limit events",data?.summary.limits],["Successful logins",data?.summary.successful]].map(([label,count])=><Card key={String(label)}><CardContent className="p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="text-2xl font-semibold">{count??"—"}</p></CardContent></Card>)}</div>
 <Card><CardHeader><CardTitle>Security alerts</CardTitle></CardHeader><CardContent className="space-y-2">{data?.alerts.map(alert=><p key={alert} role="alert" className="rounded border border-amber-300 p-3 text-sm">{alert}</p>)}{data&&!data.alerts.length&&<p className="text-sm text-muted-foreground">No configured alert thresholds exceeded in recorded events. This is not proof of no attacks.</p>}{data?.summary.enrollmentRequired? <p className="text-sm text-amber-800">{data.summary.enrollmentRequired} admin enrollment-required events.</p>:null}<p className="text-xs text-muted-foreground">Threshold alerts refresh while this page is open. External alert delivery and immutable log retention require hosting configuration.</p></CardContent></Card>
 <Card><CardHeader><CardTitle>Recent events</CardTitle></CardHeader><CardContent className="space-y-3"><div className="flex gap-2"><Button size="sm" variant={securityOnly?"default":"outline"} onClick={()=>{setSecurityOnly(true);setPage(0);}}>Security events</Button><Button size="sm" variant={securityOnly?"outline":"default"} onClick={()=>{setSecurityOnly(false);setPage(0);}}>All activity</Button></div>
 {q.isLoading&&<p>Loading audit events…</p>}
 <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{["Time","Account","Action","Resource","Record ID"].map(label=><th className="p-2 text-xs" key={label}>{label}</th>)}</tr></thead><tbody>{data?.events.map(e=><tr className="border-t" key={e.id}><td className="p-2 whitespace-nowrap">{e.createdAt?new Date(e.createdAt).toLocaleString():"NA"}</td><td className="p-2">{e.actor}</td><td className="p-2">{e.action.replace(/_/g," ")}</td><td className="p-2">{e.entityType||"NA"}</td><td className="p-2 break-all text-xs">{e.entityId||"NA"}</td></tr>)}</tbody></table></div>
 {data&&!data.events.length&&<p className="text-sm text-muted-foreground">No recorded events in this view.</p>}
 <div className="flex justify-between"><Button size="sm" variant="outline" disabled={page===0||q.isFetching} onClick={()=>setPage(p=>p-1)}>Previous</Button><span className="text-xs">Page {page+1} · {data?.total??"—"} events</span><Button size="sm" variant="outline" disabled={!data||(page+1)*50>=data.total||page>=1000||q.isFetching} onClick={()=>setPage(p=>p+1)}>Next</Button></div></CardContent></Card></div>;
}
