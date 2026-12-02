import { describe, expect, it } from "vitest";
import { parseStudentSource, selectStudentSource } from "./student-source";

describe("authoritative student source",()=>{
 it("selects Sheet7 even when the older snapshot appears first",()=>{
  expect(selectStudentSource([{name:"candidates_details"},{name:"Sheet8"},{name:"Sheet7"}])).toBe("Sheet7");
  expect(selectStudentSource([{name:"Sheet 7"}])).toBe("Sheet 7");
 });
 it("never falls back to old data if Sheet7 is missing or ambiguous",()=>{
  expect(()=>selectStudentSource([{name:"candidates_details"}])).toThrow(/not found/);
  expect(()=>selectStudentSource([{name:"Sheet7"},{name:"Sheet 7"}])).toThrow(/ambiguous/);
 });
 it("reads all populated rows including duplicates and rows past 500",()=>{
  const students=parseStudentSource("Sheet7",{headers:["Customer Name","Customer Email","Customer Phone","Course","Month"],rows:Array.from({length:650},(_,i)=>({rowNumber:i+2,values:["Sample Student","student@example.test","9876543210","Data Analytics","June"]}))});
  expect(students).toHaveLength(650);
  expect(students[649]?.rowNumber).toBe(651);
 });
 it("handles serial numbers, phone aliases and reordered repeated headers",()=>{
  const students=parseStudentSource("Sheet7",{headers:["Student register"],rows:[
   {rowNumber:2,values:["S.No","Name","Phn no","Email id","Course","Month"]},
   {rowNumber:3,values:["1","Sample A","9876543210","","Data Analytics","June"]},
   {rowNumber:4,values:["Name","Email","Phone","Course","Month"]},
   {rowNumber:5,values:["Sample B","sample@example.test","", "Product Management","July"]},
   {rowNumber:6,values:["NA","NA","NA","",""]},
  ]});
  expect(students.map(r=>[r.rowNumber,r.name,r.phone,r.email])).toEqual([[3,"Sample A","9876543210",""],[5,"Sample B","","sample@example.test"]]);
 });
 it("retains the first data row in the supported headerless format",()=>{
  const rows=parseStudentSource("Sheet7",{headers:["Sample","sample@example.test","9876543210","Data Analytics","June"],rows:[]});
  expect(rows[0]?.rowNumber).toBe(1);
  expect(rows[0]?.name).toBe("Sample");
 });
});
