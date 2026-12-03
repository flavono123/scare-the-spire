"use client";

import { DisplayedProfileNickname } from "@/components/profile/displayed-profile-nickname";
import { useStoredProfileSnapshot } from "@/hooks/use-user-profile";
import type { ContactAuthorProfile, ContactThreadAuthor } from "@/lib/contact-inquiries";
import { CONTACT_OPERATOR_PROFILE } from "@/lib/contact-operator-profile";

/**
 * Who wrote a 작은 우편함 message: the operator profile for operator replies, else the profile the
 * inquirer had when writing. Rows from before the snapshot show the viewer's own profile to the
 * inquirer and the unset token to the operator.
 */
export function ContactAuthor({
  author,
  profile,
  viewer,
  fallbackNickname,
  size = 18,
}: {
  author: ContactThreadAuthor;
  profile: ContactAuthorProfile | null;
  viewer: "inquirer" | "operator";
  fallbackNickname: string;
  size?: number;
}) {
  const own = useStoredProfileSnapshot();
  const className = "text-xs font-semibold";
  const nicknameClassName = author === "admin" ? "text-primary" : "text-foreground";

  if (author === "admin") {
    return (
      <DisplayedProfileNickname
        nickname={CONTACT_OPERATOR_PROFILE.nickname}
        isOwner={false}
        size={size}
        className={className}
        nicknameClassName={nicknameClassName}
        authorToken={CONTACT_OPERATOR_PROFILE}
      />
    );
  }
  if (profile) {
    return (
      <DisplayedProfileNickname
        nickname={profile.nickname}
        isOwner={false}
        size={size}
        className={className}
        nicknameClassName={nicknameClassName}
        authorToken={profile}
      />
    );
  }
  if (viewer === "inquirer") {
    return (
      <DisplayedProfileNickname
        nickname={own.stored ? own.profile.nickname : fallbackNickname}
        isOwner
        size={size}
        className={className}
        nicknameClassName={nicknameClassName}
      />
    );
  }
  return (
    <DisplayedProfileNickname
      nickname={fallbackNickname}
      isOwner={false}
      size={size}
      className={className}
      nicknameClassName={nicknameClassName}
      authorToken={{ avatarId: null }}
    />
  );
}
