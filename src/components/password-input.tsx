"use client";

import { useState } from "react";
import { Icon } from "./icons";

export function PasswordInput({
  name = "password", autoComplete = "current-password", minLength, placeholder, "aria-describedby": describedBy, "aria-invalid": invalid,
}: { name?: string; autoComplete?: string; minLength?: number; placeholder?: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input
        id={name}
        name={name}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        minLength={minLength}
        placeholder={placeholder}
        required
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className="field pr-24"
      />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        className="absolute inset-y-0 right-1 my-1 inline-flex items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50"
        aria-pressed={show}
      >
        <Icon name={show ? "eye-off" : "eye"} className="size-4" />
        {show ? "Hide" : "Show"}
      </button>
    </div>
  );
}
