/**
 * The signed-cookie identity (docs/SUPABASE_EXIT_PLAN.md 5.3), shared by the Worker and the browser,
 * so keep it free of imports.
 *
 * - `slseoun_id` (HttpOnly, Path=/api/): the signed uid. Only the Worker reads it.
 */

export const IDENTITY_COOKIE_NAME = "slseoun_id";
export const IDENTITY_COOKIE_PATH = "/api/";

export const IDENTITY_CLAIM_PATH = "/api/auth/claim";

/** localStorage key where the browser remembers the uid it claimed (the cookie itself is HttpOnly). */
export const IDENTITY_MARKER_STORAGE_KEY = "slseoun-identity";

/**
 * Body of `POST /api/auth/claim`, the step 6 contract (docs/supabase-exit/STEP6_PLAN.md WP0)
 * that the Worker (WP-A, workers/api/identity/claim.ts) and both browser clients
 * (WP-A src/lib/api-identity.ts, WP-P the patch static client) keep:
 *
 * - `access_token`: the Supabase access token stored under `sb-<ref>-auth-token`
 *   (expired is fine within the claim window). The Worker claims its uid.
 * - `refresh_token`: the same stored session's refresh token, sent along with
 *   `access_token`. Since step 7 the Worker ignores it: Supabase is retired, so a
 *   refused access token is 401 `token_invalid` and the client claims `{}`.
 * - `{}` (neither): no stored session. The Worker keeps a valid cookie's uid
 *   (`created: false`) or makes a new one (`created: true`, `session: null`). A
 *   client whose token claim answered 401 `token_invalid` sends `{}` once.
 */
export type ClaimRequest = {
  access_token?: string;
  refresh_token?: string;
};

/**
 * Supabase session the claim answers (supabase-js v2 storage shape). The client
 * stores it as is under `sb-<ref>-auth-token` (the existing key, or one made from
 * the host of the access token's `iss`) so a rollback finds the same uid (plan 5.3).
 */
export type ClaimSession = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number;
  token_type: string;
  /** Supabase's user object as sign-up returned it; supabase-js stores it with the session. */
  user: Record<string, unknown>;
};

export type ClaimResponse = {
  v: 1;
  uid: string;
  /** True when this call made the identity (new user). */
  created: boolean;
  /**
   * Set only by a Worker before step 7 (a Supabase sign-up or refresh claim); null
   * or absent otherwise.
   */
  session?: ClaimSession | null;
};
