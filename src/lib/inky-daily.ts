// 잉크투성이 daily puzzles and share links. No React, so scripts can check it.

import type { InkyLang } from "@/lib/blank-card";

/**
 * The day 잉크투성이 opens: puzzles #1–#8 open together (the 7 days before it, then the day
 * itself), then one more each day at RELEASE_HOUR_KST.
 */
export const INKY_LAUNCH = "2026-11-29";
export const INKY_PRELAUNCH = 7;
export const RELEASE_HOUR_KST = 0;
const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;

function launchStart(): number {
  return Date.parse(`${INKY_LAUNCH}T00:00:00Z`) - KST_OFFSET_MS + RELEASE_HOUR_KST * 3_600_000;
}

/** How many of `total` scheduled puzzles are open at `now`. */
export function openPuzzleCount(now: number, total: number): number {
  const elapsed = now - launchStart();
  if (elapsed < 0) return 0;
  return Math.min(total, Math.floor(elapsed / DAY_MS) + INKY_PRELAUNCH + 1);
}

/**
 * When the newest open puzzle opened, or null before launch. Assumes the schedule
 * still has a puzzle for today: importing it here would ship every answer.
 */
export function latestPuzzleReleaseAt(now: number): string | null {
  const elapsed = now - launchStart();
  if (elapsed < 0) return null;
  return new Date(launchStart() + Math.floor(elapsed / DAY_MS) * DAY_MS).toISOString();
}

/** The KST date a puzzle belongs to, "2026-11-24" for #1 when the launch is 12-01. */
export function puzzleDate(puzzle: number): string {
  return new Date(Date.parse(`${INKY_LAUNCH}T00:00:00Z`) + (puzzle - 1 - INKY_PRELAUNCH) * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** The puzzle of a KST date ("2026-11-29" → 8); null for anything else. */
export function puzzleOfDate(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  const puzzle = Math.round((ms - Date.parse(`${INKY_LAUNCH}T00:00:00Z`)) / DAY_MS) + INKY_PRELAUNCH + 1;
  return puzzle >= 1 && puzzleDate(puzzle) === date ? puzzle : null;
}

const INKY_PATH = "/vexing-puzzlebox/inky";

/** A page's 잉크투성이 root, with its locale prefix ("/en/vexing-puzzlebox/inky"). */
export function inkyBasePath(pathname: string): string {
  const at = pathname.indexOf(INKY_PATH);
  return at < 0 ? INKY_PATH : pathname.slice(0, at + INKY_PATH.length);
}

/** The seed of a puzzle's opening fragment, the same for everyone. */
export function puzzleSeed(puzzle: number): number {
  return Math.imul(puzzle, 0x9e3779b1) >>> 0;
}

// Share links: the card, the opening fragment and when it was shared, packed into 12
// base64url characters and masked so the card's id doesn't show in the URL.

/** 24-bit FNV-1a of a card id; scripts/blank-card.selfcheck.ts checks the answer pool has no collision. */
export function cardKey(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash & 0xffffff;
}

export interface SharedPuzzle {
  /** The text the offsets count in. */
  lang: InkyLang;
  cardKey: number;
  /** Opening fragment offsets in the card text: first letter, and the letter count after it. */
  start: number;
  length: number;
  /** When it was shared, ms. Kept to the minute. */
  sharedAt: number;
}

/** The version field also says the language: offsets of one language's text mean nothing in the other's. */
const SHARE_VERSIONS: Record<InkyLang, number> = { kor: 1, eng: 2 };
const SHARE_EPOCH = Date.parse("2026-01-01T00:00:00Z");
const MASK = [0x5a, 0xc3, 0x17, 0x9e, 0x64, 0xb1, 0x2f, 0xd8, 0x43];

/** Fixed-width fields as a string of bits, most significant first. */
function bits(value: number, width: number): string {
  return value.toString(2).padStart(width, "0").slice(-width);
}

/** version 4 bits · card 24 · start 10 · length 6 · minutes 26 = 70 bits, padded to 9 bytes. */
export function encodeShare(share: SharedPuzzle): string {
  const minutes = Math.max(0, Math.floor((share.sharedAt - SHARE_EPOCH) / 60_000));
  const packed = `${bits(SHARE_VERSIONS[share.lang], 4)}${bits(share.cardKey, 24)}${bits(share.start, 10)}${bits(share.length, 6)}${bits(minutes, 26)}00`;
  const bytes = Array.from({ length: 9 }, (_, i) => parseInt(packed.slice(i * 8, i * 8 + 8), 2) ^ MASK[i]);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_");
}

export function decodeShare(code: string): SharedPuzzle | null {
  if (!/^[A-Za-z0-9_-]{12}$/.test(code)) return null;
  let raw: string;
  try {
    raw = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return null;
  }
  const packed = Array.from({ length: 9 }, (_, i) => bits(raw.charCodeAt(i) ^ MASK[i], 8)).join("");
  const field = (from: number, width: number) => parseInt(packed.slice(from, from + width), 2);
  const version = field(0, 4);
  const length = field(38, 6);
  const lang = (Object.keys(SHARE_VERSIONS) as InkyLang[]).find((key) => SHARE_VERSIONS[key] === version);
  if (!lang || length < 1) return null;
  return { lang, cardKey: field(4, 24), start: field(28, 10), length, sharedAt: SHARE_EPOCH + field(44, 26) * 60_000 };
}
