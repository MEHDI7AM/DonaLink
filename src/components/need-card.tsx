import Link from "next/link";
import { Icon } from "./icons";
import { Badge, Card } from "./ui";
import { CONDITION_INFO } from "@/lib/constants";
import { formatDateShort } from "@/lib/dates";
import type { PublicNeed } from "@/lib/needs-read";

const TRANSPORT = {
  none: "Can collect by themselves",
  preferred: "Transport appreciated",
  required: "Needs transport",
} as const;

/** One thing a recipient is looking for, with a one-click way to offer it. */
export function NeedCard({ n, compact = false }: { n: PublicNeed; compact?: boolean }) {
  return (
    <Card className="flex h-full flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="sand">{n.parentName ? `${n.parentName} › ${n.categoryName}` : n.categoryName}</Badge>
        {n.deadline && <Badge tone="warn" icon="clock">Before {formatDateShort(n.deadline)}</Badge>}
      </div>
      <h3 className="text-lg font-bold leading-snug text-sand-900">{n.title}</h3>
      <p className="flex items-center gap-2 font-semibold text-sand-800">
        <Icon name="package" className="size-5 text-brand-600" />
        {n.quantity} {n.unit} · at least “{CONDITION_INFO[n.minCondition].label}”
      </p>
      {!compact && n.description && <p className="line-clamp-3 text-sm text-sand-700">{n.description}</p>}
      <div className="text-sm text-sand-700">
        <div className="flex flex-wrap items-center gap-x-2">
          <Icon name="building-2" className="size-4 text-sand-500" />
          <span className="font-semibold text-sand-900">{n.orgName}</span>
          {n.verified && <Badge tone="green" icon="shield-check">Verified</Badge>}
        </div>
        <div className="mt-1 flex items-center gap-2">
          <Icon name="map-pin" className="size-4 text-sand-500" />
          <span>{n.orgCity ?? "Location not given"}{n.distanceKm !== null ? ` · ${n.distanceKm < 1 ? "< 1" : n.distanceKm} km from you` : ""}</span>
        </div>
        <div className="mt-1 flex items-center gap-2"><Icon name="truck" className="size-4 text-sand-500" /><span>{TRANSPORT[n.transport]}</span></div>
      </div>
      <Link href={`/my-donations/new?need=${n.id}`} className="btn-secondary btn-sm mt-auto justify-self-start">
        <Icon name="gift" className="size-4" /> I can donate this
      </Link>
    </Card>
  );
}
