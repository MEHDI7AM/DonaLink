import type { Metadata } from "next";
import Link from "next/link";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Privacy and your data" };
export const dynamic = "force-dynamic"; // operator name and contact come from the environment at run time

const UPDATED = "15 December 2026";

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="mb-3 text-xl font-bold text-sand-900">{title}</h2>
      <div className="grid gap-3 text-sand-800 [&_li]:ml-5 [&_li]:list-disc [&_ul]:grid [&_ul]:gap-1.5">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const operator = env.operatorName;
  const contact = env.contactEmail;
  const mail = <a className="font-semibold text-brand-700 underline" href={`mailto:${contact}`}>{contact}</a>;
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-bold text-sand-900">Privacy and your data</h1>
      <p className="mt-3 text-lg text-sand-700">
        DonaLink connects organizations that give equipment away with organizations that can use it. This page explains, in plain words,
        what we keep about you, why, who can see it and how to take control of it. Last updated {UPDATED}.
      </p>

      <nav aria-label="On this page" className="card mt-6 p-4 text-sm">
        <ul className="grid gap-1 sm:grid-cols-2">
          {[
            ["who", "Who is responsible"], ["collect", "What we collect"], ["see", "Who can see what"], ["why", "Why we use it"],
            ["keep", "How long we keep it"], ["rights", "Your rights"], ["cookies", "Cookies and third parties"], ["security", "Security"],
          ].map(([id, label]) => (
            <li key={id}><a className="text-brand-700 underline" href={`#${id}`}>{label}</a></li>
          ))}
        </ul>
      </nav>

      <Section id="who" title="Who is responsible">
        <p>
          This DonaLink site is run by <b>{operator}</b>, who decides why and how your data is used (the “data controller”).
          For any question about your data, write to {mail}.
        </p>
      </Section>

      <Section id="collect" title="What we collect">
        <ul>
          <li><b>Your account:</b> your name, e-mail address and a password (stored only as a one-way hash, never in readable form).</li>
          <li><b>Your organization:</b> its name, type, address, phone number, website, registration number and description. If you give as a private individual, this is your own name, address and phone number.</li>
          <li><b>What you publish or ask for:</b> donation listings with product details and photos, requests, needs, availability, collection appointments and messages.</li>
          <li><b>Notifications and e-mails</b> we send you about your requests and messages.</li>
          <li><b>Administration records:</b> when an administrator verifies an organization, suspends an account or removes a listing, the action is logged with a date and the administrator’s name.</li>
        </ul>
        <p>We do not collect anything else about you, we do not track you across websites, and we do not sell or share data for advertising.</p>
      </Section>

      <Section id="see" title="Who can see what">
        <ul>
          <li><b>Organizations</b> (companies, hospitals, associations…) appear with their name and town on their listings and profile, so partners know who they are dealing with.</li>
          <li><b>Private individuals</b> appear as “Private individual”. Their position on the map is shown only approximately (a circle of about 1.5 km), never the exact address.</li>
          <li><b>Exact address, phone number and e-mail</b> of a donor are shared with a recipient only after the donor has accepted that recipient’s request, and only for that request.</li>
          <li><b>Messages</b> can be read only by the two organizations in the conversation.</li>
          <li><b>Photos</b> are checked on upload: only JPEG, PNG and WebP are accepted, and hidden data such as GPS position is removed from the file.</li>
          <li><b>Administrators</b> can see accounts, listings and requests in order to moderate the platform. Their actions are logged.</li>
        </ul>
      </Section>

      <Section id="why" title="Why we use it">
        <ul>
          <li><b>To run the service you asked for</b> (contract): creating your account, publishing listings, matching donations with needs, handling requests, appointments and messages, and sending the related notifications and e-mails.</li>
          <li><b>To keep the platform safe</b> (legitimate interest): verifying recipients, moderating listings and reports, limiting repeated sign-in attempts and preventing abuse.</li>
          <li><b>To meet legal obligations</b> when a competent authority requires it.</li>
        </ul>
        <p>Matching is done by simple, visible rules (category, quantity, condition, distance, dates, transport). Each match shows the reasons behind it, and no decision about you is made by an automated profile.</p>
      </Section>

      <Section id="keep" title="How long we keep it">
        <ul>
          <li>Your account and what you published are kept until you delete your account.</li>
          <li>Sign-in sessions expire automatically; expired sessions are deleted.</li>
          <li>Notifications you have read are deleted after 90 days; copies of e-mails we sent are deleted after 30 days.</li>
          <li>When you delete your account, your name, e-mail, phone, address, photos and message texts are erased or anonymised. Requests and conversations that other organizations rely on for their own records stay, but no longer point to a person.</li>
          <li>Account deletion is refused while a request you accepted is still waiting for collection, so nobody is left waiting for someone who has disappeared. Finish or cancel it first.</li>
        </ul>
      </Section>

      <Section id="rights" title="Your rights">
        <p>Under the GDPR you can, at any time:</p>
        <ul>
          <li><b>Access and take your data with you:</b> download everything we hold about you from <Link className="font-semibold text-brand-700 underline" href="/account">your account page</Link> in a machine-readable file.</li>
          <li><b>Correct it:</b> edit your details in your account and organization profile.</li>
          <li><b>Erase it:</b> delete your account from the same page.</li>
          <li><b>Object or restrict</b> a use of your data, or ask any other question, by writing to {mail}.</li>
        </ul>
        <p>If you think your rights are not respected, you can complain to your data-protection authority (in France, the CNIL, cnil.fr).</p>
      </Section>

      <Section id="cookies" title="Cookies and third parties">
        <ul>
          <li><b>One cookie, strictly necessary:</b> <code className="rounded bg-sand-100 px-1">dl_session</code> keeps you signed in. It is not used for tracking, so there is no cookie banner to accept.</li>
          <li><b>No analytics, no advertising, no social-media widgets.</b></li>
          <li><b>Maps:</b> map pictures are loaded from OpenStreetMap servers. Your browser contacts them directly, so they receive your IP address and the area you look at, as with any web map.</li>
          <li><b>E-mail:</b> notifications are sent through the e-mail provider configured by the operator.</li>
        </ul>
      </Section>

      <Section id="security" title="Security">
        <p>
          Passwords are hashed with a slow, salted algorithm. Sign-in and uploads are rate-limited, forms are protected against cross-site requests,
          and every administrator action is checked on the server. No system is perfectly secure; if a breach affected your data we would tell you
          and the authority as the law requires.
        </p>
      </Section>

      <p className="mt-12 text-sm text-sand-600">
        We may update this notice when the service changes. The date at the top always shows the latest version; important changes are announced in your notifications.
      </p>
    </div>
  );
}
