import type { Metadata } from "next";
import Link from "next/link";
import { resetPasswordAction } from "@/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/action-form";
import { PasswordInput } from "@/components/password-input";
import { Alert } from "@/components/ui";
import { limits } from "@/lib/env";

export const metadata: Metadata = { title: "Choose a new password" };

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="mb-1 text-3xl font-bold tracking-tight">Choose a new password</h1>
      {!token ? (
        <div className="mt-6">
          <Alert tone="warn">
            This link is incomplete. <Link href="/forgot-password" className="font-semibold underline">Ask for a new one</Link>.
          </Alert>
        </div>
      ) : (
        <>
          <p className="mb-6 text-sand-600">Use at least {limits.passwordMinLength} characters. A short sentence works well.</p>
          <div className="card p-6">
            <ActionForm action={resetPasswordAction} className="grid gap-4">
              <input type="hidden" name="token" value={token} />
              <Field label="New password" name="password">
                <PasswordInput autoComplete="new-password" minLength={limits.passwordMinLength} />
              </Field>
              <SubmitButton pendingText="Saving…" className="btn-primary w-full">
                Save new password
              </SubmitButton>
            </ActionForm>
          </div>
        </>
      )}
    </div>
  );
}
