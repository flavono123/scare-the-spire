import { D1_ADAPTERS } from "./d1-adapters";
import { AdapterInputError, answerText, TextBody, type AdapterContext } from "./d1-adapters/rows";
import { navAdapter } from "./d1-adapters/nav";
import { withTimeout } from "./d1";
import { API_MARKER_HEADER, apiError, jsonResponse, PRIVATE_NO_STORE, textResponse } from "./http";
import type { ApiRoute, PublicRouteContext, UserRouteContext } from "./router";
import { HANDLER_BUDGET_MS } from "./routes/comments";
import { handleNav, type NavSnapshotSource } from "./routes/nav";

/**
 * GET answers from D1 (docs/SUPABASE_EXIT_PLAN.md 7.3 step 3). The router calls d1ReadAnswer after
 * the query, rate-limit and identity checks. The answer is the route's D1 adapter
 * (workers/api/d1-adapters) with the headers the Supabase answer carried before step 7:
 * - a bare array is a row list: JSON, private no-store, X-Slseoun-Api-Env;
 * - an object is a `{v, env, ...}` envelope: JSON, private no-store;
 * - TextBody is the run raw file (R3r): text/plain.
 * read.nav keeps its api_cache snapshot (memory, public 30 s cache) refreshed from D1 (navFromD1).
 *
 * A D1 error or timeout is 503 unavailable; an input the adapter cannot bind is 400 invalid. HEAD
 * reads no rows: `{v, env}` (nav: its snapshot), as before step 7.
 */

export const D1_READ_MS = HANDLER_BUDGET_MS;

type Answer = { kind: "rows" | "envelope" | "text"; text: string };

function toAnswer(value: unknown): Answer {
  if (value instanceof TextBody) return { kind: "text", text: value.text };
  return { kind: Array.isArray(value) ? "rows" : "envelope", text: answerText(value) };
}

function respond(answer: Answer, env: string): Response {
  if (answer.kind === "text") return textResponse(answer.text, env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": PRIVATE_NO_STORE,
    "X-Robots-Tag": "noindex",
    [API_MARKER_HEADER]: "1",
  };
  if (answer.kind === "rows") headers["X-Slseoun-Api-Env"] = env;
  return new Response(answer.text, { status: 200, headers });
}

function log(routeId: string, outcome: string): void {
  // Route ids only: never rows, ids, query strings or error messages (STEP1_DESIGN 4.5).
  console.log(`api d1read ${routeId} ${outcome}`);
}

/** The nav snapshot refresh: one isolate rebuilds the shared api_cache row from D1 at most once a minute. */
const navFromD1: NavSnapshotSource = async (context, _previous, now, deadlineMs) => {
  try {
    const adapterContext: AdapterContext = { db: context.db!, dataEnv: context.dataEnv, url: context.url, userId: null, now };
    const body = await withTimeout(navAdapter(adapterContext), Math.min(deadlineMs, D1_READ_MS));
    return { body, allFailed: false };
  } catch {
    log("read.nav", "unavailable");
    return { body: null, allFailed: true };
  }
};

export async function d1ReadAnswer(route: ApiRoute, context: PublicRouteContext | UserRouteContext): Promise<Response> {
  if (route.id === "read.nav") return handleNav(context, navFromD1);
  const env = context.dataEnv;
  if (!context.allowUpstream) return jsonResponse({ v: 1, env });
  const adapter = D1_ADAPTERS[route.id];
  const db = context.db;
  if (!adapter || !db) {
    log(route.id, "unavailable:no_d1");
    return apiError("unavailable");
  }
  const userId = "user" in context ? context.user.userId : null;
  const adapterContext: AdapterContext = { db, dataEnv: env, url: context.url, userId, now: context.now };
  try {
    return respond(toAnswer(await withTimeout(adapter(adapterContext), D1_READ_MS)), env);
  } catch (error) {
    if (error instanceof AdapterInputError) return apiError("invalid");
    log(route.id, "unavailable");
    return apiError("unavailable");
  }
}
