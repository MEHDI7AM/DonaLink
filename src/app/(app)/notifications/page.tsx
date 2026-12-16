import type { Metadata } from "next";
import Link from "next/link";
import { markAllReadAction } from "@/actions/account";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Icon } from "@/components/icons";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { NOTIFICATION_INFO, type NotificationType } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { query } from "@/lib/db";

export const metadata: Metadata = { title: "Notifications" };

const ICON: Record<NotificationType, string> = {
  donation_match: "sparkles", request_received: "inbox", request_accepted: "check-circle", request_rejected: "ban",
  request_negotiation: "refresh", request_cancelled: "ban", appointment_proposed: "calendar-clock",
  appointment_confirmed: "calendar-check", collection_reminder: "clock", collection_completed: "handshake",
  donation_expiring: "alert", new_message: "message", account: "shield-check",
};

export default async function NotificationsPage() {
  const user = await requireUser();
  const rows = await query<{ id: string; type: NotificationType; title: string; body: string | null; link: string | null; read_at: Date | null; created_at: Date }>(
    "SELECT id, type, title, body, link, read_at, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100",
    [user.id],
  );
  const unread = rows.filter((r) => !r.read_at).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unread ? `${unread} unread` : "You are all caught up."}
        actions={
          <>
            <Link href="/account#notifs" className="btn-secondary btn-sm"><Icon name="settings" className="size-4" /> Preferences</Link>
            {unread > 0 && (
              <ActionForm action={markAllReadAction} hideMessages>
                <SubmitButton className="btn-secondary btn-sm" icon="check">Mark all as read</SubmitButton>
              </ActionForm>
            )}
          </>
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon="bell" title="Nothing yet">When something happens — a request, a message, a new matching donation — you will see it here.</EmptyState>
      ) : (
        <ul className="card divide-y divide-sand-100 overflow-hidden">
          {rows.map((n) => (
            <li key={n.id}>
              <Link href={`/notifications/go/${n.id}`} className={`flex gap-4 px-4 py-4 hover:bg-sand-50 ${n.read_at ? "" : "bg-brand-50/50"}`}>
                <span className={`mt-0.5 grid size-10 shrink-0 place-items-center rounded-full ${n.read_at ? "bg-sand-100 text-sand-500" : "bg-brand-100 text-brand-700"}`}>
                  <Icon name={ICON[n.type] ?? "bell"} className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block ${n.read_at ? "text-sand-800" : "font-bold text-sand-900"}`}>{n.title}</span>
                  {n.body && <span className="block text-sm text-sand-600">{n.body}</span>}
                  <span className="mt-0.5 block text-xs text-sand-500">{NOTIFICATION_INFO[n.type]?.label} · {timeAgo(n.created_at)}</span>
                </span>
                {!n.read_at && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-brand-600" aria-label="Unread" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
