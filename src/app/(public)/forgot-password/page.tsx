import type { Metadata } from "next";
import Link from "next/link";
import { forgotPasswordAction } from "@/actions/auth";
import { ActionForm, Field, SubmitButton } from "@/components/action-form";
import { Input } from "@/components/controls";

export const metadata: Metadata = { title: "Forgot your password?" };

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <h1 className="mb-1 text-3xl font-bold tracking-tight">Forgot your password?</h1>
      <p className="mb-6 text-sand-600">Enter your e-mail address and we will send you a link to choose a new one.</p>
      <div className="card p-6">
        <ActionForm action={forgotPasswordAction} className="grid gap-4">
          <Field label="E-mail address" name="email">
            <Input name="email" type="email" autoComplete="email" required autoFocus />
          </Field>
          <SubmitButton pendingText="Sending…" className="btn-primary w-full">
            Send me the link
          </SubmitButton>
        </ActionForm>
      </div>
      <p className="mt-6 text-center">
        <Link href="/login" className="font-semibold text-brand-700 hover:underline">
          Back to log in
        </Link>
      </p>
    </div>
  );
}
