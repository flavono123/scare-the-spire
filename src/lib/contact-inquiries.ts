import type { GameLocale, ServiceLocale } from "@/lib/i18n";
import { ApiError, requireApiVersion } from "@/lib/api-client";
import { apiFetchAsUser } from "@/lib/api-session";
import type { ContactCategory } from "@/lib/contact-rules";
import { USER_PROFILE_STORAGE_KEY, hasStoredUserProfile, readStoredUserProfile } from "@/lib/user-profile";

/**
 * Contact inquiries and the profile's inquiry history, through the Worker only
 * (docs/supabase-exit/STEP1_DESIGN.md 9.3, 9.4). Step 6 (docs/supabase-exit/STEP6_PLAN.md
 * WP-D): there is no direct Supabase path, so a former legacy signal is the
 * same outage as any other (src/lib/api-client.ts).
 */

export {
  CONTACT_EMAIL_MAX_LENGTH,
  CONTACT_MESSAGE_MAX_LENGTH,
  CONTACT_MESSAGE_MIN_LENGTH,
  type ContactCategory,
} from "@/lib/contact-rules";

export type ContactInquiryEnv = "development" | "production";
export type ContactInquiryStatus = "new" | "reviewing" | "done" | "spam";

export type ContactThreadAuthor = "user" | "admin";

/** The sender's profile as written (migration 0011); null on rows written before it and on operator replies. */
export interface ContactAuthorProfile {
  nickname: string;
  avatarId: string | null;
  avatarKind: string | null;
  paletteId: string | null;
  paletteSwapped: boolean;
}

export interface ContactThreadMessage {
  author: ContactThreadAuthor;
  message: string;
  createdAt: string;
  profile: ContactAuthorProfile | null;
}

interface ContactAuthorColumns {
  nickname?: string | null;
  avatar_id?: string | null;
  avatar_kind?: string | null;
  palette_id?: string | null;
  palette_swapped?: boolean | number | null;
}

export function contactAuthorProfile(row: ContactAuthorColumns): ContactAuthorProfile | null {
  if (!row.nickname) return null;
  return {
    nickname: row.nickname,
    avatarId: row.avatar_id ?? null,
    avatarKind: row.avatar_kind ?? null,
    paletteId: row.palette_id ?? null,
    paletteSwapped: row.palette_swapped === true || row.palette_swapped === 1,
  };
}

/** The writer's stored profile for a new inquiry or reply; none when no profile was ever saved (the unset token). */
function currentContactAuthor(): Record<string, unknown> | undefined {
  if (typeof window === "undefined" || !hasStoredUserProfile(window.localStorage.getItem(USER_PROFILE_STORAGE_KEY))) {
    return undefined;
  }
  const profile = readStoredUserProfile();
  return {
    nickname: profile.nickname,
    avatarId: profile.avatarId,
    avatarKind: profile.avatarKind,
    paletteId: profile.paletteId,
    paletteSwapped: profile.paletteSwapped,
  };
}

export interface ContactInquiryHistoryItem {
  id: string;
  category: ContactCategory;
  message: string;
  env: ContactInquiryEnv;
  status: ContactInquiryStatus;
  /** The latest operator reply (also the last admin message of the thread). */
  adminResponse: string | null;
  /** Null when a reply exists and has not been opened. Omitted when the column is not deployed yet. */
  replySeenAt?: string | null;
  createdAt: string;
  /** The inquirer's profile on the first message. */
  profile: ContactAuthorProfile | null;
  /** Replies after the first message, oldest first. */
  messages: ContactThreadMessage[];
}

interface ContactInquiryHistoryRow extends ContactAuthorColumns {
  id: string;
  category: ContactCategory;
  message: string;
  env: ContactInquiryEnv;
  status: ContactInquiryStatus;
  admin_response: string | null;
  reply_seen_at?: string | null;
  created_at: string;
  messages?: ({ author: ContactThreadAuthor; message: string; created_at: string } & ContactAuthorColumns)[];
}

export interface ContactInquiryInput {
  category: ContactCategory;
  message: string;
  replyEmail: string | null;
  pagePath: string;
  serviceLocale: ServiceLocale;
  gameLocale: GameLocale;
  viewportWidth: number | null;
  viewportHeight: number | null;
}

export class ContactInquiryRateLimitError extends Error {
  constructor() {
    super("contact_inquiry_rate_limited");
    this.name = "ContactInquiryRateLimitError";
  }
}

/** The Worker fills the user (identity cookie) and env. Throws ContactInquiryRateLimitError or an ApiError. */
export async function submitContactInquiry(input: ContactInquiryInput): Promise<void> {
  try {
    await apiFetchAsUser("contact", "/api/write/contact-inquiries", {
      method: "POST",
      body: {
        category: input.category,
        message: input.message,
        replyEmail: input.replyEmail,
        pagePath: input.pagePath,
        serviceLocale: input.serviceLocale,
        gameLocale: input.gameLocale,
        viewportWidth: input.viewportWidth,
        viewportHeight: input.viewportHeight,
        author: currentContactAuthor(),
      },
    });
  } catch (error) {
    if (error instanceof ApiError && error.code === "rate_limited") throw new ContactInquiryRateLimitError();
    throw error;
  }
}

function historyItem(row: ContactInquiryHistoryRow): ContactInquiryHistoryItem {
  return {
    id: row.id,
    category: row.category,
    message: row.message,
    env: row.env,
    status: row.status,
    adminResponse: row.admin_response,
    replySeenAt: "reply_seen_at" in row ? row.reply_seen_at ?? null : undefined,
    createdAt: row.created_at,
    profile: contactAuthorProfile(row),
    messages: (row.messages ?? []).map((message) => ({
      author: message.author,
      message: message.message,
      createdAt: message.created_at,
      profile: contactAuthorProfile(message),
    })),
  };
}

/** Appends the caller's reply to their own inquiry. Throws ContactInquiryRateLimitError or an ApiError. */
export async function replyToOwnContactInquiry(id: string, message: string): Promise<void> {
  try {
    await apiFetchAsUser("contact", "/api/write/contact-inquiries/reply", { method: "POST", body: { id, message, author: currentContactAuthor() } });
  } catch (error) {
    if (error instanceof ApiError && error.code === "rate_limited") throw new ContactInquiryRateLimitError();
    throw error;
  }
}

/** This env's inquiries only (docs/supabase-exit/STEP1_DESIGN.md 9.4). Throws on any failure. */
export async function listOwnContactInquiries(): Promise<ContactInquiryHistoryItem[]> {
  const body = await apiFetchAsUser<{ v?: number; rows?: ContactInquiryHistoryRow[] }>(
    "profile",
    "/api/me/profile/inquiries",
  );
  requireApiVersion("profile", body);
  return (body.rows ?? []).map(historyItem);
}

/** Null on any failure, which keeps the mailbox dot as it was. */
export async function hasUnseenContactReply(): Promise<boolean | null> {
  try {
    const body = await apiFetchAsUser<{ v?: number; unseen?: unknown }>("contact", "/api/me/mailbox");
    requireApiVersion("contact", body);
    return typeof body.unseen === "boolean" ? body.unseen : null;
  } catch {
    return null;
  }
}

/** Marking seen twice is harmless; a failure is only logged. */
export async function markOwnContactRepliesSeen(): Promise<void> {
  try {
    await apiFetchAsUser("profile", "/api/write/profile/inquiries-seen", { method: "POST" });
  } catch (error) {
    console.warn("Failed to mark contact replies seen", error instanceof Error ? error.message : error);
  }
}
