import type { Metadata } from "next";
import type { ServiceLocale } from "@/lib/i18n";
import { withSearchCanonical } from "@/lib/search-canonical";
import { absoluteSiteUrl, SITE_METADATA_BASE } from "@/lib/site-origin";
import { cacheBustSts2ImageUrl } from "@/lib/sts2-image-cache";

export type PageOgImage = {
  url: string;
  width: number;
  height: number;
  alt: string;
};

export type PageOgImageRule = {
  pattern: string;
  label: string;
  image: PageOgImage;
};

export const DEFAULT_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/coordinate.webp",
  width: 1000,
  height: 760,
  alt: "슬서운 이야기 — 협력 Coordinate",
};

export const NEOWSLETTER_INDEX_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/neows_fury.webp",
  width: 606,
  height: 852,
  alt: "니오우스레터 — 니오우의 격분 Neow's Fury",
};

export const PATCH_NOTES_PAGE_OG_IMAGE: PageOgImage = {
  url: cacheBustSts2ImageUrl("/images/sts2/og/patch-notes.jpg"),
  width: 1200,
  height: 630,
  alt: "슬서운 이야기 패치 노트 — 필연적인 결과 Foregone Conclusion",
};

export const CHEMICAL_X_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/eradicate.webp",
  width: 1000,
  height: 760,
  alt: "케미컬X — 척결 Eradicate",
};

export const COMBO_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/events/amalgamator.webp",
  width: 3440,
  height: 1616,
  alt: "코오오옴보 — 융합자 Amalgamator",
};

export const TRANSFIGURE_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/transfigure.webp",
  width: 1000,
  height: 760,
  alt: "변형 — Transfigure",
};

export const HISTORY_COURSE_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/spoils_map.webp",
  width: 1000,
  height: 760,
  alt: "히스토리 코스 — 보물 지도 Spoils Map",
};

export const THIS_OR_THAT_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/events/this_or_that.webp",
  width: 3440,
  height: 1616,
  alt: "이거 아님 저거? — This or That?",
};

export const DEFRAGMENT_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/defragment.webp",
  width: 1000,
  height: 760,
  alt: "조각모음 — Defragment",
};

export const DECISIONS_DECISIONS_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/decisions_decisions.webp",
  width: 1000,
  height: 760,
  alt: "어려운 결정 — Decisions, Decisions",
};

export const COLORFUL_PHILOSOPHERS_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/events/colorful_philosophers.webp",
  width: 3440,
  height: 1616,
  alt: "다채로운 철학자들 — Colorful Philosophers",
};

export const INKY_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/blade_of_ink.webp",
  width: 1000,
  height: 760,
  alt: "잉크투성이 — 잉크 칼날 Blade of Ink",
};

export const VEXING_PUZZLEBOX_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/events/wood_carvings.webp",
  width: 3440,
  height: 1616,
  alt: "짜증나는 퍼즐상자 — Vexing Puzzlebox",
};

export const PAGESTORM_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/cards/pagestorm.webp",
  width: 1000,
  height: 760,
  alt: "서류 폭풍 — Pagestorm",
};

export const KEYWORD_PAGE_OG_IMAGE: PageOgImage = {
  url: "/images/sts2/ui/topbar/submenu_history_icon.png",
  width: 128,
  height: 128,
  alt: "Keyword",
};

export const PAGE_OG_IMAGE_RULES = [
  {
    pattern: "/chemical-x",
    label: "케미컬X",
    image: CHEMICAL_X_PAGE_OG_IMAGE,
  },
  {
    pattern: "/chemical-x/*",
    label: "케미컬X 상세",
    image: CHEMICAL_X_PAGE_OG_IMAGE,
  },
  {
    pattern: "/c-c-c-combo",
    label: "코오오옴보",
    image: COMBO_PAGE_OG_IMAGE,
  },
  {
    pattern: "/c-c-c-combo/*",
    label: "코오오옴보 상세",
    image: COMBO_PAGE_OG_IMAGE,
  },
  {
    pattern: "/transfigure",
    label: "변형",
    image: TRANSFIGURE_PAGE_OG_IMAGE,
  },
  {
    pattern: "/transfigure/*",
    label: "변형 상세",
    image: TRANSFIGURE_PAGE_OG_IMAGE,
  },
  {
    pattern: "/history-course",
    label: "히스토리 코스",
    image: HISTORY_COURSE_PAGE_OG_IMAGE,
  },
  {
    pattern: "/history-course/*",
    label: "히스토리 코스 상세",
    image: HISTORY_COURSE_PAGE_OG_IMAGE,
  },
  {
    pattern: "/this-or-that/tournament",
    label: "이아저? 월드컵",
    image: THIS_OR_THAT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/this-or-that/tournament/*",
    label: "이아저? 월드컵 상세",
    image: THIS_OR_THAT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/this-or-that",
    label: "이거 아님 저거?",
    image: THIS_OR_THAT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/this-or-that/*",
    label: "이거 아님 저거? 상세",
    image: THIS_OR_THAT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/defragment",
    label: "조각모음",
    image: DEFRAGMENT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/defragment/*",
    label: "조각모음 상세",
    image: DEFRAGMENT_PAGE_OG_IMAGE,
  },
  {
    pattern: "/decisions-decisions",
    label: "어려운 결정",
    image: DECISIONS_DECISIONS_PAGE_OG_IMAGE,
  },
  {
    pattern: "/decisions-decisions/*",
    label: "어려운 결정 상세",
    image: DECISIONS_DECISIONS_PAGE_OG_IMAGE,
  },
  {
    pattern: "/pagestorm",
    label: "서류 폭풍",
    image: PAGESTORM_PAGE_OG_IMAGE,
  },
  {
    pattern: "/pagestorm/*",
    label: "서류 폭풍 글",
    image: PAGESTORM_PAGE_OG_IMAGE,
  },
  {
    pattern: "/vexing-puzzlebox",
    label: "짜증나는 퍼즐상자",
    image: VEXING_PUZZLEBOX_PAGE_OG_IMAGE,
  },
  {
    pattern: "/vexing-puzzlebox/connections",
    label: "짜증나는 퍼즐상자 커넥션스",
    image: VEXING_PUZZLEBOX_PAGE_OG_IMAGE,
  },
  {
    pattern: "/vexing-puzzlebox/beta-art",
    label: "짜증나는 퍼즐상자 베타 아트",
    image: VEXING_PUZZLEBOX_PAGE_OG_IMAGE,
  },
  {
    pattern: "/vexing-puzzlebox/inky",
    label: "짜증나는 퍼즐상자 잉크투성이",
    image: INKY_PAGE_OG_IMAGE,
  },
  {
    pattern: "/vexing-puzzlebox/rankings",
    label: "짜증나는 퍼즐상자 순위",
    image: VEXING_PUZZLEBOX_PAGE_OG_IMAGE,
  },
  {
    pattern: "/colorful-philosophers",
    label: "다채로운 철학자들",
    image: COLORFUL_PHILOSOPHERS_PAGE_OG_IMAGE,
  },
  {
    pattern: "/colorful-philosophers/*",
    label: "다채로운 철학자들 글",
    image: COLORFUL_PHILOSOPHERS_PAGE_OG_IMAGE,
  },
  {
    pattern: "/patches",
    label: "패치 목록",
    image: PATCH_NOTES_PAGE_OG_IMAGE,
  },
  {
    pattern: "/patches/*",
    label: "패치 상세",
    image: PATCH_NOTES_PAGE_OG_IMAGE,
  },
] as const satisfies readonly PageOgImageRule[];

function normalizePathname(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/, 1)[0] ?? "/";
  const withLeadingSlash = withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  const normalized = withLeadingSlash.replace(/\/+/g, "/").replace(/\/$/, "");
  return normalized || "/";
}

export function routePatternMatches(pattern: string, pathname: string): boolean {
  const normalizedPattern = normalizePathname(pattern);
  const normalizedPathname = normalizePathname(pathname);

  if (normalizedPattern.endsWith("/*")) {
    const basePattern = normalizePathname(normalizedPattern.slice(0, -2));
    return normalizedPathname === basePattern || normalizedPathname.startsWith(`${basePattern}/`);
  }

  return normalizedPattern === normalizedPathname;
}

export function findPageOgImageRule(pathname: string): PageOgImageRule | null {
  return PAGE_OG_IMAGE_RULES.find((rule) => routePatternMatches(rule.pattern, pathname)) ?? null;
}

export function getPageOgImage(pathname: string): PageOgImage {
  return findPageOgImageRule(pathname)?.image ?? DEFAULT_PAGE_OG_IMAGE;
}

export function withPageOgImage(
  metadata: Metadata,
  pathname: string,
  serviceLocale: ServiceLocale,
): Metadata {
  const rawImage = getPageOgImage(pathname);
  const image = {
    ...rawImage,
    url: absoluteSiteUrl(rawImage.url),
  };

  const withOg: Metadata = {
    ...metadata,
    metadataBase: SITE_METADATA_BASE,
    openGraph: {
      ...(metadata.openGraph ?? {}),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      ...(metadata.twitter ?? {}),
      images: [image.url],
    },
  };

  // Template paths like /history-course/[runId] are not crawlable URLs.
  if (pathname.includes("[")) return withOg;
  return withSearchCanonical(withOg, pathname, serviceLocale);
}
