"use client";

import clsx from "clsx";
import { cloneElement, createContext, isValidElement, startTransition, useActionState, useContext, useEffect, useRef } from "react";
import type { ActionState } from "@/lib/action-types";
import { Input, Select, Textarea } from "./controls";
import { PasswordInput } from "./password-input";
import { Alert } from "./ui";
import { Icon } from "./icons";

type Ctx = { pending: boolean; state: ActionState };
const FormCtx = createContext<Ctx>({ pending: false, state: {} });

/**
 * <form> wired to a Server Action. Unlike a plain `<form action>`, it does NOT clear the inputs
 * when the server answers with a validation error (React 19 resets uncontrolled forms by default,
 * which is a nasty surprise for someone who just typed a long description).
 */
export function ActionForm({
  action,
  children,
  className,
  resetOnSuccess = false,
  hideMessages = false,
  onDone,
  id,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  hideMessages?: boolean;
  onDone?: (state: ActionState) => void;
  id?: string;
}) {
  const [state, run, pending] = useActionState(action, {} as ActionState);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok && resetOnSuccess) ref.current?.reset();
    if (state.ok !== undefined) onDone?.(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  useEffect(() => {
    // bring the first problem into view
    if (state.error || state.fieldErrors) {
      ref.current?.querySelector<HTMLElement>("[data-form-error]")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [state]);

  return (
    <FormCtx.Provider value={{ pending, state }}>
      <form
        id={id}
        ref={ref}
        className={className}
        noValidate={false}
        onSubmit={(e) => {
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
          const fd = new FormData(e.currentTarget, submitter as HTMLButtonElement | null);
          startTransition(() => run(fd));
        }}
      >
        {!hideMessages && state.error && (
          <div data-form-error className="mb-4">
            <Alert tone="danger">{state.error}</Alert>
          </div>
        )}
        {!hideMessages && state.ok && state.message && (
          <div className="mb-4">
            <Alert tone="green">{state.message}</Alert>
          </div>
        )}
        {children}
      </form>
    </FormCtx.Provider>
  );
}

export function useFormState() {
  return useContext(FormCtx);
}

export function SubmitButton({
  children,
  pendingText,
  className = "btn-primary",
  name,
  value,
  disabled,
  icon,
}: {
  children: React.ReactNode;
  pendingText?: string;
  className?: string;
  name?: string;
  value?: string;
  disabled?: boolean;
  icon?: string;
}) {
  const { pending } = useFormState();
  return (
    <button type="submit" name={name} value={value} className={className} disabled={pending || disabled} aria-busy={pending}>
      {pending ? <Icon name="loader" className="size-4 animate-spin" /> : icon ? <Icon name={icon} className="size-4" /> : null}
      {pending && pendingText ? pendingText : children}
    </button>
  );
}

/** Controls that <Field> connects to its hint and error text (aria-describedby / aria-invalid). */
const WIRED_CONTROLS = new Set<unknown>(["input", "select", "textarea", Input, Select, Textarea, PasswordInput]);

/** Label + control + inline error. Pass the control as children; it must carry the same `name`. */
export function Field({
  label,
  name,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  name: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  const { state } = useFormState();
  const error = state.fieldErrors?.[name];
  const hintId = hint && !error ? `${name}-hint` : undefined;
  const errorId = error ? `${name}-error` : undefined;
  const control =
    isValidElement<Record<string, unknown>>(children) && WIRED_CONTROLS.has(children.type)
      ? cloneElement(children, {
          "aria-describedby": children.props["aria-describedby"] ?? errorId ?? hintId,
          "aria-invalid": error ? true : children.props["aria-invalid"],
        })
      : children;
  return (
    <div className={className} data-form-error={error ? "" : undefined}>
      {label && (
        <label className="label" htmlFor={name}>
          {label}
          {required && <span className="text-danger-600"> *</span>}
        </label>
      )}
      {control}
      {hint && !error && <p id={hintId} className="hint">{hint}</p>}
      {error && (
        <p id={errorId} className="error-text" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Button that asks "are you sure?" before submitting its form. */
export function ConfirmSubmit({
  children,
  message,
  className = "btn-danger btn-sm",
  name,
  value,
  icon,
}: {
  children: React.ReactNode;
  message: string;
  className?: string;
  name?: string;
  value?: string;
  icon?: string;
}) {
  const { pending } = useFormState();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      className={clsx(className)}
      disabled={pending}
      onClick={(e) => {
        if (!window.confirm(message)) e.preventDefault();
      }}
    >
      {icon && <Icon name={icon} className="size-4" />}
      {children}
    </button>
  );
}
