/** Strict script CSP. Inline styles remain allowed for Radix/Recharts layout. */
export function buildNonceCsp(nonce:string){
 if(!/^[A-Za-z0-9+/]{22}==$/.test(nonce))throw new Error("Invalid CSP nonce");
 return [
  "default-src 'self'",
  "base-uri 'none'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'nonce-"+nonce+"'",
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "upgrade-insecure-requests",
 ].join("; ");
}
