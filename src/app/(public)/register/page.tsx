import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/action-form";
import { Checkbox, FormSection, Input, Select, Textarea } from "@/components/controls";
import { Icon } from "@/components/icons";
import { PasswordInput } from "@/components/password-input";
import { Alert } from "@/components/ui";
import { getSession, homeFor } from "@/lib/auth/session";
import {
  DONOR_TYPES, DONOR_TYPE_CONFIG, RECIPIENT_TYPES, RECIPIENT_TYPE_INFO, type DonorType, type RecipientType,
} from "@/lib/constants";
import { limits } from "@/lib/env";

export const metadata: Metadata = { title: "Create your account" };

type SP = { role?: string; type?: string };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await getSession();
  if (user) redirect(homeFor(user.role));
  const sp = await searchParams;
  const role = sp.role === "donor" || sp.role === "recipient" ? sp.role : null;
  const donorType = role === "donor" && (DONOR_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as DonorType) : null;
  const recipientType = role === "recipient" && (RECIPIENT_TYPES as readonly string[]).includes(sp.type ?? "") ? (sp.type as RecipientType) : null;
  const type = donorType ?? recipientType;

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <Steps role={role} type={type} />

      {!role && (
        <>
          <h1 className="mb-1 text-3xl font-bold tracking-tight">How would you like to use DonaLink?</h1>
          <p className="mb-6 text-sand-600">Choose the option that describes you best. You can always contact us if you are both.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <ChoiceCard href="/register?role=donor" icon="gift" title="I want to donate" text="I have unused furniture, equipment or materials that could be reused." />
            <ChoiceCard href="/register?role=recipient" icon="hand-heart" title="I am looking for donations" text="I represent an association, recyclerie or social organization." />
          </div>
          <p className="mt-6 text-center text-sand-600">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-brand-700 hover:underline">Log in</Link>
          </p>
        </>
      )}

      {role === "donor" && !donorType && (
        <>
          <h1 className="mb-1 text-3xl font-bold tracking-tight">What type of donor are you?</h1>
          <p className="mb-6 text-sand-600">We will only ask the questions that make sense for you.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {DONOR_TYPES.map((t) => (
              <ChoiceCard key={t} compact href={`/register?role=donor&type=${t}`} icon={DONOR_TYPE_CONFIG[t].icon} title={DONOR_TYPE_CONFIG[t].label} text={DONOR_TYPE_CONFIG[t].description} />
            ))}
          </div>
        </>
      )}

      {role === "recipient" && !recipientType && (
        <>
          <h1 className="mb-1 text-3xl font-bold tracking-tight">What kind of organization are you?</h1>
          <p className="mb-6 text-sand-600">This helps donors understand who they are giving to.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {RECIPIENT_TYPES.map((t) => (
              <ChoiceCard key={t} compact href={`/register?role=recipient&type=${t}`} icon="heart-handshake" title={RECIPIENT_TYPE_INFO[t].label} text={RECIPIENT_TYPE_INFO[t].description} />
            ))}
          </div>
        </>
      )}

      {role && type && <RegistrationForm role={role} type={type} />}
    </div>
  );
}

function Steps({ role, type }: { role: string | null; type: string | null }) {
  const step = !role ? 1 : !type ? 2 : 3;
  const labels = ["Who are you?", "Your type", "Your details"];
  return (
    <ol className="mb-8 flex items-center gap-2 text-sm font-semibold" aria-label="Progress">
      {labels.map((l, i) => (
        <li key={l} className="flex items-center gap-2" aria-current={step === i + 1 ? "step" : undefined}>
          <span className={`grid size-7 place-items-center rounded-full text-xs ${step > i + 1 ? "bg-brand-600 text-white" : step === i + 1 ? "bg-brand-100 text-brand-800 ring-2 ring-brand-500" : "bg-sand-200 text-sand-600"}`}>
            {step > i + 1 ? <Icon name="check" className="size-4" /> : i + 1}
          </span>
          <span className={step === i + 1 ? "text-sand-900" : "text-sand-500"}>{l}</span>
          {i < labels.length - 1 && <span className="mx-1 h-px w-6 bg-sand-300 sm:w-10" />}
        </li>
      ))}
    </ol>
  );
}

function ChoiceCard({ href, icon, title, text, compact }: { href: string; icon: string; title: string; text: string; compact?: boolean }) {
  return (
    <Link href={href} className={`card group flex gap-4 p-5 transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md ${compact ? "items-center" : "flex-col"}`}>
      <span className={`grid shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700 group-hover:bg-brand-100 ${compact ? "size-12" : "size-14"}`}>
        <Icon name={icon} className={compact ? "size-6" : "size-7"} />
      </span>
      <span>
        <span className="block text-lg font-bold text-sand-900">{title}</span>
        <span className="block text-sand-600">{text}</span>
      </span>
    </Link>
  );
}

function RegistrationForm({ role, type }: { role: "donor" | "recipient"; type: string }) {
  const donor = role === "donor" ? DONOR_TYPE_CONFIG[type as DonorType] : null;
  const individual = role === "donor" && type === "individual";
  const typeLabel = donor ? donor.label : RECIPIENT_TYPE_INFO[type as RecipientType].label;
  const changeHref = `/register?role=${role}`;

  return (
    <>
      <h1 className="mb-1 text-3xl font-bold tracking-tight">{individual ? "Create your donor account" : `Register your ${typeLabel.toLowerCase()}`}</h1>
      <p className="mb-6 text-sand-600">
        {typeLabel} ·{" "}
        <Link href={changeHref} className="font-semibold text-brand-700 hover:underline">change</Link>
      </p>

      <ActionForm action={registerAction}>
        <input type="hidden" name="role" value={role} />
        <input type="hidden" name="type" value={type} />

        {!individual && (
          <FormSection title="Your organization">
            <Field label={donor?.nameLabel ?? "Organization name"} name="orgName" required>
              <Input name="orgName" autoComplete="organization" />
            </Field>
            <Field label={donor?.registrationLabel ?? "SIRET or RNA/W number"} name="registrationNumber" hint={donor?.registrationHelp ?? "Optional. Helps us verify your association faster."}>
              <Input name="registrationNumber" inputMode="text" />
            </Field>
            {donor?.extraFields.map((f) => (
              <Field key={f.key} label={f.label} name={`extra_${f.key}`}>
                {f.type === "select" ? (
                  <Select name={`extra_${f.key}`} placeholder="Choose…" options={f.options ?? []} />
                ) : f.type === "boolean" ? (
                  <Checkbox name={`extra_${f.key}`} label="Yes" />
                ) : (
                  <Input name={`extra_${f.key}`} type={f.type === "number" ? "number" : "text"} min={f.type === "number" ? 0 : undefined} placeholder={f.placeholder} />
                )}
              </Field>
            ))}
            <Field label={role === "recipient" ? "What does your organization do?" : "Short description"} name="description" hint={role === "recipient" ? "Your activities and who you help. Donors read this before accepting a request." : "Optional."}>
              <Textarea name="description" rows={3} maxLength={1500} />
            </Field>
          </FormSection>
        )}

        <FormSection title={individual ? "About you" : "Contact person"}>
          <Field label={individual ? "Your full name" : "Contact person's name"} name="fullName" required>
            <Input name="fullName" autoComplete="name" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="E-mail address" name="email" required>
              <Input name="email" type="email" autoComplete="email" />
            </Field>
            <Field label="Phone number" name="phone" hint="Optional — never shown publicly.">
              <Input name="phone" type="tel" autoComplete="tel" />
            </Field>
          </div>
        </FormSection>

        <FormSection title={individual ? "Where are the items?" : "Address"} description={individual ? "Other users only see an approximate area (about 1–2 km). Your exact address is revealed only after you accept a request." : undefined}>
          <Field label={individual ? "Street address (optional for now)" : "Street address"} name="addressLine" required={!individual}>
            <Input name="addressLine" autoComplete="street-address" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
            <Field label="Postal code" name="postalCode" required>
              <Input name="postalCode" inputMode="numeric" autoComplete="postal-code" maxLength={5} placeholder="44260" />
            </Field>
            <Field label="Town or city" name="city" required>
              <Input name="city" autoComplete="address-level2" />
            </Field>
          </div>
          <p className="hint -mt-2">DonaLink currently serves France.</p>
          {!individual && (
            <Field label="Website" name="website" hint="Optional.">
              <Input name="website" inputMode="url" placeholder="www.example.org" />
            </Field>
          )}
        </FormSection>

        <FormSection title="Choose a password">
          <Field label="Password" name="password" required hint={`At least ${limits.passwordMinLength} characters. A short sentence is easy to remember and hard to guess.`}>
            <PasswordInput autoComplete="new-password" minLength={limits.passwordMinLength} />
          </Field>
          <Field label="" name="consent">
            <Checkbox
              name="consent"
              required
              label={
                <>
                  I have read the{" "}
                  <Link href="/privacy" target="_blank" className="text-brand-700 underline">privacy notice</Link> and agree that my details are used to run my DonaLink account.
                </>
              }
            />
          </Field>
        </FormSection>

        {role === "recipient" && (
          <Alert tone="info" className="mb-5">
            Associations are checked by our team before they are marked <strong>verified</strong>. You can start exploring right away.
          </Alert>
        )}

        <SubmitButton pendingText="Creating your account…" className="btn-primary w-full text-lg sm:w-auto">
          Create my account
        </SubmitButton>
        <p className="mt-4 text-sm text-sand-600">
          Already registered? <Link href="/login" className="font-semibold text-brand-700 hover:underline">Log in</Link>
        </p>
      </ActionForm>
    </>
  );
}
