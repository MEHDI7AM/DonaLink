import nodemailer, { type Transporter } from "nodemailer";
import { query } from "./db";
import { env } from "./env";

let transporter: Transporter | null = null;
function getTransporter(): Transporter | null {
  if (!env.smtpUrl) return null;
  transporter ??= nodemailer.createTransport(env.smtpUrl);
  return transporter;
}

export type Mail = { to: string; subject: string; text: string; userId?: string | null };

/**
 * Sends an e-mail through SMTP (SMTP_URL) and records every attempt in `email_outbox`.
 * Without SMTP_URL the message is only logged (status "logged"), which is what development
 * and the demo use — read the outbox table or the server console to see the content (e.g. reset links).
 * Never throws: a mail problem must not break a donation workflow.
 */
export async function sendMail(mail: Mail): Promise<void> {
  let id: string | null = null;
  try {
    const rows = await query<{ id: string }>(
      "INSERT INTO email_outbox (user_id, to_email, subject, body_text, status) VALUES ($1, $2, $3, $4, 'queued') RETURNING id",
      [mail.userId ?? null, mail.to, mail.subject, mail.text],
    );
    id = rows[0].id;
    const t = getTransporter();
    if (!t) {
      await query("UPDATE email_outbox SET status = 'logged' WHERE id = $1", [id]);
      if (!env.isProd) console.info(`[mail:logged] to=${mail.to} subject="${mail.subject}"`);
      return;
    }
    await t.sendMail({ from: env.mailFrom, to: mail.to, subject: mail.subject, text: mail.text });
    await query("UPDATE email_outbox SET status = 'sent', sent_at = now() WHERE id = $1", [id]);
  } catch (err) {
    console.error("[mail] failed", (err as Error).message);
    if (id) await query("UPDATE email_outbox SET status = 'failed', error = $2 WHERE id = $1", [id, String((err as Error).message).slice(0, 500)]).catch(() => {});
  }
}
