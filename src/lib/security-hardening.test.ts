import {describe,it,expect} from "vitest";
import {canEditMockField,maskMockCells,mockCandidateAccess,mockWorkflowError,type MockAssignment} from "./mock-workflow";
import {memberPassword} from "./member-password";
const hr={id:"hr1",role:"member",department:"HR",active:true};
const backend={id:"be1",role:"member",department:"Backend",active:true};
const admin={id:"a1",role:"admin",department:null,active:true};
const grants:MockAssignment[]=[{userId:"hr1",name:"HR",department:"HR",permission:"edit",assignedBy:"a1",assignedAt:"2026-01-01"},{userId:"be1",name:"Backend",department:"Backend",permission:"edit",assignedBy:"a1",assignedAt:"2026-01-01"}];
describe("privacy and field authorization",()=>{
 it("denies unrelated users and inactive recipients",()=>{
  expect(mockCandidateAccess({...hr,id:"unrelated"},grants,"none",true)).toBe("none");
  expect(mockCandidateAccess({...hr,id:"unrelated"},grants,"edit")).toBe("none");
  expect(mockCandidateAccess(hr,[],"view")).toBe("none");
  expect(mockCandidateAccess({...hr,department:"Backend"},grants,"edit")).toBe("none");
  expect(mockCandidateAccess(hr,[{...grants[0]!,permission:"view"}],"edit")).toBe("view");
  expect(mockCandidateAccess({...hr,active:false},grants,"edit")).toBe("none");
 });
 it("keeps identity fields admin-only and separates calling and feedback edits",()=>{
  expect(canEditMockField(hr,grants,"email")).toBe(false);
  expect(canEditMockField(backend,grants,"name")).toBe(false);
  expect(canEditMockField(admin,grants,"email")).toBe(true);
  expect(canEditMockField(hr,grants,"callingRemark")).toBe(false);
  expect(canEditMockField(backend,grants,"callingRemark")).toBe(true);
  expect(canEditMockField(hr,grants,"feedback")).toBe(true);
  expect(canEditMockField(backend,grants,"feedback")).toBe(false);
  expect(mockWorkflowError(hr,grants,"Scheduled","Scheduled",["callingRemark"],"")).not.toBeNull();
  expect(mockWorkflowError(backend,grants,"Scheduled","Scheduled",["email"],"")).not.toBeNull();
 });
 it("masks department fields before serializing and never mutates storage",()=>{
  const row=Array.from({length:16},(_,i)=>"field"+i);
  expect(maskMockCells(hr,row)[9]).toBe("");
  expect(maskMockCells(hr,row)[14]).toBe("field14");
  expect(maskMockCells(backend,row)[14]).toBe("");
  expect(maskMockCells(backend,row)[9]).toBe("field9");
  expect(maskMockCells(admin,row)).toEqual(row);
  expect(row[14]).toBe("field14");
 });
 it("enforces password length and bcrypt byte bounds",()=>{
  expect(memberPassword.safeParse("Abc123").success).toBe(false);
  expect(memberPassword.safeParse("Aa7!"+"é".repeat(36)).success).toBe(false);
  expect(memberPassword.safeParse("Aa7!some-long-password").success).toBe(true);
 });
});
