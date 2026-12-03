import { isProfilePaletteId } from "@/lib/profile-palettes";

const KNOWN_CHARACTER_IDS = new Set([
  "IRONCLAD",
  "SILENT",
  "REGENT",
  "NECROBINDER",
  "DEFECT",
  "FOOL",
]);

export type ProfileAvatarKind = "character" | "boss";

export interface UserProfile {
  nickname: string;
  nicknameLocked: boolean;
  characterId: string;
  avatarKind: ProfileAvatarKind;
  avatarId: string;
  paletteId: string | null;
  paletteSwapped: boolean;
  petId: string;
  petSkinId: string | null;
  ancientId: string;
}

export const USER_PROFILE_STORAGE_KEY = "sts-user-profile";
export const USER_PROFILE_CHANGE_EVENT = "sts-user-profile-change";
/** Local-dev stash while toggling anonymous vs stored profile. */
export const USER_PROFILE_DEV_BACKUP_KEY = "sts-user-profile-dev-backup";

/** Game emote `question.png` copied for the unset-profile nickname token. */
export const UNSET_PROFILE_TOKEN_URL = "/images/sts2/profile/unset.webp";

export const DEFAULT_USER_PROFILE: UserProfile = {
  nickname: "닉",
  nicknameLocked: false,
  characterId: "NECROBINDER",
  avatarKind: "character",
  avatarId: "NECROBINDER",
  paletteId: null,
  paletteSwapped: false,
  petId: "OSTY",
  petSkinId: null,
  ancientId: "OROBAS",
};

export type CharacterPoolSlug =
  | "ironclad"
  | "silent"
  | "regent"
  | "necrobinder"
  | "defect"
  | "fool";

const CHARACTER_ICON_SLUGS: Record<string, CharacterPoolSlug> = {
  IRONCLAD: "ironclad",
  SILENT: "silent",
  REGENT: "regent",
  NECROBINDER: "necrobinder",
  DEFECT: "defect",
  FOOL: "fool",
};

/** Boss-room encounter ids from extracted `encounters.json`. */
export const PROFILE_BOSS_AVATAR_IDS = [
  "AEONGLASS_BOSS",
  "CEREMONIAL_BEAST_BOSS",
  "DOORMAKER_BOSS",
  "KAISER_CRAB_BOSS",
  "KNOWLEDGE_DEMON_BOSS",
  "LAGAVULIN_MATRIARCH_BOSS",
  "QUEEN_BOSS",
  "SOUL_FYSH_BOSS",
  "TEST_SUBJECT_BOSS",
  "THE_INSATIABLE_BOSS",
  "THE_KIN_BOSS",
  "VANTOM_BOSS",
  "WATERFALL_GIANT_BOSS",
] as const;

const KNOWN_BOSS_AVATAR_IDS = new Set<string>(PROFILE_BOSS_AVATAR_IDS);

/** Non-player tokens (cut from their Spine art): the operator's only, never a user profile's. */
export const PROFILE_NPC_AVATAR_IDS = ["ARCHITECT"] as const;

export function isKnownCharacterId(id: string | null | undefined): id is string {
  return Boolean(id && KNOWN_CHARACTER_IDS.has(id));
}

export function isBossAvatarId(id: string | null | undefined): id is string {
  return Boolean(id && KNOWN_BOSS_AVATAR_IDS.has(id));
}

export function characterPoolSlug(characterId: string): CharacterPoolSlug {
  return CHARACTER_ICON_SLUGS[characterId.toUpperCase()] ?? "necrobinder";
}

export function characterIconUrl(characterId: string): string {
  const slug = characterPoolSlug(characterId);
  return `/images/sts2/characters/character_icon_${slug}.webp`;
}

export function bossAvatarTokenUrl(encounterId: string): string {
  return `/images/sts2/bosses/${encounterId.toLowerCase()}.webp`;
}

export function npcAvatarTokenUrl(npcId: string): string {
  return `/images/sts2/profile/npc/${npcId.toLowerCase()}.webp`;
}

export function profileAvatarTokenUrl(
  profile: Pick<UserProfile, "avatarKind" | "avatarId" | "characterId">,
): string {
  if (profile.avatarKind === "boss" || isBossAvatarId(profile.avatarId)) {
    return bossAvatarTokenUrl(profile.avatarId);
  }
  return characterIconUrl(profile.avatarId || profile.characterId);
}

export interface AuthorProfileTokenPayload {
  avatar_id: string | null;
  avatar_kind: ProfileAvatarKind | null;
  palette_id: string | null;
  palette_swapped: boolean;
}

export function currentAuthorProfileToken(): AuthorProfileTokenPayload {
  if (typeof window === "undefined") {
    return {
      avatar_id: null,
      avatar_kind: null,
      palette_id: null,
      palette_swapped: false,
    };
  }
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (!hasStoredUserProfile(raw)) {
      return {
        avatar_id: null,
        avatar_kind: null,
        palette_id: null,
        palette_swapped: false,
      };
    }
    const profile = parseStoredUserProfile(raw, DEFAULT_USER_PROFILE);
    return {
      avatar_id: profile.avatarId,
      avatar_kind: profile.avatarKind,
      palette_id: profile.paletteId,
      palette_swapped: Boolean(profile.paletteSwapped),
    };
  } catch {
    return {
      avatar_id: null,
      avatar_kind: null,
      palette_id: null,
      palette_swapped: false,
    };
  }
}

function knownCharacterId(id: string | null | undefined, fallback: string): string {
  return isKnownCharacterId(id) ? id : fallback;
}

function normalizeAvatar(
  profile: Partial<UserProfile> | null | undefined,
  characterId: string,
): Pick<UserProfile, "avatarKind" | "avatarId"> {
  if (profile?.avatarKind === "boss" && isBossAvatarId(profile.avatarId)) {
    return { avatarKind: "boss", avatarId: profile.avatarId };
  }
  return {
    avatarKind: "character",
    avatarId: knownCharacterId(profile?.avatarId, characterId),
  };
}

export function normalizeUserProfile(profile: Partial<UserProfile> | null | undefined, fallback = DEFAULT_USER_PROFILE): UserProfile {
  const characterId = knownCharacterId(profile?.characterId, fallback.characterId);
  const avatar = normalizeAvatar(profile, characterId);
  const paletteId = isProfilePaletteId(profile?.paletteId) ? profile.paletteId : null;
  return {
    nickname: cleanNickname(profile?.nickname ?? fallback.nickname, fallback.nickname),
    nicknameLocked: Boolean(profile?.nicknameLocked ?? fallback.nicknameLocked),
    characterId,
    avatarKind: avatar.avatarKind,
    avatarId: avatar.avatarId,
    paletteId,
    paletteSwapped: Boolean(paletteId && profile?.paletteSwapped),
    petId: profile?.petId || fallback.petId,
    petSkinId: profile?.petSkinId ?? fallback.petSkinId,
    ancientId: profile?.ancientId || fallback.ancientId,
  };
}

export function resolveHistoryCourseDonorNickname(storedRaw: string | null): string {
  return parseStoredUserProfile(storedRaw).nickname;
}

export function readStoredUserProfile(fallback = DEFAULT_USER_PROFILE): UserProfile {
  if (typeof window === "undefined") return fallback;

  return parseStoredUserProfile(window.localStorage.getItem(USER_PROFILE_STORAGE_KEY), fallback);
}

export function parseStoredUserProfile(raw: string | null, fallback = DEFAULT_USER_PROFILE): UserProfile {
  if (!raw) return fallback;

  try {
    return normalizeUserProfile(JSON.parse(raw) as Partial<UserProfile>, fallback);
  } catch {
    return fallback;
  }
}

/** True when `sts-user-profile` has been written. Visit-without-save does not count. */
export function hasStoredUserProfile(raw: string | null | undefined): boolean {
  return typeof raw === "string" && raw.trim().length > 0;
}

function dispatchUserProfileChange(detail?: UserProfile) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    detail
      ? new CustomEvent<UserProfile>(USER_PROFILE_CHANGE_EVENT, { detail })
      : new CustomEvent(USER_PROFILE_CHANGE_EVENT),
  );
}

export function writeStoredUserProfile(profile: UserProfile) {
  if (typeof window === "undefined") return;

  const normalized = normalizeUserProfile(profile);
  window.localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(normalized));
  dispatchUserProfileChange(normalized);
}

export function clearStoredUserProfile() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(USER_PROFILE_STORAGE_KEY);
  dispatchUserProfileChange();
}

export function backupAndClearStoredUserProfile() {
  if (typeof window === "undefined") return;
  const raw = window.localStorage.getItem(USER_PROFILE_STORAGE_KEY);
  if (hasStoredUserProfile(raw) && raw) {
    window.localStorage.setItem(USER_PROFILE_DEV_BACKUP_KEY, raw);
  }
  clearStoredUserProfile();
}

export function restoreStoredUserProfileBackup(): boolean {
  if (typeof window === "undefined") return false;
  const backup = window.localStorage.getItem(USER_PROFILE_DEV_BACKUP_KEY);
  if (!hasStoredUserProfile(backup) || !backup) return false;
  window.localStorage.setItem(USER_PROFILE_STORAGE_KEY, backup);
  dispatchUserProfileChange(parseStoredUserProfile(backup));
  return true;
}

export function hasStoredUserProfileBackup(): boolean {
  if (typeof window === "undefined") return false;
  return hasStoredUserProfile(window.localStorage.getItem(USER_PROFILE_DEV_BACKUP_KEY));
}

function cleanNickname(nickname: string, fallback = DEFAULT_USER_PROFILE.nickname): string {
  const trimmed = nickname.trim();
  return trimmed.slice(0, 20) || fallback;
}
