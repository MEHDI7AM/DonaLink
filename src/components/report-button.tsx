"use client";

import { reportDonationAction } from "@/actions/reports";
import { REPORT_REASONS, REPORT_REASON_LABEL } from "@/lib/constants";
import { ActionForm, Field, SubmitButton } from "./action-form";
import { Icon } from "./icons";

export function ReportButton({ donationId }: { donationId: string }) {
  return (
    <details className="group text-sm">
      <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-2 font-semibold text-sand-600 hover:text-sand-900">
        <Icon name="flag" className="size-4" /> Report this donation
      </summary>
      <ActionForm action={reportDonationAction} className="mt-3 grid gap-3 rounded-xl border border-sand-200 bg-white p-4">
        <input type="hidden" name="donationId" value={donationId} />
        <Field label="What is wrong?" name="reason" required>
          <select id="reason" name="reason" className="field pr-10" defaultValue="">
            <option value="" disabled>Choose a reason…</option>
            {REPORT_REASONS.map((r) => <option key={r} value={r}>{REPORT_REASON_LABEL[r]}</option>)}
          </select>
        </Field>
        <Field label="Details" name="details" hint="Optional">
          <textarea id="details" name="details" rows={2} maxLength={1500} className="field" />
        </Field>
        <SubmitButton className="btn-secondary btn-sm justify-self-start" pendingText="Sending…">Send report</SubmitButton>
      </ActionForm>
    </details>
  );
}
