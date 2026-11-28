"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { MerchantFeedbackProvider } from "@/components/vexing-puzzlebox/merchant-feedback";
import type { MerchantLineKind } from "@/lib/merchant-feedback";
import { INKLET_LINES } from "./inklet-lines";

type Lines = Record<MerchantLineKind, string[]>;

const InkletLinesContext = createContext<{ lines: Lines; setLines: (lines: Lines) => void }>({
  lines: INKLET_LINES,
  setLines: () => {},
});

export function useInkletLines() {
  return useContext(InkletLinesContext);
}

/** The Inklet speaks through the merchant's bubble, silently, with lines the copy panel can rewrite live. */
export function InkletLinesProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<Lines>(INKLET_LINES);
  return (
    <InkletLinesContext.Provider value={{ lines, setLines }}>
      <MerchantFeedbackProvider lines={lines} silent>
        {children}
      </MerchantFeedbackProvider>
    </InkletLinesContext.Provider>
  );
}
