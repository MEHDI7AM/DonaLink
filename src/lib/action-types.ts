/** Shape returned by every Server Action used with <ActionForm>. */
export type ActionState = {
  ok?: boolean;
  /** A page-level error ("This donation is no longer available."). */
  error?: string;
  /** A page-level success message. */
  message?: string;
  /** Per-field errors keyed by the input's name. */
  fieldErrors?: Record<string, string>;
  /** Free-form payload for the client (e.g. ids created by the action). */
  data?: Record<string, unknown>;
};

export const fail = (error: string, fieldErrors?: Record<string, string>): ActionState => ({ ok: false, error, fieldErrors });
export const succeed = (message?: string, data?: Record<string, unknown>): ActionState => ({ ok: true, message, data });

/** Read a trimmed string from FormData ("" when absent). */
export function str(fd: FormData, key: string, max = 2000): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}
export function strOrNull(fd: FormData, key: string, max = 2000): string | null {
  const v = str(fd, key, max);
  return v === "" ? null : v;
}
export function bool(fd: FormData, key: string): boolean {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1" || v === "yes";
}
export function intOrNull(fd: FormData, key: string): number | null {
  const v = str(fd, key, 20);
  if (v === "") return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}
