import stored from "../../data/contact-operator-profile.json";
import { PROFILE_PALETTE_PAIRS } from "@/lib/profile-palettes";
import { PROFILE_BOSS_AVATAR_IDS, PROFILE_NPC_AVATAR_IDS, isKnownCharacterId } from "@/lib/user-profile";

/**
 * The operator's profile in 작은 우편함 threads: every operator reply shows this token and nickname.
 * The dev mailbox page edits data/contact-operator-profile.json; the site ships it with the build.
 */
export type ContactOperatorAvatarKind = "character" | "boss" | "npc";

export interface ContactOperatorProfile {
  nickname: string;
  avatarKind: ContactOperatorAvatarKind;
  avatarId: string;
  paletteId: string | null;
  paletteSwapped: boolean;
}

export const CONTACT_OPERATOR_NICKNAME_MAX = 20;

export function isContactOperatorAvatar(kind: unknown, id: unknown): boolean {
  if (typeof id !== "string") return false;
  if (kind === "character") return isKnownCharacterId(id);
  if (kind === "boss") return (PROFILE_BOSS_AVATAR_IDS as readonly string[]).includes(id);
  if (kind === "npc") return (PROFILE_NPC_AVATAR_IDS as readonly string[]).includes(id);
  return false;
}

/** The profile when every field is valid, else null. */
export function parseContactOperatorProfile(value: unknown): ContactOperatorProfile | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const nickname = typeof input.nickname === "string" ? input.nickname.trim() : "";
  const length = Array.from(nickname).length;
  if (length < 1 || length > CONTACT_OPERATOR_NICKNAME_MAX) return null;
  if (!isContactOperatorAvatar(input.avatarKind, input.avatarId)) return null;
  const paletteId = input.paletteId ?? null;
  if (paletteId !== null && !PROFILE_PALETTE_PAIRS.some((pair) => pair.id === paletteId)) return null;
  // Palettes recolor character tokens only.
  const palette = input.avatarKind === "character" ? (paletteId as string | null) : null;
  return {
    nickname,
    avatarKind: input.avatarKind as ContactOperatorAvatarKind,
    avatarId: input.avatarId as string,
    paletteId: palette,
    paletteSwapped: Boolean(palette && input.paletteSwapped === true),
  };
}

const parsed = parseContactOperatorProfile(stored);
if (!parsed) throw new Error("data/contact-operator-profile.json is not a valid operator profile");

export const CONTACT_OPERATOR_PROFILE: ContactOperatorProfile = parsed;
