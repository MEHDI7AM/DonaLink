/** Structural check of the wizard payload that arrives from the browser (never trust the client). */
import { z } from "zod";
import type { DonationPayload } from "./donation-types";

const s = (max: number) => z.string().max(max);

const itemSchema = z.object({
  id: s(64),
  categoryId: s(64),
  name: s(300),
  quantity: z.number().finite(),
  unit: s(40),
  description: s(3000),
  brandModel: s(200),
  dimensions: s(200),
  color: s(100),
  purchaseYear: z.number().finite().nullable(),
  condition: s(30),
  functionalStatus: s(30),
  comments: s(3000),
  answers: z.record(z.string().max(60), z.unknown()),
});

const windowSchema = z.object({
  dateStart: s(10),
  dateEnd: s(10),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7),
  timeStart: s(5),
  timeEnd: s(5),
  note: s(300),
});

const payloadSchema = z.object({
  id: s(64).nullable(),
  title: s(400),
  description: s(5000),
  kind: z.enum(["one_time", "recurring"]),
  recurringNote: s(1000),
  categoryId: s(64).nullable(),
  addressLine: s(300),
  postalCode: s(20),
  city: s(120),
  availableFrom: s(10),
  deadline: s(10),
  flexible: z.boolean(),
  urgent: z.boolean(),
  items: z.array(itemSchema).max(100),
  services: z.array(s(40)).max(30),
  transportFee: z.enum(["", "free", "paid", "negotiable"]),
  transportAreaKm: z.number().finite().nullable(),
  transportAreaText: s(300),
  servicesNote: s(1000),
  windows: z.array(windowSchema).max(60),
});

export function normalizePayload(raw: unknown): DonationPayload | null {
  const r = payloadSchema.safeParse(raw);
  // The enum-like string fields are re-validated by validatePayload (membership checks).
  return r.success ? (r.data as DonationPayload) : null;
}
