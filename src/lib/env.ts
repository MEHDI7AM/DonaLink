/**
 * Central, validated access to environment variables. See .env.example.
 * Only read from server code — never import this in a client component.
 */
function str(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v !== undefined && v !== "") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}

function int(name: string, fallback: number): number {
  const v = process.env[name];
  if (!v) return fallback;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const env = {
  get databaseUrl() {
    return str("DATABASE_URL", "postgres://postgres@localhost:5432/donalink");
  },
  get databaseSsl() {
    return process.env.DATABASE_SSL === "true";
  },
  get appUrl() {
    return str("APP_URL", "http://localhost:3000").replace(/\/$/, "");
  },
  get isProd() {
    return process.env.NODE_ENV === "production";
  },
  /** Directory for uploaded images (local storage driver). Mount a persistent volume in production. */
  get uploadDir() {
    return str("UPLOAD_DIR", "./.data/uploads");
  },
  get smtpUrl() {
    return process.env.SMTP_URL || "";
  },
  get mailFrom() {
    return str("MAIL_FROM", "DonaLink <no-reply@donalink.local>");
  },
  /** Shown in the privacy notice: who runs this site and where people can reach them. */
  get operatorName() {
    return str("OPERATOR_NAME", "the operator of this DonaLink site");
  },
  get contactEmail() {
    return str("CONTACT_EMAIL", "contact@donalink.local");
  },
  /** Secret salt for privacy jitter and signed tokens. MUST be set in production. */
  get appSecret() {
    const v = process.env.APP_SECRET;
    if (v) return v;
    if (process.env.NODE_ENV === "production") throw new Error("APP_SECRET must be set in production");
    return "dev-only-secret-change-me";
  },
  get cronSecret() {
    return process.env.CRON_SECRET || "";
  },
  get sessionDays() {
    return int("SESSION_DAYS", 30);
  },
  get geocoderUrl() {
    return str("GEOCODER_URL", "https://api-adresse.data.gouv.fr/search/");
  },
  /** Set GEOCODER_ENABLED=false to skip the remote geocoder and use the bundled offline lookup only. */
  get geocoderEnabled() {
    return process.env.GEOCODER_ENABLED !== "false";
  },
};

export const limits = {
  maxImageBytes: 10 * 1024 * 1024,
  maxImagesPerDonation: 30,
  maxImagesPerItem: 8,
  maxItemsPerDonation: 40,
  passwordMinLength: 10,
} as const;
