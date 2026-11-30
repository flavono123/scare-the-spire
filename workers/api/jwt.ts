import { PINNED_SUPABASE_JWKS, type SupabaseJwk } from "./supabase-jwks";

/**
 * Verifies an access token of the retired Supabase project (ES256 with the pinned
 * keys, or HS256 with the legacy secret) for `POST /api/auth/claim`
 * (docs/SUPABASE_EXIT_PLAN.md 5.3). Never fetches anything: a `kid` that is not
 * pinned is refused.
 */

export type VerifiedSupabaseUser = {
  userId: string;
  isAnonymous: boolean;
  expiresAt: number;
};

export type TokenRejection = "expired" | "invalid";

export type TokenCheck =
  | { ok: true; user: VerifiedSupabaseUser }
  | { ok: false; reason: TokenRejection };

export type JwtVerifyOptions = {
  /** `iss` the token must carry (supabase-jwks.ts SUPABASE_LEGACY_ISSUER). */
  issuer: string;
  /** Unix seconds; tests pin it. */
  now?: number;
  /** The keys to try: the D1 key list (verification-keys.ts); default the compiled-in keys. */
  pinnedKeys?: readonly SupabaseJwk[];
  /** Kids refused before any key lookup (verification-keys.ts). */
  revokedKids?: ReadonlySet<string>;
  /**
   * Claim only (docs/SUPABASE_EXIT_PLAN.md 5.3): a correctly signed token is
   * accepted whatever its `exp`; the caller applies its own claim deadline.
   */
  ignoreExpiry?: boolean;
  /**
   * Claim only: the project's legacy JWT secret, so tokens signed with the
   * previous HS256 key (plan 5.3) verify too. Without it HS256 is refused.
   */
  legacyHs256Secret?: string;
};

const MAX_TOKEN_LENGTH = 8192;
const MAX_KID_LENGTH = 128;
// Reject tokens that would expire before PostgREST sees them, so the client refreshes first.
const EXPIRY_MARGIN_SECONDS = 5;
const ISSUED_AT_SKEW_SECONDS = 30;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const importedKeys = new Map<string, Promise<CryptoKey>>();
const legacyKeys = new Map<string, Promise<CryptoKey>>();

/** Clears module caches between spec cases. */
export function resetJwtCachesForTest(): void {
  importedKeys.clear();
  legacyKeys.clear();
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeJsonSegment(segment: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment)));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function importKey(jwk: SupabaseJwk): Promise<CryptoKey> {
  const cacheKey = `${jwk.kid}:${jwk.x}:${jwk.y}`;
  let imported = importedKeys.get(cacheKey);
  if (!imported) {
    imported = crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    imported.catch(() => importedKeys.delete(cacheKey));
    importedKeys.set(cacheKey, imported);
  }
  return imported;
}

function importLegacyKey(secret: string): Promise<CryptoKey> {
  let imported = legacyKeys.get(secret);
  if (!imported) {
    imported = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    imported.catch(() => legacyKeys.delete(secret));
    if (legacyKeys.size >= 4) legacyKeys.clear();
    legacyKeys.set(secret, imported);
  }
  return imported;
}

function audienceIncludesAuthenticated(aud: unknown): boolean {
  if (aud === "authenticated") return true;
  return Array.isArray(aud) && aud.includes("authenticated");
}

const invalid: TokenCheck = { ok: false, reason: "invalid" };

/** Checks a token; cheap claim checks run before any key lookup. */
export async function checkSupabaseAccessToken(token: string, options: JwtVerifyOptions): Promise<TokenCheck> {
  if (!token || token.length > MAX_TOKEN_LENGTH) return invalid;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) return invalid;
  const [headerSegment, payloadSegment, signatureSegment] = parts;

  const header = decodeJsonSegment(headerSegment);
  const payload = decodeJsonSegment(payloadSegment);
  if (!header || !payload) return invalid;
  const legacySecret = options.legacyHs256Secret;
  const hs256 = header.alg === "HS256" && typeof legacySecret === "string" && legacySecret.length > 0;
  if (header.alg !== "ES256" && !hs256) return invalid;
  const kid = header.kid;
  // Legacy HS256 tokens may carry no kid; they are checked against the one secret.
  if (!hs256 && (typeof kid !== "string" || kid.length === 0 || kid.length > MAX_KID_LENGTH)) return invalid;

  const now = options.now ?? Math.floor(Date.now() / 1000);
  const exp = payload.exp;
  const sub = payload.sub;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return invalid;
  if (payload.iss !== options.issuer) return invalid;
  if (!audienceIncludesAuthenticated(payload.aud)) return invalid;
  if (payload.role !== "authenticated") return invalid;
  if (typeof sub !== "string" || !UUID.test(sub)) return invalid;
  const iat = payload.iat;
  if (iat !== undefined && (typeof iat !== "number" || iat > now + ISSUED_AT_SKEW_SECONDS)) return invalid;
  const nbf = payload.nbf;
  if (nbf !== undefined && (typeof nbf !== "number" || nbf > now + ISSUED_AT_SKEW_SECONDS)) return invalid;

  let signature: Uint8Array<ArrayBuffer>;
  try {
    signature = base64UrlToBytes(signatureSegment);
  } catch {
    return invalid;
  }
  const signed = new TextEncoder().encode(`${headerSegment}.${payloadSegment}`);
  let valid = false;
  if (hs256) {
    if (signature.length !== 32) return invalid;
    try {
      valid = await crypto.subtle.verify("HMAC", await importLegacyKey(legacySecret as string), signature, signed);
    } catch {
      return invalid;
    }
  } else {
    // JWS ES256 signatures are the raw 64-byte r||s pair WebCrypto expects.
    if (signature.length !== 64) return invalid;
    if (options.revokedKids?.has(kid as string)) return invalid;

    const pinned = options.pinnedKeys ?? PINNED_SUPABASE_JWKS;
    const jwk = pinned.find((key) => key.kid === kid);
    if (!jwk) return invalid;

    try {
      valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, await importKey(jwk), signature, signed);
    } catch {
      return invalid;
    }
  }
  if (!valid) return invalid;

  // Only a correctly signed token is told to refresh.
  if (!options.ignoreExpiry && exp - EXPIRY_MARGIN_SECONDS <= now) return { ok: false, reason: "expired" };

  return {
    ok: true,
    user: { userId: sub.toLowerCase(), isAnonymous: payload.is_anonymous === true, expiresAt: exp },
  };
}
