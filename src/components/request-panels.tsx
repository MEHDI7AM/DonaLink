"use client";

import clsx from "clsx";
import { useState } from "react";
import {
  acceptRequestAction, answerCounterAction, cancelRequestAction, confirmCollectionAction, counterOfferAction, proposeAppointmentAction,
  rejectRequestAction, respondAppointmentAction,
} from "@/actions/requests";
import { formatDateShort } from "@/lib/dates";
import { ActionForm, ConfirmSubmit, Field, SubmitButton } from "./action-form";
import { Icon } from "./icons";
import { Alert } from "./ui";

const hh = (t: string) => t.slice(0, 5);

// ---------------------------------------------------------------------------- donor decides
export function DecisionPanel({ requestId, items }: { requestId: string; items: { itemId: string; name: string; unit: string; requested: number; available: number }[] }) {
  const short = items.filter((i) => i.available < i.requested);
  return (
    <div className="grid gap-4">
      {short.length > 0 && (
        <Alert tone="warn" title="Not enough stock for the full request">
          {short.map((i) => `${i.name}: ${i.requested} asked, ${i.available} available`).join(" · ")}. You can propose a smaller quantity.
        </Alert>
      )}
      <ActionForm action={acceptRequestAction} className="grid gap-3">
        <input type="hidden" name="id" value={requestId} />
        <Field label="Message (optional)" name="message"><textarea id="message" name="message" rows={2} maxLength={1000} className="field" placeholder="e.g. Please bring a trolley" /></Field>
        <SubmitButton icon="check" pendingText="Accepting…" disabled={short.length > 0}>Accept and reserve</SubmitButton>
      </ActionForm>

      <details className="rounded-xl border border-sand-200 bg-white" open={short.length > 0}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-sand-900"><Icon name="refresh" className="size-4" /> Offer different quantities</summary>
        <ActionForm action={counterOfferAction} className="grid gap-3 border-t border-sand-100 p-4">
          <input type="hidden" name="id" value={requestId} />
          {items.map((i) => (
            <div key={i.itemId} className="flex items-center justify-between gap-3">
              <label htmlFor={`offer-${i.itemId}`} className="min-w-0 text-sm"><span className="block truncate font-semibold">{i.name}</span><span className="text-sand-600">asked {i.requested} · {i.available} available</span></label>
              <input id={`offer-${i.itemId}`} name={`offer-${i.itemId}`} type="number" min={0} max={Math.min(i.requested, i.available)} defaultValue={Math.min(i.requested, i.available)} className="field !min-h-10 w-20 text-center" />
            </div>
          ))}
          <Field label="Message" name="message"><textarea id="message2" name="message" rows={2} maxLength={1000} className="field" placeholder="Explain why, if you like" /></Field>
          <SubmitButton className="btn-secondary" pendingText="Sending…">Send proposal</SubmitButton>
        </ActionForm>
      </details>

      <details className="rounded-xl border border-sand-200 bg-white">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-danger-700"><Icon name="x" className="size-4" /> Decline this request</summary>
        <ActionForm action={rejectRequestAction} className="grid gap-3 border-t border-sand-100 p-4">
          <input type="hidden" name="id" value={requestId} />
          <Field label="Reason (shared with the recipient)" name="message"><textarea id="message3" name="message" rows={2} maxLength={1000} className="field" /></Field>
          <ConfirmSubmit message="Decline this request?" className="btn-danger btn-sm justify-self-start">Decline request</ConfirmSubmit>
        </ActionForm>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------- recipient answers a counter-offer
export function CounterAnswer({ requestId }: { requestId: string }) {
  return (
    <ActionForm action={answerCounterAction} className="flex flex-wrap gap-3">
      <input type="hidden" name="id" value={requestId} />
      <SubmitButton name="decision" value="accept" icon="check" pendingText="Please wait…">Accept these quantities</SubmitButton>
      <ConfirmSubmit name="decision" value="decline" message="Decline the donor's proposal? The request will be closed." className="btn-secondary">Decline</ConfirmSubmit>
    </ActionForm>
  );
}

// ---------------------------------------------------------------------------- appointments
type Proposal = { id: string; status: string; date: string; start: string; end: string; note: string | null; proposedByMe: boolean; proposedByName: string };
type Slot = { date: string; start: string; end: string };

export function AppointmentPanel({
  requestId, proposals, confirmed, suggestions, today, deadline, preferredDate,
}: {
  requestId: string; proposals: Proposal[]; confirmed: Slot | null; suggestions: Slot[]; today: string; deadline: string | null; preferredDate: string | null;
}) {
  const open = proposals.filter((p) => p.status === "proposed");
  const [slot, setSlot] = useState<Slot>({ date: preferredDate && preferredDate >= today ? preferredDate : "", start: "09:00", end: "11:00" });
  return (
    <div className="grid gap-4">
      {confirmed && (
        <div className="rounded-xl bg-brand-50 p-4 ring-1 ring-brand-200">
          <p className="flex items-center gap-2 font-bold text-brand-800"><Icon name="calendar-check" className="size-5" /> Collection confirmed</p>
          <p className="mt-1 text-lg font-semibold text-sand-900">{formatDateShort(confirmed.date)}, {hh(confirmed.start)}–{hh(confirmed.end)}</p>
        </div>
      )}

      {open.map((p) => (
        <div key={p.id} className="rounded-xl border border-warn-600/30 bg-warn-50 p-4">
          <p className="font-semibold text-sand-900">{p.proposedByMe ? "You proposed" : `${p.proposedByName} proposed`}: {formatDateShort(p.date)}, {hh(p.start)}–{hh(p.end)}</p>
          {p.note && <p className="text-sm text-sand-700">{p.note}</p>}
          {p.proposedByMe ? <p className="mt-2 text-sm text-sand-600">Waiting for the other party to answer.</p> : (
            <ActionForm action={respondAppointmentAction} className="mt-3 flex flex-wrap gap-2">
              <input type="hidden" name="id" value={requestId} />
              <input type="hidden" name="appointmentId" value={p.id} />
              <SubmitButton name="decision" value="accept" icon="check" pendingText="Confirming…">Confirm this date</SubmitButton>
              <SubmitButton name="decision" value="decline" className="btn-secondary">Cannot make it</SubmitButton>
            </ActionForm>
          )}
        </div>
      ))}

      <details className="rounded-xl border border-sand-200 bg-white" open={!confirmed && open.length === 0}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-sand-900"><Icon name="calendar-clock" className="size-4" /> {confirmed ? "Propose a different date" : "Propose a collection date"}</summary>
        <div className="grid gap-4 border-t border-sand-100 p-4">
          {suggestions.length > 0 && (
            <div>
              <p className="mb-2 text-sm font-semibold text-sand-700">Times that suit both of you</p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => (
                  <button key={`${s.date}${s.start}`} type="button" onClick={() => setSlot({ date: s.date, start: s.start, end: s.end })}
                    className={clsx("min-h-10 rounded-full border px-3 text-sm font-semibold", slot.date === s.date && slot.start === s.start ? "border-brand-600 bg-brand-50 text-brand-800" : "border-sand-300 bg-white hover:bg-brand-50")}>
                    {formatDateShort(s.date)} · {s.start}–{s.end}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ActionForm action={proposeAppointmentAction} className="grid gap-3">
            <input type="hidden" name="id" value={requestId} />
            <Field label="Date" name="date" required>
              <input id="date" name="date" type="date" required min={today} max={deadline ?? undefined} value={slot.date} onChange={(e) => setSlot({ ...slot, date: e.target.value })} className="field" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From" name="start" required><input id="start" name="start" type="time" required value={slot.start} onChange={(e) => setSlot({ ...slot, start: e.target.value })} className="field" /></Field>
              <Field label="Until" name="end" required><input id="end" name="end" type="time" required value={slot.end} onChange={(e) => setSlot({ ...slot, end: e.target.value })} className="field" /></Field>
            </div>
            <Field label="Note" name="note" hint="Optional"><input id="note" name="note" maxLength={300} className="field" /></Field>
            <SubmitButton className="btn-secondary justify-self-start" pendingText="Sending…" icon="send">Propose this time</SubmitButton>
          </ActionForm>
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------------------- completion
export function CollectionPanel({ requestId, confirmedDate, today, myConfirmed, otherConfirmed }: { requestId: string; confirmedDate: string; today: string; myConfirmed: boolean; otherConfirmed: boolean }) {
  const due = confirmedDate <= today;
  return (
    <div className="grid gap-3">
      <h3 className="font-bold text-sand-900">Was it collected?</h3>
      {myConfirmed ? (
        <p className="flex items-center gap-2 text-brand-700"><Icon name="check-circle" className="size-5" /> You confirmed. {otherConfirmed ? "" : "Waiting for the other party."}</p>
      ) : due ? (
        <ActionForm action={confirmCollectionAction}>
          <input type="hidden" name="id" value={requestId} />
          <SubmitButton icon="check" pendingText="Saving…">Yes, the collection took place</SubmitButton>
          {otherConfirmed && <p className="hint mt-2">The other party already confirmed.</p>}
        </ActionForm>
      ) : (
        <p className="text-sm text-sand-600">You can confirm once the collection date ({formatDateShort(confirmedDate)}) has arrived.</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------- cancel
export function CancelPanel({ requestId, label = "Cancel this request" }: { requestId: string; label?: string }) {
  return (
    <details className="rounded-xl border border-sand-200 bg-white">
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 font-semibold text-danger-700"><Icon name="ban" className="size-4" /> {label}</summary>
      <ActionForm action={cancelRequestAction} className="grid gap-3 border-t border-sand-100 p-4">
        <input type="hidden" name="id" value={requestId} />
        <Field label="Reason (shared with the other party)" name="reason"><textarea id="reason" name="reason" rows={2} maxLength={500} className="field" /></Field>
        <ConfirmSubmit message="Cancel this request? Reserved products become available again." className="btn-danger btn-sm justify-self-start">Cancel request</ConfirmSubmit>
      </ActionForm>
    </details>
  );
}
