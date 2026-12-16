"use client";

import clsx from "clsx";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveDonationAction } from "@/actions/donations";
import { Icon } from "@/components/icons";
import { Alert } from "@/components/ui";
import { STEPS, validatePayload, type DonationPayload, type FieldError, type WizardImage } from "@/lib/donation-types";
import { StepPhotos } from "./photos";
import { StepReview } from "./review";
import { StepProducts } from "./step-products";
import { StepCategories, StepDates, StepGeneral, StepServices } from "./steps-basic";
import type { WizardEnv } from "./types";

type Busy = null | "next" | "draft" | "publish";

export function DonationWizard({
  env, initial, initialImages, initialStatus, welcome = false,
}: {
  env: WizardEnv; initial: DonationPayload; initialImages: WizardImage[]; initialStatus: string | null; welcome?: boolean;
}) {
  const router = useRouter();
  /** A new or draft donation is "published" at the end; a live one is just "saved". */
  const publishMode = initialStatus === null || initialStatus === "draft";
  const [p, setP] = useState(initial);
  const [images, setImages] = useState(initialImages);
  const [step, setStep] = useState(1);
  const [maxStep, setMaxStep] = useState(initial.id ? 7 : 1);
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [errTick, setErrTick] = useState(0);
  const [busy, setBusy] = useState<Busy>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const snapshot = useRef(JSON.stringify(initial));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  const leaving = useRef(false);

  const set = useCallback((patch: Partial<DonationPayload>) => setP((prev) => ({ ...prev, ...patch })), []);

  const validate = useCallback(
    (upTo: number) =>
      validatePayload(p, upTo, {
        today: env.today,
        questionsFor: (id) => env.questionsByCategory[id] ?? [],
        categoryExists: (id) => env.categories.some((c) => c.id === id),
        maxItems: env.maxItems,
        thisYear: new Date().getFullYear(),
      }),
    [p, env],
  );

  // Once the user has seen errors, keep them in sync while they fix things.
  const [validatedFor, setValidatedFor] = useState(p);
  if (validatedFor !== p) {
    setValidatedFor(p);
    if (errors.length > 0) setErrors(validate(Math.max(step, 1)));
  }

  // New step: scroll to top and move focus to the heading (screen readers announce it).
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    window.scrollTo({ top: 0, behavior: "smooth" });
    headingRef.current?.focus({ preventScroll: true });
  }, [step]);

  // After a failed attempt, bring the first problem into view.
  useEffect(() => {
    if (errTick === 0) return;
    const el = document.querySelector<HTMLElement>("[data-field-error]");
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    el?.querySelector<HTMLElement>("input,select,textarea,button")?.focus({ preventScroll: true });
  }, [errTick]);

  // Warn before losing unsaved typing.
  useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (!leaving.current && JSON.stringify(p) !== snapshot.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [p]);

  function showErrors(errs: FieldError[]) {
    setErrors(errs);
    setErrTick((t) => t + 1);
    const first = errs[0];
    if (first && first.step !== step) setStep(first.step);
    else if (first && first.step === step) setBanner(null);
  }

  async function save(upToStep: number, publish: boolean) {
    setBanner(null);
    const res = await saveDonationAction(p, upToStep, publish);
    if (!res.ok) {
      if (res.errors?.length) showErrors(res.errors);
      else setBanner(res.error ?? "We could not save your donation. Please try again.");
      return null;
    }
    setP((prev) => ({ ...prev, id: res.donationId }));
    setImages(res.images);
    snapshot.current = JSON.stringify({ ...p, id: res.donationId });
    return res;
  }

  async function advance(target: number) {
    if (busy) return;
    const errs = validate(step);
    if (errs.length > 0) return showErrors(errs);
    setErrors([]);
    if (step >= 3) {
      setBusy("next");
      const res = await save(step, false);
      setBusy(null);
      if (!res) return;
    }
    setMaxStep((m) => Math.max(m, target));
    setStep(target);
  }

  const back = () => { setErrors([]); setBanner(null); setStep((s) => Math.max(1, s - 1)); };
  const goTo = (n: number) => {
    if (n === step || n > maxStep) return;
    if (n < step) { setErrors([]); setBanner(null); setStep(n); } else void advance(n);
  };

  async function saveDraftAndExit() {
    if (busy) return;
    const errs = validate(3);
    if (errs.length > 0) return showErrors(errs);
    setBusy("draft");
    const res = await save(3, false);
    setBusy(null);
    if (res) { leaving.current = true; router.push("/my-donations?draft=1"); }
  }

  async function finish() {
    if (busy) return;
    const errs = validate(6);
    if (errs.length > 0) return showErrors(errs);
    setBusy("publish");
    const res = await save(6, publishMode);
    setBusy(null);
    if (!res) return;
    leaving.current = true;
    router.push(publishMode ? `/my-donations?${res.status === "pending_review" ? "review" : "published"}=${res.donationId}` : "/my-donations?saved=1");
  }

  const common = { p, set, errors, env };
  const current = STEPS[step - 1];
  const errorsElsewhere = errors.filter((e) => e.step !== step);

  return (
    <div className="mx-auto max-w-3xl pb-28">
      {welcome && step === 1 && (
        <Alert tone="green" title="Welcome to DonaLink!" className="mb-5">
          Let’s publish your first donation. It takes about five minutes, and you can save a draft and come back any time.
        </Alert>
      )}

      <nav aria-label="Progress" className="mb-6">
        <p className="mb-2 text-sm font-semibold text-sand-700">
          Step {step} of {STEPS.length} · {current.label}
        </p>
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-sand-200" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step}>
          <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${(step / STEPS.length) * 100}%` }} />
        </div>
        <ol className="hidden gap-1 sm:flex">
          {STEPS.map((s) => (
            <li key={s.n} className="grow basis-0">
              <button
                type="button" disabled={s.n > maxStep} onClick={() => goTo(s.n)} aria-current={s.n === step ? "step" : undefined}
                className={clsx("flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed",
                  s.n === step ? "bg-brand-600 text-white" : s.n <= maxStep ? "bg-brand-50 text-brand-800 hover:bg-brand-100" : "bg-sand-100 text-sand-500")}
              >
                {s.n < step && s.n <= maxStep ? <Icon name="check" className="size-4" /> : <span>{s.n}</span>}
                <span className="hidden lg:inline">{s.label}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <h1 ref={headingRef} tabIndex={-1} className="mb-4 text-2xl font-extrabold text-sand-900 outline-none">
        {step === 7 ? (publishMode ? "Ready to publish?" : "Save your changes") : step === 1 ? "Tell us about your donation" : current.label}
      </h1>

      {banner && <Alert tone="danger" className="mb-4">{banner}</Alert>}
      {errors.length > 0 && (
        <Alert tone="danger" className="mb-4" title="Please check a few things">
          {errors.filter((e) => e.step === step).length > 0
            ? "Some information is missing or needs a change. The fields are marked below."
            : null}
          {errorsElsewhere.length > 0 && (
            <span className="block">
              Also needs attention in step{errorsElsewhere.length > 1 ? "s" : ""}{" "}
              {[...new Set(errorsElsewhere.map((e) => e.step))].map((n, i) => (
                <span key={n}>{i > 0 && ", "}<button type="button" className="font-semibold underline" onClick={() => setStep(n)}>{STEPS[n - 1].label}</button></span>
              ))}.
            </span>
          )}
        </Alert>
      )}

      {step === 1 && <StepGeneral {...common} />}
      {step === 2 && <StepCategories {...common} />}
      {step === 3 && <StepProducts {...common} />}
      {step === 4 && <StepPhotos donationId={p.id} items={p.items} images={images} setImages={setImages} env={env} />}
      {step === 5 && <StepServices {...common} />}
      {step === 6 && <StepDates {...common} />}
      {step === 7 && <StepReview {...common} images={images} goTo={goTo} mode={publishMode ? "publish" : "edit"} />}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-sand-200 bg-white/95 px-4 py-3 backdrop-blur lg:left-[17rem]">
        <div className="mx-auto flex max-w-3xl items-center gap-3">
          {step > 1 ? (
            <button type="button" className="btn-secondary" onClick={back} disabled={!!busy}>
              <Icon name="arrow-left" className="size-5" /> Back
            </button>
          ) : (
            <button type="button" className="btn-ghost" onClick={() => { leaving.current = true; router.push("/my-donations"); }}>Cancel</button>
          )}
          <span className="grow" />
          {publishMode && step >= 3 && step < 7 && (
            <button type="button" className="btn-ghost hidden sm:inline-flex" onClick={saveDraftAndExit} disabled={!!busy}>
              {busy === "draft" ? <Icon name="loader" className="size-4 animate-spin" /> : null} Save draft &amp; exit
            </button>
          )}
          {step < 7 ? (
            <button type="button" className="btn-primary" onClick={() => void advance(step + 1)} disabled={!!busy}>
              {busy === "next" ? <Icon name="loader" className="size-5 animate-spin" /> : null}
              {busy === "next" ? "Saving…" : "Continue"}
              {busy !== "next" && <Icon name="arrow-right" className="size-5" />}
            </button>
          ) : (
            <button type="button" className="btn-primary" onClick={() => void finish()} disabled={!!busy}>
              {busy === "publish" ? <Icon name="loader" className="size-5 animate-spin" /> : <Icon name="check" className="size-5" />}
              {publishMode ? (busy === "publish" ? "Publishing…" : "Publish donation") : busy === "publish" ? "Saving…" : "Save changes"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
