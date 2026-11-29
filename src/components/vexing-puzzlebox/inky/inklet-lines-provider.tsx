"use client";

import type { ReactNode } from "react";
import { MerchantFeedbackProvider } from "@/components/vexing-puzzlebox/merchant-feedback";
import type { InkyGameCopy } from "@/lib/borrowed-game-copy-types";

/**
 * The Inklet speaks through the merchant's bubble, silently, with lines other speakers of the
 * game say. The bubble's "space" kind, unused here, carries the line for a named card.
 */
export function InkletLinesProvider({ copy, children }: { copy: InkyGameCopy; children: ReactNode }) {
  return (
    <MerchantFeedbackProvider
      lines={{
        success: copy.successLines,
        failure: copy.failureLines,
        forbidden: copy.forbiddenLines,
        space: copy.solvedLine ? [copy.solvedLine] : [],
      }}
      silent
    >
      {children}
    </MerchantFeedbackProvider>
  );
}
