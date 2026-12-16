/** Presentational primitives (server-component safe). Styles live in globals.css (`btn`, `card`, `field`…). */
import clsx from "clsx";
import Link from "next/link";
import { Icon } from "./icons";

type Tone = "green" | "sand" | "warn" | "danger" | "info";

export function Badge({ tone = "sand", children, className, icon }: { tone?: Tone; children: React.ReactNode; className?: string; icon?: string }) {
  const cls = { green: "badge-green", sand: "badge-sand", warn: "badge-warn", danger: "badge-danger", info: "badge-info" }[tone];
  return (
    <span className={clsx(cls, className)}>
      {icon && <Icon name={icon} className="size-3.5" />}
      {children}
    </span>
  );
}

export function Card({ children, className, as: Tag = "div" }: { children: React.ReactNode; className?: string; as?: "div" | "section" | "article" | "li" }) {
  return <Tag className={clsx("card", className)}>{children}</Tag>;
}

export function PageHeader({ title, subtitle, actions, back }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6">
      {back && (
        <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
          <Icon name="arrow-left" className="size-4" /> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-sand-900 sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 max-w-2xl text-sand-600">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

export function Section({ title, description, actions, children, className }: { title?: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx("mb-8", className)}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            {title && <h2 className="text-lg font-bold text-sand-900">{title}</h2>}
            {description && <p className="text-sm text-sand-600">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function EmptyState({ icon = "package", title, children, action }: { icon?: string; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-sand-300 bg-white px-6 py-10 text-center">
      <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-brand-50 text-brand-600">
        <Icon name={icon} className="size-6" />
      </span>
      <h3 className="text-base font-bold text-sand-900">{title}</h3>
      {children && <p className="mx-auto mt-1 max-w-md text-sand-600">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Alert({ tone = "info", children, title, className }: { tone?: "info" | "warn" | "danger" | "green"; children: React.ReactNode; title?: string; className?: string }) {
  const cls = {
    info: "border-info-600/25 bg-info-50 text-sand-800",
    warn: "border-warn-600/30 bg-warn-50 text-sand-800",
    danger: "border-danger-600/30 bg-danger-50 text-sand-800",
    green: "border-brand-500/30 bg-brand-50 text-sand-800",
  }[tone];
  const icon = { info: "info", warn: "alert", danger: "alert", green: "check-circle" }[tone];
  const iconCls = { info: "text-info-600", warn: "text-warn-600", danger: "text-danger-600", green: "text-brand-600" }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={clsx("flex gap-3 rounded-xl border px-4 py-3 text-sm", cls, className)}>
      <Icon name={icon} className={clsx("mt-0.5 size-5 shrink-0", iconCls)} />
      <div>
        {title && <p className="font-bold">{title}</p>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint, icon, href }: { label: string; value: React.ReactNode; hint?: string; icon?: string; href?: string }) {
  const body = (
    <div className={clsx("card flex items-center gap-4 p-4", href && "transition-shadow hover:shadow-md")}>
      {icon && (
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
          <Icon name={icon} />
        </span>
      )}
      <div className="min-w-0">
        <p className="text-2xl font-bold leading-tight text-sand-900">{value}</p>
        <p className="text-sm font-semibold text-sand-700">{label}</p>
        {hint && <p className="text-xs text-sand-500">{hint}</p>}
      </div>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function DefinitionList({ items }: { items: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items
        .filter((i) => i.value !== null && i.value !== undefined && i.value !== "")
        .map((i) => (
          <div key={i.label}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-sand-500">{i.label}</dt>
            <dd className="text-sand-900">{i.value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function Pagination({ page, pages, hrefFor }: { page: number; pages: number; hrefFor: (p: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="mt-6 flex items-center justify-center gap-3">
      {page > 1 ? (
        <Link className="btn-secondary btn-sm" href={hrefFor(page - 1)}>
          <Icon name="chevron-left" className="size-4" /> Previous
        </Link>
      ) : (
        <span />
      )}
      <span className="text-sm text-sand-600">
        Page {page} of {pages}
      </span>
      {page < pages ? (
        <Link className="btn-secondary btn-sm" href={hrefFor(page + 1)}>
          Next <Icon name="chevron-right" className="size-4" />
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={clsx("inline-flex items-center gap-2 font-extrabold tracking-tight text-brand-800", className)}>
      <span className="grid size-8 place-items-center rounded-xl bg-brand-600 text-white">
        <Icon name="recycle" className="size-5" />
      </span>
      <span className="text-xl">
        Dona<span className="text-brand-500">Link</span>
      </span>
    </span>
  );
}
