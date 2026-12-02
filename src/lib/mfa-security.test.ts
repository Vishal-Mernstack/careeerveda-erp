// @vitest-environment node
import {describe,it,expect} from "vitest";
import {randomBytes} from "node:crypto";
import {encodeBase32,decodeBase32,totpAt,matchTotp,generateTotpSecret,encryptTotp,decryptTotp} from "./backend/totp";
import {buildNonceCsp} from "./csp";
describe("MFA and CSP regression checks",()=>{
 const seed=encodeBase32(Buffer.from("12345678901234567890","ascii"));
 it("matches the RFC 6238 SHA1 test vectors",()=>{
  for(const [seconds,expected] of [[59,"94287082"],[1111111109,"07081804"],[1111111111,"14050471"],[1234567890,"89005924"],[2000000000,"69279037"],[20000000000,"65353130"]] as const){
   expect(totpAt(seed,Math.floor(seconds/30),8)).toBe(expected);
  }
 });
 it("round trips a random 160-bit secret and rejects malformed codes",()=>{
  const bytes=randomBytes(20);expect(decodeBase32(encodeBase32(bytes))).toEqual(bytes);
  const now=1234567890000,step=Math.floor(now/30000),code=totpAt(seed,step);
  expect(matchTotp(seed,code,now)).toBe(step);
  expect(matchTotp(seed,code,now,step)).toBeNull();
  expect(matchTotp(seed,"12345",now)).toBeNull();
  expect(matchTotp(seed,totpAt(seed,step-3),now)).toBeNull();
 });
 it("encrypts authenticator secrets and binds ciphertext to the correct account",()=>{
  const key=randomBytes(32).toString("hex"),secret=generateTotpSecret();
  const value=encryptTotp(secret,"account-a",key);
  expect(value).not.toContain(secret);
  expect(decryptTotp(value,"account-a",key)).toBe(secret);
  expect(()=>decryptTotp(value,"account-b",key)).toThrow();
  expect(()=>decryptTotp(value,"account-a",randomBytes(32).toString("hex"))).toThrow();
  expect(encryptTotp(secret,"account-a",key)).not.toBe(value);
 });
 it("requires an unguessable nonce and prohibits inline event handlers",()=>{
  const nonce=randomBytes(16).toString("base64"),policy=buildNonceCsp(nonce);
  expect(policy).toContain("script-src 'self' 'nonce-"+nonce+"'");
  expect(policy).toContain("script-src-attr 'none'");
  expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(()=>buildNonceCsp("bad; script-src *")).toThrow();
 });
});
