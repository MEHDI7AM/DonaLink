"use client";

import clsx from "clsx";
import { useState, useTransition } from "react";
import { toggleSaveAction } from "@/actions/saved";
import { Icon } from "./icons";

export function SaveButton({ donationId, saved: initial, variant = "icon" }: { donationId: string; saved: boolean; variant?: "icon" | "full" }) {
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={saved}
      aria-label={saved ? "Remove from saved donations" : "Save this donation"}
      onClick={() => {
        setSaved((s) => !s); // optimistic
        start(async () => {
          try {
            const r = await toggleSaveAction(donationId);
            setSaved(r.saved);
          } catch {
            setSaved((s) => !s);
          }
        });
      }}
      className={clsx(
        variant === "icon"
          ? "grid size-10 place-items-center rounded-full bg-white/95 shadow ring-1 ring-sand-200 hover:bg-white"
          : "btn-secondary",
        saved ? "text-brand-700" : "text-sand-600",
      )}
    >
      <Icon name={saved ? "bookmark-check" : "bookmark"} className="size-5" />
      {variant === "full" && <span>{saved ? "Saved" : "Save for later"}</span>}
    </button>
  );
}
