import { z } from "zod";

export { z };

export type Parsed<T> = { ok: true; data: T } | { ok: false; fieldErrors: Record<string, string>; first: string };

/** Parse with zod and flatten the issues to { fieldName: firstMessage }. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): Parsed<z.infer<S>> {
  const r = schema.safeParse(input);
  if (r.success) return { ok: true, data: r.data };
  const fieldErrors: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_";
    if (!(key in fieldErrors)) fieldErrors[key] = issue.message;
  }
  const first = Object.values(fieldErrors)[0] ?? "Please check the form.";
  return { ok: false, fieldErrors, first };
}

export const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const optionalText = (max = 500) => z.preprocess(emptyToUndef, z.string().trim().max(max, `Keep this under ${max} characters.`).optional());

export const postalCode = z
  .string()
  .trim()
  .regex(/^\d{5}$/, "Enter a 5-digit postal code, for example 44260.");

export const phone = z.preprocess(
  emptyToUndef,
  z
    .string()
    .trim()
    .regex(/^[+()\d][\d\s().+-]{5,24}$/, "Enter a phone number, for example 02 40 00 00 00.")
    .optional(),
);

/** Accepts "www.example.org" and turns it into a proper https URL. */
export const website = z.preprocess(
  (v) => {
    if (typeof v !== "string" || v.trim() === "") return undefined;
    const t = v.trim();
    return /^https?:\/\//i.test(t) ? t : `https://${t}`;
  },
  z.url({ protocol: /^https?$/, message: "Enter a web address like www.example.org." }).max(300).optional(),
);

export const emailField = z.email("Enter a valid e-mail address.").max(200).transform((v) => v.toLowerCase());

/** Only allow same-site relative redirects (prevents open-redirect via ?next=). */
export function safeNext(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\") || next.includes("\n")) return null;
  return next;
}
