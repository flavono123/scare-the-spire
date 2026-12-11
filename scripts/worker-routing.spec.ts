/**
 * Worker routing a browser or crawler sees, run against fake asset bindings.
 * Run: pnpm exec tsx scripts/worker-routing.spec.ts
 */
import assert from "node:assert/strict";

import { serviceMessages } from "../src/messages/service";
import { NOT_FOUND_TITLE_EN } from "../workers/document-locale";
import * as mainEntry from "../workers/main-worker";
import * as patchEntry from "../workers/patch-worker";
import { LATEST_PATCH_VERSION_ASSET } from "../workers/patch-worker-assets";
import * as sts1Entry from "../workers/sts1-worker";

const mainWorker = mainEntry.default;
const patchWorker = patchEntry.default;

// workerd takes every named export of a Worker entry as an entrypoint and will not start on any other
// value: `wrangler dev` dies and local /api shows "database is not answering". Production tolerates it.
for (const [name, entry] of Object.entries({ mainEntry, patchEntry, sts1Entry })) {
  for (const [key, value] of Object.entries(entry)) {
    assert.ok(key === "default" || typeof value === "function", `${name} exports non-entrypoint "${key}"`);
  }
}

const ORIGIN = "https://routing.test";
const ctx = { waitUntil() {} };
const CHROME_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/130.0 Safari/537.36";
const GOOGLEBOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const assets = {
  async fetch(request: Request) {
    return new URL(request.url).pathname === "/_cf_static_pages/index.html"
      ? new Response("<html lang=\"ko\"></html>", { status: 200 })
      : new Response("missing", { status: 404 });
  },
};

async function home(userAgent: string): Promise<Response> {
  return mainWorker.fetch(
    new Request(`${ORIGIN}/`, {
      headers: { accept: "text/html", "accept-language": "en-US,en;q=0.9", "user-agent": userAgent },
    }),
    { ASSETS: assets },
    ctx,
  );
}

const patchAssets = {
  async fetch(request: Request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/patches/1/index.html") return new Response("page");
    if (pathname === LATEST_PATCH_VERSION_ASSET) return new Response("0.114.0\n");
    const locale = /^\/_patches\/not-found\/([^/]+)\/index\.html$/.exec(pathname)?.[1];
    return locale
      ? new Response(`not-found:${locale}`)
      : new Response("missing", { status: 404 });
  },
};

async function patchPage(path: string, headers: Record<string, string> = {}): Promise<string> {
  const response = await patchWorker.fetch(new Request(`${ORIGIN}${path}`, { headers }), { ASSETS: patchAssets });
  return `${response.status} ${await response.text()}`;
}

async function main() {
  const person = await home(CHROME_UA);
  assert.equal(person.status, 302);
  assert.equal(person.headers.get("location"), `${ORIGIN}/en`);

  const crawler = await home(GOOGLEBOT_UA);
  assert.equal(crawler.status, 200, "crawlers keep the requested language page");
  assert.equal(crawler.headers.get("location"), null);

  const notFound = serviceMessages.en;
  assert.equal(NOT_FOUND_TITLE_EN, `${notFound.notFound.title} - ${notFound.brand}`);

  assert.equal(await patchPage("/patches/1"), "200 page");
  assert.equal(await patchPage("/patches/nope"), "404 not-found:ko");
  assert.equal(await patchPage("/ja/patches/nope"), "404 not-found:ja");
  assert.equal(await patchPage("/EN/patches/nope"), "404 not-found:en");
  assert.equal(await patchPage("/xx/patches/nope"), "404 not-found:ko");
  assert.equal(await patchPage("/patches/nope", { rsc: "1" }), "404 missing");
  assert.equal(await patchPage("/patches/nope?_rsc=abc"), "404 missing");
  assert.equal(await patchPage("/patches/nope.png"), "404 missing");
  assert.equal(await patchPage("/_patches/nope.js"), "404 missing");

  const latest = await patchWorker.fetch(new Request(`${ORIGIN}/patches/latest?ref=x`), { ASSETS: patchAssets });
  assert.equal(latest.status, 302);
  assert.equal(latest.headers.get("location"), "/patches/0.114.0?ref=x");
  const latestEn = await patchWorker.fetch(new Request(`${ORIGIN}/en/patches/latest/`), { ASSETS: patchAssets });
  assert.equal(latestEn.headers.get("location"), "/en/patches/0.114.0");
  assert.equal(await patchPage("/xx/patches/latest"), "404 not-found:ko");

  // An empty 500 from the asset layer gets one retry (tasks/010 #23).
  let homeCalls = 0;
  const flakyAssets = {
    async fetch(request: Request) {
      if (new URL(request.url).pathname !== "/_cf_static_pages/index.html") return new Response("missing", { status: 404 });
      homeCalls += 1;
      return homeCalls === 1 ? new Response(null, { status: 500 }) : new Response("<html lang=\"ko\"></html>");
    },
  };
  const retried = await mainWorker.fetch(
    new Request(`${ORIGIN}/`, { headers: { accept: "text/html", "accept-language": "ko-KR", "user-agent": CHROME_UA } }),
    { ASSETS: flakyAssets },
    ctx,
  );
  assert.equal(retried.status, 200);
  assert.equal(homeCalls, 2);

  // A new patch's art reaches the patch Worker ~20 minutes before main: main serves the patch copy.
  const patchImages = {
    async fetch(request: Request) {
      return new URL(request.url).pathname === "/images/sts2/epochs/new_epoch.webp"
        ? new Response("webp", { status: 200, headers: { "Content-Type": "image/webp" } })
        : new Response("missing", { status: 404 });
    },
  };
  const image = await mainWorker.fetch(new Request(`${ORIGIN}/images/sts2/epochs/new_epoch.webp?v=v9`), { ASSETS: assets, PATCH_WORKER: patchImages }, ctx);
  assert.equal(image.status, 200);
  assert.equal(await image.text(), "webp");
  assert.equal(image.headers.get("Cache-Control"), "public, max-age=300");
  const missingImage = await mainWorker.fetch(new Request(`${ORIGIN}/images/sts2/epochs/none.webp`), { ASSETS: assets, PATCH_WORKER: patchImages }, ctx);
  assert.equal(missingImage.status, 404);
}

main().then(
  () => console.log("worker routing spec passed"),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
