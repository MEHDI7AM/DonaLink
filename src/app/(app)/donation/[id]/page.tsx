import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { pauseDonationAction, resumeDonationAction } from "@/actions/donations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { DonationMap } from "@/components/discover/donation-map";
import { Gallery } from "@/components/discover/gallery";
import { MatchBadge, MatchReasons } from "@/components/donation-card";
import { Icon } from "@/components/icons";
import { ReportButton } from "@/components/report-button";
import { RequestForm } from "@/components/request-form";
import { SaveButton } from "@/components/save-button";
import { Alert, Badge, Card } from "@/components/ui";
import { getSession } from "@/lib/auth/session";
import { CONDITION_INFO, DONATION_STATUS_INFO, FUNCTIONAL_INFO, REQUEST_STATUS_INFO, SERVICE_INFO, TRANSPORT_FEE_LABEL, type RequestStatus, type Service } from "@/lib/constants";
import { formatDate, formatDateShort, todayISO } from "@/lib/dates";
import { loadDonationDetail } from "@/lib/donation-detail";
import { availabilityLabel, viewerFrom } from "@/lib/donations";
import { formatDistance } from "@/lib/geo";
import { matchDonation, type MatchItem } from "@/lib/matching";
import { loadMatchContext } from "@/lib/matching-context";
import { describeWindow } from "@/lib/scheduling";
import { query } from "@/lib/db";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const d = await loadDonationDetail(id, viewerFrom(null));
  return d ? { title: d.title, description: d.description?.slice(0, 160) ?? `Donated by ${d.org.name} in ${d.city ?? "France"}` } : { title: "Donation" };
}

export default async function DonationPage({ params }: Props) {
  const { id } = await params;
  const user = await getSession();
  const viewer = viewerFrom(user);
  const d = await loadDonationDetail(id, viewer);
  if (!d) notFound();
  const today = todayISO();
  const isRecipient = user?.org?.kind === "recipient";
  const isDonorOther = user?.org?.kind === "donor" && !d.isOwner;
  const open = d.status === "active" && (!d.deadline || d.deadline >= today);
  const statusInfo = DONATION_STATUS_INFO[d.status];

  const matchItems: MatchItem[] = d.items.map((i) => ({
    id: i.id, name: i.name, categoryId: i.categoryId, categoryName: i.categoryPath.split(" › ").pop() ?? "", unit: i.unit, qtyAvailable: i.available,
    condition: i.condition, functionalStatus: i.functionalStatus,
  }));
  const ctx = isRecipient && user?.org ? await loadMatchContext(user.org.id) : null;
  const match = ctx ? matchDonation({ items: matchItems, distanceKm: d.distanceKm, services: d.services, availability: { windows: d.windows, flexible: d.flexible, availableFrom: d.availableFrom, deadline: d.deadline } }, ctx) : null;
  const avail = availabilityLabel({ earliest: d.availableFrom && d.availableFrom > today ? d.availableFrom : today, flexible: d.flexible, urgent: d.urgent, deadline: d.deadline }, today);
  const offersTransport = d.services.includes("transport_by_donor") || d.services.includes("delivery_to_recipient");
  const marker = d.publicLat !== null && d.publicLng !== null
    ? [{ orgId: d.org.id, orgName: d.org.name, isIndividual: d.approximate, verified: d.org.verified, lat: d.publicLat, lng: d.publicLng, city: d.city, count: 1, categories: [], distanceKm: d.distanceKm }]
    : [];
  const myOpenRequest = d.myRequest && ["pending", "accepted", "negotiation", "collection_scheduled"].includes(d.myRequest.status);

  // For an owner: who asked for this donation?
  const requests = d.isOwner
    ? await query<{ id: string; status: RequestStatus; name: string; summary: string }>(
        `SELECT r.id, r.status, o.name,
                (SELECT string_agg(coalesce(ri.offered_quantity, ri.quantity) || ' × ' || i.name, ', ') FROM donation_request_items ri JOIN donation_items i ON i.id = ri.item_id WHERE ri.request_id = r.id) AS summary
           FROM donation_requests r JOIN organizations o ON o.id = r.recipient_org_id WHERE r.donation_id = $1 ORDER BY r.created_at DESC LIMIT 20`, [d.id])
    : [];

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Link href={d.isOwner ? "/my-donations" : "/discover"} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
        <Icon name="arrow-left" className="size-4" /> {d.isOwner ? "My donations" : "All donations"}
      </Link>

      {d.status !== "active" && (
        <Alert tone={d.status === "removed" ? "danger" : "warn"} className="mb-5" title={statusInfo.label}>
          {d.status === "paused" && "The donor has deactivated this donation, so it cannot be requested right now."}
          {d.status === "expired" && "The collection deadline has passed."}
          {d.status === "completed" && "All of these products have found a new home."}
          {d.status === "pending_review" && "This donation is waiting for moderator approval and is not visible to others yet."}
          {d.status === "draft" && "This is a draft. Finish it to publish it."}
          {d.status === "removed" && "A moderator removed this donation."}
        </Alert>
      )}

      <div className="grid gap-8 lg:grid-cols-[1fr_24rem]">
        <div className="grid min-w-0 gap-8">
          <Gallery images={d.images.map((i) => ({ id: i.id, alt: d.items.find((x) => x.id === i.itemId)?.name ?? d.title }))} title={d.title} />

          <header>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              {match && <MatchBadge match={match} />}
              {d.urgent && <Badge tone="warn" icon="clock">Urgent</Badge>}
              {d.kind === "recurring" && <Badge icon="refresh">Recurring</Badge>}
              <Badge tone={avail.tone} icon="calendar">{avail.text}</Badge>
            </div>
            <h1 className="text-3xl font-extrabold tracking-tight text-sand-900">{d.title}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sand-700">
              <span className="inline-flex items-center gap-1.5">
                <Icon name={d.org.isIndividual ? "user-round" : "building-2"} className="size-4 text-sand-500" /> {d.org.name}
                {d.org.verified && <Icon name="shield-check" className="size-4 text-brand-600" aria-label="Verified organization" />}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Icon name="map-pin" className="size-4 text-sand-500" /> {d.city ?? "Location on request"}
                {d.distanceKm !== null && <strong className="text-sand-900">· {formatDistance(d.distanceKm, d.approximate)}</strong>}
              </span>
              {d.publishedAt && <span className="text-sm text-sand-500">Published {formatDateShort(d.publishedAt.toISOString().slice(0, 10))}</span>}
            </p>
            {d.description && <p className="mt-4 whitespace-pre-line text-lg leading-relaxed text-sand-800">{d.description}</p>}
            {d.kind === "recurring" && d.recurringNote && <p className="mt-2 text-sand-700"><strong>Frequency:</strong> {d.recurringNote}</p>}
          </header>

          {match && (
            <Card className="p-5">
              <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-sand-900"><Icon name="sparkles" className="size-5 text-brand-600" /> Why this may suit you</h2>
              <p className="mb-3 text-sm text-sand-600">Based on your needs{match.needTitle ? ` (“${match.needTitle}”)` : ""}, your location and availability.</p>
              <MatchReasons match={match} />
            </Card>
          )}

          <section aria-labelledby="products">
            <h2 id="products" className="mb-3 text-xl font-bold text-sand-900">Products ({d.items.length})</h2>
            <ul className="grid gap-4">
              {d.items.map((it) => {
                const photos = d.images.filter((i) => i.itemId === it.id);
                return (
                  <li key={it.id} className="card p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-lg font-bold text-sand-900">{it.name}</h3>
                        <p className="text-sm text-sand-600">{it.categoryPath}</p>
                      </div>
                      <p className="text-right">
                        <span className="block text-2xl font-extrabold text-brand-700">{it.available}</span>
                        <span className="text-sm text-sand-600">of {it.total} {it.unit} available</span>
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Badge tone={it.condition === "new" || it.condition === "excellent" ? "green" : it.condition === "good" ? "info" : "warn"} icon="star">{CONDITION_INFO[it.condition].label}</Badge>
                      <Badge icon="check-circle" tone={it.functionalStatus === "fully_functional" ? "green" : "sand"}>{FUNCTIONAL_INFO[it.functionalStatus].label}</Badge>
                    </div>
                    <dl className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                      {[
                        ["Brand / model", it.brandModel], ["Dimensions", it.dimensions], ["Colour", it.color], ["Purchased", it.purchaseYear],
                        ...it.details.map((x) => [x.label, x.value] as const),
                      ].filter(([, v]) => v !== null && v !== "").map(([k, v]) => (
                        <div key={String(k)}><dt className="font-semibold text-sand-600">{k}</dt><dd className="text-sand-900">{String(v)}</dd></div>
                      ))}
                    </dl>
                    {it.description && <p className="mt-3 text-sand-800">{it.description}</p>}
                    {it.comments && <p className="mt-2 rounded-lg bg-warn-50 p-3 text-sm text-sand-800"><strong>Note:</strong> {it.comments}</p>}
                    {photos.length > 0 && (
                      <ul className="mt-4 flex gap-2 overflow-x-auto">
                        {photos.map((p) => (
                          <li key={p.id}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/api/images/${p.id}?size=thumb`} alt={`Photo of ${it.name}`} className="size-24 rounded-xl object-cover" />
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="pickup" className="grid gap-4 sm:grid-cols-2">
            <h2 id="pickup" className="sr-only">Collection and services</h2>
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold text-sand-900"><Icon name="calendar" className="size-5 text-brand-600" /> When to collect</h3>
              <ul className="grid gap-2 text-sand-800">
                {d.flexible && <li>Flexible, to be agreed with the donor</li>}
                {d.windows.map((w, i) => <li key={i}>{describeWindow(w)}</li>)}
                {d.availableFrom && d.availableFrom > today && <li>Available from {formatDate(d.availableFrom)}</li>}
                {d.deadline && <li className="font-semibold">Collect before {formatDate(d.deadline)}</li>}
                {!d.flexible && d.windows.length === 0 && !d.deadline && <li>Dates to be agreed with the donor</li>}
              </ul>
            </Card>
            <Card className="p-5">
              <h3 className="mb-3 flex items-center gap-2 font-bold text-sand-900"><Icon name="truck" className="size-5 text-brand-600" /> Transport and services</h3>
              {d.services.length === 0 ? <p className="text-sand-700">Collection at the donor’s location.</p> : (
                <ul className="grid gap-1.5 text-sand-800">
                  {d.services.map((s) => <li key={s} className="flex gap-2"><Icon name="check" className="mt-0.5 size-4 shrink-0 text-brand-600" />{SERVICE_INFO[s as Service]?.label ?? s}</li>)}
                </ul>
              )}
              {offersTransport && (
                <p className="mt-3 text-sm text-sand-700">
                  {d.transportFee ? `Transport: ${TRANSPORT_FEE_LABEL[d.transportFee]?.toLowerCase()}. ` : ""}
                  {d.transportAreaKm ? `Up to ${d.transportAreaKm} km. ` : ""}{d.transportAreaText ?? ""}
                </p>
              )}
              {d.servicesNote && <p className="mt-3 rounded-lg bg-sand-100 p-3 text-sm text-sand-800">{d.servicesNote}</p>}
            </Card>
          </section>

          <section aria-labelledby="where">
            <h2 id="where" className="mb-3 text-xl font-bold text-sand-900">Location</h2>
            <p className="mb-3 text-sand-700">
              {d.canSeeAddress && d.addressLine ? <>{d.addressLine}, {d.postalCode} {d.city}</> : <>{d.city}{d.departmentCode ? ` (${d.departmentCode})` : ""}</>}
              {!d.canSeeAddress && <span className="block text-sm text-sand-500">The exact address is shared once the donor accepts your request.</span>}
              {d.approximate && <span className="block text-sm text-sand-500">This donor is a private individual, so the map shows an approximate area.</span>}
            </p>
            {marker.length > 0 && <DonationMap markers={marker} origin={viewer.lat !== null && viewer.lng !== null ? { lat: viewer.lat, lng: viewer.lng } : null} className="h-72" linkToDonor={false} label="Approximate location of the donation" />}
          </section>
        </div>

        {/* ------------------------------------------------------------ sidebar */}
        <aside className="grid content-start gap-4 lg:sticky lg:top-4 lg:self-start" aria-label="Request this donation">
          {d.isOwner ? (
            <Card className="grid gap-3 p-5">
              <h2 className="text-lg font-bold text-sand-900">Your donation</h2>
              <p className="text-sm text-sand-600">{d.requestCount} request{d.requestCount === 1 ? "" : "s"} so far.</p>
              {requests.length > 0 && (
                <ul className="grid gap-2">
                  {requests.map((r) => (
                    <li key={r.id}>
                      <Link href={`/requests/${r.id}`} className="block rounded-xl border border-sand-200 p-3 hover:bg-sand-50">
                        <span className="flex items-center justify-between gap-2"><strong className="truncate">{r.name}</strong><Badge tone={REQUEST_STATUS_INFO[r.status].tone}>{REQUEST_STATUS_INFO[r.status].label}</Badge></span>
                        <span className="mt-1 block truncate text-sm text-sand-600">{r.summary}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-2">
                {!["removed", "completed"].includes(d.status) && <Link href={`/my-donations/${d.id}/edit`} className="btn-secondary btn-sm"><Icon name="pencil" className="size-4" /> Edit</Link>}
                {d.status === "active" && (
                  <ActionForm action={pauseDonationAction}><input type="hidden" name="id" value={d.id} /><SubmitButton className="btn-ghost btn-sm" icon="eye-off">Deactivate</SubmitButton></ActionForm>
                )}
                {(d.status === "paused" || d.status === "expired") && (
                  <ActionForm action={resumeDonationAction}><input type="hidden" name="id" value={d.id} /><SubmitButton className="btn-ghost btn-sm" icon="eye">Put back online</SubmitButton></ActionForm>
                )}
              </div>
            </Card>
          ) : myOpenRequest ? (
            <Card className="grid gap-3 p-5">
              <h2 className="text-lg font-bold text-sand-900">You requested this</h2>
              <Badge tone={REQUEST_STATUS_INFO[d.myRequest!.status as RequestStatus].tone}>{REQUEST_STATUS_INFO[d.myRequest!.status as RequestStatus].label}</Badge>
              <p className="text-sm text-sand-600">{REQUEST_STATUS_INFO[d.myRequest!.status as RequestStatus].help}</p>
              <Link href={`/requests/${d.myRequest!.id}`} className="btn-primary">View my request</Link>
            </Card>
          ) : isRecipient ? (
            open ? (
              <Card className="p-5">
                <div className="mb-4 flex items-start justify-between gap-2">
                  <h2 className="text-xl font-bold text-sand-900">Request this donation</h2>
                  <SaveButton donationId={d.id} saved={d.isSaved} variant="full" />
                </div>
                <RequestForm
                  donationId={d.id} offersTransport={offersTransport} deadline={d.deadline} today={today}
                  items={d.items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, available: i.available, conditionLabel: CONDITION_INFO[i.condition].label }))}
                  matchHint={ctx ? Object.fromEntries(d.items.map((i) => [i.id, ctx.needs.find((n) => n.categoryId === i.categoryId || (ctx.ancestors.get(i.categoryId) ?? []).includes(n.categoryId))?.quantity ?? 0])) : undefined}
                />
              </Card>
            ) : (
              <Card className="grid gap-2 p-5"><h2 className="text-lg font-bold text-sand-900">Not available</h2><p className="text-sm text-sand-600">This donation cannot be requested any more.</p><SaveButton donationId={d.id} saved={d.isSaved} variant="full" /></Card>
            )
          ) : !user ? (
            <Card className="grid gap-3 p-5">
              <h2 className="text-xl font-bold text-sand-900">Interested?</h2>
              <p className="text-sand-700">Associations and non-profits can request this donation for free.</p>
              <Link href={`/login?next=${encodeURIComponent(`/donation/${d.id}`)}`} className="btn-primary">Sign in to request</Link>
              <Link href="/register?role=recipient" className="btn-secondary">Register your organization</Link>
            </Card>
          ) : isDonorOther ? (
            <Alert tone="info">You are signed in as a donor. Only recipient organizations can request donations.</Alert>
          ) : null}

          <Card className="grid gap-2 p-5 text-sm">
            <h2 className="font-bold text-sand-900">About the donor</h2>
            <p className="flex items-center gap-2 text-sand-800"><Icon name={d.org.isIndividual ? "user-round" : "building-2"} className="size-4 text-sand-500" /> {d.org.name}</p>
            {d.org.verified && <p className="flex items-center gap-2 text-brand-700"><Icon name="shield-check" className="size-4" /> Verified by DonaLink</p>}
            {d.org.description && <p className="text-sand-700">{d.org.description}</p>}
            {!d.isOwner && !d.org.isIndividual && <Link href={`/discover?donor=${d.org.id}`} className="font-semibold text-brand-700 hover:underline">Other donations from this donor</Link>}
          </Card>
          {user && !d.isOwner && <ReportButton donationId={d.id} />}
        </aside>
      </div>
    </div>
  );
}
