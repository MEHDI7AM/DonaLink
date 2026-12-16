"use client";

import { Icon } from "@/components/icons";
import { Alert, Badge } from "@/components/ui";
import { CONDITION_INFO, FUNCTIONAL_INFO, SERVICE_INFO, TRANSPORT_FEE_LABEL, WEEKDAYS } from "@/lib/constants";
import { formatDate } from "@/lib/dates";
import type { WizardImage } from "@/lib/donation-types";
import { StepCard } from "./fields";
import type { StepProps } from "./types";

function Row({ label, children, onEdit }: { label: string; children: React.ReactNode; onEdit?: () => void }) {
  return (
    <div className="flex gap-4 border-b border-sand-100 py-3 last:border-0">
      <dt className="w-32 shrink-0 text-sm font-semibold text-sand-600 sm:w-44">{label}</dt>
      <dd className="grow text-sand-900">{children}</dd>
      {onEdit && (
        <button type="button" className="btn-ghost btn-sm self-start" onClick={onEdit} aria-label={`Edit ${label}`}>
          <Icon name="pencil" className="size-4" /> Edit
        </button>
      )}
    </div>
  );
}

export function StepReview({ p, env, images, goTo, mode }: StepProps & { images: WizardImage[]; goTo: (step: number) => void; mode: "publish" | "edit" }) {
  const days = (w: number[]) => (w.length === 0 || w.length === 7 ? "every day" : WEEKDAYS.filter((d) => w.includes(d.value)).map((d) => d.short).join(", "));
  const cover = images.find((i) => i.isCover) ?? images[0];
  return (
    <div className="grid gap-5">
      {mode === "publish" && env.requireModeration && (
        <Alert tone="info">New donations are checked by our team before they appear. This usually takes less than a day.</Alert>
      )}
      {mode === "publish" && images.length === 0 && (
        <Alert tone="warn" title="No photos yet">You can publish without photos, but they make a big difference. <button type="button" className="font-semibold underline" onClick={() => goTo(4)}>Add photos</button></Alert>
      )}
      <StepCard title={mode === "publish" ? "Check your donation" : "Review your changes"} description="Everything look right? You can edit any part before publishing.">
        <div className="flex gap-4">
          {cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover.thumbUrl} alt="" className="size-24 shrink-0 rounded-xl object-cover sm:size-32" />
          )}
          <div>
            <h3 className="text-xl font-bold text-sand-900">{p.title}</h3>
            {p.description && <p className="mt-1 whitespace-pre-line text-sm text-sand-700">{p.description}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              {p.kind === "recurring" && <Badge icon="refresh">Recurring</Badge>}
              {p.urgent && <Badge tone="warn" icon="clock">Urgent</Badge>}
              <Badge icon="camera">{images.length} photo{images.length === 1 ? "" : "s"}</Badge>
            </div>
          </div>
        </div>
        <dl>
          <Row label="Location" onEdit={() => goTo(1)}>
            {[p.addressLine && !env.isIndividual ? p.addressLine : null, `${p.postalCode} ${p.city}`].filter(Boolean).join(", ")}
            {env.isIndividual && <span className="hint block">Shown to recipients as an approximate area only.</span>}
          </Row>
          <Row label="Products" onEdit={() => goTo(3)}>
            <ul className="grid gap-2">
              {p.items.map((it) => (
                <li key={it.id}>
                  <span className="font-semibold">{it.quantity} × {it.name}</span>{" "}
                  <span className="text-sm text-sand-600">· {it.condition ? CONDITION_INFO[it.condition].label : ""} · {FUNCTIONAL_INFO[it.functionalStatus].label}</span>
                </li>
              ))}
            </ul>
          </Row>
          <Row label="Services" onEdit={() => goTo(5)}>
            {p.services.length === 0 ? <span className="text-sand-600">None offered. Recipients collect at your location.</span> : (
              <ul className="list-disc pl-5">
                {p.services.map((s) => <li key={s}>{SERVICE_INFO[s].label}</li>)}
              </ul>
            )}
            {p.transportFee && <span className="hint block">Transport: {TRANSPORT_FEE_LABEL[p.transportFee]}{p.transportAreaKm ? ` · up to ${p.transportAreaKm} km` : ""}</span>}
          </Row>
          <Row label="Collection" onEdit={() => goTo(6)}>
            <ul className="grid gap-1">
              {p.flexible && <li>Flexible, to be agreed with the recipient</li>}
              {p.windows.map((w, i) => (
                <li key={i}>
                  {w.dateStart === w.dateEnd ? formatDate(w.dateStart) : `${formatDate(w.dateStart)} – ${formatDate(w.dateEnd)}`}, {days(w.weekdays)}
                  {w.timeStart && `, ${w.timeStart}–${w.timeEnd}`}
                </li>
              ))}
              {p.availableFrom && <li>Available from {formatDate(p.availableFrom)}</li>}
              {p.deadline && <li>Collect before {formatDate(p.deadline)}</li>}
            </ul>
          </Row>
        </dl>
      </StepCard>
    </div>
  );
}
