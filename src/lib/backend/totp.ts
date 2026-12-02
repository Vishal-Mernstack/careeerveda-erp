// RFC 4226 / 6238, SHA-1, six digits, 30-second steps.
// Node-only; import dynamically from authentication server handlers.
import {createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from "node:crypto";

const alphabet="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function encodeBase32(bytes:Uint8Array){
 let bits=0,value=0,out="";
 for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}
 if(bits)out+=alphabet[(value<<(5-bits))&31];
 return out;
}
export function decodeBase32(secret:string){
 let bits=0,value=0;const bytes:number[]=[];
 for(const char of secret.toUpperCase().replace(/=+$/,"")){
  const index=alphabet.indexOf(char);if(index<0)throw new Error("Invalid authenticator secret");
  value=(value<<5)|index;bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
 }
 return Buffer.from(bytes);
}
export function totpAt(secret:string,step:number,digits=6){
 if(!Number.isSafeInteger(step)||step<0||![6,8].includes(digits))throw new Error("Invalid TOTP parameters");
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const hash=createHmac("sha1",decodeBase32(secret)).update(counter).digest();
 const offset=hash[hash.length-1]!&15;
 return ((hash.readUInt32BE(offset)&0x7fffffff)%10**digits).toString().padStart(digits,"0");
}
export function matchTotp(secret:string,code:string,now=Date.now(),lastStep=-1):number|null{
 if(!/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000),provided=Buffer.from(code);
 for(const candidate of [step,step-1,step+1]){
  if(candidate<=lastStep||candidate<0)continue;
  if(timingSafeEqual(provided,Buffer.from(totpAt(secret,candidate))))return candidate;
 }
 return null;
}
export function generateTotpSecret(){return encodeBase32(randomBytes(20));}
function key(hex:string){
 if(!/^[a-f0-9]{64}$/i.test(hex))throw new Error("MFA_ENCRYPTION_KEY must be 32 random bytes encoded as hex");
 return Buffer.from(hex,"hex");
}
export function encryptTotp(secret:string,userId:string,keyHex:string){
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key(keyHex),iv);
 cipher.setAAD(Buffer.from("careerveda-totp-v1:"+userId));
 const body=Buffer.concat([cipher.update(secret,"utf8"),cipher.final()]);
 return [iv,cipher.getAuthTag(),body].map(b=>b.toString("base64url")).join(".");
}
export function decryptTotp(value:string,userId:string,keyHex:string){
 const parts=value.split(".");
 if(parts.length!==3)throw new Error("Invalid encrypted authenticator");
 const [iv,tag,body]=parts.map(p=>Buffer.from(p,"base64url"));
 if(!iv||iv.length!==12||!tag||tag.length!==16||!body||body.length>128)throw new Error("Invalid encrypted authenticator");
 const decipher=createDecipheriv("aes-256-gcm",key(keyHex),iv);
 decipher.setAAD(Buffer.from("careerveda-totp-v1:"+userId));
 decipher.setAuthTag(tag);
 return Buffer.concat([decipher.update(body),decipher.final()]).toString("utf8");
}
