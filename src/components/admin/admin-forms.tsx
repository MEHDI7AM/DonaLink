"use client";

import { useState } from "react";
import {
  deleteCategoryAction, deleteQuestionAction, handleReportAction, moderateDonationAction, saveCategoryAction, saveQuestionAction,
  saveSettingsAction, setCategoryActiveAction, setQuestionActiveAction, setUserStatusAction, verifyOrganizationAction,
} from "@/actions/admin";
import { ActionForm, ConfirmSubmit, Field, SubmitButton } from "../action-form";
import { Checkbox, Input, Select, Textarea } from "../controls";
import { Icon } from "../icons";

/** Compact inline feedback for row-level forms whose page keeps showing them after success. */
const rowForm = "flex flex-wrap items-center gap-2";

// ------------------------------------------------------------------ organisations
export function VerificationForm({ orgId, status }: { orgId: string; status: string }) {
  const [declining, setDeclining] = useState(false);
  return (
    <ActionForm action={verifyOrganizationAction} className="grid gap-2">
      <input type="hidden" name="id" value={orgId} />
      <div className={rowForm}>
        {status !== "verified" && <SubmitButton name="decision" value="verify" icon="shield-check" pendingText="Saving…" className="btn-primary btn-sm">Verify</SubmitButton>}
        {status !== "rejected" && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => setDeclining((v) => !v)} aria-expanded={declining}>
            <Icon name="x" className="size-4" /> Decline…
          </button>
        )}
        {status !== "unverified" && (
          <SubmitButton name="decision" value="reset" className="btn-ghost btn-sm">Reset</SubmitButton>
        )}
      </div>
      {declining && (
        <div className="grid gap-2 rounded-xl bg-sand-100 p-3">
          <label className="label" htmlFor={`note-${orgId}`}>Reason (the organization will read it)</label>
          <Textarea name="note" id={`note-${orgId}`} rows={2} maxLength={500} placeholder="e.g. We could not find your association in the national register." />
          <SubmitButton name="decision" value="reject" className="btn-danger btn-sm justify-self-start" pendingText="Saving…">Decline verification</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

// ------------------------------------------------------------------ users
export function UserStatusForm({ id, status, disabled }: { id: string; status: string; disabled?: boolean }) {
  const suspended = status === "suspended";
  return (
    <ActionForm action={setUserStatusAction} className={rowForm}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={suspended ? "active" : "suspended"} />
      {suspended ? (
        <SubmitButton className="btn-secondary btn-sm" icon="undo" pendingText="Saving…" disabled={disabled}>Reactivate</SubmitButton>
      ) : (
        <ConfirmSubmit message="Suspend this account? The person is signed out everywhere and cannot sign in again until reactivated." className="btn-danger btn-sm" icon="x">
          Suspend
        </ConfirmSubmit>
      )}
    </ActionForm>
  );
}

// ------------------------------------------------------------------ donations
export function DonationModerationForm({ id, status }: { id: string; status: string }) {
  const [removing, setRemoving] = useState(false);
  const canRemove = ["pending_review", "active", "paused", "expired"].includes(status);
  return (
    <ActionForm action={moderateDonationAction} className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      <div className={rowForm}>
        {status === "pending_review" && <SubmitButton name="decision" value="approve" icon="check" className="btn-primary btn-sm" pendingText="Publishing…">Approve</SubmitButton>}
        {status === "removed" && <SubmitButton name="decision" value="restore" icon="undo" className="btn-secondary btn-sm" pendingText="Restoring…">Restore</SubmitButton>}
        {canRemove && (
          <button type="button" className="btn-secondary btn-sm" onClick={() => setRemoving((v) => !v)} aria-expanded={removing}>
            <Icon name="trash" className="size-4" /> Remove…
          </button>
        )}
      </div>
      {removing && canRemove && (
        <div className="grid gap-2 rounded-xl bg-sand-100 p-3">
          <Field label="Reason (the donor will read it)" name="note" required>
            <Textarea name="note" rows={2} maxLength={500} placeholder="e.g. The photos show a different product." />
          </Field>
          <p className="hint">Open requests on this listing are cancelled and their reserved stock is released.</p>
          <SubmitButton name="decision" value="remove" className="btn-danger btn-sm justify-self-start" pendingText="Removing…">Remove donation</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

// ------------------------------------------------------------------ reports
export function ReportForm({ id, status }: { id: string; status: string }) {
  const closed = status === "resolved" || status === "dismissed";
  return (
    <ActionForm action={handleReportAction} className="grid gap-2">
      <input type="hidden" name="id" value={id} />
      {!closed && (
        <>
          <Textarea name="note" rows={2} maxLength={1000} placeholder="Internal note (optional)" aria-label="Internal note" />
          <div className={rowForm}>
            {status === "open" && <SubmitButton name="decision" value="reviewing" className="btn-secondary btn-sm">Start review</SubmitButton>}
            <SubmitButton name="decision" value="resolved" icon="check" className="btn-primary btn-sm" pendingText="Saving…">Resolve</SubmitButton>
            <SubmitButton name="decision" value="dismissed" className="btn-ghost btn-sm">Dismiss</SubmitButton>
          </div>
        </>
      )}
      {closed && <SubmitButton name="decision" value="reviewing" className="btn-ghost btn-sm justify-self-start" icon="refresh">Reopen</SubmitButton>}
    </ActionForm>
  );
}

// ------------------------------------------------------------------ settings
export function SettingsForm({ initial }: { initial: { requireModeration: boolean; requireVerifiedRecipients: boolean; siteName: string } }) {
  return (
    <ActionForm action={saveSettingsAction} className="grid max-w-xl gap-5">
      <Field label="Site name" name="siteName" required hint="Shown in e-mails and the page title.">
        <Input name="siteName" defaultValue={initial.siteName} maxLength={60} required />
      </Field>
      <div className="grid gap-1">
        <Checkbox name="requireModeration" defaultChecked={initial.requireModeration} label="Review new donations before they go online"
          hint="New listings wait in the moderation queue until you approve them. Existing listings are not affected." />
        <Checkbox name="requireVerifiedRecipients" defaultChecked={initial.requireVerifiedRecipients} label="Only verified recipients can send requests"
          hint="Recipients can still browse; the request button asks them to wait for verification." />
      </div>
      <SubmitButton pendingText="Saving…" className="btn-primary justify-self-start">Save settings</SubmitButton>
    </ActionForm>
  );
}

// ------------------------------------------------------------------ categories
export type CatOption = { value: string; label: string };

export function CategoryForm({
  category, parentOptions, defaultParentId, onDone,
}: {
  category?: { id: string; parentId: string | null; name: string; slug: string; description: string; icon: string; sortOrder: number };
  parentOptions: CatOption[];
  defaultParentId?: string | null;
  onDone?: () => void;
}) {
  return (
    <ActionForm action={saveCategoryAction} className="grid gap-3" resetOnSuccess={!category} onDone={(s) => s.ok && onDone?.()}>
      {category && <input type="hidden" name="id" value={category.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" name="name" required><Input name="name" defaultValue={category?.name} required maxLength={80} /></Field>
        <Field label="Inside" name="parentId" hint="Leave empty for a top-level category.">
          <Select name="parentId" defaultValue={category?.parentId ?? defaultParentId ?? ""} options={parentOptions} placeholder="— Top level —" />
        </Field>
        <Field label="Web name" name="slug" hint="Optional; made from the name when empty."><Input name="slug" defaultValue={category?.slug} maxLength={60} /></Field>
        <Field label="Position" name="sortOrder" hint="Lower numbers come first."><Input name="sortOrder" type="number" min={0} max={9999} defaultValue={category?.sortOrder ?? 0} /></Field>
      </div>
      <Field label="Description" name="description"><Input name="description" defaultValue={category?.description} maxLength={300} /></Field>
      <Field label="Icon" name="icon" hint="Optional icon name, e.g. “home” or “package”."><Input name="icon" defaultValue={category?.icon} maxLength={40} /></Field>
      <SubmitButton className="btn-primary btn-sm justify-self-start" pendingText="Saving…">{category ? "Save category" : "Add category"}</SubmitButton>
    </ActionForm>
  );
}

export function CategoryRowActions({ id, active, deletable }: { id: string; active: boolean; deletable: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      <ActionForm action={setCategoryActiveAction} hideMessages>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="active" value={active ? "false" : "true"} />
        <SubmitButton className="btn-ghost btn-sm" icon={active ? "eye-off" : "eye"}>{active ? "Hide" : "Show"}</SubmitButton>
      </ActionForm>
      {deletable && (
        <ActionForm action={deleteCategoryAction}>
          <input type="hidden" name="id" value={id} />
          <ConfirmSubmit message="Delete this category for good?" className="btn-ghost btn-sm text-danger-700" icon="trash">Delete</ConfirmSubmit>
        </ActionForm>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ questions
const Q_TYPE_OPTIONS = [
  { value: "text", label: "Short text" }, { value: "textarea", label: "Long text" }, { value: "number", label: "Number" },
  { value: "boolean", label: "Yes / no" }, { value: "select", label: "One choice" }, { value: "multiselect", label: "Several choices" },
];

export function QuestionForm({
  categoryId, question,
}: {
  categoryId: string;
  question?: { id: string; key: string; label: string; helpText: string; type: string; options: string; required: boolean; sortOrder: number };
}) {
  const [type, setType] = useState(question?.type ?? "text");
  const hasOptions = type === "select" || type === "multiselect";
  return (
    <ActionForm action={saveQuestionAction} className="grid gap-3" resetOnSuccess={!question} onDone={(st) => { if (st.ok && !question) setType("text"); }}>
      <input type="hidden" name="categoryId" value={categoryId} />
      {question && <input type="hidden" name="id" value={question.id} />}
      <Field label="Question" name="label" required><Input name="label" defaultValue={question?.label} required maxLength={120} placeholder="e.g. Is the bed electric?" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Answer type" name="type" required>
          <Select name="type" value={type} onChange={(e) => setType(e.target.value)} options={Q_TYPE_OPTIONS} />
        </Field>
        <Field label="Identifier" name="key" hint="Stored with the answer. Optional; made from the question.">
          <Input name="key" defaultValue={question?.key} maxLength={50} />
        </Field>
      </div>
      {hasOptions && (
        <Field label="Choices" name="options" required hint="One per line. Write “value = Label” if the stored value should differ.">
          <Textarea name="options" rows={4} defaultValue={question?.options} />
        </Field>
      )}
      <Field label="Help text" name="helpText"><Input name="helpText" defaultValue={question?.helpText} maxLength={300} /></Field>
      <div className="flex flex-wrap items-end gap-4">
        <Checkbox name="required" label="Required" defaultChecked={question?.required} />
        <Field label="Position" name="sortOrder" className="w-28"><Input name="sortOrder" type="number" min={0} max={9999} defaultValue={question?.sortOrder ?? 0} /></Field>
      </div>
      <SubmitButton className="btn-primary btn-sm justify-self-start" pendingText="Saving…">{question ? "Save question" : "Add question"}</SubmitButton>
    </ActionForm>
  );
}

export function QuestionRowActions({ id, active }: { id: string; active: boolean }) {
  return (
    <div className="flex flex-wrap gap-1">
      <ActionForm action={setQuestionActiveAction} hideMessages>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="active" value={active ? "false" : "true"} />
        <SubmitButton className="btn-ghost btn-sm" icon={active ? "eye-off" : "eye"}>{active ? "Hide" : "Show"}</SubmitButton>
      </ActionForm>
      <ActionForm action={deleteQuestionAction}>
        <input type="hidden" name="id" value={id} />
        <ConfirmSubmit message="Delete this question? Answers already given stay on existing donations." className="btn-ghost btn-sm text-danger-700" icon="trash">Delete</ConfirmSubmit>
      </ActionForm>
    </div>
  );
}
