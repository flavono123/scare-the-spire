"use client";

import { useState } from "react";
import { RichText } from "@/components/rich-text";
import { fragmentFromText, randomFragment, type CardText, type Fragment } from "@/lib/blank-card";
import { cardKey, encodeShare } from "@/lib/inky-daily";

/** Longest opening a link can carry: the span is 6 bits. */
const MAX_SPAN = 40;

/**
 * After a round: a link to the same card for someone else, opening with a fragment the sharer
 * can reroll or write. The link carries the card, the fragment and the time, masked in `?s=`.
 */
export function InkySharePanel({
  text,
  answerId,
  opening,
  label,
}: {
  text: CardText;
  answerId: string;
  opening: Fragment;
  /** The game's "random unintelligible sentence", naming the fragment. */
  label: string;
}) {
  const [fragment, setFragment] = useState<Fragment>(opening);
  const [draft, setDraft] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const span = fragment.offsets.at(-1)! - fragment.offsets[0] + 1;

  const typed = draft.trim() ? fragmentFromText(text, draft) : null;
  const typedOk = typed !== null && typed.offsets.length >= 2 && typed.offsets.at(-1)! - typed.offsets[0] < MAX_SPAN;

  const copyLink = async () => {
    const sharedAt = Date.now();
    const code = encodeShare({ cardKey: cardKey(answerId), start: fragment.offsets[0], length: span, sharedAt });
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("s", code);
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopied(url.toString());
    } catch {
      setCopied(url.toString());
    }
  };

  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border border-primary/30 bg-black/40 p-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-xs text-zinc-400"><RichText text={label} /></span>
        <span className="rounded bg-primary/15 px-2 py-0.5 font-game-text text-base text-primary">{fragment.text}</span>
        <button
          type="button"
          onClick={() => setFragment(randomFragment(text))}
          className="ml-auto rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:border-zinc-500"
        >
          다시 뽑기
        </button>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!typedOk || !typed) return;
          setFragment(typed);
          setDraft("");
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          aria-label="공유할 문구"
          aria-invalid={draft.trim() !== "" && !typedOk}
          autoComplete="off"
          className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100 outline-none focus:border-primary aria-[invalid=true]:border-red-500/70"
        />
        <button type="submit" disabled={!typedOk} className="rounded border border-zinc-700 px-2 text-xs text-zinc-300 hover:border-zinc-500 disabled:opacity-40">
          바꾸기
        </button>
      </form>
      <button
        type="button"
        onClick={copyLink}
        className="rounded bg-primary px-3 py-1.5 font-semibold text-black hover:brightness-110"
      >
        공유 링크 복사
      </button>
      {copied && <p className="break-all text-xs text-zinc-400">복사했습니다 · {copied}</p>}
    </div>
  );
}
