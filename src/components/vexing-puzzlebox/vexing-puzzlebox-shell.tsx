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
  const tabs = places.map((place) => ({
    id: place.id,
    label: placeLabel(place, serviceLocale, gameLocale),
    href: place.href,
    icon: place.token,
  }));
  // Each game heads its page like a Toy Box service: its own token, name, art and line.
  const current = places.find((place) => place.id === active);
  const hero = { connections: copy.guide, "beta-art": copy.heroBetaArt, inky: copy.heroInky, rankings: undefined }[active];

  return (
    <div className="relative isolate min-h-[calc(100svh-3rem)]" data-vexing-puzzlebox-page={active}>
      <ServiceBackground src={current?.art ?? VEXING_PUZZLEBOX_BACKGROUND_SRC} />
      <div className={TOYBOX_WIDE_SHELL_CLASS}>
        <header className="flex items-center gap-3">
          <Image
            src={current?.token ?? ""}
            alt=""
            width={56}
            height={56}
            className="h-14 w-14 shrink-0 object-contain drop-shadow"
          />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              <Link href={localizeHrefWithGameLocale(VEXING_PUZZLEBOX_HREF, serviceLocale, gameLocale)} prefetch={false} className="hover:text-foreground">
                {gameCopy.title}
              </Link>
            </p>
            <h1 className="font-service text-xl font-bold text-primary sm:text-3xl">
              {current ? placeLabel(current, serviceLocale, gameLocale) : gameCopy.title}
            </h1>
            {hero && <h2 className="mt-0.5 font-game-text text-sm text-zinc-300">{hero}</h2>}
          </div>
        </header>
        {/* On phones the icon stacks over the label: three labels side by side outgrow 320px. */}
        <nav className="mt-4 flex items-end gap-3 border-b border-border sm:items-center sm:gap-5" aria-label={copy.tabsLabel}>
          {tabs.map((tab) => {
            const selected = tab.id === active;
            return (
              <Link
                key={tab.id}
                href={localizeHrefWithGameLocale(tab.href, serviceLocale, gameLocale)}
                prefetch={false}
                aria-current={selected ? "page" : undefined}
                className={`relative inline-flex flex-col items-center gap-0.5 pb-2 font-game-title text-xs transition-colors sm:flex-row sm:gap-2 sm:pb-2.5 sm:text-sm ${
                  selected
                    ? "font-semibold text-primary"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Image src={tab.icon} alt="" width={48} height={48} className="h-6 w-6 object-contain" />
                <span className="whitespace-nowrap">{tab.label}</span>
                {selected && <span className="absolute inset-x-0 -bottom-px h-0.5 bg-primary" />}
              </Link>
            );
          })}
          <div className="ml-auto pb-1.5">
            <PuzzleboxSoundSettings
              title={gameCopy.soundTab}
              musicLabel={gameCopy.musicVolume}
              effectsLabel={gameCopy.sfxVolume}
              waitingLabel={copy.musicWaiting}
            />
          </div>
        </nav>
        <div className="mt-5">
          <VexingPuzzleboxEffects gameCopy={gameCopy}>{children}</VexingPuzzleboxEffects>
        </div>
      </div>
    </div>
  );
}
