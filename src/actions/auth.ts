"use server";

import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { fail, str, strOrNull, type ActionState } from "@/lib/action-types";
import { EmailTakenError, createAccount } from "@/lib/accounts";
import { checkPasswordStrength, DUMMY_HASH, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession, destroyAllSessions, destroySession, homeFor, type Role } from "@/lib/auth/session";
import { DONOR_TYPES, DONOR_TYPE_CONFIG, RECIPIENT_TYPES, type DonorType } from "@/lib/constants";
import { maybeOne, query } from "@/lib/db";
import { env, limits } from "@/lib/env";
import { sendMail } from "@/lib/mail";
import { notifyUser } from "@/lib/notifications";
import { clientIp, hit } from "@/lib/ratelimit";
import { emailField, optionalText, parse, phone, postalCode, safeNext, website, z } from "@/lib/validate";

// --------------------------------------------------------------------- register

const baseSchema = z.object({
  role: z.enum(["donor", "recipient"]),
  type: z.string(),
  fullName: z.string().trim().min(2, "Please enter your name.").max(120),
  email: emailField,
  password: z.string(),
  postalCode,
  city: z.string().trim().min(2, "Enter your town or city.").max(100),
  phone,
  consent: z.literal("on", { error: "Please confirm that you have read the privacy notice." }),
});

const orgSchema = z.object({
  orgName: z.string().trim().min(2, "Enter the name of your organization.").max(200),
  registrationNumber: optionalText(40),
  addressLine: z.string().trim().min(3, "Enter the street address.").max(200),
  website,
  description: optionalText(1500),
});

export async function registerAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const ip = await clientIp();
  if (!hit(`register:${ip}`, 8, 60 * 60_000).allowed) return fail("Too many sign-up attempts. Please try again in a little while.");

  const raw = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""]));
  const base = parse(baseSchema, raw);
  if (!base.ok) return fail("Please check the highlighted fields.", base.fieldErrors);
  const b = base.data;

  const typeOk = b.role === "donor" ? (DONOR_TYPES as readonly string[]).includes(b.type) : (RECIPIENT_TYPES as readonly string[]).includes(b.type);
  if (!typeOk) return fail("Please choose what kind of organization you are.");

  const pw = checkPasswordStrength(b.password, limits.passwordMinLength);
  if (!pw.ok) return fail("Please check the highlighted fields.", { password: pw.error });

  const individual = b.role === "donor" && b.type === "individual";
  const cfg = b.role === "donor" ? DONOR_TYPE_CONFIG[b.type as DonorType] : null;

  let orgName = b.fullName;
  let registrationNumber: string | undefined;
  let addressLine: string | undefined = strOrNull(fd, "addressLine", 200) ?? undefined;
  let websiteUrl: string | undefined;
  let description: string | undefined;

  if (!individual) {
    const org = parse(orgSchema, raw);
    if (!org.ok) return fail("Please check the highlighted fields.", org.fieldErrors);
    orgName = org.data.orgName;
    registrationNumber = org.data.registrationNumber;
    addressLine = org.data.addressLine;
    websiteUrl = org.data.website;
    description = org.data.description;
  }

  // type-specific donor questions → donor_profiles.details
  const details: Record<string, unknown> = {};
  for (const f of cfg?.extraFields ?? []) {
    const v = str(fd, `extra_${f.key}`, 200);
    if (f.type === "boolean") details[f.key] = fd.get(`extra_${f.key}`) === "on";
    else if (v !== "") {
      if (f.type === "number") {
        const n = Number(v);
        if (Number.isFinite(n) && n >= 0 && n < 1_000_000) details[f.key] = n;
      } else if (f.type === "select") {
        if (f.options?.some((o) => o.value === v)) details[f.key] = v;
      } else details[f.key] = v;
    }
  }

  try {
    const { userId, orgId } = await createAccount({
      role: b.role,
      type: b.type,
      fullName: b.fullName,
      email: b.email,
      password: b.password,
      org: {
        name: orgName,
        registrationNumber,
        phone: b.phone,
        website: websiteUrl,
        addressLine,
        postalCode: b.postalCode,
        city: b.city,
        description,
      },
      details,
      recipient: b.role === "recipient" ? { activities: description } : undefined,
    });
    await createSession(userId);

    if (!individual) {
      const admins = await query<{ id: string }>("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
      await Promise.all(
        admins.map((a) =>
          notifyUser(a.id, {
            type: "account",
            title: `New ${b.role === "donor" ? "donor" : "association"} to verify: ${orgName}`,
            body: `${b.city} (${b.postalCode})`,
            link: `/admin/organizations?focus=${orgId}`,
          }),
        ),
      );
    }
  } catch (err) {
    if (err instanceof EmailTakenError) return fail("Please check the highlighted fields.", { email: err.message + " Try logging in instead." });
    console.error("[register]", err);
    return fail("We could not create your account. Please try again.");
  }
  redirect(b.role === "donor" ? "/my-donations/new?welcome=1" : "/organization?welcome=1");
}

// --------------------------------------------------------------------- login / logout

export async function loginAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email", 200).toLowerCase();
  const password = typeof fd.get("password") === "string" ? (fd.get("password") as string) : "";
  const next = safeNext(strOrNull(fd, "next", 300));
  if (!email || !password) return fail("Enter your e-mail address and password.");

  const ip = await clientIp();
  if (!hit(`login:${ip}`, 20, 10 * 60_000).allowed || !hit(`login:${email}`, 8, 10 * 60_000).allowed) {
    return fail("Too many attempts. Please wait a few minutes and try again.");
  }

  const user = await maybeOne<{ id: string; password_hash: string; role: Role; status: string }>(
    "SELECT id, password_hash, role, status FROM users WHERE lower(email) = $1",
    [email],
  );
  // always burn the same amount of CPU, so response time does not reveal whether the account exists
  const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) return fail("This e-mail address or password is not correct.");
  if (user.status === "suspended") return fail("This account has been suspended. Please contact the platform team.");
  if (user.status !== "active") return fail("This account is no longer active.");

  await createSession(user.id);
  redirect(next ?? homeFor(user.role));
}

export async function logoutAction(): Promise<void> {
  await destroySession();
  redirect("/");
}

// --------------------------------------------------------------------- password recovery

const sha = (v: string) => createHash("sha256").update(v).digest("hex");

export async function forgotPasswordAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const email = str(fd, "email", 200).toLowerCase();
  const generic = { ok: true, message: "If an account exists for this address, we have sent a link to choose a new password. It is valid for one hour." } satisfies ActionState;
  if (!email) return fail("Enter your e-mail address.");
  const ip = await clientIp();
  if (!hit(`forgot:${ip}`, 6, 60 * 60_000).allowed || !hit(`forgot:${email}`, 3, 60 * 60_000).allowed) return generic;

  const user = await maybeOne<{ id: string; email: string; status: string }>("SELECT id, email, status FROM users WHERE lower(email) = $1", [email]);
  if (user && user.status === "active") {
    const token = randomBytes(32).toString("base64url");
    await query("INSERT INTO password_resets (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')", [user.id, sha(token)]);
    await sendMail({
      to: user.email,
      userId: user.id,
      subject: "Choose a new DonaLink password",
      text: `Hello,\n\nSomeone (hopefully you) asked to reset the password of your DonaLink account.\n\nChoose a new password here (valid for one hour):\n${env.appUrl}/reset-password?token=${token}\n\nIf this was not you, you can ignore this message — your password has not changed.\n\n— DonaLink`,
    });
  }
  return generic;
}

export async function resetPasswordAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const token = str(fd, "token", 200);
  const password = typeof fd.get("password") === "string" ? (fd.get("password") as string) : "";
  const pw = checkPasswordStrength(password, limits.passwordMinLength);
  if (!pw.ok) return fail("Please check the highlighted fields.", { password: pw.error });

  const row = await maybeOne<{ id: string; user_id: string }>(
    "SELECT id, user_id FROM password_resets WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()",
    [sha(token)],
  );
  if (!row) return fail("This link has expired or was already used. Please ask for a new one.");

  await query("UPDATE users SET password_hash = $2 WHERE id = $1", [row.user_id, await hashPassword(password)]);
  await query("UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL", [row.user_id]);
  await destroyAllSessions(row.user_id);
  redirect("/login?reset=1");
}
