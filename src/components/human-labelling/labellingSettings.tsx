"use client";

import React, { useState } from "react";
import { toast } from "sonner";
import { Select } from "@/components/ui/Select";
import { useActiveOrgUuid, useOrganizations } from "@/hooks";
import {
  workspaceLabellingDefaults,
  type LabellingDefaults,
  type ReasoningMode,
} from "@/lib/orgs";
import { parseBackendErrorMessage } from "@/lib/parseBackendError";

/** The words each setting is shown with, on the Settings tab of Human
 *  alignment and in the Assign annotators window. */
export const COMMENTS_SETTING = {
  label: "Let annotators leave a comment on each item",
  help: "Yes shows a box where annotators can write notes about the item. No removes the box.",
};
export const SCORES_SETTING = {
  label: "Show the scores for rating-style label options",
  help: "Whether labellers should be shown the corresponding score for each option for rating-style labels",
};
export const REASONING_SETTING = {
  label: "Let annotators add reasoning",
  help: "Whether you want annotators to give a reasoning for their scores",
};

const REASONING_OPTIONS: { value: ReasoningMode; label: string }[] = [
  { value: "optional", label: "Optional" },
  { value: "required", label: "Required" },
  { value: "hidden", label: "Do not show" },
];

const REASONING_TONES: Record<ReasoningMode, string> = {
  required:
    "bg-amber-500/10! border-amber-500/40! text-amber-800! dark:text-amber-300! focus:ring-amber-500/40!",
  optional:
    "bg-emerald-500/10! border-emerald-500/40! text-emerald-800! dark:text-emerald-300! focus:ring-emerald-500/40!",
  hidden:
    "bg-slate-500/10! border-slate-500/40! text-slate-800! dark:text-slate-300! focus:ring-slate-500/40!",
};

export function ReasoningSelect({
  value,
  onChange,
  ...rest
}: {
  value: ReasoningMode;
  onChange: (value: ReasoningMode) => void;
  "aria-label": string;
}) {
  return (
    <Select
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value as ReasoningMode)}
      className={`cursor-pointer disabled:cursor-not-allowed ${REASONING_TONES[value]}`}
      wrapperClassName="w-36 shrink-0"
    >
      {REASONING_OPTIONS.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </Select>
  );
}

/** The Yes and No of one setting. */
export function YesNo({
  name,
  value,
  onChange,
  className = "",
}: {
  name: string;
  value: boolean;
  onChange: (value: boolean) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      {[true, false].map((option) => (
        <label
          key={String(option)}
          className="flex items-center gap-3 py-1 cursor-pointer select-none"
        >
          <input
            type="radio"
            name={name}
            checked={value === option}
            onChange={() => onChange(option)}
            className="w-4 h-4 cursor-pointer accent-foreground disabled:cursor-not-allowed disabled:opacity-50"
          />
          <span className="text-sm">{option ? "Yes" : "No"}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * This workspace's defaults for new labelling jobs, and how to change them.
 * `org` is undefined until the workspace is known, and the defaults read as
 * the ones every workspace starts with until then.
 */
export function useLabellingDefaults(accessToken: string | null | undefined) {
  const { organizations, isLoading, updateOrganization } =
    useOrganizations(accessToken);
  const [activeOrgUuid] = useActiveOrgUuid();
  const org = organizations.find((o) => o.uuid === activeOrgUuid);
  // What is being saved now, null when nothing is.
  const [saving, setSaving] = useState<Partial<LabellingDefaults> | null>(null);

  /** Saves only what it is given. `note` is a second line in the message. */
  const save = async (changes: Partial<LabellingDefaults>, note?: string) => {
    if (!org) return;
    setSaving(changes);
    try {
      await updateOrganization(org.uuid, {
        settings: { labelling_jobs: changes },
      });
      toast.success("Settings updated", { description: note });
    } catch (err) {
      toast.error(
        parseBackendErrorMessage(err, "Failed to update the settings"),
      );
    } finally {
      setSaving(null);
    }
  };

  return {
    org,
    isLoading,
    defaults: workspaceLabellingDefaults(org),
    saving,
    save,
  };
}
