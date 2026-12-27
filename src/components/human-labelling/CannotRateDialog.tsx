"use client";

import { useState } from "react";
import { AutoGrowTextarea, ErrorNote } from "@/components/ui";
import { useDialogNavKeys } from "@/hooks/useDialogNavKeys";
import { FlagIcon } from "./CannotRateCard";

/** The box for why an item cannot be rated. */
export function CannotRateReasoning({
  value,
  onChange,
  missing,
  phone = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Left empty when the labeller submitted. */
  missing: boolean;
  phone?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <label className="block text-sm font-medium text-foreground">
      Reasoning
      <AutoGrowTextarea
        autoFocus={autoFocus}
        rows={3}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Explain why this item cannot be rated"
        aria-invalid={missing}
        className={`mt-1.5 w-full rounded-md border bg-background px-3 py-2 font-normal resize-none focus:outline-none focus:ring-2 focus:ring-foreground/20 ${
          missing ? "border-red-500" : "border-border"
        } ${phone ? "text-[15px]" : "text-sm"}`}
      />
      {missing && (
        <span className="mt-1.5 block text-xs font-normal text-red-600 dark:text-red-400">
          Add your reasoning
        </span>
      )}
    </label>
  );
}

/** Asks why the item cannot be rated, and submits it. */
export function CannotRateDialog({
  onClose,
  onSubmit,
  submitting,
  error,
}: {
  onClose: () => void;
  onSubmit: (reason: string) => void;
  submitting: boolean;
  error: string | null;
}) {
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  const close = () => {
    if (!submitting) onClose();
  };
  useDialogNavKeys({ isOpen: true, onClose: close });

  return (
    // Near the top on a phone, so the keyboard does not cover it.
    <div
      className="fixed inset-0 z-50 flex items-start md:items-center justify-center bg-black/50 px-4 pt-24 md:pt-4 pb-4"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cannot rate this item"
        className="bg-background border border-border rounded-xl w-full max-w-md shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-4 flex items-center gap-2 text-base font-semibold text-red-700 dark:text-red-400">
          <FlagIcon className="w-[18px] h-[18px] shrink-0" />
          Cannot rate this item
        </h3>
        <CannotRateReasoning
          autoFocus
          value={reason}
          onChange={(value) => {
            setReason(value);
            setMissing(false);
          }}
          missing={missing}
        />
        {error && <ErrorNote className="mt-3">{error}</ErrorNote>}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={close}
            disabled={submitting}
            className="h-9 px-4 rounded-md text-sm font-medium border border-border bg-background dark:bg-muted hover:bg-muted/50 dark:hover:bg-accent transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() =>
              reason.trim() ? onSubmit(reason) : setMissing(true)
            }
            className="h-9 px-4 rounded-md text-sm font-medium bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "Saving..." : "Submit & Next"}
          </button>
        </div>
      </div>
    </div>
  );
}
