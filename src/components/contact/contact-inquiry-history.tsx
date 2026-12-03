"use client";

import { LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ContactAuthor } from "@/components/contact/contact-author";
import { EngagementSpinner } from "@/components/engagement-spinner";
import { NavAttentionDot } from "@/components/nav-attention-dot";
import { StorageUnavailableNotice } from "@/components/storage-unavailable-notice";
import { useAuth } from "@/hooks/use-auth";
import { publishMailboxReply } from "@/hooks/use-mailbox-reply";
import {
  CONTACT_MESSAGE_MAX_LENGTH,
  ContactInquiryRateLimitError,
  listOwnContactInquiries,
  markOwnContactRepliesSeen,
  replyToOwnContactInquiry,
  type ContactInquiryHistoryItem,
  type ContactInquiryStatus,
} from "@/lib/contact-inquiries";
import type { ServiceLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { contactMessages } from "@/messages/contact";

export interface ContactInquiryHistoryCopy {
  loading: string;
  empty: string;
  noResponse: string;
  inquirerFallback: string;
  replyLabel: string;
  replySend: string;
  replySending: string;
  replyRateLimited: string;
  status: Record<ContactInquiryStatus, string>;
  unavailableTitle: string;
}

function InquiryReplyForm({
  inquiryId,
  copy,
  onSent,
}: {
  inquiryId: string;
  copy: ContactInquiryHistoryCopy;
  onSent: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "rate-limited" | "unavailable">("idle");
  const message = draft.trim();

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!message || state === "sending") return;
    setState("sending");
    try {
      await replyToOwnContactInquiry(inquiryId, message);
      setDraft("");
      setState("idle");
      onSent();
    } catch (error) {
      setState(error instanceof ContactInquiryRateLimitError ? "rate-limited" : "unavailable");
    }
  };

  if (state === "unavailable") {
    return <StorageUnavailableNotice title={copy.unavailableTitle} compact className="mt-3 min-h-20" />;
  }

  return (
    <form onSubmit={handleSubmit} className="mt-3 space-y-2" data-inquiry-reply-form>
      <textarea
        value={draft}
        onChange={(event) => setDraft(event.target.value.slice(0, CONTACT_MESSAGE_MAX_LENGTH))}
        aria-label={copy.replyLabel}
        maxLength={CONTACT_MESSAGE_MAX_LENGTH}
        rows={2}
        className="w-full resize-y rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm leading-relaxed text-foreground outline-none transition-colors focus:border-primary/45 focus:bg-card"
      />
      {state === "rate-limited" && (
        <p role="alert" className="text-xs font-medium text-red-800 dark:text-red-200">{copy.replyRateLimited}</p>
      )}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={!message || state === "sending"}
          className="inline-flex h-9 items-center gap-2 rounded-lg border border-primary/40 bg-primary/12 px-4 text-sm font-bold text-primary transition-colors hover:bg-primary/18 disabled:cursor-not-allowed disabled:opacity-35"
        >
          {state === "sending" && <EngagementSpinner size={13} />}
          {state === "sending" ? copy.replySending : copy.replySend}
        </button>
      </div>
    </form>
  );
}

/**
 * The signed-in user's inquiries with their threads (profile and 작은 우편함). An inquiry with an
 * unseen operator reply keeps the gold pip for this view; loading the list marks the replies seen.
 */
export function ContactInquiryHistory({
  copy,
  serviceLocale,
}: {
  copy: ContactInquiryHistoryCopy;
  serviceLocale: ServiceLocale;
}) {
  const { userId, ready, unavailable: authUnavailable } = useAuth();
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{
    userId: string;
    items: ContactInquiryHistoryItem[];
    unavailable: boolean;
  } | null>(null);
  const timeFormatter = useMemo(
    () => new Intl.DateTimeFormat(serviceLocale === "ko" ? "ko-KR" : "en-US", { dateStyle: "medium", timeStyle: "short" }),
    [serviceLocale],
  );

  useEffect(() => {
    if (!ready || !userId) return;
    let cancelled = false;
    listOwnContactInquiries()
      .then((items) => {
        if (!cancelled) setResult({ userId, items, unavailable: false });
      })
      .catch(() => {
        if (!cancelled) setResult({ userId, items: [], unavailable: true });
      });
    return () => {
      cancelled = true;
    };
  }, [ready, userId, reload]);

  const active = result?.userId === userId ? result : null;
  const inquiries = active?.items ?? [];

  useEffect(() => {
    if (!userId || !active) return;
    if (!active.items.some((item) => item.adminResponse && item.replySeenAt === null)) return;
    void markOwnContactRepliesSeen().then(() => publishMailboxReply(userId, false));
  }, [active, userId]);

  if (!ready || (userId && !active)) {
    return (
      <div className="flex min-h-28 items-center justify-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle size={17} className="animate-spin" aria-hidden />
        <span>{copy.loading}</span>
      </div>
    );
  }
  if (authUnavailable || active?.unavailable) {
    return <StorageUnavailableNotice title={copy.unavailableTitle} compact className="min-h-28" />;
  }
  if (inquiries.length === 0) {
    return <div className="flex min-h-28 items-center justify-center text-sm text-muted-foreground">{copy.empty}</div>;
  }

  return (
    <div className="space-y-3" data-contact-inquiry-history>
      {inquiries.map((inquiry) => {
        const unseen = Boolean(inquiry.adminResponse) && inquiry.replySeenAt === null;
        return (
          <article
            key={inquiry.id}
            data-contact-inquiry-unseen={unseen ? "" : undefined}
            className={cn(
              "rounded-xl border bg-card/40 px-4 py-3.5",
              unseen ? "border-primary/45" : "border-border",
            )}
          >
            <div className="mb-2.5 flex flex-wrap items-center gap-2 text-[11px]">
              <strong className="text-primary">
                {contactMessages[serviceLocale].categories[inquiry.category].label}
              </strong>
              <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                {copy.status[inquiry.status]}
              </span>
              {unseen && <NavAttentionDot placement="trail" marker="contact-reply" />}
            </div>
            <div data-inquiry-thread className="space-y-3">
              <div data-inquiry-message="user">
                <p className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                  <ContactAuthor author="user" profile={inquiry.profile} viewer="inquirer" fallbackNickname={copy.inquirerFallback} />
                  <time className="ml-auto" dateTime={inquiry.createdAt}>{timeFormatter.format(new Date(inquiry.createdAt))}</time>
                </p>
                <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{inquiry.message}</p>
              </div>
              {inquiry.messages.length === 0 && (
                <p className="border-t border-border pt-3 text-sm text-muted-foreground">{copy.noResponse}</p>
              )}
              {inquiry.messages.map((reply, index) => (
                <div
                  key={`${reply.createdAt}-${index}`}
                  data-inquiry-message={reply.author}
                  className={cn("border-l-2 pl-3", reply.author === "admin" ? "border-primary/60" : "border-border")}
                >
                  <p className="mb-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                    <ContactAuthor author={reply.author} profile={reply.profile} viewer="inquirer" fallbackNickname={copy.inquirerFallback} />
                    <time className="ml-auto" dateTime={reply.createdAt}>{timeFormatter.format(new Date(reply.createdAt))}</time>
                  </p>
                  <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{reply.message}</p>
                </div>
              ))}
            </div>
            <InquiryReplyForm inquiryId={inquiry.id} copy={copy} onSent={() => setReload((value) => value + 1)} />
          </article>
        );
      })}
    </div>
  );
}
