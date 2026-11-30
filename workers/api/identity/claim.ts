import { IDENTITY_COOKIE_NAME, type ClaimResponse } from "../../../src/lib/identity-cookies";
import { API_MARKER_HEADER, apiError, jsonResponse, PRIVATE_NO_STORE, type ApiErrorCode, type ExecutionContextLike } from "../http";
import { checkSupabaseAccessToken } from "../jwt";
import { readCookie } from "../page-request";
import { clientIp, withinRateLimit, type RateLimitEnv } from "../rate-limit";
import { SUPABASE_LEGACY_ISSUER } from "../supabase-jwks";
import { verificationKeys } from "../verification-keys";
import type { D1Database } from "../d1";
import { identityCookieHeader, identitySecret, signIdentityCookie, verifyIdentityCookie, type IdentityEnv } from "./cookie";

/**
 * `POST /api/auth/claim` (docs/SUPABASE_EXIT_PLAN.md 5.3, 7.3 step 7).
 *
 * - `{ "access_token": "<Supabase JWT>" }` (a `refresh_token` may ride along and is ignored): an
 *   identity from the retired Supabase project. The signature (pinned ES256 keys, or the legacy
 *   HS256 secret when bound), `iss`, `sub` and `is_anonymous` are checked; `exp` is not, except for
 *   the claim deadline: a token is claimable until CLAIM_WINDOW_SECONDS after it expired. The cookie
 *   carries the token's uid. Nothing is sent to Supabase; a refused token is 401 token_invalid and
 *   the browser then claims `{}`.
 * - `{}`: a new user. A request that already has a valid cookie keeps it; otherwise the Worker makes
 *   the uid.
 */

export type ClaimEnv = IdentityEnv & RateLimitEnv & { DB?: D1Database };

/** Plan 5.3 "claim 기한을 둔다(예: 180일)", read as: until 180 days after the token's `exp`. */
export const CLAIM_WINDOW_SECONDS = 180 * 86_400;
const MAX_BODY_BYTES = 9 * 1024;
/** Supabase refresh tokens are short random strings; the cap only bounds what is read. */
export const MAX_REFRESH_TOKEN_LENGTH = 1024;

type Outcome = { response: Response; code: string };

function log(status: number, code: string): void {
  // Never log tokens, uids or bodies (STEP1_DESIGN 4.5).
  console.log(`api POST auth.claim ${status} ${code}`);
}

type ClaimBody = { ok: true; token: string | null } | { ok: false; code: ApiErrorCode };

async function readBody(request: Request): Promise<ClaimBody> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) return { ok: false, code: "invalid" };
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, code: "too_large" };
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, code: "invalid" };
  }
  if (text.length > MAX_BODY_BYTES) return { ok: false, code: "too_large" };
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, code: "invalid" };
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, code: "invalid" };
  const keys = Object.keys(body);
  if (keys.some((key) => key !== "access_token" && key !== "refresh_token")) return { ok: false, code: "invalid" };
  const token = (body as { access_token?: unknown }).access_token;
  const refresh = (body as { refresh_token?: unknown }).refresh_token;
  const hasRefresh = refresh !== undefined && refresh !== null;
  if (token === undefined || token === null) {
    // A refresh token rides along with the access token it belongs to, never alone.
    return hasRefresh ? { ok: false, code: "invalid" } : { ok: true, token: null };
  }
  if (typeof token !== "string" || token.length === 0) return { ok: false, code: "invalid" };
  if (hasRefresh && (typeof refresh !== "string" || refresh.length === 0 || refresh.length > MAX_REFRESH_TOKEN_LENGTH)) return { ok: false, code: "invalid" };
  return { ok: true, token };
}

/** Same rule as router.ts isCrossSiteWrite (copied: router.ts imports this module). */
function isCrossSite(request: Request, url: URL): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") return true;
  const origin = request.headers.get("origin");
  return origin !== null && origin !== url.origin;
}

async function respond(url: URL, secret: string, uid: string, created: boolean, now: number): Promise<Response> {
  const body: ClaimResponse = { v: 1, uid, created, session: null };
  const response = jsonResponse(body);
  response.headers.append("Set-Cookie", identityCookieHeader(await signIdentityCookie(secret, uid, now), url.protocol === "https:"));
  return response;
}

async function claimWithToken(
  token: string,
  env: ClaimEnv,
  ctx: ExecutionContextLike,
  now: number,
): Promise<{ ok: true; uid: string } | { ok: false; code: ApiErrorCode }> {
  const keys = await verificationKeys(env, ctx);
  const check = await checkSupabaseAccessToken(token, {
    issuer: SUPABASE_LEGACY_ISSUER,
    now,
    pinnedKeys: keys.pinned,
    revokedKids: keys.revoked,
    ignoreExpiry: true,
    legacyHs256Secret: env.API_SUPABASE_LEGACY_JWT_SECRET || undefined,
  });
  if (!check.ok) return { ok: false, code: "token_invalid" };
  if (check.user.expiresAt + CLAIM_WINDOW_SECONDS <= now) return { ok: false, code: "token_invalid" };
  if (!check.user.isAnonymous) return { ok: false, code: "forbidden" };
  return { ok: true, uid: check.user.userId };
}

async function claim(request: Request, env: ClaimEnv, ctx: ExecutionContextLike, url: URL): Promise<Outcome> {
  if (request.method === "OPTIONS") {
    return { response: new Response(null, { status: 204, headers: { Allow: "OPTIONS, POST", [API_MARKER_HEADER]: "1", "Cache-Control": PRIVATE_NO_STORE } }), code: "options" };
  }
  if (request.method !== "POST") return { response: apiError("method_not_allowed", { Allow: "OPTIONS, POST" }), code: "method_not_allowed" };
  if (isCrossSite(request, url)) return { response: apiError("cross_site"), code: "cross_site" };
  const secret = identitySecret(env);
  if (!secret) return { response: apiError("unavailable"), code: "no_secret" };

  // Claims count per client IP on the write budget.
  const ip = clientIp(request);
  if (!(await withinRateLimit(env, "user", ip === null ? null : `claim:${ip}`))) {
    return { response: apiError("rate_limited"), code: "rate_limited" };
  }
  const body = await readBody(request);
  if (!body.ok) return { response: apiError(body.code), code: body.code };
  const now = Math.floor(Date.now() / 1000);

  if (body.token !== null) {
    const claimed = await claimWithToken(body.token, env, ctx, now);
    if (!claimed.ok) return { response: apiError(claimed.code), code: claimed.code };
    return { response: await respond(url, secret, claimed.uid, false, now), code: "claimed" };
  }

  const existing = await verifyIdentityCookie(secret, readCookie(request, IDENTITY_COOKIE_NAME), now);
  if (existing.ok) return { response: await respond(url, secret, existing.uid, false, now), code: "kept" };
  return { response: await respond(url, secret, crypto.randomUUID(), true, now), code: "minted" };
}

export async function handleIdentityClaim(request: Request, env: ClaimEnv, ctx: ExecutionContextLike, url: URL): Promise<Response> {
  let outcome: Outcome;
  try {
    outcome = await claim(request, env, ctx, url);
  } catch {
    log(503, "exception");
    return apiError("unavailable");
  }
  if (outcome.response.status >= 300 || outcome.code !== "claimed") log(outcome.response.status, outcome.code);
  return outcome.response;
}
