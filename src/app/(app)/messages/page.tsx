import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "@/components/icons";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { requireOrgUser } from "@/lib/auth/session";
import { REQUEST_STATUS_INFO, type RequestStatus } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { listConversations } from "@/lib/messaging";

export const metadata: Metadata = { title: "Messages" };

export default async function MessagesPage() {
  const user = await requireOrgUser();
  const list = await listConversations(user.org.id);
  return (
    <>
      <PageHeader title="Messages" subtitle="Conversations with donors and recipients, one per donation." />
      {list.length === 0 ? (
        <EmptyState icon="message" title="No conversations yet">A conversation starts automatically when a request is made.</EmptyState>
      ) : (
        <ul className="grid gap-2">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/messages/${c.id}`} className={`card flex items-center gap-4 p-4 hover:shadow-md ${c.unread ? "ring-2 ring-brand-500" : ""}`}>
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon name={c.otherIsIndividual ? "user-round" : "building-2"} /></span>
                <div className="min-w-0 grow">
                  <p className="flex items-center gap-2"><strong className="truncate text-sand-900">{c.otherName}</strong>{c.unread && <span className="size-2.5 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}</p>
                  <p className="truncate text-sm text-sand-600">{c.donationTitle}</p>
                  <p className={`truncate text-sm ${c.unread ? "font-semibold text-sand-900" : "text-sand-600"}`}>{c.lastBody}</p>
                </div>
                <div className="shrink-0 text-right text-xs text-sand-500">
                  <p>{timeAgo(c.lastAt)}</p>
                  {c.requestStatus && <Badge tone={REQUEST_STATUS_INFO[c.requestStatus as RequestStatus].tone} className="mt-1">{REQUEST_STATUS_INFO[c.requestStatus as RequestStatus].label}</Badge>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
