import type {CompanyField} from "./company-import";

export type CompanyPermission="view"|"edit";
export type CompanyAccess="admin"|CompanyPermission|"none";
export type CompanyGrant={userId:string;name:string;department:string|null;permission:CompanyPermission;message:string;sharedBy:string;sharedAt:string};
export type CompanyActor={id:string;role:string;active:boolean;department:string|null};
export const COMPANY_WORKFLOW_FIELDS=["status","feedback","interviewDate","interviewTime"] as const;
export const COMPANY_IDENTITY_FIELDS=["company","name","email","phone","registrationNumber","timestamp"] as const;
export function companyAccess(actor:CompanyActor,grants:readonly CompanyGrant[]):CompanyAccess{
 if(!actor.active)return "none";
 if(actor.role==="admin")return "admin";
 if(actor.role!=="member")return "none";
 const matches=grants.filter(g=>g.userId===actor.id&&g.department===actor.department);
 if(matches.length!==1)return "none";
 const permission=matches[0]?.permission;
 return permission==="view"||permission==="edit"?permission:"none";
}
export function canEditCompanyField(access:CompanyAccess,field:CompanyField){
 return access==="admin"||(access==="edit"&&(COMPANY_WORKFLOW_FIELDS as readonly string[]).includes(field));
}
export function visibleCompanyGrants(actor:CompanyActor,grants:readonly CompanyGrant[]):CompanyGrant[]{
 if(!actor.active)return [];
 if(actor.role==="admin")return [...grants];
 if(companyAccess(actor,grants)==="none")return [];
 return grants.filter(g=>g.userId===actor.id&&g.department===actor.department);
}
