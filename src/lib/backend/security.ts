import { createMiddleware } from "@tanstack/react-start";
import { z } from "zod";

/**
 * OWASP API Security / ASVS helpers shared by every server function.
 *
 * These wrap TanStack Start middleware so each `createServerFn` can declare its
 * own protection (auth, admin, login throttle, mutation CSRF) without relying
 * on client-side route guards. The browser is treated as untrusted: every
 * permission check runs again on the server for every request.
 */

export type AppErrorOptions = {
  cause?: unknown;
};

/** An error whose message is safe to return to the browser. */
export class AppError extends Error {
  readonly status: number;
  readonly expose: boolean;

  constructor(message: string, status = 400, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "AppError";
    this.status = status;
    this.expose = true;
  }
}

const STATUS_BY_MESSAGE: Array<[RegExp, number]> = [
  [/^unauthorized\b/i, 401],
  [/^(forbidden|admin access required)/i, 403],
  [/not found|was not found|could not be found/i, 404],
  [/too many|rate limit|try again in/i, 429],
];

/**
 * Map an internal error to a response the client may see. Unexpected errors are
 * replaced with a generic message so stack traces, driver errors, and internal
 * identifiers never leak (OWASP A05 Security Misconfiguration / A09 Logging).
 */
export function toSafeErrorResponse(error: unknown): Response {
  const status = error instanceof AppError ? error.status : statusFor(error);
  const message = error instanceof AppError ? error.message : safeMessage(error);
  return Response.json({ error: message }, { status });
}

function statusFor(error: unknown): number {
  for (const [pattern, status] of STATUS_BY_MESSAGE) {
    if (pattern.test(messageOf(error))) return status;
  }
  return 400;
}

function safeMessage(error: unknown): string {
  const message = messageOf(error);
  if (!message) return "Request could not be completed";
  for (const [pattern] of STATUS_BY_MESSAGE) {
    if (pattern.test(message)) return message;
  }
  // Validation messages from zod are user-facing and short; anything else is
  // treated as internal and hidden.
  if (
    message.length <= 200 &&
    !/stack|at \w+ \(|mongodb|googleapis|econn|ENOTFOUND/i.test(message)
  ) {
    return message;
  }
  return "Request could not be completed";
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

/** True when the deployment is running in production. */
export function isProduction(): boolean {
  const env = process.env["NODE_ENV"]?.toLowerCase();
  if (env === "production") return true;
  if (env === "test" || env === "development") return false;
  // Without NODE_ENV, treat an https base URL or a platform flag as production.
  return (
    (process.env["APP_BASE_URL"] ?? "").startsWith("https://") ||
    process.env["VERCEL"] === "1" ||
    process.env["RENDER"] === "true"
  );
}

export function assertProductionSafeConfig() {
  if (!isProduction()) return;
  const demo = process.env["DEMO_MODE"];
  if (demo === "1" || demo?.toLowerCase() === "true") {
    throw new AppError("DEMO_MODE must be disabled in production", 500);
  }
  const secret = process.env["AUTH_SECRET"];
  if (!secret || secret.length < 32) {
    throw new AppError("AUTH_SECRET must be at least 32 characters in production", 500);
  }
}

/* -------------------------------------------------------------------------- */
/* Login brute-force protection (OWASP A07 Identification & Auth Failures)     */
/* -------------------------------------------------------------------------- */

type RateEntry = { count: number; resetAt: number };

declare global {
  // eslint-disable-next-line no-var
  var __loginRateState: Map<string, RateEntry> | undefined;
}

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function loginRateState(): Map<string, RateEntry> {
  globalThis.__loginRateState ??= new Map<string, RateEntry>();
  const state = globalThis.__loginRateState;
  // Opportunistic cleanup keeps the map bounded without a timer.
  if (state.size > 5000) {
    const now = Date.now();
    for (const [key, entry] of state) {
      if (entry.resetAt <= now) state.delete(key);
    }
  }
  return state;
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Throttle login attempts per client. Returns the number of seconds to wait,
 * or 0 when the attempt is allowed. A successful login clears the counter.
 */
export function checkLoginRateLimit(request: Request): number {
  const state = loginRateState();
  const key = clientIp(request);
  const now = Date.now();
  const entry = state.get(key);
  if (!entry || entry.resetAt <= now) {
    state.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return 0;
  }
  entry.count += 1;
  if (entry.count > LOGIN_MAX_ATTEMPTS) {
    return Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
  }
  return 0;
}

export function clearLoginRateLimit(request: Request) {
  loginRateState().delete(clientIp(request));
}

/** Higher-level guard used by the login server function. */
export function assertLoginRateLimit(request: Request) {
  const retryAfter = checkLoginRateLimit(request);
  if (retryAfter > 0) {
    throw new AppError(`Too many login attempts. Try again in ${retryAfter}s`, 429);
  }
}

/* -------------------------------------------------------------------------- */
/* Middleware                                                                  */
/* -------------------------------------------------------------------------- */

type Next = (options?: { context?: Record<string, unknown> }) => Promise<unknown>;

/**
 * Reject state-changing requests that are not same-origin. Combined with the
 * SameSite cookie and the framework CSRF middleware this closes cross-site
 * request forgery (OWASP A01 Broken Access Control).
 */
export const requireSameOrigin = createMiddleware({ type: "function" }).server(
  async ({ next, request }) => {
    assertSameOrigin(request);
    return next();
  },
);

export function assertSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return; // Non-browser clients (curl, server-to-server) have no Origin.
  const expected = new URL(request.url).origin;
  const allowed = new Set([expected]);
  const base = process.env["APP_BASE_URL"];
  if (base) {
    try {
      allowed.add(new URL(base).origin);
    } catch {
      /* ignore malformed base URL */
    }
  }
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (host) allowed.add(`${new URL(request.url).protocol}//${host}`);
  if (!allowed.has(origin)) {
    throw new AppError("Cross-origin request rejected", 403);
  }
}

/**
 * Security response headers for every response (OWASP A05). A CSP is added for
 * HTML documents; TanStack Start injects request-specific inline hydration
 * scripts, so CSP must allow those alongside same-origin bundles.
 */
export const securityHeaders = createMiddleware().server(async ({ next }: { next: Next }) => {
  const response = await next();
  return applySecurityHeaders(response as Response);
});

export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  const set = (name: string, value: string) => {
    if (!headers.has(name)) headers.set(name, value);
  };
  set("X-Content-Type-Options", "nosniff");
  set("X-Frame-Options", "DENY");
  set("Referrer-Policy", "strict-origin-when-cross-origin");
  set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  set("Cross-Origin-Opener-Policy", "same-origin");
  set("X-Permitted-Cross-Domain-Policies", "none");
  if (isProduction()) {
    set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  const type = headers.get("content-type") ?? "";
  if (type.includes("text/html") && !headers.has("content-security-policy")) {
    headers.set(
      "content-security-policy",
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self' data:",
        "connect-src 'self'",
        ...(isProduction() ? ["upgrade-insecure-requests"] : []),
      ].join("; "),
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Reject oversized request bodies before they are parsed (OWASP A04/A08). */
const MAX_BODY_BYTES = 256 * 1024;

export function assertBodySize(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) {
    throw new AppError("Request body too large", 413);
  }
}

/**
 * Wraps a server function handler so failures become safe JSON responses and
 * unexpected errors are logged server-side with their stack (OWASP A09).
 */
export function withSecurity<TArgs, TResult>(
  handler: (args: TArgs) => Promise<TResult>,
): (args: TArgs) => Promise<TResult> {
  return async (args: TArgs) => {
    try {
      assertProductionSafeConfig();
      return await handler(args);
    } catch (error) {
      if (!(error instanceof AppError) && !isExpectedError(error)) {
        console.error("[request]", error);
      }
      throw error;
    }
  };
}

function isExpectedError(error: unknown): boolean {
  return STATUS_BY_MESSAGE.some(([pattern]) => pattern.test(messageOf(error)));
}

/* -------------------------------------------------------------------------- */
/* Shared validators                                                           */
/* -------------------------------------------------------------------------- */

/** Tabs that belong to the app and must never be renamed or edited by users. */
export const PROTECTED_SHEET_TABS = ["Candidate Shares", "Company Shares"] as const;

const UNSAFE_SHEET_NAME = /[\\/?*[\]:]/;

export const sheetNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => !UNSAFE_SHEET_NAME.test(value), {
    message: "Sheet name cannot contain \\ / ? * [ ] :",
  });

export const optionalSheetNameSchema = sheetNameSchema.optional();

export function assertEditableSheetName(name: string) {
  const value = name.trim();
  if (!value) throw new AppError("A sheet tab is required");
  if (PROTECTED_SHEET_TABS.some((tab) => tab.toLowerCase() === value.toLowerCase())) {
    throw new AppError("That tab is managed by the portal and cannot be edited", 403);
  }
}

export type SafeSheetReader = (name: string) => Promise<string[]>;

/**
 * Build a validator that only allows tabs that exist in the spreadsheet. Any
 * other name is rejected before a Google API call is made.
 */
export function sheetNameGuard(readTabs: () => Promise<string[]>) {
  let cache: { tabs: string[]; expiresAt: number } | null = null;
  return async (name?: string | null) => {
    const value = name?.trim();
    if (!value) return;
    const now = Date.now();
    if (!cache || cache.expiresAt <= now) {
      cache = { tabs: await readTabs(), expiresAt: now + 5_000 };
    }
    const match = cache.tabs.find((tab) => tab.toLowerCase() === value.toLowerCase());
    if (!match) throw new AppError("That sheet tab was not found", 404);
    return match;
  };
}
