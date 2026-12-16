import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/action-form";
import { Input } from "@/components/controls";
import { PasswordInput } from "@/components/password-input";
import { Alert } from "@/components/ui";
import { getSession, homeFor } from "@/lib/auth/session";
import { safeNext } from "@/lib/validate";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const sp = await searchParams;
  const user = await getSession();
  if (user) redirect(safeNext(sp.next) ?? homeFor(user.role));

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="mb-1 text-3xl font-bold tracking-tight">Welcome back</h1>
      <p className="mb-6 text-sand-600">Log in to manage your donations and requests.</p>
      {sp.reset && (
        <Alert tone="green" className="mb-4">
          Your password has been changed. You can log in now.
        </Alert>
      )}
      <div className="card p-6">
        <ActionForm action={loginAction} className="grid gap-4">
          <input type="hidden" name="next" value={sp.next ?? ""} />
          <Field label="E-mail address" name="email">
            <Input name="email" type="email" autoComplete="email" required autoFocus />
          </Field>
          <Field label="Password" name="password">
            <PasswordInput />
          </Field>
          <SubmitButton pendingText="Logging in…" className="btn-primary w-full">
            Log in
          </SubmitButton>
          <p className="text-center text-sm">
            <Link href="/forgot-password" className="font-semibold text-brand-700 hover:underline">
              I forgot my password
            </Link>
          </p>
        </ActionForm>
      </div>
      <p className="mt-6 text-center text-sand-600">
        New to DonaLink?{" "}
        <Link href="/register" className="font-semibold text-brand-700 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
