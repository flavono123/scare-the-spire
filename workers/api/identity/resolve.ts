import { IDENTITY_COOKIE_NAME } from "../../../src/lib/identity-cookies";
import { readCookie } from "../page-request";
import type { ApiErrorCode } from "../http";
import { identityCookieHeader, identitySecret, signIdentityCookie, verifyIdentityCookie, type IdentityEnv } from "./cookie";

/**
 * Who sends an /api/me or /api/write request (plan 5.3): the signed `slseoun_id` cookie names the
 * uid. Without a valid cookie the answer is `identity_required` (the browser claims and retries
 * once); without the cookie secret, `unavailable`.
 */

export type RequestUser = {
  userId: string;
  expiresAt: number;
};

export type IdentityResolution =
  | { ok: true; user: RequestUser; setCookies: string[] }
  | { ok: false; code: ApiErrorCode; setCookies: string[] };

export async function resolveRequestIdentity(request: Request, env: IdentityEnv, url: URL): Promise<IdentityResolution> {
  const secret = identitySecret(env);
  if (!secret) return { ok: false, code: "unavailable", setCookies: [] };
  const now = Math.floor(Date.now() / 1000);
  const cookie = await verifyIdentityCookie(secret, readCookie(request, IDENTITY_COOKIE_NAME), now);
  if (!cookie.ok) return { ok: false, code: "identity_required", setCookies: [] };
  const setCookies = cookie.renew ? [identityCookieHeader(await signIdentityCookie(secret, cookie.uid, now), url.protocol === "https:")] : [];
  return { ok: true, user: { userId: cookie.uid, expiresAt: cookie.expiresAt }, setCookies };
}
