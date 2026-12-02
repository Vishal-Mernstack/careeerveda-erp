import { detectMockColumns, isMissingMockValue } from "./mock-sheet";
import { headerKey, matchSheetHeader, normalizePhone } from "./sheet-quality";

export type StudentSourceRow={rowNumber:number;values:string[]};
export type StudentSourceRecord={sheetName:string;rowNumber:number;name:string;email:string;phone:string;course:string;month:string};
export const STUDENT_SOURCE_TAB="Sheet7";

/** Never substitute an old candidate snapshot for the authoritative intake tab. */
export function selectStudentSource(tabs:{name:string}[]){
 const matches=tabs.filter(tab=>headerKey(tab.name)===headerKey(STUDENT_SOURCE_TAB));
 if(matches.length!==1)throw new Error("Sheet7 "+(matches.length?"is ambiguous":"was not found")+" in the connected Google spreadsheet. Verify the workbook and tab name; no fallback data was loaded.");
 return matches[0]!.name;
}
const clean=(v:string)=>isMissingMockValue(v)?"":v.trim();
type Columns={name:number;email:number;phone:number;course:number;month:number};
function columns(values:string[]):Columns|null{
 const map=detectMockColumns(values);
 const found={name:map.name??matchSheetHeader(values,"Name"),email:map.email??matchSheetHeader(values,"Email"),phone:map.phone??matchSheetHeader(values,"Phone"),course:map.course??matchSheetHeader(values,"Course"),month:map.month??matchSheetHeader(values,"Month")};
 return found.name>=0&&(found.email>=0||found.phone>=0)?found:null;
}
function contactLike(v:string){
 const phone=normalizePhone(v);
 return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim())||(/^[+\d\s().-]+$/.test(v)&&phone.length>=10&&phone.length<=15);
}
/** Preserve physical row numbers, repeated/reordered headers, and all nonempty identity rows. */
export function parseStudentSource(sheetName:string,table:{headers:string[];rows:StudentSourceRow[]}):StudentSourceRecord[]{
 const rows=[{rowNumber:1,values:table.headers},...table.rows];
 const output:StudentSourceRecord[]=[];
 const nonempty=rows.filter(r=>r.values.some(v=>clean(v)));
 if(!nonempty.length)return output;
 const hasHeader=rows.some(r=>columns(r.values)!==null);
 let mapping:Columns|null=null;
 if(!hasHeader){
  // Historical headerless Sheet7 layout: Name, Email, Phone, Course, Month.
  const first=nonempty[0]!.values;
  if(!contactLike(first[1]??"")&&!contactLike(first[2]??""))throw new Error("Sheet7 headers could not be recognized. Expected Name and Email or Phone columns.");
  mapping={name:0,email:1,phone:2,course:3,month:4};
 }
 for(const row of rows){
  const next=columns(row.values);
  if(next){mapping=next;continue;}
  if(!mapping)continue;
  const read=(index:number)=>clean(row.values[index]??"");
  const record={sheetName,rowNumber:row.rowNumber,name:read(mapping.name),email:read(mapping.email),phone:read(mapping.phone),course:read(mapping.course),month:read(mapping.month)};
  if(record.name||record.email||record.phone)output.push(record);
 }
 return output;
}
