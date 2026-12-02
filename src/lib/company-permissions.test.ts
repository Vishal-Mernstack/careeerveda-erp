import {describe,it,expect} from "vitest";
import {companyAccess,canEditCompanyField,visibleCompanyGrants,type CompanyGrant,type CompanyActor} from "./company-permissions";
const employee:CompanyActor={id:"employee-a",role:"member",department:"HR",active:true};
const viewer:CompanyGrant={userId:employee.id,name:"Example employee",department:"HR",permission:"view",message:"Review outcome",sharedBy:"admin-a",sharedAt:"2026-12-02T00:00:00Z"};
const other:CompanyGrant={...viewer,userId:"employee-b",name:"Other employee",message:"Other private instruction",permission:"edit"};
describe("company application record authorization",()=>{
 it("denies unshared, inactive and unrelated users",()=>{
  expect(companyAccess(employee,[])).toBe("none");
  expect(companyAccess(employee,[other])).toBe("none");
  expect(companyAccess({...employee,active:false},[viewer])).toBe("none");
  expect(companyAccess({...employee,role:"unknown"},[viewer])).toBe("none");
 });
 it("denies grants from a previous department or duplicate grants",()=>{
  expect(companyAccess({...employee,department:"Backend"},[viewer])).toBe("none");
  expect(companyAccess(employee,[viewer,{...viewer,permission:"edit"}])).toBe("none");
 });
 it("protects all fields for viewers and limits editors to workflow fields",()=>{
  expect(companyAccess(employee,[viewer])).toBe("view");
  expect(canEditCompanyField("view","feedback")).toBe(false);
  expect(canEditCompanyField("none","status")).toBe(false);
  const access=companyAccess(employee,[{...viewer,permission:"edit"}]);
  expect(access).toBe("edit");
  for(const field of ["status","feedback","interviewDate","interviewTime"] as const)expect(canEditCompanyField(access,field)).toBe(true);
  for(const field of ["name","email","phone","company","registrationNumber","timestamp","resumeRaw","photographRaw"] as const)expect(canEditCompanyField(access,field)).toBe(false);
 });
 it("does not expose other recipients' instructions",()=>{
  expect(visibleCompanyGrants(employee,[viewer,other])).toEqual([viewer]);
  expect(visibleCompanyGrants(employee,[other])).toEqual([]);
  expect(visibleCompanyGrants({...employee,active:false},[viewer,other])).toEqual([]);
 });
 it("allows authorized admin oversight even on legacy records without grants",()=>{
  const admin={...employee,role:"admin"};
  expect(companyAccess(admin,[])).toBe("admin");
  expect(canEditCompanyField("admin","company")).toBe(true);
  expect(visibleCompanyGrants(admin,[viewer,other])).toEqual([viewer,other]);
  expect(companyAccess({...admin,active:false},[viewer])).toBe("none");
 });
});
