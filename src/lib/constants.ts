/** Domain vocabulary shared by server and client. No server-only imports here. */

// ---------------------------------------------------------------- conditions
export const CONDITIONS = ["new", "excellent", "good", "fair", "needs_repair", "for_parts"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_INFO: Record<Condition, { label: string; help: string; rank: number }> = {
  new: { label: "New", help: "Never used.", rank: 1 },
  excellent: { label: "Excellent", help: "Used but almost like new.", rank: 2 },
  good: { label: "Good", help: "Normal signs of use, fully functional.", rank: 3 },
  fair: { label: "Fair", help: "Visible wear but still usable.", rank: 4 },
  needs_repair: { label: "Needs repair", help: "Requires maintenance or repair.", rank: 5 },
  for_parts: {
    label: "For parts or materials",
    help: "Not functional but potentially useful for parts or recycling.",
    rank: 6,
  },
};

/** true if `actual` is as good as or better than `minimum` (lower rank = better). */
export function conditionMeets(actual: Condition, minimum: Condition): boolean {
  return CONDITION_INFO[actual].rank <= CONDITION_INFO[minimum].rank;
}

export const FUNCTIONAL_STATUSES = [
  "fully_functional",
  "minor_defects",
  "partially_functional",
  "not_functional",
  "unknown",
] as const;
export type FunctionalStatus = (typeof FUNCTIONAL_STATUSES)[number];

export const FUNCTIONAL_INFO: Record<FunctionalStatus, { label: string; tone: "green" | "warn" | "danger" | "sand" }> = {
  fully_functional: { label: "Fully functional", tone: "green" },
  minor_defects: { label: "Functional with minor defects", tone: "green" },
  partially_functional: { label: "Partially functional", tone: "warn" },
  not_functional: { label: "Not functional", tone: "danger" },
  unknown: { label: "Unknown", tone: "sand" },
};

export const UNITS = ["piece(s)", "set(s)", "box(es)", "pallet(s)", "kg", "m²", "m³", "linear m"] as const;

// ---------------------------------------------------------------- services
export const SERVICES = [
  "transport_by_donor",
  "delivery_to_recipient",
  "collection_only",
  "loading_assistance",
  "disassembly",
  "packaging",
  "flexible_collection",
  "specific_requirements",
  "other",
] as const;
export type Service = (typeof SERVICES)[number];

export const SERVICE_INFO: Record<Service, { label: string; short: string }> = {
  transport_by_donor: { label: "Transportation provided by donor", short: "Transport provided" },
  delivery_to_recipient: { label: "Delivery to the recipient organization", short: "Delivery available" },
  collection_only: { label: "Collection only at donor premises", short: "Collection only" },
  loading_assistance: { label: "Assistance with loading", short: "Loading help" },
  disassembly: { label: "Disassembly included", short: "Disassembly included" },
  packaging: { label: "Packaging included", short: "Packaging included" },
  flexible_collection: { label: "Flexible collection arrangements", short: "Flexible collection" },
  specific_requirements: { label: "Specific collection requirements", short: "Collection requirements" },
  other: { label: "Other", short: "Other service" },
};

export const TRANSPORT_FEES = ["free", "paid", "negotiable"] as const;
export const TRANSPORT_FEE_LABEL: Record<string, string> = {
  free: "Free of charge",
  paid: "Subject to a fee",
  negotiable: "Fee to be discussed",
};

/** Does this donation offer to move the goods (so the recipient may not need a vehicle)? */
export function offersTransport(services: readonly string[]): boolean {
  return services.includes("transport_by_donor") || services.includes("delivery_to_recipient");
}

// ---------------------------------------------------------------- donations
export const DONATION_STATUSES = ["draft", "pending_review", "active", "paused", "completed", "expired", "removed", "deleted"] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

export const DONATION_STATUS_INFO: Record<DonationStatus, { label: string; tone: "green" | "sand" | "warn" | "danger" | "info" }> = {
  draft: { label: "Draft", tone: "sand" },
  pending_review: { label: "Waiting for review", tone: "info" },
  active: { label: "Active", tone: "green" },
  paused: { label: "Deactivated", tone: "sand" },
  completed: { label: "Completed", tone: "info" },
  expired: { label: "Expired", tone: "warn" },
  removed: { label: "Removed by moderator", tone: "danger" },
  deleted: { label: "Deleted", tone: "sand" },
};

// ---------------------------------------------------------------- requests
export const REQUEST_STATUSES = [
  "pending",
  "accepted",
  "rejected",
  "negotiation",
  "collection_scheduled",
  "completed",
  "cancelled",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_STATUS_INFO: Record<RequestStatus, { label: string; tone: "green" | "sand" | "warn" | "danger" | "info"; help: string }> = {
  pending: { label: "Pending", tone: "warn", help: "Waiting for the donor's answer." },
  accepted: { label: "Accepted", tone: "green", help: "Products are reserved. Agree on a collection date next." },
  rejected: { label: "Rejected", tone: "danger", help: "The donor declined this request." },
  negotiation: { label: "Negotiation", tone: "info", help: "The donor proposed different quantities." },
  collection_scheduled: { label: "Collection scheduled", tone: "green", help: "Both parties agreed on a date." },
  completed: { label: "Completed", tone: "info", help: "Collection confirmed by both parties." },
  cancelled: { label: "Cancelled", tone: "sand", help: "This request was cancelled." },
};

/** Open requests hold a place in the queue (unique index in the DB). */
export const OPEN_REQUEST_STATUSES: readonly RequestStatus[] = ["pending", "accepted", "negotiation", "collection_scheduled"];
/** Statuses where stock is reserved. */
export const RESERVING_REQUEST_STATUSES: readonly RequestStatus[] = ["accepted", "collection_scheduled", "completed"];

const TRANSITIONS: Record<RequestStatus, readonly RequestStatus[]> = {
  pending: ["accepted", "rejected", "negotiation", "cancelled"],
  negotiation: ["accepted", "rejected", "cancelled"],
  accepted: ["collection_scheduled", "cancelled"],
  collection_scheduled: ["completed", "accepted", "cancelled"],
  rejected: [],
  completed: [],
  cancelled: [],
};

export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------- organisations
export type DonorField = {
  key: string;
  label: string;
  type: "text" | "number" | "select" | "boolean";
  options?: { value: string; label: string }[];
  placeholder?: string;
};

export type DonorTypeConfig = {
  label: string;
  description: string;
  icon: string; // lucide icon name
  /** Individuals give a name + postcode only; professionals give a full organisation profile. */
  professional: boolean;
  registrationLabel?: string;
  registrationHelp?: string;
  nameLabel: string;
  extraFields: DonorField[];
};

export const DONOR_TYPES = [
  "company",
  "hospital",
  "retirement_home",
  "hotel_restaurant",
  "education",
  "public_institution",
  "individual",
  "other",
] as const;
export type DonorType = (typeof DONOR_TYPES)[number];

export const DONOR_TYPE_CONFIG: Record<DonorType, DonorTypeConfig> = {
  company: {
    label: "Company",
    description: "Offices, shops, factories and other businesses.",
    icon: "building-2",
    professional: true,
    registrationLabel: "SIRET number",
    registrationHelp: "14 digits. Optional, but it helps recipients trust your listings.",
    nameLabel: "Company name",
    extraFields: [{ key: "sector", label: "Business sector", type: "text", placeholder: "e.g. Logistics, Retail, Industry" }],
  },
  hospital: {
    label: "Hospital or healthcare establishment",
    description: "Hospitals, clinics and healthcare centres.",
    icon: "hospital",
    professional: true,
    registrationLabel: "FINESS number",
    registrationHelp: "Optional.",
    nameLabel: "Establishment name",
    extraFields: [
      {
        key: "establishment_type",
        label: "Type of establishment",
        type: "select",
        options: [
          { value: "public_hospital", label: "Public hospital" },
          { value: "private_clinic", label: "Private clinic" },
          { value: "other_healthcare", label: "Other healthcare establishment" },
        ],
      },
      { key: "approx_beds", label: "Approximate number of beds", type: "number" },
    ],
  },
  retirement_home: {
    label: "Retirement home",
    description: "EHPAD, nursing homes and senior residences.",
    icon: "heart-handshake",
    professional: true,
    registrationLabel: "FINESS number",
    registrationHelp: "Optional.",
    nameLabel: "Residence name",
    extraFields: [
      { key: "residents_capacity", label: "Number of residents (approx.)", type: "number" },
      { key: "renovation_planned", label: "A renovation or closure is planned", type: "boolean" },
    ],
  },
  hotel_restaurant: {
    label: "Hotel or restaurant",
    description: "Hotels, restaurants, campsites and holiday centres.",
    icon: "hotel",
    professional: true,
    registrationLabel: "SIRET number",
    registrationHelp: "Optional.",
    nameLabel: "Business name",
    extraFields: [
      {
        key: "establishment_kind",
        label: "Kind of business",
        type: "select",
        options: [
          { value: "hotel", label: "Hotel" },
          { value: "restaurant", label: "Restaurant" },
          { value: "both", label: "Hotel and restaurant" },
          { value: "other", label: "Other" },
        ],
      },
      { key: "renovation_planned", label: "A renovation is planned", type: "boolean" },
    ],
  },
  education: {
    label: "School or university",
    description: "Schools, colleges, universities and training centres.",
    icon: "graduation-cap",
    professional: true,
    registrationLabel: "UAI / RNE number",
    registrationHelp: "Optional.",
    nameLabel: "Establishment name",
    extraFields: [
      {
        key: "level",
        label: "Level",
        type: "select",
        options: [
          { value: "primary", label: "Primary school" },
          { value: "secondary", label: "Middle / high school" },
          { value: "higher", label: "Higher education" },
          { value: "training", label: "Training centre" },
        ],
      },
    ],
  },
  public_institution: {
    label: "Public institution",
    description: "Town halls, départements, regions, state services.",
    icon: "landmark",
    professional: true,
    registrationLabel: "SIREN number",
    registrationHelp: "Optional.",
    nameLabel: "Institution name",
    extraFields: [
      {
        key: "administration_type",
        label: "Type of institution",
        type: "select",
        options: [
          { value: "town_hall", label: "Town hall / intercommunality" },
          { value: "department_region", label: "Département / Region" },
          { value: "state", label: "State service" },
          { value: "other", label: "Other" },
        ],
      },
    ],
  },
  individual: {
    label: "Individual",
    description: "You are giving away items from your home.",
    icon: "user-round",
    professional: false,
    nameLabel: "Your name",
    extraFields: [],
  },
  other: {
    label: "Other organization",
    description: "Anything that is not listed above.",
    icon: "building",
    professional: true,
    registrationLabel: "Registration number",
    registrationHelp: "Optional.",
    nameLabel: "Organization name",
    extraFields: [{ key: "activity", label: "What does your organization do?", type: "text" }],
  },
};

export const RECIPIENT_TYPES = ["charity", "association", "recyclerie", "social_enterprise", "humanitarian", "community", "other"] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];

export const RECIPIENT_TYPE_INFO: Record<RecipientType, { label: string; description: string }> = {
  charity: { label: "Charity", description: "Charitable organizations." },
  association: { label: "Association", description: "Loi 1901 associations and clubs." },
  recyclerie: { label: "Recyclerie", description: "Reuse and repair centres, resourceries." },
  social_enterprise: { label: "Social enterprise", description: "Insertion structures and social economy businesses." },
  humanitarian: { label: "Humanitarian organization", description: "Aid and solidarity organizations." },
  community: { label: "Community organization", description: "Neighbourhood groups, community centres." },
  other: { label: "Other non-profit", description: "Any other non-profit structure." },
};

export const VERIFICATION_INFO = {
  unverified: { label: "Not verified", tone: "sand" },
  pending: { label: "Verification pending", tone: "warn" },
  verified: { label: "Verified", tone: "green" },
  rejected: { label: "Verification declined", tone: "danger" },
} as const;

// ---------------------------------------------------------------- time
export const WEEKDAYS = [
  { value: 1, short: "Mon", long: "Monday" },
  { value: 2, short: "Tue", long: "Tuesday" },
  { value: 3, short: "Wed", long: "Wednesday" },
  { value: 4, short: "Thu", long: "Thursday" },
  { value: 5, short: "Fri", long: "Friday" },
  { value: 6, short: "Sat", long: "Saturday" },
  { value: 0, short: "Sun", long: "Sunday" },
] as const;

export const NEED_TRANSPORT_LABEL = {
  none: "No transport needed",
  preferred: "Transport preferred",
  required: "Transport required",
} as const;

export const NEED_STATUS_LABEL = { active: "Active", fulfilled: "Fulfilled", archived: "Archived" } as const;

// ---------------------------------------------------------------- notifications
export const NOTIFICATION_TYPES = [
  "donation_match",
  "request_received",
  "request_accepted",
  "request_rejected",
  "request_negotiation",
  "request_cancelled",
  "appointment_proposed",
  "appointment_confirmed",
  "collection_reminder",
  "collection_completed",
  "donation_expiring",
  "new_message",
  "account",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_INFO: Record<NotificationType, { label: string; help: string; audience: "all" | "donor" | "recipient" }> = {
  donation_match: { label: "New matching donations", help: "A new donation matches one of your needs.", audience: "recipient" },
  request_received: { label: "Someone requests your donation", help: "A recipient asks for part or all of a donation.", audience: "donor" },
  request_accepted: { label: "Request accepted", help: "A donor accepts your request.", audience: "recipient" },
  request_rejected: { label: "Request rejected", help: "A donor declines your request.", audience: "recipient" },
  request_negotiation: { label: "Different quantity proposed", help: "A donor proposes other quantities.", audience: "recipient" },
  request_cancelled: { label: "Request cancelled", help: "The other party cancels a request.", audience: "all" },
  appointment_proposed: { label: "New collection date proposed", help: "The other party proposes a date.", audience: "all" },
  appointment_confirmed: { label: "Collection date confirmed", help: "A collection date is agreed.", audience: "all" },
  collection_reminder: { label: "Collection approaching", help: "A reminder the day before a collection.", audience: "all" },
  collection_completed: { label: "Collection completed", help: "A collection is confirmed by both parties.", audience: "all" },
  donation_expiring: { label: "Listing about to expire", help: "One of your donations reaches its deadline soon.", audience: "donor" },
  new_message: { label: "New message", help: "You receive a message.", audience: "all" },
  account: { label: "Account & verification", help: "Verification outcome and moderation messages.", audience: "all" },
};

export const REPORT_REASONS = ["inappropriate", "spam", "misleading", "safety", "other"] as const;
export const REPORT_REASON_LABEL: Record<(typeof REPORT_REASONS)[number], string> = {
  inappropriate: "Inappropriate content",
  spam: "Spam or advertising",
  misleading: "Misleading or false information",
  safety: "Safety concern",
  other: "Something else",
};

// ---------------------------------------------------------------- search
export const SORTS = ["relevance", "closest", "quantity", "recent", "condition", "availability"] as const;
export type SortKey = (typeof SORTS)[number];
export const SORT_LABEL: Record<SortKey, string> = {
  relevance: "Most relevant matches",
  closest: "Closest donors",
  quantity: "Largest quantities",
  recent: "Recently published",
  condition: "Best condition",
  availability: "Earliest availability",
};

export const RADII = [5, 10, 25, 50, 100, 200] as const;

export const AVAILABILITY_FILTERS = ["now", "week", "month", "flexible"] as const;
