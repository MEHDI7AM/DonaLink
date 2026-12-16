import Link from "next/link";
import { DonationCard } from "@/components/donation-card";
import { Icon } from "@/components/icons";
import { getSession } from "@/lib/auth/session";
import { loadCategories, topLevel } from "@/lib/categories";
import { todayISO } from "@/lib/dates";
import { parseFilters, searchDonations, viewerFrom } from "@/lib/donations";
import { getPlatformStats } from "@/lib/stats";

export default async function HomePage() {
  const user = await getSession();
  const [stats, cats, latest] = await Promise.all([
    getPlatformStats(),
    loadCategories(),
    searchDonations({ ...parseFilters({}), sort: "recent" }, viewerFrom(null)),
  ]);
  const today = todayISO();
  const donateHref = user?.org?.kind === "donor" ? "/my-donations/new" : "/register?role=donor";
  const findHref = "/discover";

  return (
    <>
      {/* ---------------------------------------------------------------- hero */}
      <section className="relative overflow-hidden bg-gradient-to-b from-brand-50 to-sand-50">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.15fr_1fr] md:py-20">
          <div>
            <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-sm font-semibold text-brand-700 ring-1 ring-brand-200">
              <Icon name="leaf" className="size-4" /> Reuse · Solidarity · Less waste
            </p>
            <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight text-sand-900 sm:text-5xl">
              Give unused products <span className="text-brand-600">a second life.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-sand-700">
              Connect with organizations that can reuse what you no longer need. Discover donations, find resources and make reuse easier.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={donateHref} className="btn-primary px-7 py-3.5 text-lg">
                <Icon name="gift" /> I want to donate
              </Link>
              <Link href={findHref} className="btn-secondary px-7 py-3.5 text-lg">
                <Icon name="search" /> I am looking for donations
              </Link>
            </div>
            {!user && (
              <p className="mt-4 text-sm text-sand-600">
                An association?{" "}
                <Link href="/register?role=recipient" className="font-semibold text-brand-700 underline">Register your organization</Link> — it is free.
              </p>
            )}
          </div>
          <div aria-hidden="true" className="grid grid-cols-3 gap-3">
            {["armchair", "heart-pulse", "laptop", "refrigerator", "shirt", "hammer"].map((icon, i) => (
              <div
                key={icon}
                className={`grid aspect-square place-items-center rounded-3xl ${i % 3 === 1 ? "translate-y-5 bg-brand-600 text-white" : "bg-white text-brand-600 ring-1 ring-brand-100"} shadow-sm`}
              >
                <Icon name={icon} className="size-10 sm:size-12" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- stats */}
      <section aria-label="Platform statistics" className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6">
        <dl className="-mt-6 grid grid-cols-2 gap-3 rounded-[var(--radius-card)] border border-sand-200 bg-white p-5 shadow-sm md:grid-cols-4">
          {[
            { v: stats.activeDonations, l: "donations available now" },
            { v: stats.itemsOffered, l: "items waiting for a new home" },
            { v: stats.itemsGivenAway, l: "items already given a second life" },
            { v: stats.donors + stats.recipients, l: "donors and associations" },
          ].map((s) => (
            <div key={s.l} className="text-center">
              <dd className="text-3xl font-extrabold text-brand-700">{s.v.toLocaleString("en-GB")}</dd>
              <dt className="text-sm text-sand-600">{s.l}</dt>
            </div>
          ))}
        </dl>
      </section>

      {/* ---------------------------------------------------------------- how it works */}
      <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6">
        <h2 className="text-center text-3xl font-bold tracking-tight">How it works</h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-sand-600">No more phone calls and endless e-mails. Everything is described once, in one place.</p>
        <ol className="mt-10 grid gap-5 md:grid-cols-3">
          {[
            { icon: "camera", title: "1. Describe what you have", text: "Donors answer a few simple questions, add photos, quantities and the condition of each product, and say when it can be collected." },
            { icon: "search", title: "2. Associations find what they need", text: "Recipients search, filter and see donors on a map. We show which donations match their needs — and why." },
            { icon: "handshake", title: "3. Agree and collect", text: "Request all or part of a donation, chat, pick a date that suits both sides, and hand over. Stock is reserved automatically." },
          ].map((s) => (
            <li key={s.title} className="card p-6">
              <span className="mb-4 grid size-12 place-items-center rounded-2xl bg-brand-50 text-brand-700">
                <Icon name={s.icon} className="size-6" />
              </span>
              <h3 className="text-lg font-bold">{s.title}</h3>
              <p className="mt-1 text-sand-600">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* ---------------------------------------------------------------- categories */}
      <section className="bg-white py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight">What can be given?</h2>
          <p className="mt-1 text-sand-600">Browse the main categories.</p>
          <ul className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {topLevel(cats).map((c) => (
              <li key={c.id}>
                <Link href={`/discover?category=${c.id}`} className="flex h-full flex-col gap-2 rounded-2xl border border-sand-200 bg-sand-50 p-4 transition-all hover:-translate-y-0.5 hover:border-brand-300 hover:bg-brand-50 hover:shadow-sm">
                  <Icon name={c.icon ?? "package"} className="size-7 text-brand-600" />
                  <span className="font-bold text-sand-900">{c.name}</span>
                  <span className="text-sm text-sand-600">{c.description}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------------------------------------------------------- latest donations */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-3xl font-bold tracking-tight">Latest donations</h2>
            <p className="mt-1 text-sand-600">Freshly published by donors across France.</p>
          </div>
          <Link href="/discover" className="btn-secondary btn-sm">
            See all donations <Icon name="arrow-right" className="size-4" />
          </Link>
        </div>
        {latest.items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-sand-300 bg-white p-8 text-center text-sand-600">No donations are published yet. Be the first!</p>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {latest.items.slice(0, 6).map((c) => (
              <DonationCard key={c.id} c={c} today={today} />
            ))}
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------------- benefits */}
      <section className="mx-auto grid max-w-6xl gap-5 px-4 pb-16 sm:px-6 md:grid-cols-2">
        <div id="for-donors" className="card scroll-mt-20 p-7">
          <h2 className="mb-1 text-2xl font-bold">For donors</h2>
          <p className="mb-4 text-sand-600">Companies, hospitals, retirement homes, hotels, schools, institutions and individuals.</p>
          <ul className="space-y-2.5">
            {[
              "Publish a donation in a few minutes — questions adapt to what you give",
              "Associations come to you: no more calling around",
              "You stay in control: accept, decline, or propose another quantity or date",
              "Individuals keep their exact address private until they accept a request",
              "Reduce waste and disposal costs, and do some good",
            ].map((t) => (
              <li key={t} className="flex gap-3"><Icon name="check-circle" className="mt-0.5 size-5 shrink-0 text-brand-600" />{t}</li>
            ))}
          </ul>
        </div>
        <div id="for-associations" className="card scroll-mt-20 bg-brand-900 p-7 text-white">
          <h2 className="mb-1 text-2xl font-bold">For associations</h2>
          <p className="mb-4 text-brand-100">Charities, recycleries, social enterprises and community organizations.</p>
          <ul className="space-y-2.5">
            {[
              "See photos, quantities and condition before you contact anyone",
              "Search by category, distance, availability and services",
              "Publish your needs and get notified when something matches",
              "Request only the part you need — 15 chairs out of 50, for example",
              "Agree on a collection date that works for both sides",
            ].map((t) => (
              <li key={t} className="flex gap-3"><Icon name="check-circle" className="mt-0.5 size-5 shrink-0 text-brand-300" />{t}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------------------------------------------------------------- register */}
      {!user && (
        <section className="bg-brand-600 py-14 text-white">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <h2 className="text-3xl font-bold tracking-tight">Ready to give things a second life?</h2>
            <p className="mx-auto mt-2 max-w-xl text-brand-50">Create your free account in two minutes.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/register?role=donor" className="btn bg-white px-7 py-3.5 text-lg text-brand-800 hover:bg-brand-50">
                <Icon name="gift" /> Register as a donor
              </Link>
              <Link href="/register?role=recipient" className="btn border border-white/60 px-7 py-3.5 text-lg text-white hover:bg-brand-700">
                <Icon name="hand-heart" /> Register an association
              </Link>
            </div>
          </div>
        </section>
      )}
    </>
  );
}
