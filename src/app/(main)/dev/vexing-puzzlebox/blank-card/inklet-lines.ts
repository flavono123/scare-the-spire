import type { MerchantLineKind } from "@/lib/merchant-feedback";

/**
 * The Inklet's bubble lines in place of the merchant's. The game gives the Inklet no
 * dialogue (only move names), so these are service-written, in the voice of the ink
 * creature that blotted the card out. success: a word comes back; failure: a missing
 * word or a wrong card; forbidden: a refused proposal.
 */
export const INKLET_LINES: Record<MerchantLineKind, string[]> = {
  success: [
    "앗, 거긴 덜 지웠는데!",
    "칫, 그건 남겨 둔 거라고!",
    "내 잉크가 벗겨진다...!",
  ],
  failure: [
    "히히, 그런 말은 처음부터 없었어!",
    "땡! 잉크만 번졌네~",
    "틀렸어! 더 까맣게 칠해 버릴 테야!",
  ],
  forbidden: [
    "한 글자로는 어림없지!",
    "그건 아무 카드에나 다 써 있잖아~",
    "그렇게 날로 먹으려고?",
  ],
  space: [],
};
