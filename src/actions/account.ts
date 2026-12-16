"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, str, succeed, type ActionState } from "@/lib/action-types";
import { checkPasswordStrength, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, destroyAllSessions, destroySession, requireUser } from "@/lib/auth/session";
import { NOTIFICATION_INFO, NOTIFICATION_TYPES } from "@/lib/constants";
import { maybeOne, pgCode, PG, query } from "@/lib/db";
import { limits } from "@/lib/env";
import { eraseAccount } from "@/lib/gdpr";
import { setPreferences } from "@/lib/notifications";
import { hit } from "@/lib/ratelimit";
import { emailField, parse } from "@/lib/validate";

async function passwordMatches(userId: string, password: string): Promise<boolean> {
  const row = await maybeOne<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = $1", [userId]);
  return !!row && (await verifyPassword(password, row.password_hash));
}

export async function updateAccountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const fullName = str(fd, "fullName", 120);
  if (fullName.length < 2) return fail("Please check the highlighted fields.", { fullName: "Please enter your name." });
  const email = parse(emailField, str(fd, "email", 200));
  if (!email.ok) return fail("Please check the highlighted fields.", { email: "Enter a valid e-mail address." });
  const changedEmail = email.data !== user.email.toLowerCase();

  if (changedEmail) {
    if (!hit(`pw:${user.id}`, 6, 10 * 60_000).allowed) return fail("Too many attempts. Please wait a few minutes.");
    const current = typeof fd.get("currentPassword") === "string" ? (fd.get("currentPassword") as string) : "";
    if (!(await passwordMatches(user.id, current))) return fail("Please check the highlighted fields.", { currentPassword: "Enter your current password to change your e-mail address." });
  }
  try {
    await query("UPDATE users SET full_name = $2, email = $3 WHERE id = $1", [user.id, fullName, email.data]);
  } catch (err) {
    if (pgCode(err) === PG.uniqueViolation) return fail("Please check the highlighted fields.", { email: "This e-mail address is already used by another account." });
    throw err;
  }
  if (user.org?.isIndividual) await query("UPDATE organizations SET name = $2, email = $3 WHERE id = $1", [user.org.id, fullName, email.data]);
  revalidatePath("/account");
  return succeed("Your details have been saved.");
}

export async function changePasswordAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!hit(`pw:${user.id}`, 6, 10 * 60_000).allowed) return fail("Too many attempts. Please wait a few minutes.");
  const current = typeof fd.get("currentPassword") === "string" ? (fd.get("currentPassword") as string) : "";
  const next = typeof fd.get("newPassword") === "string" ? (fd.get("newPassword") as string) : "";
  if (!(await passwordMatches(user.id, current))) return fail("Please check the highlighted fields.", { currentPassword: "This is not your current password." });
  const check = checkPasswordStrength(next, limits.passwordMinLength);
  if (!check.ok) return fail("Please check the highlighted fields.", { newPassword: check.error });
  await query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.id, await hashPassword(next)]);
  // sign out everywhere else, keep this device signed in
  await destroyAllSessions(user.id);
  await createSession(user.id);
  return succeed("Your password has been changed. Other devices have been signed out.");
}

export async function savePreferencesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  const prefs: Record<string, { inApp: boolean; email: boolean }> = {};
  for (const t of NOTIFICATION_TYPES) {
    const aud = NOTIFICATION_INFO[t].audience;
    if (aud !== "all" && user.org && aud !== user.org.kind) continue;
    prefs[t] = { inApp: fd.get(`inapp_${t}`) === "on", email: fd.get(`email_${t}`) === "on" };
  }
  await setPreferences(user.id, prefs);
  revalidatePath("/account");
  return succeed("Your notification preferences have been saved.");
}

export async function deleteAccountAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser();
  if (!hit(`pw:${user.id}`, 6, 10 * 60_000).allowed) return fail("Too many attempts. Please wait a few minutes.");
  const password = typeof fd.get("password") === "string" ? (fd.get("password") as string) : "";
  if (str(fd, "confirm", 20).toUpperCase() !== "DELETE") return fail("Please check the highlighted fields.", { confirm: "Type DELETE to confirm." });
  if (!(await passwordMatches(user.id, password))) return fail("Please check the highlighted fields.", { password: "This is not your password." });
  const result = await eraseAccount(user.id);
  if (!result.ok) return fail(result.reason);
  await destroySession();
  redirect("/?deleted=1");
}

// -------------------------------------------------------------------- notifications

export async function markAllReadAction(): Promise<ActionState> {
  const user = await requireUser();
  await query("UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL", [user.id]);
  revalidatePath("/notifications");
  return succeed();
}
