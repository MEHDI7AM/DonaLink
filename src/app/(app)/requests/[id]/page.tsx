import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppointmentPanel, CancelPanel, CollectionPanel, CounterAnswer, DecisionPanel } from "@/components/request-panels";
import { Icon } from "@/components/icons";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { getSession } from "@/lib/auth/session";
import { REQUEST_STATUS_INFO } from "@/lib/constants";
import { formatDate, formatDateShort, todayISO } from "@/lib/dates";
import { query } from "@/lib/db";
import { loadRequestDetail } from "@/lib/request-read";
import { compatibleSlots, type OrgRule } from "@/lib/scheduling";

export const metadata: Metadata = { title: "Request" };

const STEPS = [
  { key: "pending", label: "Requested" },
  { key: "accepted", label: "Accepted" },
  { key: "collection_scheduled", label: "Scheduled" },
  { key: "completed", label: "Collected" },
] as const;
const STEP_INDEX: Record<string, number> = { pending: 0, negotiation: 0, accepted: 1, collection_scheduled: 2, completed: 3 };

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const user = await getSession();
  if (!user) notFound();
  const r = await loadRequestDetail({ orgId: user.org?.id ?? null, isAdmin: user.role === "admin" }, id);
  if (!r) notFound();
  const today = todayISO();
  const side = r.side;
  const info = REQUEST_STATUS_INFO[r.status];
  const closed = ["rejected", "cancelled", "completed"].includes(r.status);
  const step = STEP_INDEX[r.status];

  // Times that suit both parties (donor's offered windows ∩ recipient availability)
  let suggestions: { date: string; start: string; end: string }[] = [];
  if (["accepted", "collection_scheduled"].includes(r.status) && side !== "admin") {
    const [wins, rules, don] = await Promise.all([
      query<{ date_start: string; date_end: string; weekdays: number[] | null; time_start: string | null; time_end: string | null }>("SELECT date_start, date_end, weekdays, time_start, time_end FROM donation_availability WHERE donation_id = $1", [r.donation.id]),
      query<{ kind: "available" | "unavailable"; date_start: string | null; date_end: string | null; weekdays: number[] | null; time_start: string | null; time_end: string | null }>("SELECT kind, date_start, date_end, weekdays, time_start, time_end FROM organization_availability WHERE org_id = $1", [r.recipient.id]),
      query<{ flexible: boolean; available_from: string | null; collection_deadline: string | null }>("SELECT flexible, available_from, collection_deadline FROM donations WHERE id = $1", [r.donation.id]),
    ]);
    suggestions = compatibleSlots({
      windows: wins.map((w) => ({ dateStart: w.date_start, dateEnd: w.date_end, weekdays: w.weekdays, timeStart: w.time_start, timeEnd: w.time_end })),
      flexible: don[0]?.flexible ?? true, availableFrom: don[0]?.available_from ?? null, deadline: don[0]?.collection_deadline ?? null,
      recipientRules: rules.map<OrgRule>((x) => ({ kind: x.kind, dateStart: x.date_start, dateEnd: x.date_end, weekdays: x.weekdays, timeStart: x.time_start, timeEnd: x.time_end })),
      from: today, horizonDays: 45, max: 6,
    }).map((s) => ({ ...s }));
  }
  const deadlineRow = (await query<{ collection_deadline: string | null }>("SELECT collection_deadline FROM donations WHERE id = $1", [r.donation.id]))[0];
  const other = side === "donor" ? r.recipient.name : r.donor.name;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        back={{ href: "/requests", label: "Requests" }}
        title={<span className="flex flex-wrap items-center gap-3">{r.donation.title} <Badge tone={info.tone}>{info.label}</Badge></span>}
        subtitle={side === "donor" ? `Requested by ${r.recipient.name} on ${formatDate(r.createdAt.toISOString().slice(0, 10))}` : `Donor: ${r.donor.name}`}
      />

      {sp.sent && side === "recipient" && <Alert tone="green" className="mb-5" title="Request sent">The donor was notified. You will hear back soon. You can follow it here.</Alert>}
      {r.action && <Alert tone="warn" className="mb-5" title="Your turn">{r.action}.</Alert>}
      {!r.action && !closed && <Alert tone="info" className="mb-5">{info.help}</Alert>}
      {r.status === "rejected" && r.donorMessage && <Alert tone="danger" className="mb-5" title="Reason given">{r.donorMessage}</Alert>}
      {r.status === "cancelled" && <Alert tone="info" className="mb-5" title={r.cancelledByMe ? "You cancelled this request" : "This request was cancelled"}>{r.cancelReason ?? "No reason given."}</Alert>}

      {!["rejected", "cancelled"].includes(r.status) && (
        <ol className="mb-6 grid grid-cols-4 gap-2" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.key} className="text-center">
              <div className={`mx-auto mb-1 grid size-9 place-items-center rounded-full text-sm font-bold ${i < step || (i === step && r.status === "completed") ? "bg-brand-600 text-white" : i === step ? "bg-brand-100 text-brand-800 ring-2 ring-brand-600" : "bg-sand-200 text-sand-500"}`}>
                {i < step || (i === step && r.status === "completed") ? <Icon name="check" className="size-4" /> : i + 1}
              </div>
              <span className={`text-xs font-semibold sm:text-sm ${i <= step ? "text-sand-900" : "text-sand-500"}`}>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="grid content-start gap-6">
          <Card className="p-5">
            <h2 className="mb-3 text-lg font-bold text-sand-900">Products</h2>
            <table className="w-full text-left text-sm">
              <thead className="text-sand-600"><tr><th className="pb-2 font-semibold">Product</th><th className="pb-2 text-right font-semibold">Asked</th>{r.items.some((i) => i.offered !== null) && <th className="pb-2 text-right font-semibold">Proposed</th>}<th className="pb-2 text-right font-semibold">Reserved</th></tr></thead>
              <tbody>
                {r.items.map((i) => (
                  <tr key={i.itemId} className="border-t border-sand-100">
                    <td className="py-2.5 font-semibold text-sand-900">{i.name}</td>
                    <td className="py-2.5 text-right">{i.requested} {i.unit}</td>
                    {r.items.some((x) => x.offered !== null) && <td className="py-2.5 text-right">{i.offered ?? "–"}</td>}
                    <td className="py-2.5 text-right font-semibold text-brand-700">{i.reserved || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-sm"><Link href={`/donation/${r.donation.id}`} className="font-semibold text-brand-700 hover:underline">View the donation</Link></p>
          </Card>

          {(r.message || r.reason || r.preferredDate || r.needsTransport || r.donorMessage) && (
            <Card className="grid gap-3 p-5 text-sm">
              <h2 className="text-lg font-bold text-sand-900">Details</h2>
              {r.message && <p><strong>Message from {r.recipient.name}:</strong> <span className="whitespace-pre-line">{r.message}</span></p>}
              {r.reason && <p><strong>Reason:</strong> {r.reason}</p>}
              {r.preferredDate && <p><strong>Preferred date:</strong> {formatDate(r.preferredDate)}{r.preferredNote ? `, ${r.preferredNote}` : ""}</p>}
              {r.needsTransport && <p className="flex items-center gap-2"><Icon name="truck" className="size-4 text-brand-600" /> Asked the donor to bring the items.</p>}
              {r.donorMessage && r.status !== "rejected" && <p><strong>Message from the donor:</strong> {r.donorMessage}</p>}
            </Card>
          )}

          {r.contact && (
            <Card className="grid gap-1 p-5 text-sm">
              <h2 className="mb-1 text-lg font-bold text-sand-900">Contact and address</h2>
              <p><strong>{r.contact.name}</strong></p>
              {r.contact.phone && <p className="flex items-center gap-2"><Icon name="phone" className="size-4 text-sand-500" /> <a href={`tel:${r.contact.phone}`} className="underline">{r.contact.phone}</a></p>}
              {r.contact.email && <p className="flex items-center gap-2"><Icon name="mail" className="size-4 text-sand-500" /> <a href={`mailto:${r.contact.email}`} className="underline">{r.contact.email}</a></p>}
              {side === "recipient" && r.donation.addressLine && <p className="mt-2 flex items-start gap-2"><Icon name="map-pin" className="mt-0.5 size-4 text-sand-500" /> Collection address: {r.donation.addressLine}, {r.donation.city}</p>}
            </Card>
          )}
        </div>

        <aside className="grid content-start gap-5" aria-label="Actions">
          {side === "donor" && r.status === "pending" && (
            <Card className="p-5"><h2 className="mb-3 text-lg font-bold text-sand-900">Your answer</h2><DecisionPanel requestId={r.id} items={r.items.map((i) => ({ itemId: i.itemId, name: i.name, unit: i.unit, requested: i.requested, available: i.available }))} /></Card>
          )}
          {side === "recipient" && r.status === "negotiation" && (
            <Card className="grid gap-3 p-5"><h2 className="text-lg font-bold text-sand-900">The donor proposes</h2>
              <ul className="text-sm">{r.items.map((i) => <li key={i.itemId}>{i.offered ?? i.requested} × {i.name} <span className="text-sand-500">(asked {i.requested})</span></li>)}</ul>
              {r.donorMessage && <p className="rounded-lg bg-sand-100 p-3 text-sm">{r.donorMessage}</p>}
              <CounterAnswer requestId={r.id} />
            </Card>
          )}
          {side === "donor" && r.status === "negotiation" && <Alert tone="info">Waiting for {r.recipient.name} to answer your proposal.</Alert>}

          {side !== "admin" && ["accepted", "collection_scheduled"].includes(r.status) && (
            <Card className="p-5">
              <h2 className="mb-3 text-lg font-bold text-sand-900">Collection</h2>
              <AppointmentPanel requestId={r.id} proposals={r.appointments} confirmed={r.confirmed} suggestions={suggestions} today={today} deadline={deadlineRow?.collection_deadline ?? null} preferredDate={r.preferredDate} />
            </Card>
          )}
          {side !== "admin" && r.status === "collection_scheduled" && r.confirmed && (
            <Card className="p-5"><CollectionPanel requestId={r.id} confirmedDate={r.confirmed.date} today={today} myConfirmed={r.myConfirmed} otherConfirmed={r.otherConfirmed} /></Card>
          )}
          {r.status === "completed" && <Alert tone="green" title="Collected">Both parties confirmed the collection{r.completedAt ? ` on ${formatDateShort(r.completedAt.toISOString().slice(0, 10))}` : ""}. Thank you!</Alert>}

          {r.conversationId && side !== "admin" && (
            <Link href={`/messages/${r.conversationId}`} className="btn-secondary justify-center"><Icon name="message" className="size-5" /> Message {other}</Link>
          )}
          {side !== "admin" && !closed && !(side === "donor" && r.status === "pending") && <CancelPanel requestId={r.id} />}
        </aside>
      </div>
    </div>
  );
}
