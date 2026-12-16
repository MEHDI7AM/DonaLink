/**
 * Create (or promote) an administrator.
 *
 *   npm run admin:create -- you@example.org "A long passphrase" "Your Name"
 *
 * The password can also come from the ADMIN_PASSWORD environment variable so it stays out of shell history.
 * Running it again for an existing e-mail resets that account's password and makes it an administrator.
 */
import { hashPassword, checkPasswordStrength } from "../src/lib/auth/password";
import { limits } from "../src/lib/env";
import { query } from "../src/lib/db";

const [email, passwordArg, nameArg] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD || passwordArg;
if (!email || !email.includes("@") || !password) {
  console.error('Usage: npm run admin:create -- <email> <password> ["Full name"]   (or set ADMIN_PASSWORD)');
  process.exit(1);
}
const check = checkPasswordStrength(password, limits.passwordMinLength);
if (!check.ok) {
  console.error(`Password rejected: ${check.error}`);
  process.exit(1);
}

const hash = await hashPassword(password);
const rows = await query<{ id: string }>(
  `INSERT INTO users (email, password_hash, full_name, role)
   VALUES (lower($1), $2, $3, 'admin')
   ON CONFLICT (lower(email)) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'admin', status = 'active'
   RETURNING id`,
  [email, hash, nameArg || "Administrator"],
);
await query("DELETE FROM sessions WHERE user_id = $1", [rows[0].id]);
console.log(`Administrator ready: ${email.toLowerCase()}`);
process.exit(0);
