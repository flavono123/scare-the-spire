/** Request helpers shared by the main Worker and the /api router. */

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

/**
 * Paths that are files, never pages. Like the patch Worker's isFilePath, except
 * an extension must start with a letter: patch versions (/patches/0.107.1) are pages.
 */
export function isFilePath(pathname: string): boolean {
  return (
    pathname.startsWith("/_patches/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/images/") ||
    pathname.startsWith("/fonts/") ||
    /\.[a-z][a-z0-9]{0,7}$/i.test(pathname)
  );
}

/** Page requests (not /api, not files). Decided by path, never by Accept. */
export function isPageRequest(request: Request, url: URL): boolean {
  return (
    (request.method === "GET" || request.method === "HEAD")
    && !url.pathname.startsWith("/api/")
    && !isFilePath(url.pathname)
  );
}
