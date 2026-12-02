// Scope: the current tracked checkout, not Git history. Never print detected secret values.
import {execFileSync} from "node:child_process";
import {readFileSync,statSync} from "node:fs";
const files=execFileSync("git",["ls-files","-z"],{encoding:"utf8",maxBuffer:16*1024*1024}).split("\0").filter(Boolean);
const violations=[];
for(const path of files){
 const name=path.split("/").at(-1);
 if(/^\.env(?:\.|$)/i.test(name)&&!/^\.env\.(example|sample|template)$/i.test(name)){violations.push([path,"environment file"]);continue;}
 if(/\.(pem|key|pfx|p12)$/i.test(name)||/(?:service[-_]account|atlas[-_]credentials|[-_]credentials)\.(json|env)$/i.test(name)){violations.push([path,"credential file"]);continue;}
 if(/(?:^|\/)(?:imports?|exports?|private-data)\/.*\.(csv|tsv|xlsx?|json)$/i.test(path)||/(?:sheet9|crm_students|company_applications|mock_interview).*(?:\.csv|\.tsv|\.xlsx|mongo-import\.json|import\.js)$/i.test(name)){violations.push([path,"private data export"]);continue;}
 if(!/\.(?:ts|tsx|js|mjs|cjs|json|ya?ml|md|txt|env)$/i.test(name)||!statSync(path).isFile()||statSync(path).size>8*1024*1024)continue;
 const body=readFileSync(path,"utf8");
 if(/-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(body)&&!path.endsWith("check-repository-security.mjs"))violations.push([path,"private key"]);
 if(/mongodb(?:\+srv)?:\/\/[^:\s/"']+:[^@\s/"']+@[^/\s"']+/i.test(body)&&!/(?:example\.|\.example|\.test|\.invalid|localhost|127\.0\.0\.1|<password>)/i.test(body.match(/mongodb(?:\+srv)?:\/\/[^:\s/"']+:[^@\s/"']+@[^/\s"']+/i)?.[0]??""))violations.push([path,"credential-bearing MongoDB URL"]);
 if(/\b(?:ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,}|AIza[A-Za-z0-9_-]{35}|AKIA[A-Z0-9]{16})\b/.test(body))violations.push([path,"token-like credential"]);
}
if(violations.length){for(const [path,reason] of violations)console.error("Security check:",path,"—",reason);console.error("Remove private files from tracking and rotate exposed credentials. Review Git history separately.");process.exitCode=1;}else console.log("Tracked checkout checks passed. This is not a complete secret scan or history scan.");
