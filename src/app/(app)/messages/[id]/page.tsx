import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkRead, MessageComposer } from "@/components/message-composer";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/dates";
import { loadThread } from "@/lib/messaging";

export const metadata: Metadata = { title: "Conversation" };

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireOrgUser();
  const { id } = await params;
  const t = await loadThread(user.org.id, id);
  if (!t) notFound();
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={{ href: "/messages", label: "Messages" }} title={t.otherName}
        subtitle={<Link href={`/donation/${t.donationId}`} className="font-semibold text-brand-700 hover:underline">{t.donationTitle}</Link>}
        actions={t.requestId ? <Link href={`/requests/${t.requestId}`} className="btn-secondary btn-sm"><Icon name="inbox" className="size-4" /> View request</Link> : undefined} />
      <MarkRead conversationId={t.id} />
      <ol className="mb-6 grid gap-3" aria-label="Messages">
        {t.messages.map((m) =>
          m.kind === "system" ? (
            <li key={m.id} className="mx-auto max-w-prose rounded-full bg-sand-100 px-4 py-1.5 text-center text-sm text-sand-700">{m.body}</li>
          ) : (
            <li key={m.id} className={`flex ${m.mine ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 ${m.mine ? "bg-brand-600 text-white" : "bg-white ring-1 ring-sand-200"}`}>
                <p className="whitespace-pre-line break-words">{m.body}</p>
                <p className={`mt-1 text-xs ${m.mine ? "text-white/75" : "text-sand-500"}`}>{m.mine ? "You" : m.senderName ?? t.otherName} · {formatDateTime(m.at)}</p>
              </div>
            </li>
          ),
        )}
      </ol>
      <div className="card p-4"><MessageComposer conversationId={t.id} /></div>
    </div>
  );
}
