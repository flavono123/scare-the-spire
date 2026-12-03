"use client";

import { useState } from "react";
import { DisplayedProfileNickname } from "@/components/profile/displayed-profile-nickname";
import { ProfilePalettePicker, type ProfilePalettePickerCopy } from "@/components/profile/profile-palette-picker";
import Image from "@/components/ui/static-image";
import {
  CONTACT_OPERATOR_NICKNAME_MAX,
  type ContactOperatorAvatarKind,
  type ContactOperatorProfile,
} from "@/lib/contact-operator-profile";
import { cn } from "@/lib/utils";

export interface ContactOperatorTokenChoice {
  kind: ContactOperatorAvatarKind;
  id: string;
  label: string;
  iconUrl: string;
}

/** Dev only: the operator's token and nickname in 작은 우편함 threads (data/contact-operator-profile.json). */
export function ContactOperatorProfileForm({
  current,
  choices,
  paletteCopy,
  save,
}: {
  current: ContactOperatorProfile;
  choices: ContactOperatorTokenChoice[];
  paletteCopy: ProfilePalettePickerCopy;
  save: (formData: FormData) => Promise<void>;
}) {
  const [draft, setDraft] = useState(current);
  const groups = (["npc", "character", "boss"] as const).map((kind) => choices.filter((choice) => choice.kind === kind));

  return (
    <form action={save} data-contact-operator-profile className="mb-5 rounded-md border border-border bg-card/35 p-4">
      <input type="hidden" name="profile" value={JSON.stringify(draft)} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold text-muted-foreground">운영자 프로필</span>
        <DisplayedProfileNickname
          nickname={draft.nickname || "-"}
          isOwner={false}
          size={28}
          className="text-sm font-bold"
          nicknameClassName="text-primary"
          authorToken={draft}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {draft.avatarKind === "character" && (
          <ProfilePalettePicker
            paletteId={draft.paletteId}
            paletteSwapped={draft.paletteSwapped}
            copy={paletteCopy}
            locale="ko"
            onPick={(id) => setDraft((value) => (
              id === null
                ? { ...value, paletteId: null, paletteSwapped: false }
                : value.paletteId === id
                  ? { ...value, paletteSwapped: !value.paletteSwapped }
                  : { ...value, paletteId: id, paletteSwapped: false }
            ))}
          />
        )}
        <input
          type="text"
          aria-label="운영자 닉네임"
          value={draft.nickname}
          maxLength={CONTACT_OPERATOR_NICKNAME_MAX}
          onChange={(event) => setDraft((value) => ({ ...value, nickname: event.target.value }))}
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-background/70 px-3 text-sm text-foreground outline-none focus:border-primary/60"
        />
        <button
          type="submit"
          disabled={!draft.nickname.trim()}
          className="h-9 rounded-md border border-primary/30 bg-primary/10 px-3 text-sm font-semibold text-primary hover:bg-primary/20 disabled:opacity-35"
        >
          저장
        </button>
      </div>
      <div className="mt-3 space-y-1.5">
        {groups.map((items) => (
          <div key={items[0]?.kind} className="flex flex-wrap gap-0.5">
            {items.map((choice) => {
              const active = choice.kind === draft.avatarKind && choice.id === draft.avatarId;
              return (
                <button
                  key={`${choice.kind}:${choice.id}`}
                  type="button"
                  title={choice.label}
                  aria-label={choice.label}
                  aria-pressed={active}
                  data-contact-operator-token={choice.id}
                  onClick={() => setDraft((value) => ({
                    ...value,
                    avatarKind: choice.kind,
                    avatarId: choice.id,
                    ...(choice.kind === "character" ? {} : { paletteId: null, paletteSwapped: false }),
                  }))}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <Image
                    src={choice.iconUrl}
                    alt=""
                    width={30}
                    height={30}
                    className={cn(
                      "h-7 w-7 object-contain transition-[transform,filter]",
                      active ? "scale-110 brightness-125 drop-shadow-[0_0_5px_rgba(234,179,8,0.45)]" : "opacity-70 hover:opacity-100",
                    )}
                  />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </form>
  );
}
