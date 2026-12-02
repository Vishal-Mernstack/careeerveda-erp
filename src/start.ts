import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { setResponseHeader } from "@tanstack/react-start/server";
import { buildNonceCsp } from "./lib/csp";
import { AppError, assertActualBodySize, assertSameOrigin,isProduction } from "./lib/backend/security";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    // Expected, user-facing failures already carry a safe message and status.
    if (error instanceof AppError) throw error;
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error("[request]",error instanceof Error?error.name:"UnknownError");
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Reject cross-site state changes and oversized bodies before any handler runs.
const requestGuardMiddleware = createMiddleware().server(async ({ next, request }) => {
  if (["POST","PUT","PATCH","DELETE"].includes(request.method.toUpperCase()))assertSameOrigin(request);
  await assertActualBodySize(request);
  return next();
});

// The nonce is created once for each server request, never accepted from a header.
const cspMiddleware=createMiddleware().server(async({next})=>{
 if(!isProduction())return next({context:{cspNonce:null as string|null}});
 const {randomBytes}=await import("node:crypto");
 const nonce=randomBytes(16).toString("base64");
 const reportOnly=process.env["CSP_MODE"]==="report-only";
 setResponseHeader(reportOnly?"Content-Security-Policy-Report-Only":"Content-Security-Policy",buildNonceCsp(nonce));
 return next({context:{cspNonce:nonce as string|null}});
});
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware, requestGuardMiddleware, cspMiddleware, csrfMiddleware],
}));
