import Link from "next/link";
import { Badge } from "./ui";
import { Icon } from "./icons";
import { SaveButton } from "./save-button";
import { CONDITION_INFO, offersTransport, SERVICE_INFO } from "@/lib/constants";
import { timeAgo } from "@/lib/dates";
import { formatDistance } from "@/lib/geo";
import { availabilityLabel, type DonationCardData } from "@/lib/donations";
import { MATCH_LABEL } from "@/lib/matching";

export function donorName(c: Pick<DonationCardData, "orgIsIndividual" | "orgName">): string {
  return c.orgIsIndividual ? "Private individual" : c.orgName;
}

export function MatchBadge({ match }: { match: NonNullable<DonationCardData["match"]> }) {
  const tone = match.level === "excellent" ? "green" : match.level === "good" ? "info" : "sand";
  return (
    <Badge tone={tone} icon={match.level === "excellent" ? "sparkles" : "check-circle"}>
      {MATCH_LABEL[match.level]}
    </Badge>
  );
}

export function MatchReasons({ match }: { match: NonNullable<DonationCardData["match"]> }) {
  return (
    <ul className="space-y-1 text-sm">
      {match.reasons.map((r, i) => (
        <li key={i} className="flex gap-2">
          <Icon
            name={r.tone === "good" ? "check-circle" : "alert"}
            className={`mt-0.5 size-4 shrink-0 ${r.tone === "good" ? "text-brand-600" : r.tone === "warn" ? "text-warn-600" : "text-danger-600"}`}
          />
          <span className="text-sand-700">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function DonationCard({ c, today, canSave = false }: { c: DonationCardData; today: string; canSave?: boolean }) {
  const href = `/donation/${c.id}`;
  const avail = availabilityLabel(c, today);
  const cond = c.bestCondition === c.worstCondition ? CONDITION_INFO[c.bestCondition].label : `${CONDITION_INFO[c.bestCondition].label} to ${CONDITION_INFO[c.worstCondition].label}`;
  const transport = offersTransport(c.services);

  return (
    <article className="card flex flex-col overflow-hidden transition-shadow hover:shadow-md">
      <div className="relative">
        <Link href={href} className="block aspect-[4/3] bg-sand-100" tabIndex={-1} aria-hidden="true">
          {c.coverImageId ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/images/${c.coverImageId}?size=thumb`} alt="" loading="lazy" className="size-full object-cover" />
          ) : (
            <span className="grid size-full place-items-center text-brand-300">
              <Icon name={c.rootIcon ?? "package"} className="size-14" />
            </span>
          )}
        </Link>
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {c.match && <MatchBadge match={c.match} />}
          {c.urgent && <Badge tone="warn" icon="clock">Urgent</Badge>}
        </div>
        {canSave && (
          <div className="absolute right-3 top-3">
            <SaveButton donationId={c.id} saved={c.isSaved} />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-4">
        <div className="flex flex-wrap gap-1.5">
          {c.categoryNames.slice(0, 2).map((n) => (
            <Badge key={n} tone="sand">{n}</Badge>
          ))}
        </div>

        <div>
          <h3 className="text-lg font-bold leading-snug text-sand-900">
            <Link href={href} className="hover:text-brand-700 hover:underline">{c.title || c.mainItemName}</Link>
          </h3>
          {c.itemCount > 1 && (
            <p className="text-sm text-sand-600">
              {c.mainItemName} + {c.itemCount - 1} other product{c.itemCount > 2 ? "s" : ""}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 font-semibold text-sand-900">
            <Icon name="package" className="size-4 text-brand-600" />
            {c.totalAvailable} {c.singleUnit ?? "items"} available
          </span>
          <span className="inline-flex items-center gap-1.5 text-sand-700">
            <Icon name="star" className="size-4 text-brand-600" />
            {cond}
          </span>
        </div>

        <div className="space-y-1 text-sm text-sand-700">
          <p className="flex items-center gap-1.5">
            <Icon name={c.orgIsIndividual ? "user-round" : "building-2"} className="size-4 shrink-0 text-sand-500" />
            <span className="truncate">{donorName(c)}</span>
            {c.orgVerified && <Icon name="shield-check" className="size-4 shrink-0 text-brand-600" aria-label="Verified organization" />}
          </p>
          <p className="flex items-center gap-1.5">
            <Icon name="map-pin" className="size-4 shrink-0 text-sand-500" />
            <span className="truncate">
              {c.city ?? "Location on request"}
              {c.distanceKm !== null && <span className="font-semibold text-sand-900"> · {formatDistance(c.distanceKm, c.approximate)}</span>}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Badge tone={avail.tone} icon="calendar">{avail.text}</Badge>
          {transport && (
            <Badge tone="info" icon="truck">
              {c.services.includes("delivery_to_recipient") ? SERVICE_INFO.delivery_to_recipient.short : SERVICE_INFO.transport_by_donor.short}
              {c.transportFee === "free" ? " · free" : ""}
            </Badge>
          )}
        </div>

        {c.match && (
          <details className="rounded-xl bg-sand-50 px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">Why this match?</summary>
            <div className="mt-2">
              <MatchReasons match={c.match} />
            </div>
          </details>
        )}

        <p className="mt-auto pt-1 text-xs text-sand-500">{c.publishedAt ? `Published ${timeAgo(c.publishedAt)}` : ""}</p>
      </div>
    </article>
  );
}
