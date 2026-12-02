// @vitest-environment node
import {describe,it,expect,vi} from "vitest";
vi.mock("@tanstack/react-start",()=>({createMiddleware:()=>({server:(handler:unknown)=>handler})}));
vi.mock("@tanstack/react-start/server",()=>({getRequest:()=>{throw new Error("No request context in unit test");}}));
import {AppError,assertSameOrigin,assertActualBodySize,applySecurityHeaders,toPublicError} from "./backend/security";
import {assertAdmin,assertSelfOrAdmin} from "./backend/guards";
import type {SessionUser} from "./backend/auth";
const member:SessionUser={id:"member1",email:"employee@example.test",fullName:"Example",department:"HR",role:"member",active:true,navPermissions:{shared:true,candidates:false,sheets:false}};
describe("server security controls",()=>{
 it("denies an employee another employee's object and admin functions",()=>{
  expect(()=>assertSelfOrAdmin(member,"member2")).toThrow(AppError);
  expect(()=>assertAdmin(member)).toThrow(AppError);
  expect(()=>assertSelfOrAdmin(member,"member1")).not.toThrow();
  expect(()=>assertSelfOrAdmin({...member,active:false},"member1")).toThrow(AppError);
 });
 it("rejects cross-site writes even without an Origin header",()=>{
  expect(()=>assertSameOrigin(new Request("https://crm.example.test",{method:"POST",headers:{"sec-fetch-site":"cross-site"}}))).toThrow(AppError);
  expect(()=>assertSameOrigin(new Request("https://crm.example.test",{method:"POST",headers:{origin:"https://different.example.test"}}))).toThrow(AppError);
  expect(()=>assertSameOrigin(new Request("https://crm.example.test",{method:"POST",headers:{origin:"https://crm.example.test"}}))).not.toThrow();
 });
 it("checks actual request body size when Content-Length is absent",async()=>{
  const request=new Request("https://crm.example.test",{method:"POST",body:"x".repeat(262145)});
  await expect(assertActualBodySize(request)).rejects.toMatchObject({status:413});
  const allowed=new Request("https://crm.example.test",{method:"POST",body:"abc"});
  await assertActualBodySize(allowed);
  expect(await allowed.text()).toBe("abc");
 });
 it("overrides accidental public caching and adds framing and MIME protections",()=>{
  const result=applySecurityHeaders(new Response("private",{headers:{"cache-control":"public, max-age=3600","content-type":"text/html"}}));
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(result.headers.get("x-frame-options")).toBe("DENY");
  expect(result.headers.get("x-content-type-options")).toBe("nosniff");
  expect(result.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
 });
 it("does not return internal database error text or cause chains",()=>{
  const error=toPublicError(new Error("Database internal secret marker"));
  expect(error.message).toBe("Request failed. Please try again.");
  expect(error.cause).toBeUndefined();
 });
});
