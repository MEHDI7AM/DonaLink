/**
 * Demo data around Savenay / Nantes / Saint-Nazaire, built through the same code paths the app uses
 * (accounts, publishing, requests, messages), so it respects every business rule.
 *
 *   npm run db:seed              create the demo data (does nothing if it is already there)
 *   npm run db:seed -- --force   delete the previous demo data first, then recreate it
 *
 * All organizations are fictional. Every demo account uses an address ending in @demo.example.org and the
 * password from SEED_PASSWORD (default below). Photos are generated placeholders, not real pictures.
 */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { createAccount } from "../src/lib/accounts";
import { query } from "../src/lib/db";
import { hashPassword } from "../src/lib/auth/password";
import { addDays, todayISO } from "../src/lib/dates";
import { blankItem, blankPayload, type DonationPayload, type ItemPayload } from "../src/lib/donation-types";
import { persistDonation } from "../src/lib/donation-write";
import { processImage } from "../src/lib/images";
import { sendMessage } from "../src/lib/messaging";
import { ensureCover } from "../src/lib/product-images";
import { acceptRequest, confirmCollection, counterOffer, createRequest, proposeAppointment, rejectRequest, respondToAppointment } from "../src/lib/requests";
import { storage } from "../src/lib/storage";

const DOMAIN = "demo.example.org";
const PASSWORD = process.env.SEED_PASSWORD || "Demo-Savenay-2026!";
const force = process.argv.includes("--force");
const today = todayISO();
const log = (m: string) => console.log(`• ${m}`);

// ------------------------------------------------------------------ clean-up
async function demoOrgIds(): Promise<string[]> {
  return (await query<{ id: string }>("SELECT id FROM organizations WHERE lower(email) LIKE $1", [`%@${DOMAIN}`])).map((r) => r.id);
}

async function wipe(orgIds: string[]) {
  const imgs = await query<{ storage_key: string; thumb_key: string }>(
    "SELECT storage_key, thumb_key FROM product_images WHERE donation_id IN (SELECT id FROM donations WHERE org_id = ANY($1::uuid[]))", [orgIds],
  );
  await Promise.all(imgs.flatMap((i) => [storage.delete(i.storage_key), storage.delete(i.thumb_key)]).map((p) => p.catch(() => {})));
  await query("DELETE FROM conversations WHERE donor_org_id = ANY($1::uuid[]) OR recipient_org_id = ANY($1::uuid[])", [orgIds]);
  await query("DELETE FROM donation_requests WHERE recipient_org_id = ANY($1::uuid[]) OR donation_id IN (SELECT id FROM donations WHERE org_id = ANY($1::uuid[]))", [orgIds]);
  await query("DELETE FROM donations WHERE org_id = ANY($1::uuid[])", [orgIds]);
  await query("DELETE FROM organizations WHERE id = ANY($1::uuid[])", [orgIds]);
  await query("DELETE FROM users WHERE lower(email) LIKE $1", [`%@${DOMAIN}`]);
}

// ------------------------------------------------------------------ placeholder photos
function hex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

async function placeholderPhoto(hue: number, variant: number): Promise<Buffer> {
  const w = 1600, h = 1200;
  const shapes = [
    `<rect x="${300 + variant * 60}" y="500" width="1000" height="360" rx="48" fill="#fff" fill-opacity=".38"/><rect x="${360 + variant * 60}" y="360" width="420" height="180" rx="36" fill="#fff" fill-opacity=".3"/>`,
    `<circle cx="${620 + variant * 80}" cy="640" r="260" fill="#fff" fill-opacity=".32"/><rect x="900" y="480" width="460" height="380" rx="40" fill="#fff" fill-opacity=".38"/>`,
    `<rect x="260" y="380" width="360" height="480" rx="40" fill="#fff" fill-opacity=".36"/><rect x="680" y="380" width="360" height="480" rx="40" fill="#fff" fill-opacity=".3"/><rect x="1100" y="380" width="260" height="480" rx="40" fill="#fff" fill-opacity=".38"/>`,
  ];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hex(hue, 42, 72)}"/><stop offset="1" stop-color="${hex((hue + 30) % 360, 48, 52)}"/></linearGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#g)"/>
    <rect y="860" width="${w}" height="340" fill="#000" fill-opacity=".12"/>
    ${shapes[variant % shapes.length]}
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function addPhotos(donationId: string, userId: string, hue: number, count: number) {
  const items = await query<{ id: string }>("SELECT id FROM donation_items WHERE donation_id = $1 ORDER BY sort_order", [donationId]);
  for (let i = 0; i < count; i++) {
    const p = await processImage(await placeholderPhoto((hue + i * 14) % 360, i));
    const base = `donations/${donationId}/${randomUUID()}`;
    await storage.put(`${base}.webp`, p.main);
    await storage.put(`${base}-thumb.webp`, p.thumb);
    await query(
      `INSERT INTO product_images (donation_id, item_id, storage_key, thumb_key, mime, width, height, size_bytes, original_name, sort_order, uploaded_by)
       VALUES ($1,$2,$3,$4,'image/webp',$5,$6,$7,'demo-placeholder.webp',$8,$9)`,
      [donationId, items[i % items.length]?.id ?? null, `${base}.webp`, `${base}-thumb.webp`, p.width, p.height, p.main.length, i, userId],
    );
  }
  await ensureCover(donationId);
}

// ------------------------------------------------------------------ main
const existing = await demoOrgIds();
if (existing.length > 0 && !force) {
  console.log("Demo data is already present. Run `npm run db:seed -- --force` to recreate it.");
  process.exit(0);
}
if (existing.length > 0 || force) {
  log("removing previous demo data");
  await wipe(existing);
}

const cat = new Map((await query<{ slug: string; id: string }>("SELECT slug, id FROM categories")).map((c) => [c.slug, c.id]));
const catId = (slug: string) => {
  const id = cat.get(slug);
  if (!id) throw new Error(`Unknown category ${slug}; run the migrations first.`);
  return id;
};

// ---- accounts
type Place = { addressLine: string; postalCode: string; city: string; lat: number; lng: number };
const SAVENAY: Place = { addressLine: "14 rue de la Gare", postalCode: "44260", city: "Savenay", lat: 47.3592, lng: -1.9419 };
const NANTES: Place = { addressLine: "8 quai de la Fosse", postalCode: "44000", city: "Nantes", lat: 47.2184, lng: -1.5536 };
const NAZAIRE: Place = { addressLine: "3 avenue de la République", postalCode: "44600", city: "Saint-Nazaire", lat: 47.2733, lng: -2.2137 };
const PONTCHATEAU: Place = { addressLine: "21 rue de Verdun", postalCode: "44160", city: "Pontchâteau", lat: 47.4328, lng: -2.0897 };
const BLAIN: Place = { addressLine: "5 place Jean Guihard", postalCode: "44130", city: "Blain", lat: 47.4764, lng: -1.765 };

async function donorAccount(slug: string, type: string, name: string, person: string, place: Place, extra: { phone?: string; description?: string } = {}) {
  const { userId, orgId } = await createAccount({
    role: "donor", type, fullName: person, email: `${slug}@${DOMAIN}`, password: PASSWORD,
    org: { name, ...place, phone: extra.phone ?? null, description: extra.description ?? null },
  });
  return { userId, orgId, name, org: { id: orgId, name, isIndividual: type === "individual" }, slug };
}
async function recipientAccount(slug: string, type: string, name: string, person: string, place: Place, verification: "verified" | "pending", description: string) {
  const { userId, orgId } = await createAccount({
    role: "recipient", type, fullName: person, email: `${slug}@${DOMAIN}`, password: PASSWORD, verification,
    org: { name, ...place, description, phone: "02 40 00 00 00" },
    recipient: { activities: description, defaultRadiusKm: 40 },
  });
  return { userId, orgId, name, org: { id: orgId, name, kind: "recipient" as const, verificationStatus: verification }, slug };
}

log("creating accounts");
await query("INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, 'Alex Admin', 'admin')", [`admin@${DOMAIN}`, await hashPassword(PASSWORD)]);

const hospital = await donorAccount("hopital", "hospital", "Hôpital Les Estuaires", "Dr Claire Rousseau", NAZAIRE, { phone: "02 40 11 22 33", description: "Public hospital renewing wards and equipment." });
const residence = await donorAccount("residence", "retirement_home", "Résidence Les Mouettes", "Marc Lefèvre", SAVENAY, { phone: "02 40 22 33 44" });
const hotel = await donorAccount("hotel", "hotel_restaurant", "Hôtel de la Loire", "Sophie Bernard", NANTES, { phone: "02 40 33 44 55" });
const school = await donorAccount("lycee", "education", "Lycée Jean Moulin", "Paul Girard", BLAIN, { phone: "02 40 44 55 66" });
const atelier = await donorAccount("atelier", "company", "Atelier Durand SA", "Dana Durand", NANTES, { phone: "02 40 55 66 77" });
const commune = await donorAccount("communaute", "public_institution", "Communauté de communes Estuaire", "Nadia Benali", PONTCHATEAU);
const camille = await donorAccount("camille", "individual", "Camille Martin", "Camille Martin", { ...SAVENAY, addressLine: "9 impasse des Lilas" }, { phone: "06 12 34 56 78" });

const recyclerie = await recipientAccount("recyclerie", "recyclerie", "La Recyclerie de l'Estuaire", "Rémi Petit", SAVENAY, "verified", "Reuse and repair centre: collects furniture and equipment and sells it at solidarity prices.");
const solidarite = await recipientAccount("solidarite", "association", "Association Solidarité Loire", "Inès Moreau", NANTES, "verified", "Equips people in precarious housing and lends medical equipment.");
const ateliers = await recipientAccount("ateliers", "social_enterprise", "Les Ateliers du Cœur", "Julien Faure", PONTCHATEAU, "verified", "Work-integration workshop for carpentry, upholstery and IT refurbishment.");
const secours = await recipientAccount("secours", "humanitarian", "Secours Estuaire", "Lucie Garnier", NAZAIRE, "pending", "Emergency aid: beds, blankets and household goods for families.");

// recipients can receive on weekday mornings; Solidarité also on Saturdays
for (const [r, days, from, to] of [[recyclerie, [1, 2, 3, 4, 5], "09:00", "17:00"], [solidarite, [2, 4, 6], "10:00", "16:00"], [ateliers, [1, 3, 5], "08:30", "12:00"], [secours, [1, 2, 3, 4, 5], "09:00", "18:00"]] as const) {
  await query("INSERT INTO organization_availability (org_id, kind, weekdays, time_start, time_end) VALUES ($1, 'available', $2::smallint[], $3, $4)", [r.orgId, days, from, to]);
}

// ---- needs (wishlists)
log("adding needs");
const needs: [typeof recyclerie, string, string, number, string, number][] = [
  [recyclerie, "furniture-chairs", "Chairs for the shop floor", 20, "fair", 40],
  [recyclerie, "furniture-beds", "Beds to refurbish", 15, "fair", 60],
  [recyclerie, "it-computers", "Computers for refurbishing", 10, "fair", 50],
  [solidarite, "medical-wheelchairs", "Wheelchairs for our loan service", 5, "fair", 60],
  [solidarite, "furniture-mattresses", "Mattresses for emergency housing", 20, "good", 40],
  [solidarite, "appliances-washing", "Washing machines for shared flats", 2, "fair", 30],
  [ateliers, "construction-wood", "Wood and doors for the carpentry workshop", 10, "fair", 40],
  [ateliers, "furniture-desks", "Desks to restore", 8, "fair", 40],
  [secours, "textiles-blankets", "Blankets for winter", 100, "good", 70],
  [secours, "furniture-beds", "Beds for families", 30, "good", 70],
];
for (const [org, slug, title, quantity, minCondition, radius] of needs) {
  await query(
    "INSERT INTO organization_needs (org_id, category_id, title, quantity, min_condition, radius_km) VALUES ($1,$2,$3,$4,$5,$6)",
    [org.orgId, catId(slug), title, quantity, minCondition, radius],
  );
}

// ---- donations
log("publishing donations");
type ItemSpec = { slug: string; name: string; qty: number; condition?: ItemPayload["condition"]; functional?: ItemPayload["functionalStatus"]; unit?: string; answers?: Record<string, unknown>; brand?: string; year?: number };
const windows = (days = [1, 2, 3, 4, 5], from = "09:00", to = "17:00") => [{ dateStart: today, dateEnd: addDays(today, 60), weekdays: days, timeStart: from, timeEnd: to, note: "" }];

async function publish(
  donor: typeof hospital, place: Place,
  o: { title: string; description: string; items: ItemSpec[]; deadlineDays: number; services?: DonationPayload["services"]; urgent?: boolean; flexible?: boolean; kind?: "recurring"; recurringNote?: string; transportFee?: DonationPayload["transportFee"]; photos?: number; hue: number },
) {
  const p: DonationPayload = {
    ...blankPayload({ addressLine: place.addressLine, postalCode: place.postalCode, city: place.city }),
    title: o.title, description: o.description, availableFrom: today, deadline: addDays(today, o.deadlineDays), urgent: o.urgent ?? false,
    flexible: o.flexible ?? false, services: o.services ?? ["collection_only"], transportFee: o.transportFee ?? "", windows: windows(),
    kind: o.kind ?? "one_time", recurringNote: o.recurringNote ?? "",
    items: o.items.map((i) => ({
      ...blankItem(randomUUID(), catId(i.slug), i.name), quantity: i.qty, unit: i.unit ?? "piece(s)", condition: i.condition ?? "good",
      functionalStatus: i.functional ?? "fully_functional", answers: i.answers ?? {}, brandModel: i.brand ?? "", purchaseYear: i.year ?? null,
    })),
  };
  const r = await persistDonation({ userId: donor.userId, org: donor.org }, p, { publish: true });
  await query("UPDATE donations SET lat = $2, lng = $3 WHERE id = $1 AND lat IS NULL", [r.donationId, place.lat, place.lng]);
  await addPhotos(r.donationId, donor.userId, o.hue, o.photos ?? 2);
  return { id: r.donationId, items: await query<{ id: string; name: string }>("SELECT id, name FROM donation_items WHERE donation_id = $1 ORDER BY sort_order", [r.donationId]) };
}

const dBeds = await publish(hospital, NAZAIRE, {
  title: "12 electric hospital beds from a ward renovation", urgent: true, deadlineDays: 20, hue: 200, photos: 3,
  description: "Twelve electric nursing beds with side rails, removed during the renovation of a ward. Checked by our biomedical team. Mattresses are not included.",
  items: [{ slug: "medical-hospital-beds", name: "Electric hospital beds", qty: 12, condition: "good", answers: { bed_drive: "electric" }, year: 2016 }, { slug: "furniture-cabinets", name: "Bedside cabinets", qty: 12, condition: "fair", functional: "minor_defects" }],
  services: ["collection_only", "loading_assistance", "disassembly"],
});
const dWheel = await publish(hospital, NAZAIRE, {
  title: "8 manual wheelchairs", deadlineDays: 30, hue: 215,
  description: "Manual wheelchairs, some with worn tyres. Suitable for a loan service after a safety check.",
  items: [{ slug: "medical-wheelchairs", name: "Manual wheelchairs", qty: 8, condition: "fair", functional: "minor_defects", answers: { wheelchair_type: "manual" } }],
});
const dArmchairs = await publish(residence, SAVENAY, {
  title: "30 armchairs and 15 mattresses", deadlineDays: 45, flexible: true, hue: 28, photos: 3,
  description: "Armchairs and single mattresses from rooms we are refurnishing. Washable covers.",
  items: [{ slug: "furniture-chairs", name: "Armchairs", qty: 30, condition: "good" }, { slug: "furniture-mattresses", name: "Single mattresses", qty: 15, condition: "good" }],
  services: ["transport_by_donor", "flexible_collection"], transportFee: "free",
});
const dLinen = await publish(residence, SAVENAY, {
  title: "200 wool blankets and 60 curtain panels", deadlineDays: 60, hue: 340,
  description: "Clean, laundered linen. Blankets in good condition, curtains in several sizes.",
  items: [{ slug: "textiles-blankets", name: "Wool blankets", qty: 200, condition: "good" }, { slug: "textiles-curtains", name: "Curtain panels", qty: 60, condition: "good" }],
});
await publish(hotel, NANTES, {
  title: "Hotel renovation: 40 beds, 40 wardrobes, bedding and curtains", urgent: true, deadlineDays: 14, hue: 262, photos: 3,
  description: "Everything from 40 rooms must leave before the builders arrive. Beds can be dismantled by our maintenance team.",
  items: [{ slug: "furniture-beds", name: "Double beds with slatted bases", qty: 40, condition: "good" }, { slug: "furniture-wardrobes", name: "Wardrobes", qty: 40, condition: "good" }, { slug: "textiles-bedding", name: "Bedding sets", qty: 120, unit: "set(s)", condition: "good" }],
  services: ["disassembly", "loading_assistance", "transport_by_donor"], transportFee: "negotiable",
});
const dKitchen = await publish(hotel, NANTES, {
  title: "Kitchen appliances: 3 ovens and 2 dishwashers", deadlineDays: 25, hue: 12,
  description: "Professional ovens and dishwashers from our restaurant kitchen. Working when removed.",
  items: [{ slug: "appliances-ovens", name: "Convection ovens", qty: 3, condition: "good" }, { slug: "appliances-dishwashers", name: "Dishwashers", qty: 2, condition: "good" }],
});
await publish(school, BLAIN, {
  title: "22 desktop computers and 20 screens", deadlineDays: 30, hue: 150, photos: 3,
  description: "Computer-room equipment, about 7 years old. Disks have been wiped. Keyboards and mice included.",
  items: [{ slug: "it-computers", name: "Desktop computers", qty: 22, condition: "fair", answers: { computer_type: "desktop" }, year: 2019 }, { slug: "it-screens", name: "22-inch screens", qty: 20, condition: "good" }],
  services: ["collection_only", "packaging"],
});
const dDesks = await publish(atelier, NANTES, {
  title: "Office move: 18 desks and 25 chairs", deadlineDays: 35, hue: 95, kind: "recurring", recurringNote: "We replace office furniture every spring and will post new listings.",
  description: "Adjustable desks and ergonomic chairs after a move. Some scratches on the desktops.",
  items: [{ slug: "furniture-desks", name: "Adjustable desks", qty: 18, condition: "good" }, { slug: "furniture-chairs", name: "Ergonomic office chairs", qty: 25, condition: "good" }],
  services: ["loading_assistance", "flexible_collection"],
});
await publish(commune, PONTCHATEAU, {
  title: "Doors and floor tiles from a town-hall refit", deadlineDays: 25, hue: 52,
  description: "Solid wooden interior doors and ceramic floor tiles, some boxes opened.",
  items: [{ slug: "construction-wood", name: "Solid interior doors", qty: 12, condition: "good" }, { slug: "construction-building", name: "Ceramic floor tiles", qty: 40, unit: "m²", condition: "new" }],
  services: ["collection_only", "specific_requirements"],
});
const dWasher = await publish(camille, SAVENAY, {
  title: "Washing machine and a baby cot", deadlineDays: 20, hue: 180, photos: 2,
  description: "A 7 kg washing machine that works well (moving abroad) and a wooden cot with its mattress.",
  items: [{ slug: "appliances-washing", name: "Washing machine, 7 kg", qty: 1, condition: "good", brand: "Brandt" }, { slug: "furniture-beds", name: "Baby cot with mattress", qty: 1, condition: "good" }],
});

// a listing waiting in the moderation queue, and one report
await query("UPDATE donations SET status = 'pending_review' WHERE id = $1", [dKitchen.id]);
await query("INSERT INTO reports (reporter_user_id, donation_id, reason, details) VALUES ($1, $2, 'safety', $3)", [
  solidarite.userId, dWheel.id, "Please confirm the brakes and tyres were checked before these are lent to people.",
]);

// ---- requests in every state
log("creating requests");
const ctx = (a: { userId: string; orgId: string; name: string }) => ({ userId: a.userId, orgId: a.orgId, orgName: a.name });
const ask = (r: typeof recyclerie, donationId: string, lines: { itemId: string; quantity: number }[], extra: Record<string, unknown> = {}) =>
  createRequest({ userId: r.userId, org: r.org }, { donationId, items: lines, ...extra }).then((x) => x.id);
const appointmentOf = async (requestId: string) => (await query<{ id: string }>("SELECT id FROM collection_appointments WHERE request_id = $1 AND status = 'proposed' ORDER BY created_at DESC LIMIT 1", [requestId]))[0].id;
const conversationOf = async (donationId: string, recipientOrgId: string) => (await query<{ id: string }>("SELECT id FROM conversations WHERE donation_id = $1 AND recipient_org_id = $2", [donationId, recipientOrgId]))[0].id;

// 1. pending: waiting for the donor
await ask(recyclerie, dDesks.id, [{ itemId: dDesks.items[1].id, quantity: 20 }], { message: "We would take the chairs for our shop floor. Can we collect with a van next week?", reason: "Furnishing our new showroom" });
await ask(secours, dLinen.id, [{ itemId: dLinen.items[0].id, quantity: 120 }], { message: "Winter is coming and we have many families waiting for blankets.", needsTransport: true });

// 2. negotiation: donor proposes fewer desks
const rNeg = await ask(ateliers, dDesks.id, [{ itemId: dDesks.items[0].id, quantity: 10 }], { message: "We could restore all 10 desks in our workshop." });
await counterOffer(ctx(atelier), rNeg, [{ itemId: dDesks.items[0].id, quantity: 8 }], "We keep two desks for our own meeting room, 8 is possible.");

// 3. accepted, date proposed by the recipient and waiting for the donor
const rProp = await ask(recyclerie, dBeds.id, [{ itemId: dBeds.items[0].id, quantity: 6 }, { itemId: dBeds.items[1].id, quantity: 6 }], { message: "We will refurbish and resell them. We have a lift-gate truck." });
await acceptRequest(ctx(hospital), rProp, "Happy to help. Please bring straps.");
await proposeAppointment(ctx(recyclerie), rProp, { date: addDays(today, 4), start: "10:00", end: "12:00", note: "Our truck has a tail lift." });

// 4. collection scheduled for tomorrow (the maintenance job will send the reminders)
const rSched = await ask(solidarite, dWheel.id, [{ itemId: dWheel.items[0].id, quantity: 5 }], { message: "We lend wheelchairs to people leaving hospital." });
await acceptRequest(ctx(hospital), rSched);
await proposeAppointment(ctx(solidarite), rSched, { date: addDays(today, 1), start: "14:00", end: "16:00" });
await respondToAppointment(ctx(hospital), await appointmentOf(rSched), true);
const convo = await conversationOf(dWheel.id, solidarite.orgId);
await sendMessage(ctx(solidarite), convo, "Thank you! Two volunteers will come with a van. Where should we park?");
await sendMessage(ctx(hospital), convo, "Use the service entrance on the left of the main building and ask for the biomedical workshop.");

// 5. completed: the recyclerie already collected mattresses today
const rDone = await ask(recyclerie, dArmchairs.id, [{ itemId: dArmchairs.items[1].id, quantity: 10 }], { message: "We can come today." });
await acceptRequest(ctx(residence), rDone);
await proposeAppointment(ctx(recyclerie), rDone, { date: today, start: "09:00", end: "11:00" });
await respondToAppointment(ctx(residence), await appointmentOf(rDone), true);
await confirmCollection(ctx(recyclerie), rDone);
await confirmCollection(ctx(residence), rDone);

// 6. a private individual: accepted (so the address and phone are now shared) and one rejection
const rWasher = await ask(recyclerie, dWasher.id, [{ itemId: dWasher.items[0].id, quantity: 1 }], { message: "We would repair it if needed and give it to a family." });
await acceptRequest(ctx(camille), rWasher, "Come on Saturday morning if you can.");
const rCot = await ask(ateliers, dWasher.id, [{ itemId: dWasher.items[1].id, quantity: 1 }]);
await rejectRequest(ctx(camille), rCot, "Sorry, the cot is already promised to a neighbour.");

// notifications and e-mails are sent in the background; give them a moment before the process ends
await new Promise((r) => setTimeout(r, 1500));

// ---- summary
const [counts] = await query<{ donations: number; active: number; requests: number }>(
  `SELECT (SELECT count(*)::int FROM donations WHERE status <> 'deleted') AS donations,
          (SELECT count(*)::int FROM donations WHERE status = 'active') AS active,
          (SELECT count(*)::int FROM donation_requests) AS requests`,
);
console.log(`\nDemo data ready: ${counts.donations} donations (${counts.active} online), ${counts.requests} requests.`);
console.log(`\nSign in with password: ${PASSWORD}`);
console.log(`  Admin       admin@${DOMAIN}`);
for (const a of [hospital, residence, hotel, school, atelier, commune, camille]) console.log(`  Donor       ${a.slug}@${DOMAIN}   ${a.name}`);
for (const a of [recyclerie, solidarite, ateliers, secours]) console.log(`  Recipient   ${a.slug}@${DOMAIN}   ${a.name}`);
process.exit(0);
