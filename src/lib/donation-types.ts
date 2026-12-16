/**
 * The donation "payload": the full state of the publishing wizard, plus pure validation.
 * No server-only imports — the client uses the same types and can reuse the validators.
 */
import {
  CONDITIONS, FUNCTIONAL_STATUSES, SERVICES, TRANSPORT_FEES, UNITS, type Condition, type FunctionalStatus, type Service,
} from "./constants";
import { isISODate } from "./dates";

export type ItemPayload = {
  id: string; // client-generated uuid, stable across saves
  categoryId: string;
  name: string;
  quantity: number;
  unit: string;
  description: string;
  brandModel: string;
  dimensions: string;
  color: string;
  purchaseYear: number | null;
  condition: Condition | "";
  functionalStatus: FunctionalStatus;
  comments: string;
  answers: Record<string, unknown>;
};

export type WindowPayload = {
  dateStart: string;
  dateEnd: string;
  weekdays: number[];
  timeStart: string;
  timeEnd: string;
  note: string;
};

export type DonationPayload = {
  id: string | null;
  title: string;
  description: string;
  kind: "one_time" | "recurring";
  recurringNote: string;
  categoryId: string | null;
  addressLine: string;
  postalCode: string;
  city: string;
  availableFrom: string;
  deadline: string;
  flexible: boolean;
  urgent: boolean;
  items: ItemPayload[];
  services: Service[];
  transportFee: "" | "free" | "paid" | "negotiable";
  transportAreaKm: number | null;
  transportAreaText: string;
  servicesNote: string;
  windows: WindowPayload[];
};

export type WizardImage = { id: string; itemId: string | null; url: string; thumbUrl: string; isCover: boolean; name: string | null };

export type SaveDonationResult =
  | { ok: true; donationId: string; status: string; images: WizardImage[] }
  | { ok: false; error?: string; errors?: FieldError[] };

export const STEPS = [
  { n: 1, key: "general", label: "Basics" },
  { n: 2, key: "categories", label: "Categories" },
  { n: 3, key: "products", label: "Products" },
  { n: 4, key: "photos", label: "Photos" },
  { n: 5, key: "services", label: "Services" },
  { n: 6, key: "dates", label: "Dates" },
  { n: 7, key: "review", label: "Review" },
] as const;

export type FieldError = { step: number; field: string; message: string };

export function blankItem(id: string, categoryId: string, name = ""): ItemPayload {
  return {
    id, categoryId, name, quantity: 1, unit: UNITS[0], description: "", brandModel: "", dimensions: "", color: "",
    purchaseYear: null, condition: "", functionalStatus: "unknown", comments: "", answers: {},
  };
}

export function blankPayload(defaults: { addressLine: string; postalCode: string; city: string }): DonationPayload {
  return {
    id: null, title: "", description: "", kind: "one_time", recurringNote: "", categoryId: null,
    addressLine: defaults.addressLine, postalCode: defaults.postalCode, city: defaults.city,
    availableFrom: "", deadline: "", flexible: false, urgent: false, items: [], services: [], transportFee: "",
    transportAreaKm: null, transportAreaText: "", servicesNote: "", windows: [],
  };
}

const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;

export type QuestionLite = { key: string; label: string; type: string; required: boolean; options: { value: string; label: string }[] };

/**
 * Validate the payload for steps 1..upToStep. `questionsFor` returns the (inherited) questions of a
 * category so required answers can be enforced; `today` is injected for testability.
 */
export function validatePayload(
  p: DonationPayload,
  upToStep: number,
  ctx: { today: string; questionsFor: (categoryId: string) => QuestionLite[]; categoryExists: (id: string) => boolean; maxItems: number; thisYear: number },
): FieldError[] {
  const errs: FieldError[] = [];
  const add = (step: number, field: string, message: string) => errs.push({ step, field, message });

  if (upToStep >= 1) {
    const t = p.title.trim();
    if (t.length < 2) add(1, "title", "Tell us what you are donating, for example “25 office chairs”.");
    if (t.length > 200) add(1, "title", "Keep the title under 200 characters.");
    if (p.description.length > 2000) add(1, "description", "Keep the description under 2000 characters.");
    if (!/^\d{5}$/.test(p.postalCode.trim())) add(1, "postalCode", "Enter a 5-digit postal code.");
    if (p.city.trim().length < 2) add(1, "city", "Enter the town or city where the products are.");
    if (p.kind === "recurring" && p.recurringNote.length > 500) add(1, "recurringNote", "Keep this under 500 characters.");
    if (p.availableFrom && !isISODate(p.availableFrom)) add(1, "availableFrom", "Choose a valid date.");
    if (p.deadline && !isISODate(p.deadline)) add(1, "deadline", "Choose a valid date.");
  }

  if (upToStep >= 2) {
    if (p.items.length === 0) add(2, "items", "Choose at least one category of product you are donating.");
    if (p.items.length > ctx.maxItems) add(2, "items", `A donation can contain up to ${ctx.maxItems} products. Please split it in two.`);
  }

  if (upToStep >= 3) {
    p.items.forEach((it, i) => {
      const f = (name: string) => `items.${i}.${name}`;
      if (!ctx.categoryExists(it.categoryId)) add(3, f("categoryId"), "This category no longer exists. Remove the product and choose another.");
      if (it.name.trim().length < 1) add(3, f("name"), "Give this product a name, for example “Office chair”.");
      if (it.name.length > 200) add(3, f("name"), "Keep the name under 200 characters.");
      if (!Number.isInteger(it.quantity) || it.quantity < 1 || it.quantity > 100000) add(3, f("quantity"), "Enter how many are available (1 or more).");
      if (!(UNITS as readonly string[]).includes(it.unit)) add(3, f("unit"), "Choose a unit.");
      if (!it.condition || !(CONDITIONS as readonly string[]).includes(it.condition)) add(3, f("condition"), "Choose the condition of this product.");
      if (!(FUNCTIONAL_STATUSES as readonly string[]).includes(it.functionalStatus)) add(3, f("functionalStatus"), "Choose whether it works.");
      if (it.purchaseYear !== null && (!Number.isInteger(it.purchaseYear) || it.purchaseYear < 1950 || it.purchaseYear > ctx.thisYear + 1)) add(3, f("purchaseYear"), "Enter a year such as 2019.");
      for (const q of ctx.questionsFor(it.categoryId)) {
        const v = it.answers[q.key];
        const empty = v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
        if (q.required && empty) add(3, f(`answers.${q.key}`), "Please answer this question.");
      }
    });
  }

  if (upToStep >= 5) {
    for (const s of p.services) if (!(SERVICES as readonly string[]).includes(s)) add(5, "services", "Unknown service.");
    if (p.transportFee && !(TRANSPORT_FEES as readonly string[]).includes(p.transportFee)) add(5, "transportFee", "Choose a valid option.");
    if (p.transportAreaKm !== null && (!Number.isInteger(p.transportAreaKm) || p.transportAreaKm < 1 || p.transportAreaKm > 2000)) add(5, "transportAreaKm", "Enter a distance in km.");
    if (p.services.includes("other") && !p.servicesNote.trim()) add(5, "servicesNote", "Tell us what the other service is.");
    if (p.services.includes("specific_requirements") && !p.servicesNote.trim()) add(5, "servicesNote", "Describe the collection requirements.");
  }

  if (upToStep >= 6) {
    p.windows.forEach((w, i) => {
      const f = (n: string) => `windows.${i}.${n}`;
      if (!isISODate(w.dateStart)) add(6, f("dateStart"), "Choose the first day.");
      if (!isISODate(w.dateEnd)) add(6, f("dateEnd"), "Choose the last day.");
      if (isISODate(w.dateStart) && isISODate(w.dateEnd) && w.dateEnd < w.dateStart) add(6, f("dateEnd"), "The last day cannot be before the first day.");
      if (isISODate(w.dateEnd) && w.dateEnd < ctx.today) add(6, f("dateEnd"), "This period is already over.");
      if (w.timeStart || w.timeEnd) {
        if (!timeRe.test(w.timeStart) || !timeRe.test(w.timeEnd)) add(6, f("timeStart"), "Enter both times, for example 09:00 and 16:00.");
        else if (w.timeEnd <= w.timeStart) add(6, f("timeEnd"), "The end time must be after the start time.");
      }
    });
    if (p.deadline && isISODate(p.deadline) && p.deadline < ctx.today) add(6, "deadline", "The collection deadline is already past.");
    if (p.availableFrom && p.deadline && isISODate(p.availableFrom) && isISODate(p.deadline) && p.deadline < p.availableFrom) add(6, "deadline", "The deadline cannot be before the first available date.");
    if (!p.flexible && p.windows.length === 0 && !p.deadline && !p.availableFrom) {
      add(6, "windows", "Tell recipients when they can collect: add a date or time slot, set a deadline, or choose “I am flexible”.");
    }
  }
  return errs;
}
