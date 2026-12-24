"use client";

import React from "react";
import { ErrorNote } from "@/components/ui";
import { LoadingState } from "@/components/ui/LoadingState";
import { useAccessToken } from "@/hooks";
import {
  COMMENTS_SETTING,
  REASONING_SETTING,
  ReasoningSelect,
  SCORES_SETTING,
  YesNo,
  useLabellingDefaults,
} from "./labellingSettings";

function SettingRow({
  label,
  help,
  disabled,
  children,
}: {
  label: string;
  help: string;
  disabled: boolean;
  children: React.ReactNode;
}) {
  return (
    <fieldset
      aria-label={label}
      disabled={disabled}
      className="min-w-0 border-b border-border py-4"
    >
      {/* The row is a div because some browsers do not lay out a fieldset
          itself as a flex box. */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 md:gap-8">
        <div>
          <h2 className="text-base font-semibold">{label}</h2>
          <p className="text-sm text-muted-foreground mt-0.5">{help}</p>
        </div>
        {children}
      </div>
    </fieldset>
  );
}

/**
 * The Settings tab of Human alignment: what a new labelling job starts with in
 * this workspace. Each change saves at once, and one that does not save goes
 * back to what was there.
 */
export function LabellingDefaultsSection() {
  const { org, isLoading, defaults, saving, save } =
    useLabellingDefaults(useAccessToken());

  if (!org) {
    return isLoading ? (
      <LoadingState />
    ) : (
      <ErrorNote>Failed to load the settings</ErrorNote>
    );
  }

  const shown = { ...defaults, ...saving };
  const disabled = saving !== null;

  return (
    <div className="max-w-4xl">
      <p className="text-sm text-muted-foreground mb-2">
        The default settings for a new labelling job. Every setting can be
        customised for a new job when it is created.
      </p>
      <SettingRow {...COMMENTS_SETTING} disabled={disabled}>
        <YesNo
          name="default-comments"
          className="flex gap-6 shrink-0"
          value={shown.comments_enabled}
          onChange={(v) => save({ comments_enabled: v })}
        />
      </SettingRow>
      <SettingRow {...SCORES_SETTING} disabled={disabled}>
        <YesNo
          name="default-rating-scores"
          className="flex gap-6 shrink-0"
          value={shown.show_rating_scores}
          onChange={(v) => save({ show_rating_scores: v })}
        />
      </SettingRow>
      <SettingRow {...REASONING_SETTING} disabled={disabled}>
        <ReasoningSelect
          aria-label={REASONING_SETTING.label}
          value={shown.reasoning_mode}
          onChange={(v) => save({ reasoning_mode: v })}
        />
      </SettingRow>
    </div>
  );
}
