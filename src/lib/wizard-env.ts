import type { WizardEnv } from "@/components/wizard/types";
import type { SessionOrg } from "./auth/session";
import { loadCategories, questionsFor } from "./categories";
import { limits } from "./env";
import { maybeOne } from "./db";
import { todayISO } from "./dates";

/** Everything the (client-side) donation wizard needs to know, computed on the server. */
export async function buildWizardEnv(org: SessionOrg, reservedByItem: Record<string, number> = {}): Promise<WizardEnv> {
  const cats = await loadCategories();
  const questionsByCategory: WizardEnv["questionsByCategory"] = {};
  for (const c of cats.all) {
    const qs = questionsFor(cats, c.id).filter((q) => q.isActive);
    if (qs.length > 0) {
      questionsByCategory[c.id] = qs.map((q) => ({ key: q.key, label: q.label, type: q.type, required: q.required, options: q.options, helpText: q.helpText }));
    }
  }
  const moderation = await maybeOne<{ value: unknown }>("SELECT value FROM platform_settings WHERE key = 'require_moderation'");
  return {
    categories: cats.all.filter((c) => c.isActive).map((c) => ({ id: c.id, parentId: c.parentId, name: c.name, icon: c.icon, description: c.description })),
    questionsByCategory,
    today: todayISO(),
    maxItems: limits.maxItemsPerDonation,
    maxImagesPerDonation: limits.maxImagesPerDonation,
    maxImagesPerItem: limits.maxImagesPerItem,
    isIndividual: org.isIndividual,
    orgName: org.name,
    orgAddress: { addressLine: org.addressLine ?? "", postalCode: org.postalCode ?? "", city: org.city ?? "" },
    reservedByItem,
    requireModeration: moderation?.value === true,
  };
}
