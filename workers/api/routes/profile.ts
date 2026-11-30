import {
  isProfileActivityFilter,
  isProfileActivityOffset,
  isProfileActivitySort,
} from "../../../src/lib/profile-activity-rules";
import type { ApiRoute } from "../router";

/**
 * The profile group (docs/supabase-exit/STEP1_DESIGN.md 9.4): nickname pools, activity stats and
 * pages, the user's inquiries, and marking replies seen. Everything but the nickname pools needs an
 * identity.
 */

export const profileRoutes: readonly ApiRoute[] = [
  {
    id: "read.profile.nicknames",
    method: "GET",
    path: "/api/read/profile/nicknames",
    group: "profile",
    access: "public",
    query: {},
    rateLimit: "ip",
  },
  {
    id: "me.profile.stats",
    method: "GET",
    path: "/api/me/profile/stats",
    group: "profile",
    access: "me",
    query: {},
  },
  {
    id: "me.profile.activity",
    method: "GET",
    path: "/api/me/profile/activity",
    group: "profile",
    access: "me",
    query: { category: isProfileActivityFilter, sort: isProfileActivitySort, offset: isProfileActivityOffset },
  },
  {
    id: "me.profile.inquiries",
    method: "GET",
    path: "/api/me/profile/inquiries",
    group: "profile",
    access: "me",
    query: {},
  },
  {
    id: "write.profile.inquiries-seen",
    method: "POST",
    path: "/api/write/profile/inquiries-seen",
    group: "profile",
    access: "write",
    query: {},
  },
];
