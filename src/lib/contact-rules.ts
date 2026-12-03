/**
 * Contact inquiry rules shared by the page, the legacy insert and the Worker's
 * /api/write/contact-inquiries (docs/supabase-exit/STEP1_DESIGN.md 9.3). No
 * imports: the Worker bundle uses it. Mirrors the table's CHECK constraints.
 */

export const CONTACT_MESSAGE_MIN_LENGTH = 10;
export const CONTACT_MESSAGE_MAX_LENGTH = 8000;
export const CONTACT_EMAIL_MAX_LENGTH = 254;

export const CONTACT_CATEGORIES = ["bug", "correction", "feedback", "report", "partnership", "other"] as const;
export type ContactCategory = (typeof CONTACT_CATEGORIES)[number];

export const CONTACT_SERVICE_LOCALES = ["ko", "en"] as const;
export const CONTACT_GAME_LOCALES = [
  "kor", "eng", "zhs", "jpn", "deu", "fra", "ita", "spa", "esp", "ptb", "rus", "pol", "tha", "tur",
] as const;

const EMAIL = /^[^\s@]+@[^\s@]+[.][^\s@]+$/;

export function sanitizeContactSourcePath(value: string | null | undefined): string {
  const path = value?.trim().split(/[?#]/, 1)[0] ?? "";
  if (!path.startsWith("/")) return "/";
  return path.slice(0, 512) || "/";
}

/** The author snapshot an inquiry or a user reply carries (the columns of migration 0011). */
export type ContactAuthorRow = {
  nickname: string | null;
  avatar_id: string | null;
  avatar_kind: "character" | "boss" | null;
  palette_id: string | null;
  palette_swapped: 0 | 1;
};

const NO_AUTHOR: ContactAuthorRow = { nickname: null, avatar_id: null, avatar_kind: null, palette_id: null, palette_swapped: 0 };
const AVATAR_ID = /^[A-Z0-9_]{1,40}$/;
const PALETTE_ID = /^[-a-z0-9_]{1,40}$/;

/**
 * The author snapshot of `{ nickname, avatarId, avatarKind, paletteId, paletteSwapped }`, all columns
 * NULL when the input has none, or undefined when a field breaks a column CHECK.
 */
export function contactAuthorRow(input: unknown): ContactAuthorRow | undefined {
  if (input === null || input === undefined) return NO_AUTHOR;
  if (typeof input !== "object" || Array.isArray(input)) return undefined;
  const author = input as Record<string, unknown>;
  const text = (value: unknown, valid: (text: string) => boolean): string | null | undefined => {
    if (value === null || value === undefined) return null;
    return typeof value === "string" && valid(value) ? value : undefined;
  };
  const nickname = text(
    typeof author.nickname === "string" ? author.nickname.trim() : author.nickname,
    (value) => Array.from(value).length >= 1 && Array.from(value).length <= 24,
  );
  const avatarId = text(author.avatarId, (value) => AVATAR_ID.test(value));
  const avatarKind = text(author.avatarKind, (value) => value === "character" || value === "boss");
  const paletteId = text(author.paletteId, (value) => PALETTE_ID.test(value));
  const swapped = author.paletteSwapped;
  if (nickname === undefined || avatarId === undefined || avatarKind === undefined || paletteId === undefined) return undefined;
  if (swapped !== undefined && swapped !== null && typeof swapped !== "boolean") return undefined;
  return {
    nickname,
    avatar_id: avatarId,
    avatar_kind: avatarKind as ContactAuthorRow["avatar_kind"],
    palette_id: paletteId,
    palette_swapped: swapped === true && paletteId ? 1 : 0,
  };
}

export type ContactInquiryRow = {
  author: ContactAuthorRow;
  category: ContactCategory;
  message: string;
  reply_email: string | null;
  page_path: string;
  service_locale: string;
  game_locale: string;
  viewport_width: number | null;
  viewport_height: number | null;
};

function viewport(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 10000 ? (value as number) : undefined;
}

/** The row to insert, or null when the input breaks a rule the table would refuse. */
export function contactInquiryRow(input: {
  category: unknown;
  message: unknown;
  replyEmail: unknown;
  pagePath: unknown;
  serviceLocale: unknown;
  gameLocale: unknown;
  viewportWidth: unknown;
  viewportHeight: unknown;
  author?: unknown;
}): ContactInquiryRow | null {
  const author = contactAuthorRow(input.author);
  if (!author) return null;
  if (typeof input.category !== "string" || !(CONTACT_CATEGORIES as readonly string[]).includes(input.category)) return null;
  if (typeof input.message !== "string") return null;
  const message = input.message.trim();
  const length = Array.from(message).length;
  if (length < CONTACT_MESSAGE_MIN_LENGTH || length > CONTACT_MESSAGE_MAX_LENGTH) return null;
  let email: string | null = null;
  if (input.replyEmail !== null && input.replyEmail !== undefined) {
    if (typeof input.replyEmail !== "string") return null;
    const trimmed = input.replyEmail.trim().toLowerCase();
    if (trimmed) {
      if (trimmed.length < 3 || trimmed.length > CONTACT_EMAIL_MAX_LENGTH || !EMAIL.test(trimmed)) return null;
      email = trimmed;
    }
  }
  if (input.category === "partnership" && !email) return null;
  if (typeof input.pagePath !== "string" && input.pagePath !== null && input.pagePath !== undefined) return null;
  if (typeof input.serviceLocale !== "string" || !(CONTACT_SERVICE_LOCALES as readonly string[]).includes(input.serviceLocale)) return null;
  if (typeof input.gameLocale !== "string" || !(CONTACT_GAME_LOCALES as readonly string[]).includes(input.gameLocale)) return null;
  const width = viewport(input.viewportWidth);
  const height = viewport(input.viewportHeight);
  if (width === undefined || height === undefined) return null;
  return {
    author,
    category: input.category as ContactCategory,
    message,
    reply_email: email,
    page_path: sanitizeContactSourcePath(input.pagePath as string | null | undefined),
    service_locale: input.serviceLocale,
    game_locale: input.gameLocale,
    viewport_width: width,
    viewport_height: height,
  };
}

/** A thread reply (author user): the inquiry id, the trimmed message and the author snapshot, or null. */
export function contactReplyRow(
  input: { id?: unknown; message?: unknown; author?: unknown },
): { inquiry_id: string; message: string; author: ContactAuthorRow } | null {
  const author = contactAuthorRow(input.author);
  if (!author) return null;
  if (typeof input.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)) return null;
  if (typeof input.message !== "string") return null;
  const message = input.message.trim();
  const length = Array.from(message).length;
  if (length < 1 || length > CONTACT_MESSAGE_MAX_LENGTH) return null;
  return { inquiry_id: input.id.toLowerCase(), message, author };
}
