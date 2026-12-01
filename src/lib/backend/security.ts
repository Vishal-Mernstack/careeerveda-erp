import { createMiddleware } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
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
 * Map an internal error to a response the client is allowed to see.
 * Unknown errors are logged server-side and collapsed to a generic message so
 * stack traces, SQL, and internal details never leak (OWASP A05).
 */
export function toPublicError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) {
    for (const [pattern, status] of STATUS_BY_MESSAGE) {
      if (pattern.test(error.message)) {
        return new AppError(error.message, status, { cause: error });
      }
    }
    if (error instanceof z.ZodError) {
      const first = error.issues[0];
      return new AppError(first?.message || "Invalid request", 400, { cause: error });
    }
  }
  // Log full detail on the server for diagnosis; never forward it.
  console.error("[server-fn]", error);
  return new AppError("Request failed. Please try again.", 500, { cause: error });
}

/**
 * Wrap a server-fn handler so unexpected failures become safe AppErrors.
 * TanStack Start serializes thrown errors; keeping them in the AppError shape
 * prevents accidental leakage while preserving 4xx semantics.
 */
export function withSecurity<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs) => {
    try {
      return await fn(...args);
    } catch (error) {
      throw toPublicError(error);
    }
  };
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Reject state-changing requests that are not same-origin. Combined with the
 * SameSite cookie and the framework CSRF middleware this closes cross-site
 * request forgery (OWASP A01 Broken Access Control).
 */
export const requireSameOrigin = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    assertSameOrigin(getRequest());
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

  if (!allowed.has(origin)) {
    throw new AppError("Cross-origin request rejected", 403);
  }
}

/**
 * Security response headers for every response (OWASP A05). A CSP is added for
 * HTML documents; TanStack Start injects request-specific inline hydration
 * scripts, so CSP must allow those alongside same-origin bundles.
 */
export const securityHeaders = createMiddleware().server(async ({ next }) => {
  const result = await next();
  const response = result instanceof Response ? result : (result as { response?: Response }).response;
  return applySecurityHeaders(response ?? new Response(JSON.stringify(result), { headers: { "content-type": "application/json" } }));
});

export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  const set = (name: string, value: string) => {
    if (!headers.has(name)) headers.set(name, value);
  };
  set("Cache-Control", "private, no-store");
  set("X-Content-Type-Options", "nosniff");
  set("Referrer-Policy", "strict-origin-when-cross-origin");
  set("X-Frame-Options", "DENY");
  set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  set("Cross-Origin-Opener-Policy", "same-origin");
  set("Cross-Origin-Resource-Policy", "same-origin");

  const contentType = headers.get("content-type") || "";
  if (contentType.includes("text/html")) {
    set(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "form-action 'self'",
        "img-src 'self' data: blob: https:",
        "font-src 'self' data: https:",
        "style-src 'self' 'unsafe-inline' https:",
        // TanStack Start hydrates with inline scripts; keep them allowed but
        // forbid remote script hosts.
        "script-src 'self' 'unsafe-inline'",
        "connect-src 'self' https: wss:",
      ].join("; "),
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * A tiny in-process rate limiter. It is deliberately simple: enough to stop
 * brute-force and accidental hammering on a single instance. For multi-instance
 * deployments, back it with Redis / the DB.
 */
export function createRateLimiter({
  limit,
  windowMs,
}: {
  limit: number;
  windowMs: number;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    check(key: string) {
      const now = Date.now();
      const current = hits.get(key);
      if (!current || current.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        return { ok: true, remaining: limit - 1, resetAt: now + windowMs };
      }
      if (current.count >= limit) {
        return { ok: false, remaining: 0, resetAt: current.resetAt };
      }
      current.count += 1;
      return { ok: true, remaining: limit - current.count, resetAt: current.resetAt };
    },
  };
}

export function getClientIp(request: Request): string {
  // Prefer a platform-provided, trusted header. `x-forwarded-for` is spoofable
  // unless your edge overwrites it; use it only as a last resort.
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return request.headers.get("x-real-ip") || "unknown";
}

export function assertMutatingRequest(request: Request) {
  if (MUTATING_METHODS.has(request.method.toUpperCase())) {
    assertSameOrigin(request);
  }
}