import {useState} from "react";
import {useQuery,useMutation,useQueryClient} from "@tanstack/react-query";
import {useSessionProfile} from "@/lib/auth/session-context";
import {listCompanyApplications,listCompanyShareRecipients,shareCompanyApplications,updateCompanyApplication} from "@/lib/backend/company-applications";
import {companyFields,type CompanyField,type CompanyImportRow} from "@/lib/company-import";
import {canEditCompanyField,type CompanyPermission} from "@/lib/company-permissions";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";

export type CompanyApplication=Awaited<ReturnType<typeof listCompanyApplications>>["rows"][number];
const labels:Record<CompanyField,string>={company:"Company name",name:"Candidate name",email:"Email",phone:"Phone",registrationNumber:"LMS registration",city:"City",qualification:"Highest qualification",experienceType:"Experience type",timestamp:"Submission timestamp",status:"Interview status",feedback:"Interview feedback",interviewDate:"Interview date",interviewTime:"Interview time",resumeRaw:"Resume source value",photographRaw:"Photograph source value"};
const outcomes=["Applied","Pending","Shortlisted","Interview Scheduled","Interview Completed","Selected","Offer Released","Joined","Reject","Rejected","On Hold","Withdrawn"];
const toRow=(r:CompanyApplication):CompanyImportRow=>({company:r.company,...r.applicant,timestamp:r.timestamp,status:r.status,feedback:r.feedback,interviewDate:r.interviewDate,interviewTime:r.interviewTime,...r.sourceFields});
async function refreshCompanyQueries(qc:ReturnType<typeof useQueryClient>){
 await Promise.all([qc.invalidateQueries({queryKey:["company-applications"]}),qc.invalidateQueries({queryKey:["student-profile"]})]);
}
export function CompanyEditDialog({application,onClose}:{application:CompanyApplication;onClose:()=>void}){
 const qc=useQueryClient();
 const [original]=useState(()=>toRow(application)),[draft,setDraft]=useState(()=>toRow(application));
 const fields=companyFields.filter(field=>canEditCompanyField(application.access,field));
 const changes=fields.filter(field=>draft[field]!==original[field]).map(field=>({field,value:draft[field]}));
 const save=useMutation({mutationFn:()=>updateCompanyApplication({data:{id:application.id,version:application.version,changes}}),onSuccess:async()=>{await refreshCompanyQueries(qc);onClose();},onError:()=>{void refreshCompanyQueries(qc);}});
 const set=(field:CompanyField,value:string)=>setDraft(d=>({...d,[field]:value}));
 return <Dialog open onOpenChange={open=>{if(!open&&!save.isPending)onClose();}}><DialogContent className="w-[95vw] max-w-3xl max-h-[90dvh] overflow-y-auto">
 <DialogHeader><DialogTitle>Edit application</DialogTitle><DialogDescription>{application.company} · {application.applicant.name}. Changes are saved directly to MongoDB.</DialogDescription></DialogHeader>
 {application.access==="admin"&&<p className="text-xs text-muted-foreground">Submission ID stays unchanged. Revoke existing shares before correcting applicant identity or company. Reimporting the original CSV will not overwrite saved edits.</p>}
 <div className="grid gap-3 sm:grid-cols-2">{fields.map(field=><label key={field} className={field==="feedback"||field==="resumeRaw"||field==="photographRaw"?"space-y-1 text-sm sm:col-span-2":"space-y-1 text-sm"}><span className="font-medium">{labels[field]}</span>{field==="feedback"||field==="resumeRaw"||field==="photographRaw"?<textarea rows={field==="feedback"?5:2} maxLength={2000} className="block w-full rounded-md border bg-background p-2 text-sm" disabled={save.isPending} value={draft[field]} onChange={e=>set(field,e.target.value)}/>:field==="status"?<><Input list="company-status-options" maxLength={300} value={draft.status} disabled={save.isPending} onChange={e=>set("status",e.target.value)}/><datalist id="company-status-options">{outcomes.map(s=><option key={s} value={s}/>)}</datalist></>:<Input maxLength={300} value={draft[field]} disabled={save.isPending} placeholder={field==="interviewDate"?"YYYY-MM-DD":field==="interviewTime"?"HH:MM (24-hour)":undefined} onChange={e=>set(field,e.target.value)}/>}</label>)}</div>
 {save.error&&<p role="alert" className="text-sm text-red-700">{save.error.message}</p>}
 <div className="flex justify-end gap-2"><Button variant="outline" disabled={save.isPending} onClick={onClose}>Cancel</Button><Button disabled={!changes.length||save.isPending} onClick={()=>save.mutate()}>{save.isPending?"Saving…":"Save changes"}</Button></div>
 </DialogContent></Dialog>;
}
export function CompanyShareDialog({applications,mode,onClose,onSaved}:{applications:CompanyApplication[];mode:"replace"|"add";onClose:()=>void;onSaved:()=>void}){
 const profile=useSessionProfile(),qc=useQueryClient();
 const [selected,setSelected]=useState<Record<string,CompanyPermission>>(()=>mode==="replace"?Object.fromEntries((applications[0]?.grants??[]).map(g=>[g.userId,g.permission])):{});
 const [message,setMessage]=useState(""),[search,setSearch]=useState("");
 const q=useQuery({queryKey:["company-applications",profile.id,"share-recipients"],queryFn:()=>listCompanyShareRecipients(),enabled:profile.role==="admin",retry:false,staleTime:0,refetchOnMount:"always"});
 const members=q.error?[]:q.data??[];
 const unavailable=q.data?Object.keys(selected).filter(id=>!members.some(m=>m.id===id)):[];
 const filtered=members.filter(m=>(m.name+" "+(m.department??"")).toLowerCase().includes(search.toLowerCase().trim()));
 const recipients=Object.entries(selected).map(([userId,permission])=>({userId,permission}));
 const share=useMutation({mutationFn:()=>shareCompanyApplications({data:{applications:applications.map(a=>({id:a.id,version:a.version})),recipients,message,mode}}),onSuccess:async result=>{await refreshCompanyQueries(qc);if(!result.conflicts.length){onSaved();onClose();}},onError:()=>{void refreshCompanyQueries(qc);}});
 const remove=(id:string)=>setSelected(old=>{const next={...old};delete next[id];return next;});
 if(profile.role!=="admin")return null;
 return <Dialog open onOpenChange={open=>{if(!open&&!share.isPending)onClose();}}><DialogContent className="w-[95vw] max-w-2xl max-h-[90dvh] overflow-y-auto">
 <DialogHeader><DialogTitle>{mode==="replace"?"Manage application sharing":"Share selected applications"}</DialogTitle><DialogDescription>{mode==="replace"?applications[0]?.company+" · "+applications[0]?.applicant.name:applications.length+" selected application submissions"}. Only the selected records are shared; future applications remain private.</DialogDescription></DialogHeader>
 <p className="text-xs text-muted-foreground">{mode==="replace"?"Saving replaces this record’s recipient list. Deselect a teammate to revoke their access.":"Bulk sharing adds or updates only selected teammates on these records. Other existing recipients are retained. Select exactly the submissions you want to share."} Viewers read status and feedback; editors may update status, feedback and interview schedule. Neither receives private contact or resume details.</p>
 <Input placeholder="Search active teammates" value={search} onChange={e=>setSearch(e.target.value)} disabled={share.isPending}/>
 {q.isLoading&&<p>Loading teammates…</p>}{q.error&&<p role="alert" className="text-sm text-red-700">{q.error.message}</p>}
 <div className="max-h-[40dvh] overflow-y-auto divide-y rounded-md border">{filtered.map(m=><div key={m.id} className="flex flex-wrap items-center gap-3 p-3"><label className="flex flex-1 items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(selected[m.id])} disabled={share.isPending||share.isSuccess} onChange={e=>{if(e.target.checked)setSelected(old=>({...old,[m.id]:"view"}));else remove(m.id);}}/><span>{m.name}<span className="block text-xs text-muted-foreground">{m.department||"Unassigned"}</span></span></label>{selected[m.id]&&<select aria-label={"Permission for "+m.name} className="rounded-md border bg-background p-2 text-sm" value={selected[m.id]} disabled={share.isPending||share.isSuccess} onChange={e=>setSelected(old=>({...old,[m.id]:e.target.value==="edit"?"edit":"view"}))}><option value="view">Viewer</option><option value="edit">Editor</option></select>}</div>)}{!q.isLoading&&!filtered.length&&<p className="p-3 text-sm">No matching active teammates.</p>}</div>
 {unavailable.length>0&&<div className="rounded border p-2 text-sm">Some previous recipients are inactive or unavailable. Remove them before saving.<Button size="sm" variant="outline" disabled={share.isPending} onClick={()=>setSelected(old=>Object.fromEntries(Object.entries(old).filter(([id])=>!unavailable.includes(id))))}>Remove unavailable recipients</Button></div>}
 <label className="text-sm font-medium">Instructions (optional)<textarea rows={3} maxLength={2000} className="mt-1 block w-full rounded-md border bg-background p-2 text-sm" value={message} disabled={share.isPending||share.isSuccess} onChange={e=>setMessage(e.target.value)} placeholder="Review interview outcome and record feedback…"/></label>
 <p className="text-xs text-muted-foreground">{recipients.length} teammate(s) selected. Leaving instructions blank preserves each existing recipient’s instructions.</p>
 {share.error&&<p role="alert" className="text-sm text-red-700">{share.error.message}</p>}
 {share.data&&share.data.conflicts.length>0&&<p role="alert" className="text-sm text-amber-700">{share.data.saved.length} applications saved; {share.data.conflicts.length} not updated due to conflicting changes or recipient limits. Close, refresh and retry only the remaining applications.</p>}
 <div className="flex justify-end gap-2"><Button variant="outline" disabled={share.isPending} onClick={onClose}>Close</Button><Button disabled={!q.data||!!q.error||q.isFetching||!!unavailable.length||share.isPending||share.isSuccess||(mode==="add"&&!recipients.length)||(!recipients.length&&!!message.trim())} onClick={()=>share.mutate()}>{share.isPending?"Saving shares…":mode==="replace"&&!recipients.length?"Revoke all access":"Save sharing"}</Button></div>
 </DialogContent></Dialog>;
}
