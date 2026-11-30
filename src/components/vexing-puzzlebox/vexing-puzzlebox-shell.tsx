import Link from "next/link";
import type { ReactNode } from "react";
import { ServiceBackground } from "@/components/service-background";
import { PuzzleboxSoundSettings } from "@/components/vexing-puzzlebox/puzzlebox-audio";
import { VexingPuzzleboxEffects } from "@/components/vexing-puzzlebox/vexing-puzzlebox-effects";
import Image from "@/components/ui/static-image";
import type { VexingPuzzleboxGameCopy } from "@/lib/borrowed-game-copy";
import { localizeHrefWithGameLocale, type GameLocale, type ServiceLocale } from "@/lib/i18n";
import { TOYBOX_WIDE_SHELL_CLASS } from "@/lib/toybox-layout";
import { placeLabel, placesInArea } from "@/lib/place-registry";
import { VEXING_PUZZLEBOX_BACKGROUND_SRC, VEXING_PUZZLEBOX_HREF } from "@/lib/vexing-puzzlebox";
import { serviceMessages } from "@/messages/service";

export function VexingPuzzleboxShell({
  active,
  gameCopy,
  serviceLocale,
  gameLocale,
  children,
}: {
  active: "connections" | "beta-art" | "inky" | "rankings";
  gameCopy: VexingPuzzleboxGameCopy;
  serviceLocale: ServiceLocale;
  gameLocale: GameLocale;
  children: ReactNode;
}) {
  const copy = serviceMessages[serviceLocale].vexingPuzzlebox;
  const places = placesInArea("zzapper").filter((place) => place.kind !== "hub");
  // Each game heads its page like a Toy Box service: its own token, name, art and line.
  const current = places.find((place) => place.id === active);
  const homeHref = localizeHrefWithGameLocale(current?.href ?? VEXING_PUZZLEBOX_HREF, serviceLocale, gameLocale);
  const hero = { connections: copy.guide, "beta-art": copy.heroBetaArt, inky: copy.heroInky, rankings: undefined }[active];

  return (
    <div className="relative isolate min-h-[calc(100svh-3rem)]" data-vexing-puzzlebox-page={active}>
      <ServiceBackground src={current?.art ?? VEXING_PUZZLEBOX_BACKGROUND_SRC} />
      <div className={TOYBOX_WIDE_SHELL_CLASS}>
        <header className="flex items-center gap-3">
          {/* The game's token and name lead to its own root (잉크투성이: today's puzzle, or the calendar once it is done). */}
          <Link href={homeHref} prefetch={false} className="shrink-0 transition-transform hover:scale-105" tabIndex={-1} aria-hidden="true">
            <Image
              src={current?.token ?? ""}
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 object-contain drop-shadow"
            />
          </Link>
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              <Link href={localizeHrefWithGameLocale(VEXING_PUZZLEBOX_HREF, serviceLocale, gameLocale)} prefetch={false} className="hover:text-foreground">
                {gameCopy.title}
              </Link>
            </p>
            <h1 className="font-service text-xl font-bold text-primary sm:text-3xl">
              <Link href={homeHref} prefetch={false} className="hover:brightness-110">
                {current ? placeLabel(current, serviceLocale, gameLocale) : gameCopy.title}
              </Link>
            </h1>
            {hero && <h2 className="mt-0.5 font-game-text text-sm text-zinc-300">{hero}</h2>}
          </div>
          {/* No tabs: each game is its own page, reached from the 짜퍼 hub. */}
          <div className="ml-auto self-start">
            <PuzzleboxSoundSettings
              title={gameCopy.soundTab}
              musicLabel={gameCopy.musicVolume}
              effectsLabel={gameCopy.sfxVolume}
              waitingLabel={copy.musicWaiting}
            />
          </div>
        </header>
        <div className="mt-5">
          <VexingPuzzleboxEffects gameCopy={gameCopy}>{children}</VexingPuzzleboxEffects>
        </div>
      </div>
    </div>
  );
}
