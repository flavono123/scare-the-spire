"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useServiceLocale } from "@/hooks/use-service-locale";
import type { ServiceLocale } from "@/lib/i18n";
import { attachPullToReload, PULL_RELOAD_DISTANCE } from "@/lib/pull-to-reload";
import { cn } from "@/lib/utils";
import { serviceMessages } from "@/messages/service";

/**
 * Makes its content a pull-down handle that reloads the page rather than re-querying: the user
 * asked for a real refresh. A click or tap does nothing; Enter and Space reload.
 */
export function StoragePullToReload({
  className,
  serviceLocale,
  children,
}: {
  className?: string;
  /** For pages outside the Next router, where the path cannot tell the locale. */
  serviceLocale?: ServiceLocale;
  children: ReactNode;
}) {
  const pathLocale = useServiceLocale();
  const copy = serviceMessages[serviceLocale ?? pathLocale].comments;
  const ref = useRef<HTMLButtonElement>(null);
  const [pull, setPull] = useState(0);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    return attachPullToReload(ref.current, setPull, () => {
      setReloading(true);
      window.location.reload();
    });
  }, []);

  return (
    <button
      ref={ref}
      type="button"
      // A keyboard activation has no click count.
      onClick={(event) => {
        if (event.detail === 0) window.location.reload();
      }}
      className={cn(
        "w-full cursor-grab select-none active:cursor-grabbing focus-visible:outline focus-visible:outline-1 focus-visible:outline-primary/70 [&_img]:pointer-events-none",
        className,
      )}
    >
      <span
        className={cn("flex flex-col items-center gap-[inherit]", !pull && "transition-transform")}
        style={{ transform: `translateY(${pull * 0.5}px)` }}
      >
        {children}
        <span role="status" className="text-xs font-semibold text-primary">
          {reloading ? copy.loading : `↓ ${pull >= PULL_RELOAD_DISTANCE ? copy.releaseToReload : copy.pullToReload}`}
        </span>
      </span>
    </button>
  );
}
