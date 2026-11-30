#!/usr/bin/env node

import { readFileSync } from "node:fs";

import { globalHeaders, PUBLIC_HEADERS_FILE } from "./security-headers-file.mjs";

const MISSING_UUID = "00000000-0000-4000-8000-000000000000";
const HISTORY_RUN_ID = "1testbedsmoketest";
// Every response must carry these, whichever Worker or asset rule built it.
const SECURITY_HEADERS = globalHeaders(readFileSync(PUBLIC_HEADERS_FILE, "utf8"));

function usage() {
  console.log(`Usage: pnpm cf:smoke -- --origin <url> [options]

Options:
  --origin <url>               Cloudflare preview or production origin
  --scope <main|patch|all>     Route group to test (default: all)
  --attempts <number>          Attempts per request (default: 1)
  --retry-delay-ms <number>    Delay between attempts (default: 0)
  --no-security-headers        Target predates the security headers: skip them and
                               the cross-site link preview refusal
  --no-api-router              Target predates the same-origin API router (Supabase
                               exit step 1): skip its check
  --help                       Show this help`);
}

function parseArgs(argv) {
  const options = {
    origin: process.env.CF_SMOKE_ORIGIN ?? process.env.NEXT_PUBLIC_SITE_ORIGIN ?? "",
    scope: "all",
    attempts: 1,
    retryDelayMs: 0,
    securityHeaders: true,
    apiRouter: true,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--") continue;
    if (argument === "--help") {
      usage();
      process.exit(0);
    }
    if (argument === "--origin") {
      options.origin = argv[++index] ?? "";
      continue;
    }
    if (argument === "--scope") {
      options.scope = argv[++index] ?? "";
      continue;
    }
    if (argument === "--attempts") {
      options.attempts = Number(argv[++index]);
      continue;
    }
    if (argument === "--retry-delay-ms") {
      options.retryDelayMs = Number(argv[++index]);
      continue;
    }
    if (argument === "--no-security-headers") {
      options.securityHeaders = false;
      continue;
    }
    if (argument === "--no-api-router") {
      options.apiRouter = false;
      continue;
    }
    throw new Error(`Unknown option: ${argument}`);
  }

  if (!options.origin) throw new Error("--origin is required");
  if (!/^https?:\/\//.test(options.origin)) {
    throw new Error("--origin must be an HTTP(S) URL");
  }
  if (!new Set(["main", "patch", "all"]).has(options.scope)) {
    throw new Error("--scope must be main, patch, or all");
  }
  if (!Number.isInteger(options.attempts) || options.attempts < 1 || options.attempts > 60) {
    throw new Error("--attempts must be an integer between 1 and 60");
  }
  if (!Number.isFinite(options.retryDelayMs) || options.retryDelayMs < 0) {
    throw new Error("--retry-delay-ms must be a non-negative number");
  }

  options.origin = options.origin.replace(/\/+$/, "");
  return options;
}

// Shell patches show a borrowed card line instead of the version and summary.
const SHELL_PATCH_BODY = {
  wither: { ko: ["시듦", "금요일에 패치가"], en: ["Wither", "On Friday"] },
  gambit: { ko: ["포석", "시간을 2주 벌었습니다"], en: ["The Gambit", "Bought 2 weeks of time"] },
  prep_time: { ko: ["준비 시간", "오늘의 패치가 드러나기를"], en: ["Prep Time", "Today's patch is waiting"] },
};

function shellPatchBody(patch) {
  return SHELL_PATCH_BODY[patch.status === "watching" ? patch.watchStage ?? "prep_time" : patch.type];
}

function latestPatch() {
  const patches = JSON.parse(readFileSync("data/sts2-patches.json", "utf8"));
  patches.sort((left, right) => right.date.localeCompare(left.date));
  return patches[0];
}

function page(path, owner, bodyIncludes) {
  return [
    {
      name: `${path} document`,
      path,
      headers: { Accept: "text/html" },
      contentType: "text/html",
      owner,
      bodyIncludes,
    },
    {
      name: `${path} RSC`,
      path: `${path}${path.includes("?") ? "&" : "?"}_rsc=smoke`,
      headers: { RSC: "1" },
      contentType: "text/x-component",
      owner,
    },
  ];
}

function missingPage(path) {
  return page(path).map((testCase) => ({
    ...testCase,
    statuses: [404],
  }));
}

function mainCases() {
  return [
    ...page("/", "home"),
    ...page("/en", "home"),
    ...page("/zh", "home"),
    ...page("/compendium/cards", "compendium"),
    ...page("/compendium/sts1/cards", "compendium"),
    ...page("/compendium/sts1/cards/bash", "compendium"),
    ...page("/en/compendium/sts1/cards/bash", "compendium"),
    ...page("/zh/compendium/sts1/cards", "compendium"),
    ...page("/compendium/sts1/powers", "compendium"),
    ...page("/compendium/sts1/powers/strength", "compendium"),
    ...page("/en/compendium/sts1/powers/strength", "compendium"),
    ...page("/compendium/sts1/monsters", "compendium"),
    ...page("/compendium/sts1/monsters/jaw-worm", "compendium"),
    ...page("/en/compendium/sts1/monsters/jaw-worm", "compendium"),
    ...page("/compendium/sts1/events", "compendium"),
    ...page("/compendium/sts1/events/big-fish", "compendium"),
    ...page("/en/compendium/sts1/events/big-fish", "compendium"),
    ...page("/compendium/sts1/keywords/exhaust", "compendium"),
    ...page("/compendium/sts1/modifiers/draft", "compendium"),
    ...page("/compendium/sts1/blights/accursed", "compendium"),
    ...page("/compendium/sts1/ascensions", "compendium"),
    ...page("/compendium/sts1/ascensions/10", "compendium"),
    ...page("/compendium/sts1/neow", "compendium"),
    ...page("/compendium/sts1/achievements", "compendium"),
    ...page("/compendium/sts1/achievements/neon", "compendium"),
    ...page("/compendium/sts1/score-bonuses", "compendium"),
    ...page("/compendium/sts1/score-bonuses/heartbreaker", "compendium"),
    ...page("/compendium/sts1/characters", "compendium"),
    ...page("/compendium/sts1/characters/ironclad", "compendium"),
    ...page("/en/compendium/sts1/characters/ironclad", "compendium"),
    {
      // Game-only locales publish no STS1 details; the entry opens on its list page
      // (?card=bash, checked in compendium-locale-detail-fallback.spec.ts).
      name: "Game-only locale STS1 detail redirect",
      path: "/ja/compendium/sts1/cards/bash",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/ja/compendium/sts1/cards",
    },
    ...page("/compendium/sts2/cards", "compendium"),
    ...page("/cards", "legacy"),
    ...page("/cards/bash", "legacy"),
    ...page("/cards/strike-ironclad", "legacy"),
    ...page("/compendium/powers/painful_stabs", "compendium"),
    ...page("/en/compendium/powers/painful_stabs", "compendium"),
    ...page("/zh/compendium/powers?power=painful_stabs", "compendium"),
    {
      name: "Korean legacy Compendium detail redirect",
      path: "/compendium/powers?power=painful_stabs",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/compendium/powers/painful_stabs",
    },
    {
      name: "English legacy Compendium detail redirect",
      path: "/en/compendium/powers?power=painful_stabs",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/en/compendium/powers/painful_stabs",
    },
    ...page("/chemical-x", "service"),
    ...page("/contact", "service"),
    ...page("/defragment", "service", "data-defragment-page=\"index\""),
    ...page("/history-course", "service"),
    ...page("/this-or-that", "service"),
    ...page("/transfigure", "service"),
    ...page("/pagestorm", "service", "data-pagestorm-page=\"index\""),
    ...page("/colorful-philosophers", "service", "data-colorful-philosophers-page=\"index\""),
    ...page("/pagestorm/write", "service", "data-pagestorm-page=\"write\""),
    ...page("/decisions-decisions/write", "service", "data-decisions-decisions-page=\"write\""),
    ...page("/en/decisions-decisions/write", "service"),
    ...page("/c-c-c-combo", "service", "data-combo-page=\"index\""),
    ...page("/en/c-c-c-combo", "service"),
    ...page("/zh/c-c-c-combo", "service"),
    ...page("/en/contact", "service"),
    ...page("/zh/contact", "service"),
    ...page("/en/defragment", "service"),
    ...page("/zh/defragment", "service"),
    ...page("/en/transfigure", "service"),
    ...page("/zh/transfigure", "service"),
    ...page("/en/pagestorm", "service"),
    ...page("/en/colorful-philosophers", "service"),
    ...page("/zh/colorful-philosophers", "service"),
    ...page(`/colorful-philosophers/${MISSING_UUID}`, "shell"),
    ...page("/zh/pagestorm", "service"),
    ...page("/en/pagestorm/write", "service"),
    ...page("/zh/pagestorm/write", "service"),
    ...page(`/chemical-x/${MISSING_UUID}`, "shell"),
    ...page(`/c-c-c-combo/${MISSING_UUID}`, "shell"),
    ...page(`/defragment/${MISSING_UUID}`, "shell"),
    ...page(`/defragment/combo/${MISSING_UUID}`, "shell"),
    ...page(`/defragment/transfigure/${MISSING_UUID}`, "shell"),
    ...page(`/defragment/pagestorm/${MISSING_UUID}`, "shell"),
    ...page(`/defragment/history_course/${HISTORY_RUN_ID}`, "shell"),
    ...page(`/this-or-that/${MISSING_UUID}`, "shell"),
    ...page(`/this-or-that/tournament/${MISSING_UUID}`, "shell"),
    ...page("/vexing-puzzlebox/inky/calendar", "shell"),
    ...page("/en/vexing-puzzlebox/inky/2026-11-30", "shell"),
    ...page(`/transfigure/${MISSING_UUID}`, "shell"),
    ...page(`/decisions-decisions/${MISSING_UUID}`, "shell"),
    ...page(`/pagestorm/${MISSING_UUID}`, "shell"),
    ...page(`/en/pagestorm/${MISSING_UUID}`, "shell"),
    ...page(`/history-course/${HISTORY_RUN_ID}`, "shell"),
    ...page(`/en/defragment/transfigure/${MISSING_UUID}`, "shell"),
    ...missingPage(`/chemical-x/${MISSING_UUID}/extra`),
    ...missingPage(`/c-c-c-combo/${MISSING_UUID}/extra`),
    ...missingPage(`/defragment/${MISSING_UUID}/extra`),
    ...missingPage(`/defragment/combo/${MISSING_UUID}/extra`),
    ...missingPage(`/defragment/pagestorm/${MISSING_UUID}/extra`),
    ...missingPage(`/defragment/history_course/${HISTORY_RUN_ID}/extra`),
    ...missingPage(`/this-or-that/${MISSING_UUID}/extra`),
    ...missingPage(`/this-or-that/tournament/${MISSING_UUID}/extra`),
    ...missingPage("/vexing-puzzlebox/inky/calendar/extra"),
    ...missingPage(`/this-or-that/worldcup/${MISSING_UUID}/extra`),
    {
      name: `/this-or-that/worldcup/${MISSING_UUID} document`,
      path: `/this-or-that/worldcup/${MISSING_UUID}`,
      headers: { Accept: "text/html" },
      statuses: [308],
      location: `/this-or-that/tournament/${MISSING_UUID}`,
    },
    {
      name: `/this-or-that/worldcup/${MISSING_UUID} RSC`,
      path: `/this-or-that/worldcup/${MISSING_UUID}?_rsc=smoke`,
      headers: { RSC: "1" },
      statuses: [308],
      location: `/this-or-that/tournament/${MISSING_UUID}`,
    },
    {
      name: `/en/this-or-that/worldcup/${MISSING_UUID} document`,
      path: `/en/this-or-that/worldcup/${MISSING_UUID}`,
      headers: { Accept: "text/html" },
      statuses: [308],
      location: `/en/this-or-that/tournament/${MISSING_UUID}`,
    },
    ...missingPage(`/transfigure/${MISSING_UUID}/extra`),
    ...missingPage(`/pagestorm/${MISSING_UUID}/extra`),
    ...missingPage(`/history-course/${HISTORY_RUN_ID}/extra`),
    ...page("/decisions-decisions", "service"),
    ...page("/en/decisions-decisions", "service"),
    ...page("/this-or-that/tournament", "service"),
    ...page("/zh/this-or-that/tournament", "service"),
    ...page("/vexing-puzzlebox", "service"),
    ...page("/en/vexing-puzzlebox", "service"),
    ...page("/vexing-puzzlebox/connections", "service"),
    ...page("/ja/vexing-puzzlebox/connections", "service"),
    ...page("/vexing-puzzlebox/inky", "service"),
    ...page("/en/vexing-puzzlebox/inky", "service"),
    ...page("/toybox", "service"),
    ...page("/en/toybox", "service"),
    ...page("/menu", "service"),
    ...page("/zh/menu", "service"),
    ...page("/vexing-puzzlebox/beta-art", "service"),
    ...page("/zh/vexing-puzzlebox/beta-art", "service"),
    ...page("/vexing-puzzlebox/rankings", "service"),
    ...page("/ja/vexing-puzzlebox/rankings", "service"),
    {
      name: "Worldcup index redirect document",
      path: "/this-or-that/worldcup",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/this-or-that/tournament",
    },
    {
      name: "Worldcup index redirect RSC",
      path: "/en/this-or-that/worldcup?_rsc=smoke",
      headers: { RSC: "1" },
      statuses: [308],
      location: "/en/this-or-that/tournament",
    },
    {
      name: "Korean locale alias redirect",
      path: "/ko",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/",
    },
    {
      name: "Korean locale alias nested redirect",
      path: "/kor/compendium/cards",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/compendium/cards",
    },
    {
      name: "Unknown path trailing-slash redirect",
      path: "/does-not-exist/",
      headers: { Accept: "text/html" },
      statuses: [308],
      location: "/does-not-exist",
    },
    {
      name: "Not-found document",
      path: "/does-not-exist",
      headers: { Accept: "text/html" },
      statuses: [404],
      contentType: "text/html",
      owner: "not-found",
      vary: "rsc",
      bodyIncludes: "<html lang=\"ko\"",
    },
    {
      name: "Locale not-found document",
      path: "/en/does-not-exist",
      headers: { Accept: "text/html" },
      statuses: [404],
      contentType: "text/html",
      owner: "not-found",
      bodyIncludes: "lang=\"en\"",
    },
    {
      name: "Not-found RSC",
      path: "/does-not-exist?_rsc=smoke",
      headers: { RSC: "1" },
      statuses: [404],
      contentType: "text/x-component",
      owner: "not-found",
      vary: "rsc",
    },
    {
      name: "Link preview rejects a private URL",
      path: "/api/link-preview?url=http%3A%2F%2F127.0.0.1%2F",
      statuses: [400],
      contentType: "application/json",
      bodyIncludes: "unsupported url",
    },
    {
      name: "Link preview refuses another site",
      path: "/api/link-preview?url=https%3A%2F%2Fexample.com%2F",
      headers: { "Sec-Fetch-Site": "cross-site" },
      statuses: [403],
      contentType: "application/json",
      securityHeadersOnly: true,
    },
    {
      // The router answers without calling Supabase or D1: an unknown /api/read path is a legacy signal.
      name: "API router answers an unknown route",
      path: "/api/read/smoke-no-such-route",
      statuses: [409],
      contentType: "application/json",
      bodyIncludes: "surface_legacy",
      header: ["x-slseoun-api", "1"],
      apiRouterOnly: true,
    },
    {
      name: "POST to a static page",
      path: "/compendium/cards",
      method: "POST",
      statuses: [405],
      allow: "GET, HEAD",
    },
    {
      name: "Static text asset",
      path: "/robots.txt",
      contentType: "text/plain",
    },
    {
      name: "Static page file redirect",
      path: "/_cf_static_pages/index.html",
      statuses: [307],
      location: "/_cf_static_pages/",
    },
    {
      name: "Search index asset",
      path: "/generated/search-index.json",
      contentType: "application/json",
    },
    {
      name: "Compendium manifest asset",
      path: "/generated/compendium-resource-manifest.json",
      contentType: "application/json",
    },
    {
      name: "Compendium data chunk",
      path: "/generated/compendium-data/kor/cards.json",
      contentType: "application/json",
    },
  ];
}

function patchCases() {
  const latest = latestPatch();
  if (!latest) throw new Error("Could not resolve the latest patch");

  return [
    {
      name: "Patch index",
      path: "/patches",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-service-locale=\"ko\"",
    },
    {
      name: "English patch index",
      path: "/en/patches",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-service-locale=\"en\"",
    },
    {
      name: "Resource change history",
      path: "/patches/changes",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-resource-patch-line",
    },
    {
      name: "English resource change history",
      path: "/en/patches/changes",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-resource-patch-line",
    },
    {
      name: "Neowsletter index",
      path: "/patches/neowsletters",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "니오우스레터",
    },
    {
      name: "August 2026 Neowsletter",
      path: "/patches/neowsletters/2026-08",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-neowsletter-issue=\"2026-08\"",
    },
    {
      name: "English August 2026 Neowsletter",
      path: "/en/patches/neowsletters/2026-08",
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: "data-neowsletter-issue=\"2026-08\"",
    },
    {
      name: "Latest Korean patch",
      path: `/patches/${latest.version}`,
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: shellPatchBody(latest)
        ? [...shellPatchBody(latest).ko, "application/ld+json"]
        : [
            `v${latest.version} `,
            latest.summaryKo,
            "application/ld+json",
          ],
    },
    {
      name: "Latest English patch",
      path: `/en/patches/${latest.version}`,
      headers: { Accept: "text/html" },
      contentType: "text/html",
      bodyIncludes: shellPatchBody(latest)
        ? [...shellPatchBody(latest).en, "application/ld+json"]
        : [
            `v${latest.version} `,
            latest.summary,
            "application/ld+json",
          ],
    },
    {
      name: "Patch stylesheet",
      path: "/_patches/patch.css",
      contentType: "text/css",
    },
    {
      name: "Resource change history data",
      path: "/generated/sts2-resource-patch-index.json",
      contentType: "application/json",
    },
  ];
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function fetchCase(origin, testCase) {
  const response = await fetch(`${origin}${testCase.path}`, {
    method: testCase.method ?? "GET",
    headers: testCase.headers,
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const body = testCase.bodyIncludes ? await response.text() : "";
  return { response, body };
}

function validateCase(testCase, response, body, options) {
  const expectedStatuses = testCase.statuses ?? [200];
  if (!expectedStatuses.includes(response.status)) {
    return `expected HTTP ${expectedStatuses.join("/")}, got ${response.status}`;
  }

  for (const [name, value] of options.securityHeaders ? SECURITY_HEADERS : []) {
    if (response.headers.get(name) !== value) {
      return `expected ${name}: ${value}, got ${response.headers.get(name) ?? "missing"}`;
    }
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (testCase.contentType && !contentType.includes(testCase.contentType)) {
    return `expected content-type ${testCase.contentType}, got ${contentType || "missing"}`;
  }

  if (testCase.owner) {
    const owner = response.headers.get("x-cf-static-page")?.toLowerCase() ?? "";
    if (owner !== testCase.owner) {
      return `expected x-cf-static-page=${testCase.owner}, got ${owner || "missing"}`;
    }
  }

  const requiredBodyParts = Array.isArray(testCase.bodyIncludes)
    ? testCase.bodyIncludes
    : testCase.bodyIncludes ? [testCase.bodyIncludes] : [];
  const missingBodyPart = requiredBodyParts.find((part) => !body.includes(part));
  if (missingBodyPart) {
    return `response body is missing ${JSON.stringify(missingBodyPart)}`;
  }

  if (testCase.vary && !response.headers.get("vary")?.toLowerCase().includes(testCase.vary)) {
    return `expected vary to include ${testCase.vary}, got ${response.headers.get("vary") || "missing"}`;
  }

  if (testCase.header && response.headers.get(testCase.header[0]) !== testCase.header[1]) {
    return `expected ${testCase.header[0]}: ${testCase.header[1]}, got ${response.headers.get(testCase.header[0]) ?? "missing"}`;
  }

  if (testCase.allow && response.headers.get("allow") !== testCase.allow) {
    return `expected allow ${testCase.allow}, got ${response.headers.get("allow") || "missing"}`;
  }

  if (testCase.location) {
    const location = response.headers.get("location");
    if (!location || new URL(location, "http://smoke.local").pathname !== testCase.location) {
      return `expected location ${testCase.location}, got ${location || "missing"}`;
    }
  }

  return null;
}

async function runCase(origin, testCase, options) {
  let lastFailure = "request did not run";
  for (let attempt = 1; attempt <= options.attempts; attempt += 1) {
    try {
      const { response, body } = await fetchCase(origin, testCase);
      const failure = validateCase(testCase, response, body, options);
      if (!failure) {
        console.log(`PASS ${testCase.name} · HTTP ${response.status}`);
        return;
      }
      lastFailure = failure;
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }

    console.log(`WAIT ${testCase.name} · ${lastFailure} · attempt ${attempt}/${options.attempts}`);
    if (attempt < options.attempts && options.retryDelayMs > 0) {
      await sleep(options.retryDelayMs);
    }
  }

  throw new Error(`${testCase.name}: ${lastFailure}`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const cases = [
    ...(["main", "all"].includes(options.scope) ? mainCases() : []),
    ...(["patch", "all"].includes(options.scope) ? patchCases() : []),
  ]
    .filter((testCase) => options.securityHeaders || !testCase.securityHeadersOnly)
    .filter((testCase) => options.apiRouter || !testCase.apiRouterOnly);

  console.log(`Cloudflare route smoke · ${options.origin} · ${options.scope} · ${cases.length} checks`);
  const failures = [];
  for (const testCase of cases) {
    try {
      await runCase(options.origin, testCase, options);
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
  }

  if (failures.length > 0) {
    console.error(`\n${failures.length} smoke check(s) failed:`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
    return;
  }

  console.log(`\nAll ${cases.length} smoke checks passed.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
