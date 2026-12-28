"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useAccessToken, useOrgLimits, useOrganizations } from "@/hooks";
import { parseBackendErrorMessage } from "@/lib/parseBackendError";
import {
  workspaceDefaultMessagesPerDay,
  workspacePrimaryColour,
  workspaceRunModelsInParallel,
  workspaceWelcome,
  type Organization,
} from "@/lib/orgs";
import { welcomeForm, welcomeToSave } from "@/lib/branding";
import { overMessagesPerDayMaximum } from "@/components/chat/MessagesPerDayParts";
import { standardWelcome } from "@/components/human-labelling/LabellingJobIntro";
import { WelcomeSettingsFields } from "@/components/human-labelling/WelcomeSettingsFields";
import { RunModelsSection } from "./RunModelsSection";
import { TalkToAgentSection } from "./TalkToAgentSection";

const WELCOME_BASE = standardWelcome("llm");

const LOGO_MAX_BYTES = 5 * 1024 * 1024;
const LOGO_MIN_SIDE = 100;

const FIELD_LABEL =
  "block mb-1.5 text-sm font-medium text-foreground";

/** Everything the boxes show, as it would be read from `org`. */
function formOf(org: Organization) {
  return {
    name: org.name,
    colour: workspacePrimaryColour(org),
    welcome: welcomeForm(workspaceWelcome(org), WELCOME_BASE),
    parallel: workspaceRunModelsInParallel(org) ?? true,
    perDay: String(workspaceDefaultMessagesPerDay(org)),
  };
}

/** The width and height of an image file, or null when it cannot be read. */
function imageSize(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function RemoveButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-foreground text-background flex items-center justify-center cursor-pointer hover:opacity-90"
    >
      <svg
        aria-hidden
        className="w-3 h-3"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M6 18L18 6M6 6l12 12"
        />
      </svg>
    </button>
  );
}

/**
 * The General tab of the workspace settings: every setting on it is held here
 * and saved together by one Save button, drawn into `saveButtonTarget` (the
 * page header). Give it `key={org.uuid}` so another workspace starts fresh.
 */
export function GeneralSettings({
  org,
  saveButtonTarget,
}: {
  org: Organization;
  saveButtonTarget: HTMLElement | null;
}) {
  const accessToken = useAccessToken();
  const { updateOrganization, uploadLogo, removeLogo } =
    useOrganizations(accessToken);
  const maximum = useOrgLimits().max_chat_replies_per_day;

  // What the backend last said is saved. Held here because the workspace list
  // behind `org` only catches up once it has been read again.
  const [saved, setSaved] = useState(org);
  const [form, setForm] = useState(() => formOf(org));
  const [logoUrl, setLogoUrl] = useState(org.logo_url ?? null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const openPicker = () => fileInput.current?.click();

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const savedLogo = saved.logo_url ?? null;
  const logoChanged = logoFile !== null || logoUrl !== savedLogo;
  const isDirty =
    logoChanged || JSON.stringify(form) !== JSON.stringify(formOf(saved));
  const perDay = Number(form.perDay);
  const perDayAllowed =
    Number.isInteger(perDay) &&
    perDay >= 1 &&
    !overMessagesPerDayMaximum(perDay, maximum);
  const canSave = isDirty && !isSaving && !!form.name.trim() && perDayAllowed;

  const pickLogo = async (file: File) => {
    setLogoError(null);
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size > LOGO_MAX_BYTES
    ) {
      setLogoError("Choose a PNG or JPG that is 5 MB or smaller");
      return;
    }
    const url = URL.createObjectURL(file);
    const size = await imageSize(url);
    if (!size || size.w < LOGO_MIN_SIDE || size.h < LOGO_MIN_SIDE) {
      URL.revokeObjectURL(url);
      setLogoError("Choose a PNG or JPG that is at least 100 × 100 px");
      return;
    }
    setLogoFile(file);
    setLogoUrl(url);
  };

  const save = async () => {
    setIsSaving(true);
    try {
      let latest = saved;
      if (logoFile) {
        latest = (await uploadLogo(org.uuid, logoFile)) ?? latest;
      } else if (logoUrl === null && savedLogo !== null) {
        latest = (await removeLogo(org.uuid)) ?? latest;
      }
      if (latest !== saved) {
        // The logo is stored even if what follows fails.
        setSaved(latest);
        setLogoFile(null);
        setLogoUrl(latest.logo_url ?? null);
      }
      // Only the parts that changed are sent: a backend that does not know a
      // setting yet refuses the whole request when it is sent.
      const was = formOf(saved);
      const changed = (key: keyof typeof form) =>
        JSON.stringify(form[key]) !== JSON.stringify(was[key]);
      const welcome = welcomeToSave(form.welcome, WELCOME_BASE);
      const updated = await updateOrganization(org.uuid, {
        name: form.name.trim(),
        settings: {
          ...(changed("colour") && {
            branding: { primary_colour: form.colour },
          }),
          ...(changed("welcome") && {
            labelling_jobs: {
              welcome_heading: welcome.welcome_heading,
              welcome_description: welcome.welcome_description,
              show_example_image: form.welcome.showExampleImage,
            },
          }),
          ...(changed("parallel") && {
            model_benchmarking: { run_models_in_parallel: form.parallel },
          }),
          ...(changed("perDay") && {
            talk_to_agent: { default_messages_per_day: perDay },
          }),
        },
      });
      if (updated) {
        setSaved(updated);
        setForm(formOf(updated));
      }
      toast.success("Workspace settings saved");
    } catch (err) {
      toast.error(
        parseBackendErrorMessage(err, "Failed to save the workspace settings"),
      );
    } finally {
      setIsSaving(false);
    }
  };

  const saveButton = (
    <button
      type="button"
      onClick={() => void save()}
      disabled={!canSave}
      className="h-10 px-4 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {isSaving ? "Saving..." : "Save"}
    </button>
  );

  return (
    <div className="space-y-8">
      {saveButtonTarget && createPortal(saveButton, saveButtonTarget)}
      <div className="max-w-2xl space-y-8">
        <div className="flex gap-5 items-end">
          <div className="flex-1">
            <label htmlFor="workspace-name" className={FIELD_LABEL}>
              Name
            </label>
            <input
              id="workspace-name"
              type="text"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              className="w-full h-10 px-3 rounded-md border border-border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-foreground/10"
            />
          </div>
          <div>
            <p className={FIELD_LABEL}>Primary colour</p>
            <div className="relative w-10 h-10">
              <label
                className={`w-10 h-10 rounded-md flex items-center justify-center cursor-pointer ${
                  form.colour
                    ? "border border-border"
                    : "border border-dashed border-muted-foreground/60 text-muted-foreground"
                }`}
              >
                <input
                  type="color"
                  aria-label="Pick a primary colour"
                  value={form.colour ?? "#000000"}
                  onChange={(e) => set("colour", e.target.value)}
                  className="sr-only"
                />
                {form.colour ? (
                  <span
                    className="w-7 h-7 rounded"
                    style={{ backgroundColor: form.colour }}
                  />
                ) : (
                  <span aria-hidden className="text-lg leading-none">
                    +
                  </span>
                )}
              </label>
              {form.colour && (
                <RemoveButton
                  label="Remove primary colour"
                  onClick={() => set("colour", null)}
                />
              )}
            </div>
          </div>
        </div>

        <div>
          <p className={FIELD_LABEL}>Logo</p>
          <input
            ref={fileInput}
            type="file"
            data-testid="logo-file"
            accept="image/png,image/jpeg"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // Cleared so the same file can be picked again.
              e.target.value = "";
              if (file) void pickLogo(file);
            }}
          />
          <div className="flex items-center gap-4">
            {logoUrl ? (
              <div className="relative">
                <button
                  type="button"
                  aria-label="Replace logo"
                  onClick={openPicker}
                  className="h-14 min-w-14 px-1.5 rounded-md border border-border flex items-center justify-center cursor-pointer"
                >
                  {/* A logo is any shape: it keeps its own proportions. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logoUrl}
                    alt="Workspace logo"
                    className="h-[42px] w-auto max-w-[200px] object-contain"
                  />
                </button>
                <RemoveButton
                  label="Remove logo"
                  onClick={() => {
                    setLogoFile(null);
                    setLogoUrl(null);
                    setLogoError(null);
                  }}
                />
              </div>
            ) : (
              <button
                type="button"
                aria-label="Upload logo"
                onClick={openPicker}
                className="w-14 h-14 rounded-md border border-dashed border-muted-foreground/60 text-muted-foreground flex items-center justify-center cursor-pointer"
              >
                <svg
                  aria-hidden
                  className="w-6 h-6"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5m-13.5-9L12 3m0 0l4.5 4.5M12 3v13.5"
                  />
                </svg>
              </button>
            )}
            <div>
              <button
                type="button"
                onClick={openPicker}
                className="text-sm font-medium text-foreground underline-offset-2 hover:underline cursor-pointer"
              >
                {logoUrl ? "Replace logo" : "Upload logo"}
              </button>
              <p className="text-[13px] text-muted-foreground">
                PNG or JPG, at least 100 × 100 px, up to 5 MB
              </p>
            </div>
          </div>
          {logoError && (
            <p className="mt-1 text-[13px] text-red-500">{logoError}</p>
          )}
        </div>
      </div>

      <section>
        <h2 className="text-lg font-semibold text-foreground">
          Labelling jobs
        </h2>
        <p className="text-sm text-muted-foreground">
          Default settings for how an annotator sees a labelling job. You can
          customise them for each labelling task in its own settings
        </p>
        <WelcomeSettingsFields
          kind="llm"
          value={form.welcome}
          onChange={(welcome) => set("welcome", welcome)}
          logoUrl={logoUrl}
          colour={form.colour}
        />
      </section>

      <div className="max-w-2xl space-y-8">
        <RunModelsSection
          value={form.parallel}
          onChange={(parallel) => set("parallel", parallel)}
        />
        <TalkToAgentSection
          value={form.perDay}
          onChange={(perDay) => set("perDay", perDay)}
          maximum={maximum}
        />
      </div>
    </div>
  );
}
