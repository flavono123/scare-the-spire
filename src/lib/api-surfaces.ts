/**
 * Screen groups of the same-origin Worker API (docs/supabase-exit/STEP1_DESIGN.md): each /api route
 * belongs to one, and the browser client names it per call. Shared by the Worker and the browser,
 * so keep it free of imports.
 */

export const API_SURFACE_GROUPS = [
  "nav",
  "comments",
  "toybox-feed",
  "colorful-philosophers",
  "stories",
  "history-runs",
  "puzzlebox",
  "profile",
  "contact",
] as const;

export type ApiSurfaceGroup = (typeof API_SURFACE_GROUPS)[number];
