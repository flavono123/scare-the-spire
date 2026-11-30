/**
 * The retired Supabase project's token issuer and public signing keys, kept so
 * `POST /api/auth/claim` can still verify an old session's access token until
 * the claim window ends (~2027-05). Nothing here reaches Supabase: the keys were
 * fetched 2026-11-05 from `<project>/auth/v1/.well-known/jwks.json`, and a token
 * naming any other `kid` is refused.
 *
 * Since step 4 this list is the seed of the D1 key list (verification-keys.ts,
 * table api_verification_keys): add and revoke keys there with
 * scripts/verification-keys.ts, which takes effect within a minute. This list
 * alone counts only while that table is empty or unreadable, so after revoking
 * one of these keys also drop it here in the next deploy.
 */

/** `iss` of the project's access tokens (its URL plus /auth/v1). */
export const SUPABASE_LEGACY_ISSUER = "https://vhscirjiywwmwlafkhjh.supabase.co/auth/v1";

export type SupabaseJwk = {
  kty: "EC";
  crv: "P-256";
  alg: "ES256";
  kid: string;
  x: string;
  y: string;
};

export const PINNED_SUPABASE_JWKS: readonly SupabaseJwk[] = [
  {
    kty: "EC",
    crv: "P-256",
    alg: "ES256",
    kid: "0a9eb361-1d81-4cae-9d19-abd362c60648",
    x: "ql4dh7v6HgNaIWxRerCKKONXztdZgjnfTmv0ORECtKI",
    y: "rJ8NTkEQGvf8Jg_DSoIOa8Cq6A6If5lXa0iBqpYp_W8",
  },
];
