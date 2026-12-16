import type { DonationPayload, FieldError, QuestionLite } from "@/lib/donation-types";

export type WizardCategory = { id: string; parentId: string | null; name: string; icon: string | null; description: string | null };
export type WizardQuestion = QuestionLite & { helpText: string | null };

/** Read-only context the server hands to the wizard. */
export type WizardEnv = {
  categories: WizardCategory[];
  questionsByCategory: Record<string, WizardQuestion[]>;
  today: string;
  maxItems: number;
  maxImagesPerDonation: number;
  maxImagesPerItem: number;
  isIndividual: boolean;
  orgName: string;
  orgAddress: { addressLine: string; postalCode: string; city: string };
  reservedByItem: Record<string, number>;
  requireModeration: boolean;
};

export type StepProps = {
  p: DonationPayload;
  set: (patch: Partial<DonationPayload>) => void;
  errors: FieldError[];
  env: WizardEnv;
};
