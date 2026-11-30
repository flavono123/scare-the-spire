/**
 * The data env of this Worker's D1 rows (API_DATA_ENV, passed with --var at deploy time): the `env`
 * of D1 answers, the nav snapshot and the toybox write `env` check.
 */

export type ApiDataEnv = "production" | "development";

export type DataEnvConfig = { API_DATA_ENV?: string };

/** The configured data env, or null when it is missing or not one of the two. */
export function apiDataEnv(env: DataEnvConfig): ApiDataEnv | null {
  const value = (env.API_DATA_ENV ?? "").trim();
  return value === "production" || value === "development" ? value : null;
}
