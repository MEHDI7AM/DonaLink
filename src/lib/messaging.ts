import { maybeOne, query, tx } from "./db";
import { defer } from "./defer";
import { notifyOrg } from "./notifications";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Individuals stay anonymous to recipients until a request has been accepted. */
const OTHER_NAME_SQL = `CASE WHEN o.is_individual AND c.recipient_org_id = $1 AND NOT EXISTS (
    SELECT 1 FROM donation_requests r WHERE r.donation_id = c.donation_id AND r.recipient_org_id = c.recipient_org_id
       AND r.status IN ('accepted', 'collection_scheduled', 'completed')) THEN 'Private individual' ELSE o.name END`;

export type ConversationSummary = {
  id: string; donationId: string; donationTitle: string; otherName: string; otherIsIndividual: boolean; requestId: string | null; requestStatus: string | null;
  lastBody: string | null; lastAt: Date; unread: boolean;
};

export async function listConversations(orgId: string): Promise<ConversationSummary[]> {
  const rows = await query<{
    id: string; donation_id: string; donation_title: string; other_name: string; other_ind: boolean; request_id: string | null; request_status: string | null;
    last_body: string | null; last_at: Date; unread: boolean;
  }>(
    `SELECT c.id, c.donation_id, d.title AS donation_title, ${OTHER_NAME_SQL} AS other_name, o.is_individual AS other_ind,
            req.id AS request_id, req.status AS request_status,
            (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
            c.last_message_at AS last_at,
            EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.kind = 'user' AND m.sender_org_id IS DISTINCT FROM $1
                      AND m.created_at > coalesce(cr.last_read_at, '-infinity')) AS unread
       FROM conversations c
       JOIN donations d ON d.id = c.donation_id
       JOIN organizations o ON o.id = CASE WHEN c.donor_org_id = $1 THEN c.recipient_org_id ELSE c.donor_org_id END
       LEFT JOIN conversation_reads cr ON cr.conversation_id = c.id AND cr.org_id = $1
       LEFT JOIN LATERAL (SELECT id, status FROM donation_requests r WHERE r.donation_id = c.donation_id AND r.recipient_org_id = c.recipient_org_id ORDER BY r.created_at DESC LIMIT 1) req ON true
      WHERE (c.donor_org_id = $1 OR c.recipient_org_id = $1) AND d.status <> 'deleted'
      ORDER BY c.last_message_at DESC LIMIT 200`,
    [orgId],
  );
  return rows.map((r) => ({
    id: r.id, donationId: r.donation_id, donationTitle: r.donation_title, otherName: r.other_name, otherIsIndividual: r.other_ind, requestId: r.request_id,
    requestStatus: r.request_status, lastBody: r.last_body, lastAt: r.last_at, unread: r.unread,
  }));
}

export type ThreadMessage = { id: string; kind: "user" | "system"; body: string; at: Date; mine: boolean; senderName: string | null };
export type Thread = {
  id: string; donationId: string; donationTitle: string; otherName: string; requestId: string | null; requestStatus: string | null;
  messages: ThreadMessage[]; canWrite: boolean;
};

export async function loadThread(orgId: string, conversationId: string): Promise<Thread | null> {
  if (!UUID.test(conversationId)) return null;
  const c = await maybeOne<{ id: string; donation_id: string; donation_title: string; other_name: string; request_id: string | null; request_status: string | null }>(
    `SELECT c.id, c.donation_id, d.title AS donation_title, ${OTHER_NAME_SQL} AS other_name, req.id AS request_id, req.status AS request_status
       FROM conversations c JOIN donations d ON d.id = c.donation_id
       JOIN organizations o ON o.id = CASE WHEN c.donor_org_id = $1 THEN c.recipient_org_id ELSE c.donor_org_id END
       LEFT JOIN LATERAL (SELECT id, status FROM donation_requests r WHERE r.donation_id = c.donation_id AND r.recipient_org_id = c.recipient_org_id ORDER BY r.created_at DESC LIMIT 1) req ON true
      WHERE c.id = $2 AND (c.donor_org_id = $1 OR c.recipient_org_id = $1)`,
    [orgId, conversationId],
  );
  if (!c) return null;
  const msgs = await query<{ id: string; kind: "user" | "system"; body: string; created_at: Date; sender_org_id: string | null; sender_name: string | null }>(
    `SELECT m.id, m.kind, m.body, m.created_at, m.sender_org_id, u.full_name AS sender_name
       FROM messages m LEFT JOIN users u ON u.id = m.sender_user_id WHERE m.conversation_id = $1 ORDER BY m.created_at, m.id LIMIT 500`,
    [conversationId],
  );
  return {
    id: c.id, donationId: c.donation_id, donationTitle: c.donation_title, otherName: c.other_name, requestId: c.request_id, requestStatus: c.request_status,
    messages: msgs.map((m) => ({ id: m.id, kind: m.kind, body: m.body, at: m.created_at, mine: m.sender_org_id === orgId, senderName: m.sender_name })),
    canWrite: true,
  };
}

export async function markRead(orgId: string, conversationId: string): Promise<void> {
  await query(
    `INSERT INTO conversation_reads (conversation_id, org_id, last_read_at) VALUES ($1, $2, now())
     ON CONFLICT (conversation_id, org_id) DO UPDATE SET last_read_at = now()`,
    [conversationId, orgId],
  );
}

export class MessageError extends Error {}

export async function sendMessage(ctx: { userId: string; orgId: string; orgName: string }, conversationId: string, body: string): Promise<void> {
  const text = body.trim();
  if (!text) throw new MessageError("Write a message first.");
  if (text.length > 4000) throw new MessageError("Messages can be up to 4000 characters.");
  if (!UUID.test(conversationId)) throw new MessageError("Conversation not found.");
  const other = await tx(async (c) => {
    const conv = (await c.query<{ donor_org_id: string; recipient_org_id: string; donation_title: string }>(
      `SELECT c.donor_org_id, c.recipient_org_id, d.title AS donation_title FROM conversations c JOIN donations d ON d.id = c.donation_id WHERE c.id = $1 FOR UPDATE OF c`, [conversationId])).rows[0];
    if (!conv || (conv.donor_org_id !== ctx.orgId && conv.recipient_org_id !== ctx.orgId)) throw new MessageError("Conversation not found.");
    await c.query("INSERT INTO messages (conversation_id, sender_user_id, sender_org_id, kind, body) VALUES ($1,$2,$3,'user',$4)", [conversationId, ctx.userId, ctx.orgId, text]);
    await c.query("UPDATE conversations SET last_message_at = now() WHERE id = $1", [conversationId]);
    await c.query(
      `INSERT INTO conversation_reads (conversation_id, org_id, last_read_at) VALUES ($1, $2, now())
       ON CONFLICT (conversation_id, org_id) DO UPDATE SET last_read_at = now()`, [conversationId, ctx.orgId]);
    return { orgId: conv.donor_org_id === ctx.orgId ? conv.recipient_org_id : conv.donor_org_id, title: conv.donation_title };
  });
  defer(() => notifyOrg(other.orgId, { type: "new_message", title: `New message about “${other.title}”`, body: `${ctx.orgName}: ${text.slice(0, 160)}`, link: `/messages/${conversationId}` }));
}
