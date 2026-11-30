/** Response helpers shared by every /api endpoint (docs/supabase-exit/STEP1_DESIGN.md 4.2). */

export type ExecutionContextLike = {
  waitUntil(promise: Promise<unknown>): void;
};

/**
 * Every router response carries this header. A /api response without it came
 * from a Worker with no router or a Cloudflare error page, and clients treat it
 * as unavailable.
 */
export const API_MARKER_HEADER = "X-Slseoun-Api";

export const PRIVATE_NO_STORE = "private, no-store";

export type ApiErrorCode =
  | "invalid"
  | "token_expired"
  | "token_invalid"
  /** No valid `slseoun_id` cookie; the browser claims and retries once. */
  | "identity_required"
  | "forbidden"
  | "cross_site"
  | "not_found"
  | "method_not_allowed"
  | "too_large"
  | "check_violation"
  | "duplicate"
  | "rate_limited"
  | "unavailable"
  | "auth_unavailable";


const ERROR_STATUS: Record<ApiErrorCode, number> = {
  invalid: 400,
  token_expired: 401,
  token_invalid: 401,
  identity_required: 401,
  forbidden: 403,
  cross_site: 403,
  not_found: 404,
  method_not_allowed: 405,
  too_large: 413,
  check_violation: 422,
  duplicate: 422,
  rate_limited: 429,
  unavailable: 503,
  auth_unavailable: 503,
};

export const RETRY_AFTER_SECONDS = 30;

export function jsonResponse(
  body: unknown,
  init: { status?: number; cacheControl?: string; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", init.cacheControl ?? PRIVATE_NO_STORE);
  headers.set("X-Robots-Tag", "noindex");
  headers.set(API_MARKER_HEADER, "1");
  return new Response(JSON.stringify(body), { status: init.status ?? 200, headers });
}

export function apiError(code: ApiErrorCode, headers: Record<string, string> = {}): Response {
  const status = ERROR_STATUS[code];
  const extra = status === 503 || status === 429
    ? { "Retry-After": String(RETRY_AFTER_SECONDS), ...headers }
    : headers;
  return jsonResponse({ error: code }, { status, headers: extra });
}

/** A path under the router with no route (the 409 every client reads as unavailable). */
export function noRouteResponse(): Response {
  return jsonResponse({ error: "surface_legacy", reason: "no_route" }, { status: 409 });
}

/** HEAD answers carry the GET headers without a body. */
export function withoutBody(response: Response): Response {
  return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/**
 * Stored text as the response body, unparsed and not wrapped in JSON (the run raw file, R3r in
 * docs/supabase-exit/D1_SCHEMA_DESIGN.md 4.4). An empty body means no such row in this env.
 */
export function textResponse(body: BodyInit | null, env: string): Response {
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": PRIVATE_NO_STORE,
      "X-Robots-Tag": "noindex",
      "X-Slseoun-Api-Env": env,
      [API_MARKER_HEADER]: "1",
    },
  });
}
