/** Page-wide runtime state shared by every bundle on the page (patch pages load several). */

/** `nav` is the shared nav snapshot promise (src/lib/nav-snapshot.ts and the patch static client). */
export type SlseounRuntime = {
  nav?: { promise: Promise<unknown>; at: number };
};

declare global {
  interface Window {
    __slseounRuntime?: SlseounRuntime;
  }
}

export function slseounRuntime(): SlseounRuntime {
  if (typeof window === "undefined") return {};
  window.__slseounRuntime ??= {};
  return window.__slseounRuntime;
}
