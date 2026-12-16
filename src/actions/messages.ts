"use server";

import { revalidatePath } from "next/cache";
import { requireOrgUser } from "@/lib/auth/session";
import { fail, str, succeed, type ActionState } from "@/lib/action-types";
import { MessageError, markRead, sendMessage } from "@/lib/messaging";
import { hit } from "@/lib/ratelimit";

export async function sendMessageAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  if (!hit(`msg:${user.id}`, 40, 10 * 60_000).allowed) return fail("You are sending messages very quickly. Please wait a moment.");
  const id = str(fd, "conversationId", 64);
  try {
    await sendMessage({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, id, str(fd, "body", 4100));
  } catch (err) {
    if (err instanceof MessageError) return fail(err.message, { body: err.message });
    throw err;
  }
  revalidatePath(`/messages/${id}`);
  revalidatePath("/messages");
  return succeed();
}

export async function markConversationReadAction(conversationId: string): Promise<void> {
  const user = await requireOrgUser();
  await markRead(user.org.id, conversationId);
  revalidatePath("/messages");
}
