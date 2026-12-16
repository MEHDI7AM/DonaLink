"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOrgUser } from "@/lib/auth/session";
import { fail, str, strOrNull, succeed, type ActionState } from "@/lib/action-types";
import {
  acceptRequest, cancelRequest, confirmCollection, counterOffer, createRequest, proposeAppointment, RequestError, rejectRequest,
  respondToAppointment, respondToCounter,
} from "@/lib/requests";
import { hit } from "@/lib/ratelimit";

function refresh(requestId?: string) {
  revalidatePath("/requests");
  if (requestId) revalidatePath(`/requests/${requestId}`);
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
}

/** Run a workflow step and turn domain errors into form errors; anything else is a real bug and bubbles up. */
async function run(requestId: string, fn: () => Promise<string | void>): Promise<ActionState> {
  try {
    const msg = await fn();
    refresh(requestId);
    return succeed(typeof msg === "string" ? msg : undefined);
  } catch (err) {
    if (err instanceof RequestError) return fail(err.message);
    throw err;
  }
}

// ----------------------------------------------------------------------------- create

export async function createRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  if (!hit(`request:${user.id}`, 20, 60 * 60_000).allowed) return fail("You are sending requests very quickly. Please wait a little.");
  const donationId = str(fd, "donationId", 64);
  const items = [...fd.entries()]
    .filter(([k]) => k.startsWith("qty-"))
    .map(([k, v]) => ({ itemId: k.slice(4), quantity: Number.parseInt(String(v), 10) }))
    .filter((l) => Number.isFinite(l.quantity) && l.quantity > 0);
  if (items.length === 0) return fail("Choose how many of at least one product you would like.", { items: "Choose a quantity for at least one product." });
  let id: string;
  try {
    ({ id } = await createRequest(
      { userId: user.id, org: user.org },
      {
        donationId, items, message: str(fd, "message", 2000), reason: str(fd, "reason", 500), needsTransport: fd.get("needsTransport") === "on",
        preferredDate: strOrNull(fd, "preferredDate", 10), preferredNote: str(fd, "preferredNote", 300),
      },
    ));
  } catch (err) {
    if (err instanceof RequestError) return fail(err.message);
    throw err;
  }
  revalidatePath("/requests");
  revalidatePath(`/donation/${donationId}`);
  redirect(`/requests/${id}?sent=1`);
}

// ----------------------------------------------------------------------------- donor decisions

export async function acceptRequestAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  const id = str(fd, "id", 64);
  return run(id, async () => {
    await acceptRequest({ userId: user.id, orgId: user.org.id }, id, str(fd, "message", 1000));
    return "Request accepted. The products are reserved.";
  });
}

export async function rejectRequestAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  const id = str(fd, "id", 64);
  return run(id, async () => {
    await rejectRequest({ userId: user.id, orgId: user.org.id }, id, str(fd, "message", 1000));
    return "Request declined.";
  });
}

export async function counterOfferAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("donor");
  const id = str(fd, "id", 64);
  const offers = [...fd.entries()]
    .filter(([k]) => k.startsWith("offer-"))
    .map(([k, v]) => ({ itemId: k.slice(6), quantity: Number.parseInt(String(v), 10) }))
    .map((o) => ({ ...o, quantity: Number.isFinite(o.quantity) ? o.quantity : 0 }));
  return run(id, async () => {
    await counterOffer({ userId: user.id, orgId: user.org.id }, id, offers, str(fd, "message", 1000));
    return "Proposal sent. The recipient can accept or decline it.";
  });
}

// ----------------------------------------------------------------------------- recipient answers

export async function answerCounterAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser("recipient");
  const id = str(fd, "id", 64);
  const accept = fd.get("decision") === "accept";
  return run(id, async () => {
    await respondToCounter({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, id, accept);
    return accept ? "Accepted. The products are reserved for you." : "Proposal declined.";
  });
}

// ----------------------------------------------------------------------------- either side

export async function cancelRequestAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  const id = str(fd, "id", 64);
  return run(id, async () => {
    await cancelRequest({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, id, str(fd, "reason", 500));
    return "Request cancelled.";
  });
}

export async function proposeAppointmentAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  const id = str(fd, "id", 64);
  return run(id, async () => {
    await proposeAppointment({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, id, {
      date: str(fd, "date", 10), start: str(fd, "start", 5), end: str(fd, "end", 5), note: str(fd, "note", 300),
    });
    return "Date proposed. We told the other party.";
  });
}

export async function respondAppointmentAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  const requestId = str(fd, "id", 64);
  const accept = fd.get("decision") === "accept";
  return run(requestId, async () => {
    await respondToAppointment({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, str(fd, "appointmentId", 64), accept);
    return accept ? "Collection date confirmed." : "Date declined. Propose another time.";
  });
}

export async function confirmCollectionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireOrgUser();
  const id = str(fd, "id", 64);
  return run(id, async () => {
    const r = await confirmCollection({ userId: user.id, orgId: user.org.id, orgName: user.org.name }, id);
    return r.completed ? "Collection completed. Thank you!" : "Thank you. We are waiting for the other party to confirm too.";
  });
}
