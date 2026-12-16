import type { Metadata } from "next";
import { changePasswordAction, deleteAccountAction, savePreferencesAction, updateAccountAction } from "@/actions/account";
import { ActionForm, Field, SubmitButton } from "@/components/action-form";
import { Input } from "@/components/controls";
import { Icon } from "@/components/icons";
import { PasswordInput } from "@/components/password-input";
import { Alert, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { NOTIFICATION_INFO, NOTIFICATION_TYPES } from "@/lib/constants";
import { limits } from "@/lib/env";
import { getPreferences } from "@/lib/notifications";

export const metadata: Metadata = { title: "Account & notifications" };

export default async function AccountPage() {
  const user = await requireUser();
  const prefs = await getPreferences(user.id);
  const types = NOTIFICATION_TYPES.filter((t) => {
    const aud = NOTIFICATION_INFO[t].audience;
    return aud === "all" || !user.org || aud === user.org.kind;
  });

  return (
    <>
      <PageHeader title="Account & notifications" subtitle="Your sign-in details, which messages you receive, and your personal data." />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6" aria-labelledby="sign-in">
          <h2 id="sign-in" className="mb-4 text-lg font-bold">Sign-in details</h2>
          <ActionForm action={updateAccountAction} className="grid gap-4">
            <Field label="Your name" name="fullName" required><Input name="fullName" defaultValue={user.fullName} autoComplete="name" /></Field>
            <Field label="E-mail address" name="email" required><Input name="email" type="email" defaultValue={user.email} autoComplete="email" /></Field>
            <Field label="Current password" name="currentPassword" hint="Only needed if you change your e-mail address.">
              <PasswordInput name="currentPassword" />
            </Field>
            <div><SubmitButton pendingText="Saving…">Save</SubmitButton></div>
          </ActionForm>
        </section>

        <section className="card p-6" aria-labelledby="password">
          <h2 id="password" className="mb-4 text-lg font-bold">Change password</h2>
          <ActionForm action={changePasswordAction} resetOnSuccess className="grid gap-4">
            <Field label="Current password" name="currentPassword" required><PasswordInput name="currentPassword" /></Field>
            <Field label="New password" name="newPassword" required hint={`At least ${limits.passwordMinLength} characters.`}>
              <PasswordInput name="newPassword" autoComplete="new-password" minLength={limits.passwordMinLength} />
            </Field>
            <div><SubmitButton pendingText="Saving…">Change password</SubmitButton></div>
          </ActionForm>
        </section>
      </div>

      <section className="card mt-6 p-6" aria-labelledby="notifs">
        <h2 id="notifs" className="text-lg font-bold">Notifications</h2>
        <p className="mb-4 text-sand-600">Choose what you want to be told about — in DonaLink (the bell) and by e-mail.</p>
        <ActionForm action={savePreferencesAction}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left">
              <thead>
                <tr className="border-b border-sand-200 text-sm text-sand-600">
                  <th scope="col" className="py-2 pr-4 font-semibold">Event</th>
                  <th scope="col" className="w-24 py-2 text-center font-semibold">In the app</th>
                  <th scope="col" className="w-24 py-2 text-center font-semibold">By e-mail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sand-100">
                {types.map((t) => (
                  <tr key={t}>
                    <th scope="row" className="py-3 pr-4 font-normal">
                      <span className="block font-semibold text-sand-900">{NOTIFICATION_INFO[t].label}</span>
                      <span className="block text-sm text-sand-500">{NOTIFICATION_INFO[t].help}</span>
                    </th>
                    <td className="text-center">
                      <input type="checkbox" name={`inapp_${t}`} defaultChecked={prefs[t].inApp} className="size-5 accent-brand-600" aria-label={`${NOTIFICATION_INFO[t].label}: in the app`} />
                    </td>
                    <td className="text-center">
                      <input type="checkbox" name={`email_${t}`} defaultChecked={prefs[t].email} className="size-5 accent-brand-600" aria-label={`${NOTIFICATION_INFO[t].label}: by e-mail`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4"><SubmitButton pendingText="Saving…">Save preferences</SubmitButton></div>
        </ActionForm>
      </section>

      <section className="card mt-6 p-6" aria-labelledby="data">
        <h2 id="data" className="text-lg font-bold">Your data</h2>
        <p className="mb-4 max-w-2xl text-sand-600">
          You can download everything we hold about you, or delete your account. Read how we use data in the <a className="font-semibold text-brand-700 underline" href="/privacy">privacy notice</a>.
        </p>
        <a href="/api/account/export" className="btn-secondary"><Icon name="download" className="size-5" /> Download my data (JSON)</a>

        {user.role !== "admin" && (
          <div className="mt-8 border-t border-sand-200 pt-6">
            <h3 className="font-bold text-danger-600">Delete my account</h3>
            <p className="mb-3 max-w-2xl text-sm text-sand-600">
              This removes your profile, photos, needs and notifications and takes your donations off the platform. Past requests stay visible to the other party, without your name; your messages are erased. This cannot be undone.
            </p>
            <Alert tone="warn" className="mb-4 max-w-2xl">Deletion is blocked while you have accepted requests or scheduled collections — finish or cancel them first.</Alert>
            <ActionForm action={deleteAccountAction} className="grid max-w-md gap-4">
              <Field label="Your password" name="password" required><PasswordInput name="password" /></Field>
              <Field label="Type DELETE to confirm" name="confirm" required><Input name="confirm" autoComplete="off" placeholder="DELETE" /></Field>
              <div><SubmitButton className="btn-danger" pendingText="Deleting…" icon="trash">Delete my account</SubmitButton></div>
            </ActionForm>
          </div>
        )}
      </section>
    </>
  );
}
