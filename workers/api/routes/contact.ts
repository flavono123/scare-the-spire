import type { ApiRoute } from "../router";

/**
 * The contact group (docs/supabase-exit/STEP1_DESIGN.md 9.3): the nav mailbox dot, the inquiry form
 * and thread replies. All need an identity.
 */

export const contactRoutes: readonly ApiRoute[] = [
  {
    id: "me.mailbox",
    method: "GET",
    path: "/api/me/mailbox",
    group: "contact",
    access: "me",
    query: {},
  },
  {
    id: "write.contact-inquiries",
    method: "POST",
    path: "/api/write/contact-inquiries",
    group: "contact",
    access: "write",
    query: {},
    body: { maxBytes: 48 * 1024 },
  },
  {
    id: "write.contact-inquiries.reply",
    method: "POST",
    path: "/api/write/contact-inquiries/reply",
    group: "contact",
    access: "write",
    query: {},
    body: { maxBytes: 48 * 1024 },
  },
];
