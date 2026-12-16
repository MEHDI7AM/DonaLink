"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { markConversationReadAction, sendMessageAction } from "@/actions/messages";
import { ActionForm, Field, SubmitButton } from "./action-form";

export function MessageComposer({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  return (
    <ActionForm action={sendMessageAction} resetOnSuccess hideMessages onDone={(s) => s.ok && router.refresh()} className="grid gap-2">
      <input type="hidden" name="conversationId" value={conversationId} />
      <Field label="Your message" name="body">
        <textarea id="body" name="body" rows={3} maxLength={4000} required className="field" placeholder="Write a message…"
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }} />
      </Field>
      <SubmitButton className="btn-primary justify-self-end" icon="send" pendingText="Sending…">Send</SubmitButton>
    </ActionForm>
  );
}

/** Marks the thread as read, then refreshes so the unread badge in the menu disappears. */
export function MarkRead({ conversationId }: { conversationId: string }) {
  const router = useRouter();
  useEffect(() => {
    void markConversationReadAction(conversationId).then(() => router.refresh());
  }, [conversationId, router]);
  return null;
}
