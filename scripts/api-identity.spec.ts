/**
 * Identity in the Worker after step 7 (docs/SUPABASE_EXIT_PLAN.md 5.3, 7.3): the signed cookie,
 * POST /api/auth/claim (a token of the retired Supabase project, verified with keys from D1 and never
 * fetched; `{}` mints a uid), and request identity from the cookie alone. No network call is allowed.
 * Usage: tsx scripts/api-identity.spec.ts
 */
import assert from "node:assert/strict";

import type { D1Database, D1PreparedStatement, D1Result } from "../workers/api/d1";
import { CLAIM_WINDOW_SECONDS, MAX_REFRESH_TOKEN_LENGTH } from "../workers/api/identity/claim";
import {
  IDENTITY_COOKIE_MAX_AGE_SECONDS,
  IDENTITY_COOKIE_RENEW_AFTER_SECONDS,
  identityCookieHeader,
  identitySecret,
  signIdentityCookie,
  verifyIdentityCookie,
} from "../workers/api/identity/cookie";
import { resetJwtCachesForTest } from "../workers/api/jwt";
import { SUPABASE_LEGACY_ISSUER } from "../workers/api/supabase-jwks";
import { resetVerificationKeysForTest, VERIFICATION_KEYS_SQL } from "../workers/api/verification-keys";
import mainWorker from "../workers/main-worker";

const ORIGIN = "https://testbed.example.workers.dev";
const SECRET = "spec-identity-secret-0123456789abcdef";
const LEGACY_SECRET = "spec-legacy-jwt-secret";
const USER = "4f1c2a7e-9b3d-4c5e-8f60-1a2b3c4d5e6f";
const OTHER = "0a0b0c0d-1111-4222-8333-444455556666";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const segment = (value: unknown) => base64Url(new TextEncoder().encode(JSON.stringify(value)));

function claims(overrides: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return { iss: SUPABASE_LEGACY_ISSUER, sub: USER, aud: "authenticated", role: "authenticated", exp: now + 3600, iat: now, is_anonymous: true, ...overrides };
}

async function makeSigner(kid: string) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const es256 = async (overrides: Record<string, unknown> = {}) => {
    const input = `${segment({ alg: "ES256", kid, typ: "JWT" })}.${segment(claims(overrides))}`;
    const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(input)));
    return `${input}.${base64Url(signature)}`;
  };
  return { row: { kid, x: publicJwk.x, y: publicJwk.y, revoked_at: null as string | null }, es256 };
}

async function hs256(secret: string, overrides: Record<string, unknown> = {}) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const input = `${segment({ alg: "HS256", typ: "JWT" })}.${segment(claims(overrides))}`;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(input)));
  return `${input}.${base64Url(signature)}`;
}

/** api_verification_keys, runtime_flags and an empty answer for any other read. */
class FakeD1 implements D1Database {
  flags = new Map<string, string>();
  keys: Record<string, unknown>[] = [];
  queries: string[] = [];

  prepare(query: string): D1PreparedStatement {
    let params: unknown[] = [];
    const exec = async (): Promise<D1Result<Record<string, unknown>>> => {
      this.queries.push(query);
      if (query === VERIFICATION_KEYS_SQL) return { success: true, results: this.keys };
      if (query === "SELECT value FROM runtime_flags WHERE key = ?1") {
        const value = this.flags.get(String(params[0]));
        return { success: true, results: value === undefined ? [] : [{ value }] };
      }
      return { success: true, results: [] };
    };
    const statement: D1PreparedStatement = {
      bind: (...values: unknown[]) => {
        params = values;
        return statement;
      },
      all: exec as D1PreparedStatement["all"],
      first: async () => ((await exec()).results[0] ?? null) as never,
      run: exec as D1PreparedStatement["run"],
    };
    return statement;
  }

  async batch<T>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    return Promise.all(statements.map((statement) => statement.all<T>()));
  }
}

class Limiter {
  keys: string[] = [];
  allow = true;
  async limit({ key }: { key: string }) {
    this.keys.push(key);
    return { success: this.allow };
  }
}

const ctx = { waitUntil() {} };

function cookieValue(response: Response, name: string): string | null {
  const header = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));
  return header ? header.slice(name.length + 1).split(";")[0] : null;
}

async function main() {
  const realFetch = globalThis.fetch;
  const fetches: string[] = [];
  globalThis.fetch = (async (input: Request | string | URL) => {
    fetches.push(String(input instanceof Request ? input.url : input));
    throw new TypeError("no network");
  }) as typeof fetch;
  const now = () => Math.floor(Date.now() / 1000);
  const signer = await makeSigner("spec-kid");

  // --- 1. Cookie sign / verify / expiry / tamper ---------------------------------
  {
    const t = 1_800_000_000;
    const value = await signIdentityCookie(SECRET, USER.toUpperCase(), t);
    assert.match(value, /^v1\.[0-9a-f-]{36}\.\d+\.[A-Za-z0-9_-]{43}$/);
    assert.deepEqual(await verifyIdentityCookie(SECRET, value, t), {
      ok: true, uid: USER, issuedAt: t, expiresAt: t + IDENTITY_COOKIE_MAX_AGE_SECONDS, renew: false,
    }, "uid is stored lower case");

    const [version, uid, issued, signature] = value.split(".");
    const flip = (text: string, index: number) => text.slice(0, index) + (text[index] === "a" ? "b" : "a") + text.slice(index + 1);
    assert.deepEqual(await verifyIdentityCookie(SECRET, [version, OTHER, issued, signature].join("."), t), { ok: false, reason: "bad_signature" }, "other uid");
    assert.deepEqual(await verifyIdentityCookie(SECRET, [version, uid, String(t + 1), signature].join("."), t), { ok: false, reason: "bad_signature" }, "other issue time");
    assert.deepEqual(await verifyIdentityCookie(SECRET, [version, uid, issued, flip(signature, 5)].join("."), t), { ok: false, reason: "bad_signature" }, "flipped signature");
    assert.deepEqual(await verifyIdentityCookie(`${SECRET}x`, value, t), { ok: false, reason: "bad_signature" }, "other secret");
    assert.deepEqual(await verifyIdentityCookie(SECRET, null, t), { ok: false, reason: "missing" });
    for (const bad of ["", "garbage", `v2.${uid}.${issued}.${signature}`, `v1.${uid.toUpperCase()}.${issued}.${signature}`, `v1.${uid}.-1.${signature}`, `v1.${uid}.${issued}.${signature}.x`, `v1.${uid}.${issued}.${signature.slice(0, 20)}`]) {
      const result = await verifyIdentityCookie(SECRET, bad, t);
      assert.equal(result.ok, false, bad);
    }

    const renewAt = t + IDENTITY_COOKIE_RENEW_AFTER_SECONDS;
    assert.equal((await verifyIdentityCookie(SECRET, value, renewAt - 1) as { renew: boolean }).renew, false);
    assert.equal((await verifyIdentityCookie(SECRET, value, renewAt) as { renew: boolean }).renew, true, "renewed after 7 days");
    assert.equal((await verifyIdentityCookie(SECRET, value, t + IDENTITY_COOKIE_MAX_AGE_SECONDS - 1)).ok, true);
    assert.deepEqual(await verifyIdentityCookie(SECRET, value, t + IDENTITY_COOKIE_MAX_AGE_SECONDS), { ok: false, reason: "expired" }, "400 days");
    assert.equal((await verifyIdentityCookie(SECRET, await signIdentityCookie(SECRET, USER, t + 299), t)).ok, true, "clock skew");
    assert.deepEqual(await verifyIdentityCookie(SECRET, await signIdentityCookie(SECRET, USER, t + 301), t), { ok: false, reason: "expired" }, "issued in the future");
    await assert.rejects(() => signIdentityCookie(SECRET, "not-a-uuid", t));

    assert.equal(identitySecret({}), null);
    assert.equal(identitySecret({ API_IDENTITY_SECRET: "short" }), null, "a short secret is no secret");
    assert.equal(identitySecret({ API_IDENTITY_SECRET: SECRET }), SECRET);

    assert.equal(identityCookieHeader("v", true), `slseoun_id=v; Path=/api/; Max-Age=${IDENTITY_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax; Secure`);
    assert.equal(identityCookieHeader("v", false), `slseoun_id=v; Path=/api/; Max-Age=${IDENTITY_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax`);
  }

  const db = new FakeD1();
  db.keys = [signer.row];
  const writeLimiter = new Limiter();
  const baseEnv: Record<string, unknown> = {
    API_DATA_ENV: "development",
    DB: db,
    API_WRITE_LIMITER: writeLimiter,
    API_IDENTITY_SECRET: SECRET,
    ASSETS: { fetch: async () => new Response("<!DOCTYPE html><html><head></head><body>page</body></html>", { headers: { "content-type": "text/html; charset=utf-8" } }) },
    PATCH_WORKER: { fetch: async () => new Response("patch") },
  };
  const reset = () => {
    resetJwtCachesForTest();
    resetVerificationKeysForTest();
  };
  const claim = async (body: unknown, headers: Record<string, string> = {}, env: Record<string, unknown> = baseEnv, method = "POST") => {
    const request = new Request(`${ORIGIN}/api/auth/claim`, {
      method,
      headers: { "content-type": "application/json", origin: ORIGIN, "sec-fetch-site": "same-origin", ...headers },
      body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    });
    const response = await mainWorker.fetch(request, env as never, ctx);
    const text = await response.text();
    return { response, status: response.status, body: (text ? JSON.parse(text) : null) as Record<string, unknown> };
  };
  const cookieUid = async (response: Response) => {
    const result = await verifyIdentityCookie(SECRET, cookieValue(response, "slseoun_id"), now());
    return result.ok ? result.uid : null;
  };

  // --- 2. Claim with a token of the retired Supabase project -----------------------
  reset();
  {
    const token = await signer.es256();
    const first = await claim({ access_token: token });
    assert.deepEqual([first.status, first.body], [200, { v: 1, uid: USER, created: false, session: null }]);
    assert.equal(await cookieUid(first.response), USER, "cookie carries the token's uid");
    assert.deepEqual(first.response.headers.getSetCookie().map((cookie) => cookie.split("=")[0]), ["slseoun_id"], "no slseoun_idm signal any more");
    assert.match(first.response.headers.getSetCookie()[0], /^slseoun_id=[^;]+; Path=\/api\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
    assert.equal(first.response.headers.get("cache-control"), "private, no-store");

    const withRefresh = await claim({ access_token: token, refresh_token: "r-token" });
    assert.deepEqual([withRefresh.status, withRefresh.body.uid], [200, USER], "a refresh token riding along is ignored");

    const expired = await claim({ access_token: await signer.es256({ exp: now() - 3600, iat: now() - 7200 }) });
    assert.deepEqual([expired.status, expired.body.uid], [200, USER], "expiry is ignored inside the claim window");

    const pastWindow = await claim({ access_token: await signer.es256({ exp: now() - CLAIM_WINDOW_SECONDS - 60, iat: now() - CLAIM_WINDOW_SECONDS - 3660 }), refresh_token: "r-token" });
    assert.deepEqual([pastWindow.status, pastWindow.body.error], [401, "token_invalid"], "past the window: no refresh on Supabase, token_invalid");
    assert.equal(pastWindow.response.headers.getSetCookie().length, 0);

    const wrongIssuer = await claim({ access_token: await signer.es256({ iss: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co/auth/v1" }) });
    assert.deepEqual([wrongIssuer.status, wrongIssuer.body.error], [401, "token_invalid"]);
    const tampered = token.slice(0, -4) + (token.endsWith("AAAA") ? "BBBB" : "AAAA");
    assert.equal((await claim({ access_token: tampered })).status, 401, "bad signature");
    const notAnonymous = await claim({ access_token: await signer.es256({ is_anonymous: false }) });
    assert.deepEqual([notAnonymous.status, notAnonymous.body.error], [403, "forbidden"]);

    const stranger = await makeSigner("unknown-kid");
    const unknown = await claim({ access_token: await stranger.es256() });
    assert.deepEqual([unknown.status, unknown.body.error], [401, "token_invalid"], "an unknown kid is refused, not fetched");

    db.keys = [{ ...signer.row, revoked_at: "2026-11-30T00:00:00Z" }];
    reset();
    assert.equal((await claim({ access_token: token })).status, 401, "a revoked kid is refused");
    db.keys = [signer.row];
    reset();

    const legacyToken = await hs256(LEGACY_SECRET, { exp: now() - 86_400 });
    assert.equal((await claim({ access_token: legacyToken })).status, 401, "HS256 without the legacy secret");
    const legacyEnv = { ...baseEnv, API_SUPABASE_LEGACY_JWT_SECRET: LEGACY_SECRET };
    const legacy = await claim({ access_token: legacyToken }, {}, legacyEnv);
    assert.deepEqual([legacy.status, legacy.body.uid], [200, USER], "HS256 with the legacy secret");
    assert.equal((await claim({ access_token: await hs256("wrong-secret") }, {}, legacyEnv)).status, 401);

    db.flags.set("identity.mode", "token");
    assert.equal((await claim({ access_token: token })).status, 200, "a leftover identity.mode row changes nothing");
    db.flags.clear();
  }

  // --- 3. Claim: body, method, origin, rate limit, config -----------------------------
  {
    const token = await signer.es256();
    for (const body of ["not json", "[]", { access_token: 1 }, { access_token: "" }, { refresh_token: "r" }, { access_token: token, refresh_token: "x".repeat(MAX_REFRESH_TOKEN_LENGTH + 1) }, { access_token: token, extra: 1 }]) {
      assert.equal((await claim(body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await claim({ access_token: "x".repeat(10_000) })).status, 413);
    assert.equal((await claim({}, { "content-type": "text/plain" })).status, 400);
    const get = await claim(null, {}, baseEnv, "GET");
    assert.deepEqual([get.status, get.response.headers.get("allow")], [405, "OPTIONS, POST"]);
    assert.equal((await claim(null, {}, baseEnv, "OPTIONS")).status, 204);
    assert.deepEqual([(await claim({}, { "sec-fetch-site": "cross-site" })).status], [403]);

    writeLimiter.keys.length = 0;
    writeLimiter.allow = false;
    const limited = await claim({ access_token: token }, { "cf-connecting-ip": "203.0.113.9" });
    assert.deepEqual([limited.status, limited.response.headers.get("retry-after")], [429, "30"]);
    assert.deepEqual(writeLimiter.keys, ["user:claim:203.0.113.9"], "counted per client IP");
    writeLimiter.allow = true;

    const noSecret = await claim({}, {}, { ...baseEnv, API_IDENTITY_SECRET: undefined });
    assert.deepEqual([noSecret.status, noSecret.body.error], [503, "unavailable"]);
  }

  // --- 4. Claim {}: a Worker-made uid, or the cookie kept -----------------------------
  {
    const created = await claim({});
    assert.equal(created.status, 200);
    assert.equal(created.body.created, true);
    assert.equal(created.body.session, null);
    assert.match(String(created.body.uid), UUID);
    assert.equal(await cookieUid(created.response), created.body.uid);
    const cookie = cookieValue(created.response, "slseoun_id");
    const kept = await claim({}, { cookie: `slseoun_id=${cookie}` });
    assert.deepEqual(kept.body, { v: 1, uid: created.body.uid, created: false, session: null }, "a valid cookie is kept");
    const tampered = await claim({}, { cookie: `slseoun_id=${cookie}x` });
    assert.notEqual(tampered.body.uid, created.body.uid, "a bad cookie gets a new uid");
  }

  // --- 5. Request identity: the cookie alone -------------------------------------------
  {
    const me = (headers: Record<string, string>, env: Record<string, unknown> = baseEnv) =>
      mainWorker.fetch(new Request(`${ORIGIN}/api/me/mailbox`, { headers }), env as never, ctx);
    const cookie = await signIdentityCookie(SECRET, USER);
    const ok = await me({ cookie: `slseoun_id=${cookie}` });
    assert.deepEqual([ok.status, await ok.json()], [200, { v: 1, env: "development", unseen: false }]);
    assert.equal(ok.headers.getSetCookie().length, 0, "a fresh cookie is not renewed");

    const old = await signIdentityCookie(SECRET, USER, now() - IDENTITY_COOKIE_RENEW_AFTER_SECONDS - 10);
    const renewed = await me({ cookie: `slseoun_id=${old}` });
    assert.equal(renewed.status, 200);
    const fresh = await verifyIdentityCookie(SECRET, cookieValue(renewed, "slseoun_id"), now());
    assert.ok(fresh.ok && fresh.uid === USER && !fresh.renew, "an old cookie is renewed on use");

    const missing = await me({});
    assert.deepEqual([missing.status, (await missing.json()).error], [401, "identity_required"]);
    const bearer = await me({ authorization: `Bearer ${await signer.es256()}` });
    assert.deepEqual([bearer.status, (await bearer.json()).error], [401, "identity_required"], "a Supabase bearer token is no identity");
    const noSecret = await me({ cookie: `slseoun_id=${cookie}` }, { ...baseEnv, API_IDENTITY_SECRET: undefined });
    assert.deepEqual([noSecret.status, (await noSecret.json()).error], [503, "unavailable"]);
  }

  // --- 6. Pages carry no flag or identity-mode cookie ----------------------------------
  {
    const page = await mainWorker.fetch(new Request(`${ORIGIN}/sts2`), baseEnv as never, ctx);
    assert.deepEqual(page.headers.getSetCookie().filter((cookie) => /^slseoun_(rf|idm)=/.test(cookie)), []);
  }

  assert.deepEqual(fetches, [], "nothing reached the network");
  globalThis.fetch = realFetch;
  console.log("api-identity spec passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
