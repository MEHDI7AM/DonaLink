"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth/session";
import { bool, fail, intOrNull, str, strOrNull, succeed, type ActionState } from "@/lib/action-types";
import { audit, saveSettings } from "@/lib/admin";
import { AdminError, decideVerification, handleReport, moderateDonation, setUserStatus, type DonationDecision, type ReportDecision, type VerificationDecision } from "@/lib/moderation";
import {
  deleteCategory, deleteQuestion, FieldError, parseOptions, saveCategory, saveQuestion, setCategoryActive, setQuestionActive,
} from "@/lib/category-admin";
import type { QuestionType } from "@/lib/categories";

/** Every admin action re-checks the role on the server; the layout redirect alone is never relied on. */
async function run(fn: (adminId: string) => Promise<string | void>, paths: string[]): Promise<ActionState> {
  const admin = await requireAdmin();
  try {
    const msg = await fn(admin.id);
    for (const p of paths) revalidatePath(p);
    revalidatePath("/admin");
    return succeed(typeof msg === "string" ? msg : undefined);
  } catch (err) {
    if (err instanceof FieldError) return fail("Please check the highlighted fields.", { [err.field]: err.message });
    if (err instanceof AdminError) return fail(err.message);
    throw err;
  }
}

const oneOf = <T extends string>(v: string, allowed: readonly T[]): T | null => ((allowed as readonly string[]).includes(v) ? (v as T) : null);

// ------------------------------------------------------------------ organisations
export async function verifyOrganizationAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const decision = oneOf(str(fd, "decision", 10), ["verify", "reject", "reset"] as const);
  if (!decision) return fail("Unknown decision.");
  return run(async (adminId) => {
    await decideVerification(adminId, str(fd, "id", 64), decision as VerificationDecision, str(fd, "note", 500));
    return decision === "verify" ? "Organization verified. They were notified." : decision === "reject" ? "Verification declined. They were notified." : "Verification reset.";
  }, ["/admin/organizations"]);
}

// ------------------------------------------------------------------ users
export async function setUserStatusAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const status = oneOf(str(fd, "status", 12), ["active", "suspended"] as const);
  if (!status) return fail("Unknown status.");
  return run(async (adminId) => {
    await setUserStatus(adminId, str(fd, "id", 64), status);
    return status === "suspended" ? "Account suspended and signed out everywhere." : "Account reactivated.";
  }, ["/admin/users"]);
}

// ------------------------------------------------------------------ donations
export async function moderateDonationAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const decision = oneOf(str(fd, "decision", 10), ["approve", "remove", "restore"] as const);
  if (!decision) return fail("Unknown decision.");
  return run(async (adminId) => {
    const r = await moderateDonation(adminId, str(fd, "id", 64), decision as DonationDecision, str(fd, "note", 500));
    if (decision === "approve") return "Donation approved and published.";
    if (decision === "restore") return "Donation restored.";
    return r.cancelledRequests > 0 ? `Donation removed. ${r.cancelledRequests} open request(s) were cancelled.` : "Donation removed.";
  }, ["/admin/donations", "/admin/reports", "/discover"]);
}

// ------------------------------------------------------------------ reports
export async function handleReportAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const decision = oneOf(str(fd, "decision", 10), ["reviewing", "resolved", "dismissed"] as const);
  if (!decision) return fail("Unknown decision.");
  return run(async (adminId) => {
    await handleReport(adminId, str(fd, "id", 64), decision as ReportDecision, str(fd, "note", 1000));
    return decision === "reviewing" ? "Marked as under review." : decision === "resolved" ? "Report resolved." : "Report dismissed.";
  }, ["/admin/reports"]);
}

// ------------------------------------------------------------------ settings
export async function saveSettingsAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const siteName = str(fd, "siteName", 60);
  if (siteName.length < 2) return fail("Please check the highlighted fields.", { siteName: "Enter a site name (at least 2 characters)." });
  return run(async (adminId) => {
    const next = { requireModeration: bool(fd, "requireModeration"), requireVerifiedRecipients: bool(fd, "requireVerifiedRecipients"), siteName };
    await saveSettings(next);
    await audit(adminId, "settings.update", "settings", null, next);
    return "Settings saved.";
  }, ["/admin/settings"]);
}

// ------------------------------------------------------------------ categories
export async function saveCategoryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (adminId) => {
    const id = strOrNull(fd, "id", 64) ?? undefined;
    await saveCategory(adminId, {
      id, parentId: strOrNull(fd, "parentId", 64), name: str(fd, "name", 80), slug: str(fd, "slug", 60),
      description: str(fd, "description", 300), icon: str(fd, "icon", 40), sortOrder: intOrNull(fd, "sortOrder") ?? 0,
    });
    return id ? "Category updated." : "Category created.";
  }, ["/admin/categories", "/discover", "/my-donations/new"]);
}

export async function setCategoryActiveAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const active = str(fd, "active", 5) === "true";
  return run(async (adminId) => {
    await setCategoryActive(adminId, str(fd, "id", 64), active);
    return active ? "Category shown again." : "Category hidden (and its sub-categories).";
  }, ["/admin/categories", "/discover"]);
}

export async function deleteCategoryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (adminId) => {
    await deleteCategory(adminId, str(fd, "id", 64));
    return "Category deleted.";
  }, ["/admin/categories"]);
}

export async function saveQuestionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const type = oneOf(str(fd, "type", 12), ["text", "textarea", "number", "boolean", "select", "multiselect"] as const);
  if (!type) return fail("Please check the highlighted fields.", { type: "Choose an answer type." });
  return run(async (adminId) => {
    const id = strOrNull(fd, "id", 64) ?? undefined;
    await saveQuestion(adminId, {
      id, categoryId: str(fd, "categoryId", 64), key: str(fd, "key", 50), label: str(fd, "label", 120), helpText: str(fd, "helpText", 300),
      type: type as QuestionType, options: parseOptions(String(fd.get("options") ?? "").slice(0, 3000)), required: bool(fd, "required"),
      sortOrder: intOrNull(fd, "sortOrder") ?? 0,
    });
    return id ? "Question updated." : "Question added.";
  }, ["/admin/categories", "/my-donations/new"]);
}

export async function setQuestionActiveAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const active = str(fd, "active", 5) === "true";
  return run(async (adminId) => {
    await setQuestionActive(adminId, str(fd, "id", 64), active);
    return active ? "Question shown." : "Question hidden.";
  }, ["/admin/categories"]);
}

export async function deleteQuestionAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (adminId) => {
    await deleteQuestion(adminId, str(fd, "id", 64));
    return "Question deleted.";
  }, ["/admin/categories"]);
}
