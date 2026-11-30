import {
  copyFileSync,
  cpSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { CLOUDFLARE_ASSETS_DIR, STS1_WORKER_ASSETS_DIR } from "./cloudflare-assets-dir.mjs";

const appDir = path.join(".next", "server", "app");
const assetsDir = CLOUDFLARE_ASSETS_DIR;
const outDir = path.join(assetsDir, "_cf_static_pages");
// STS1 detail pages go to the STS1 Worker instead (docs/designs/sts1-compendium-worker.md).
const sts1OutDir = path.join(STS1_WORKER_ASSETS_DIR, "_cf_static_pages");
const staticMetadataFiles = [
  { source: "robots.txt.body", target: "robots.txt" },
  { source: "sitemap.xml.body", target: "sitemap.xml" },
];
// Mirrors GAME_LOCALE_BY_PATH_SEGMENT in src/lib/i18n.ts.
const gameLocaleByPathSegment = {
  en: "eng",
  zh: "zhs",
  ja: "jpn",
  de: "deu",
  fr: "fra",
  it: "ita",
  es: "spa",
  "es-419": "esp",
  pt: "ptb",
  ru: "rus",
  pl: "pol",
  th: "tha",
  tr: "tur",
};
const gameLocalePathSegments = new Set(Object.keys(gameLocaleByPathSegment));
const compendiumSegments = new Set([
  "ancients",
  "badges",
  "bestiary",
  "cards",
  "characters",
  "enchantments",
  "encounters",
  "epochs",
  "events",
  "keywords",
  "modifiers",
  "ascensions",
  "blitz-shop",
  "dominions",
  "pets",
  "score",
  "achievements",
  "monsters",
  "potions",
  "powers",
  "relics",
]);
const staticServicePageSegments = new Set([
  "byrdispatch",
  "chemical-x",
  "c-c-c-combo",
  "contact",
  "defragment",
  "history-course",
  "profile",
  "this-or-that",
  "transfigure",
  "pagestorm",
  "colorful-philosophers",
]);
const staticNestedServicePages = [
  ["pagestorm", "write"],
  ["decisions-decisions", "write"],
];
// Same source as STATIC_EXACT_SERVICE_PAGES in workers/static-page-routing.ts.
const placeRegistry = JSON.parse(
  readFileSync(path.join(process.cwd(), "src/data/place-registry.json"), "utf8"),
);
const staticExactServicePages = [
  ...placeRegistry.indexPages,
  ...placeRegistry.places.filter((place) => place.exactRoute).map((place) => place.href),
].map((href) => href.split("/").filter(Boolean));
// Next's prerendered not-found page, served by the Worker for unmatched paths.
const notFoundPage = { source: "_not-found", target: "404" };
const staticDetailShellSegment = "__id__";
const staticServiceDetailSegments = new Set([
  "chemical-x",
  "c-c-c-combo",
  "this-or-that",
  "transfigure",
  "history-course",
  "decisions-decisions",
  "defragment",
  "pagestorm",
  "colorful-philosophers",
  "stories",
]);
const defragmentFederatedServices = new Set([
  "combo",
  "transfigure",
  "this_or_that",
  "chemical_x",
  "decisions_decisions",
  "favorite_tournament",
  "pagestorm",
  "history_course",
]);
const sts1CompendiumSegments = new Set([
  "cards",
  "characters",
  "monsters",
  "potions",
  "powers",
  "relics",
  "events",
  "keywords",
  "ascensions",
  "modifiers",
  "blights",
  "neow",
  "achievements",
  "score-bonuses",
]);
// React Flight writes a page's eager images into its RSC payload as hint rows, and
// the Flight client applies hint rows as soon as it parses them, so a <Link>
// prefetch would preload those images on whatever page is open and the browser
// warns that they went unused. Only the document needs them: drop the rows from
// every RSC payload. Hint rows are not referenced by other rows; the HTML keeps
// its <link rel="preload"> tags.
const imageHintRows = /^:HL\["[^"\n]*","image"[^\n]*\n/gm;
// The static Compendium detail also preloads GC Batang's common-character subset
// on ko detail documents (compendium-direct-detail-route.tsx).
const staticDetailSubsetHref = "/fonts/GyeonggiCheonnyeonBatangBold-common.woff2";
const staticDetailHintRows = [
  /^:HL\["\/fonts\/GyeonggiCheonnyeonBatangBold-common\.woff2",[^\n]*\n/gm,
  imageHintRows,
];

// Next's PrefetchHint.InliningHintsStale on the route tree's root node. The client
// expires a route carrying it and refetches, and only a .segments response clears
// it, which the Worker does not serve: every <Link> prefetch would loop. It stays
// off through `prefetchInlining: false` in next.config.ts; fail if a Next upgrade
// brings it back or moves the tree.
const inliningHintsStaleBit = 512;
const rootRouteHints = /^0:\{[^\n]*?"t":\{"t":\{"s":"[^"]*","h":(\d+)/m;

function walk(dir, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, files);
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

function staticPageRelativePath(file) {
  const relative = path.relative(appDir, file);
  const parsed = path.parse(relative);
  if (parsed.ext !== ".html" && parsed.ext !== ".rsc") return null;

  const parts = parsed.dir.split(path.sep).filter(Boolean);
  if (parts.length === 0 && (parsed.name === "index" || gameLocalePathSegments.has(parsed.name))) {
    return `${parsed.name}${parsed.ext}`;
  }

  const isDefaultLocaleServicePage = parts.length === 0 && staticServicePageSegments.has(parsed.name);
  const isGameLocaleServicePage =
    parts.length === 1
    && gameLocalePathSegments.has(parts[0])
    && staticServicePageSegments.has(parsed.name);
  if (isDefaultLocaleServicePage || isGameLocaleServicePage) {
    return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
  }

  const isDefaultNestedServicePage =
    parts.length === 1
    && staticNestedServicePages.some(([service, nested]) => (
      parts[0] === service && parsed.name === nested
    ));
  const isGameLocaleNestedServicePage =
    parts.length === 2
    && gameLocalePathSegments.has(parts[0])
    && staticNestedServicePages.some(([service, nested]) => (
      parts[1] === service && parsed.name === nested
    ));
  if (isDefaultNestedServicePage || isGameLocaleNestedServicePage) {
    return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
  }

  const routeParts = [...parts, parsed.name];
  const unprefixedRouteParts = gameLocalePathSegments.has(routeParts[0])
    ? routeParts.slice(1)
    : routeParts;
  const isExactServicePage = staticExactServicePages.some((page) => (
    page.length === unprefixedRouteParts.length
    && page.every((segment, index) => unprefixedRouteParts[index] === segment)
  ));
  if (isExactServicePage) {
    return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
  }

  const isDefaultLocaleDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 1
    && staticServiceDetailSegments.has(parts[0]);
  const isGameLocaleDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 2
    && gameLocalePathSegments.has(parts[0])
    && staticServiceDetailSegments.has(parts[1]);
  const isDefaultFederatedDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 2
    && parts[0] === "defragment"
    && defragmentFederatedServices.has(parts[1]);
  const isGameLocaleFederatedDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 3
    && gameLocalePathSegments.has(parts[0])
    && parts[1] === "defragment"
    && defragmentFederatedServices.has(parts[2]);
  const isDefaultTournamentDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 2
    && parts[0] === "this-or-that"
    && parts[1] === "tournament";
  const isGameLocaleTournamentDetailShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 3
    && gameLocalePathSegments.has(parts[0])
    && parts[1] === "this-or-that"
    && parts[2] === "tournament";
  const isDefaultInkyShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 2
    && parts[0] === "vexing-puzzlebox"
    && parts[1] === "inky";
  const isGameLocaleInkyShell =
    parsed.name === staticDetailShellSegment
    && parts.length === 3
    && gameLocalePathSegments.has(parts[0])
    && parts[1] === "vexing-puzzlebox"
    && parts[2] === "inky";
  if (
    isDefaultInkyShell
    || isGameLocaleInkyShell
    || isDefaultLocaleDetailShell
    || isGameLocaleDetailShell
    || isDefaultFederatedDetailShell
    || isGameLocaleFederatedDetailShell
    || isDefaultTournamentDetailShell
    || isGameLocaleTournamentDetailShell
  ) {
    return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
  }

  const isDefaultCompendiumRoot = parts.length === 0 && parsed.name === "compendium";
  const isGameLocaleCompendiumRoot =
    parts.length === 1
    && gameLocalePathSegments.has(parts[0])
    && parsed.name === "compendium";
  if (isDefaultCompendiumRoot || isGameLocaleCompendiumRoot) {
    return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
  }

  const compendiumIndex = parts.indexOf("compendium");
  if (compendiumIndex < 0 || compendiumIndex > 1) return null;

  const isIndex = parts.length === compendiumIndex + 1 && compendiumSegments.has(parsed.name);
  const isServiceLocaleDetail =
    parts.length === compendiumIndex + 2
    && compendiumSegments.has(parts[compendiumIndex + 1])
    && (compendiumIndex === 0 || parts[0] === "en");
  const isSts1Index =
    parts.length === compendiumIndex + 2
    && parts[compendiumIndex + 1] === "sts1"
    && sts1CompendiumSegments.has(parsed.name);
  if (!isIndex && !isServiceLocaleDetail && !isSts1Index && !isSts1Detail(relative)) return null;

  return path.join(parsed.dir, `${parsed.name}${parsed.ext}`);
}

// STS1 detail pages: compendium/sts1/<type>/<slug> and en/compendium/sts1/<type>/<slug>.
function isSts1Detail(relative) {
  const parts = path.parse(relative).dir.split(path.sep).filter(Boolean);
  const compendiumIndex = parts[0] === "en" ? 1 : 0;
  return parts.length === compendiumIndex + 3
    && parts[compendiumIndex] === "compendium"
    && parts[compendiumIndex + 1] === "sts1"
    && sts1CompendiumSegments.has(parts[compendiumIndex + 2]);
}

function documentLocaleSegment(relative) {
  const parsed = path.parse(relative);
  if (parsed.ext !== ".html") return null;
  return parsed.dir ? relative.split(path.sep)[0] : parsed.name;
}

function documentGameLocale(relative) {
  return gameLocaleByPathSegment[documentLocaleSegment(relative)] ?? null;
}

/**
 * The no-JavaScript header comes from the shared layout, which cannot know the
 * game locale and links under /en. Point those links at the page's own prefix.
 */
function localizeNoScriptHeader(html, segment) {
  if (segment === "en") return html;
  return html.replace(/<noscript><header[\s\S]*?<\/noscript>/, (header) =>
    header.replace(/href="\/en(?=["/])/g, `href="/${segment}`));
}

function setHtmlTagAttribute(tag, name, value) {
  const attribute = new RegExp(`\\s${name}="[^"]*"`);
  return attribute.test(tag)
    ? tag.replace(attribute, ` ${name}="${value}"`)
    : tag.replace(/^<html\b/, `<html ${name}="${value}"`);
}

/**
 * The shared root layout prerenders <html lang="ko">. Locale-prefixed pages use
 * the English service UI, so fix the document attributes before serving them.
 * Error shells (<html id="__next_error__">) have none, so they are added.
 */
function localizeDocumentRoot(html, gameLocale, relative) {
  const match = /<html\b[^>]*>/.exec(html);
  if (!match) throw new Error(`No <html> tag in ${relative}`);
  const tag = [
    ["lang", "en"],
    ["data-service-locale", "en"],
    ["data-game-locale", gameLocale],
  ].reduce((current, [name, value]) => setHtmlTagAttribute(current, name, value), match[0]);
  const localized = `${html.slice(0, match.index)}${tag}${html.slice(match.index + match[0].length)}`;
  return localizeNoScriptHeader(localized, documentLocaleSegment(relative));
}

// STS2 detail pages: compendium/<type>/<id> and en/compendium/<type>/<id>.
function isCompendiumDetail(relative) {
  const parts = path.parse(relative).dir.split(path.sep).filter(Boolean);
  const compendiumIndex = parts[0] === "en" ? 1 : 0;
  return parts.length === compendiumIndex + 2
    && parts[compendiumIndex] === "compendium"
    && compendiumSegments.has(parts[compendiumIndex + 1]);
}

function assertFreshPrefetchHints(rsc, relative) {
  const hints = rootRouteHints.exec(rsc)?.[1];
  if (hints === undefined) throw new Error(`No root route hints found in ${relative}`);
  if (Number(hints) & inliningHintsStaleBit) {
    throw new Error(`${relative} has stale prefetch hints: the client would refetch it in a loop`);
  }
}

function stripStaticDetailHints(rsc, relative) {
  const stripped = staticDetailHintRows.reduce((current, row) => current.replace(row, ""), rsc);
  if (stripped.includes(staticDetailSubsetHref)) {
    throw new Error(`${relative} still references ${staticDetailSubsetHref} outside a hint row`);
  }
  return stripped;
}

if (!statSync(appDir, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error(`${appDir} does not exist. Run next build before copying static pages.`);
}
if (!statSync(assetsDir, { throwIfNoEntry: false })?.isDirectory()) {
  throw new Error(`${assetsDir} does not exist. Run scripts/collect-cf-assets.mjs first.`);
}

rmSync(outDir, { recursive: true, force: true });
rmSync(STS1_WORKER_ASSETS_DIR, { recursive: true, force: true });

let count = 0;
let sts1Count = 0;
let localizedCount = 0;
let strippedHintCount = 0;
for (const file of walk(appDir)) {
  const relative = staticPageRelativePath(file);
  if (!relative) continue;

  const sts1Detail = isSts1Detail(relative);
  if (sts1Detail) sts1Count += 1;
  const output = path.join(sts1Detail ? sts1OutDir : outDir, relative);
  mkdirSync(path.dirname(output), { recursive: true });
  const gameLocale = documentGameLocale(relative);
  if (gameLocale) {
    writeFileSync(output, localizeDocumentRoot(readFileSync(file, "utf8"), gameLocale, relative));
    localizedCount += 1;
  } else if (relative.endsWith(".rsc")) {
    const rsc = readFileSync(file, "utf8");
    const detail = isCompendiumDetail(relative);
    if (detail) assertFreshPrefetchHints(rsc, relative);
    const stripped = detail ? stripStaticDetailHints(rsc, relative) : rsc.replace(imageHintRows, "");
    writeFileSync(output, stripped);
    if (stripped !== rsc) strippedHintCount += 1;
  } else {
    copyFileSync(file, output);
  }
  count += 1;
}

for (const extension of [".html", ".rsc"]) {
  const source = path.join(appDir, `${notFoundPage.source}${extension}`);
  if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Missing prerendered not-found page: ${source}`);
  }
  copyFileSync(source, path.join(outDir, `${notFoundPage.target}${extension}`));
  count += 1;
}

if (count === 0) {
  throw new Error("No Cloudflare static HTML/RSC files were copied.");
}

console.log(`Copied ${count} Cloudflare static page asset(s) to ${outDir} and ${sts1OutDir} (${sts1Count} STS1 detail, ${localizedCount} with an English document root, ${strippedHintCount} RSC without image hints)`);

// Before the prune step on purpose: the STS1 Worker keeps every chunk of this build, so
// its pages still load when the main Worker is on another build (the main Worker
// forwards /_next/static misses to it).
cpSync(path.join(assetsDir, "_next", "static"), path.join(STS1_WORKER_ASSETS_DIR, "_next", "static"), {
  recursive: true,
});
console.log(`Copied ${path.join(assetsDir, "_next", "static")} to ${path.join(STS1_WORKER_ASSETS_DIR, "_next", "static")}`);

for (const metadataFile of staticMetadataFiles) {
  const source = path.join(appDir, metadataFile.source);
  if (!statSync(source, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Missing generated metadata body: ${source}`);
  }
  copyFileSync(source, path.join(assetsDir, metadataFile.target));
}

console.log(`Copied ${staticMetadataFiles.length} Cloudflare static metadata asset(s) to ${assetsDir}`);
