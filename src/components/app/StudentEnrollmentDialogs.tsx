import {useState} from "react";
import {useMutation,useQueryClient} from "@tanstack/react-query";
import {createMongoStudent,deleteMongoStudent,updateMongoStudent} from "@/lib/backend/students-mongo";
import {studentFields,validateStudentImportRow,type StudentEnrollment,type StudentImportRow} from "@/lib/student-import";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {AlertDialog,AlertDialogContent,AlertDialogHeader,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel} from "@/components/ui/alert-dialog";

const labels:Record<(typeof studentFields)[number],string>={name:"Customer name",email:"Customer email",phone:"Customer phone",course:"Course",month:"Month"};
const courses=["Product Management","Business Analytics","Data Analytics","Gen AI"];
const months=["January","February","March","April","May","June","July","August","September","October","November","December"];
const blank=():StudentImportRow=>({name:"",email:"",phone:"",course:"",month:""});
const toRow=(student:StudentEnrollment):StudentImportRow=>({name:student.name,email:student.email,phone:student.phone,course:student.course,month:student.month});
async function refreshStudentQueries(qc:ReturnType<typeof useQueryClient>){
 await Promise.all([qc.invalidateQueries({queryKey:["students"]}),qc.invalidateQueries({queryKey:["student-profile"]})]);
}
function FormField({field,value,disabled,onChange}:{field:(typeof studentFields)[number];value:string;disabled:boolean;onChange:(value:string)=>void}){
 const list=field==="course"?"student-course-options":field==="month"?"student-month-options":undefined;
 return <label className={field==="name"?"space-y-1 text-sm sm:col-span-2":"space-y-1 text-sm"}><span className="font-medium">{labels[field]}</span><Input list={list} maxLength={500} value={value} disabled={disabled} placeholder={field==="email"?"name@example.com":field==="phone"?"10-digit mobile number":field==="course"?"Select or type a course":field==="month"?"Select or type an intake month":undefined} onChange={e=>onChange(e.target.value)}/></label>;
}
export function StudentEnrollmentDialog({student,onClose,onSaved}:{student:StudentEnrollment|null;onClose:()=>void;onSaved:(message:string)=>void}){
 const qc=useQueryClient();
 const [draft,setDraft]=useState<StudentImportRow>(()=>student?toRow(student):blank());
 const [localError,setLocalError]=useState("");
 const create=useMutation({mutationFn:(row:StudentImportRow)=>createMongoStudent({data:{row}})});
 const update=useMutation({mutationFn:(row:StudentImportRow)=>{
  if(!student)throw new Error("Select an enrollment first.");
  return updateMongoStudent({data:{id:student.id,version:student.version,row}});
 }});
 const pending=create.isPending||update.isPending;
 const mutationError=student?update.error:create.error;
 const changed=student?studentFields.some(field=>draft[field]!==student[field]):studentFields.some(field=>Boolean(draft[field].trim()));
 const saved=async()=>{await refreshStudentQueries(qc);onSaved(student?"Enrollment updated.":"Enrollment added.");onClose();};
 const set=(field:(typeof studentFields)[number],value:string)=>{setDraft(current=>({...current,[field]:value}));setLocalError("");};
 function submit(){
  if(pending)return;
  try{validateStudentImportRow(draft);}catch(error){setLocalError(error instanceof Error?error.message:"Invalid enrollment");return;}
  if(student&&!changed){setLocalError("Change at least one field before saving.");return;}
  setLocalError("");
  if(student)update.mutate(draft,{onSuccess:saved});
  else create.mutate(draft,{onSuccess:saved});
 }
 return <Dialog open onOpenChange={open=>{if(!open&&!pending)onClose();}}>
  <DialogContent className="w-[95vw] max-w-2xl max-h-[90dvh] overflow-y-auto">
   <DialogHeader><DialogTitle>{student?"Edit student enrollment":"Add student enrollment"}</DialogTitle><DialogDescription>{student?"Update the five enrollment fields. Changes are saved directly to MongoDB and the record ID stays unchanged.":"Create a new enrollment record in MongoDB. At least one of name, email or phone is required."}</DialogDescription></DialogHeader>
   <form className="space-y-3" onSubmit={event=>{event.preventDefault();submit();}}>
    <div className="grid gap-3 sm:grid-cols-2">{studentFields.map(field=><FormField key={field} field={field} value={draft[field]} disabled={pending} onChange={value=>set(field,value)}/>)}</div>
    <datalist id="student-course-options">{courses.map(course=><option key={course} value={course}/>)}</datalist>
    <datalist id="student-month-options">{months.map(month=><option key={month} value={month}/>)}</datalist>
    <p className="text-xs text-muted-foreground">Records missing contact details or a valid course and month are still saved and flagged for review. Reimporting the original CSV will not overwrite saved edits.</p>
    {(localError||mutationError)&&<p role="alert" className="text-sm text-red-700">{localError||mutationError?.message}</p>}
    <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={pending} onClick={onClose}>Cancel</Button><Button type="submit" disabled={pending||(!!student&&!changed)}>{pending?"Saving…":student?"Save changes":"Add enrollment"}</Button></div>
   </form>
  </DialogContent>
 </Dialog>;
}
export function StudentDeleteDialog({student,onClose,onDeleted}:{student:StudentEnrollment;onClose:()=>void;onDeleted:(message:string)=>void}){
 const qc=useQueryClient();
 const remove=useMutation({
  mutationFn:()=>deleteMongoStudent({data:{id:student.id}}),
  onSuccess:async()=>{await refreshStudentQueries(qc);onDeleted("Enrollment deleted.");onClose();}
 });
 return <AlertDialog open onOpenChange={open=>{if(!open&&!remove.isPending)onClose();}}>
  <AlertDialogContent>
   <AlertDialogHeader><AlertDialogTitle>Delete enrollment?</AlertDialogTitle><AlertDialogDescription>This permanently removes the record from MongoDB. The action cannot be undone, though the enrollment can be added again later.</AlertDialogDescription></AlertDialogHeader>
   <div className="rounded-md border bg-muted/30 p-3 text-sm"><p className="font-medium">{student.name||"Name not recorded"}</p><p className="text-xs text-muted-foreground">{[student.email,student.phone].filter(Boolean).join(" · ")||"No contact details"}</p><p className="text-xs text-muted-foreground">{[student.course,student.month].filter(Boolean).join(" · ")||"No course or intake month"}</p></div>
   {remove.error&&<p role="alert" className="text-sm text-red-700">{remove.error.message}</p>}
   <AlertDialogFooter>
    <AlertDialogCancel asChild><Button variant="outline" disabled={remove.isPending}>Cancel</Button></AlertDialogCancel>
    <Button variant="destructive" disabled={remove.isPending} onClick={()=>remove.mutate()}>{remove.isPending?"Deleting…":"Delete enrollment"}</Button>
   </AlertDialogFooter>
  </AlertDialogContent>
 </AlertDialog>;
}
