"use client";

import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useHideFloatingButton } from "@/components/AppLayout";
import { useDialogNavKeys } from "@/hooks/useDialogNavKeys";
import { InfoNote } from "@/components/ui/InfoNote";
import { CheckboxInput } from "@/components/ui/SelectCheckbox";
import { useActiveOrgUuid, useOrganizations } from "@/hooks/useOrganizations";
import { apiClient } from "@/lib/api";
import {
  welcomeForm,
  welcomeToSave,
  type WelcomeForm,
} from "@/lib/branding";
import { Link } from "@/lib/nav";
import type { LabellingJobKind } from "@/lib/onboarding/tours/labellingJob";
import { workspacePrimaryColour, workspaceWelcome } from "@/lib/orgs";
import { parseBackendErrorMessage } from "@/lib/parseBackendError";
import { standardWelcome } from "./LabellingJobIntro";
import { WelcomeSettingsFields } from "./WelcomeSettingsFields";

/** A task's own welcome window. Null means "the same as the workspace". */
export type TaskWelcomeValues = ReturnType<typeof welcomeToSave>;

/** Where "Do not ask again for this task" is kept in the browser, per task. */
export const skipQuestionKey = (taskUuid: string) =>
  `calibrate:skip-welcome-defaults-question:${taskUuid}`;

function skipsQuestion(taskUuid: string): boolean {
  try {
    return localStorage.getItem(skipQuestionKey(taskUuid)) === "1";
  } catch {
    return false;
  }
}

function rememberSkip(taskUuid: string): void {
  try {
    localStorage.setItem(skipQuestionKey(taskUuid), "1");
  } catch {
    // Storage turned off: the question is asked again next time.
  }
}

const FOLLOW_WORKSPACE: TaskWelcomeValues = {
  welcome_heading: null,
  welcome_description: null,
  show_example_image: null,
};

/**
 * The Settings tab of a labelling task: the welcome window its jobs open on.
 * Returns the tab's content and the Save button for the page header, which
 * sit in different places on the page but share one form.
 */
export function useTaskWelcomeSettings({
  task,
  accessToken,
  onSaved,
}: {
  task: {
    uuid: string;
    name: string;
    type?: string;
    settings?: Partial<TaskWelcomeValues> | null;
  } | null;
  accessToken: string | null;
  /** Reads the task again. */
  onSaved: () => Promise<void>;
}): { saveButton: ReactNode; content: ReactNode } {
  const { organizations, updateOrganization } = useOrganizations(accessToken);
  const [activeUuid] = useActiveOrgUuid();
  const workspace = organizations.find((o) => o.uuid === activeUuid);
  // Null until someone changes a field, so the boxes follow the saved values.
  const [draft, setDraft] = useState<WelcomeForm | null>(null);
  const [saving, setSaving] = useState(false);
  // The form just saved, while the window asking about the workspace is open.
  const [asking, setAsking] = useState<WelcomeForm | null>(null);
  const [dontAsk, setDontAsk] = useState(false);
  const [updating, setUpdating] = useState(false);
  useHideFloatingButton(asking !== null);

  const kind = (task?.type ?? "llm") as LabellingJobKind;
  const standard = standardWelcome(kind);
  const base = welcomeForm(workspaceWelcome(workspace), standard);
  const saved = welcomeForm(task?.settings ?? {}, base);
  const form = draft ?? saved;
  const changed = JSON.stringify(form) !== JSON.stringify(saved);

  const putSettings = (settings: TaskWelcomeValues) =>
    apiClient(`/annotation-tasks/${task!.uuid}`, accessToken!, {
      method: "PUT",
      body: { settings },
    });

  const save = async () => {
    setSaving(true);
    try {
      const values = welcomeToSave(form, base);
      await putSettings(values);
      await onSaved();
      setDraft(null);
      toast.success("Task settings saved");
      const differs = Object.values(values).some((v) => v !== null);
      if (differs && workspace && !skipsQuestion(task!.uuid)) {
        setDontAsk(false);
        setAsking(form);
      }
    } catch (err) {
      toast.error(parseBackendErrorMessage(err, "Failed to save the settings"));
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (updating) return;
    if (dontAsk && task) rememberSkip(task.uuid);
    setAsking(null);
  };

  const update = async () => {
    if (!asking || !workspace) return;
    setUpdating(true);
    try {
      await updateOrganization(workspace.uuid, {
        settings: {
          labelling_jobs: {
            ...welcomeToSave(asking, standard),
            show_example_image: asking.showExampleImage,
          },
        },
      });
      await putSettings(FOLLOW_WORKSPACE);
      await onSaved();
      if (dontAsk && task) rememberSkip(task.uuid);
      setAsking(null);
      toast.success("Settings updated");
    } catch (err) {
      toast.error(
        parseBackendErrorMessage(err, "Failed to update the default settings"),
      );
    } finally {
      setUpdating(false);
    }
  };

  useDialogNavKeys({ isOpen: asking !== null, onClose: close });

  if (!task || !accessToken) return { saveButton: null, content: null };

  const saveButton = (
    <button
      onClick={save}
      disabled={!changed || saving}
      className="h-9 px-3 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      {saving ? "Saving..." : "Save"}
    </button>
  );

  const content = (
    <section>
      <h2 className="text-lg font-semibold">Welcome window</h2>
      <p className="text-sm text-muted-foreground">
        Customise how an annotator sees the labelling jobs of this task
      </p>
      <InfoNote className="max-w-2xl mt-3">
        <span>
          The logo and primary colour can only be changed in the{" "}
          <Link
            href="/workspace-settings?tab=general"
            className="font-semibold text-blue-700 dark:text-blue-400 no-underline hover:underline"
          >
            workspace settings
          </Link>
        </span>
      </InfoNote>
      <WelcomeSettingsFields
        kind={kind}
        logoUrl={workspace?.logo_url ?? null}
        colour={workspacePrimaryColour(workspace)}
        taskName={task.name}
        value={form}
        onChange={setDraft}
      />
      {asking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div
            role="dialog"
            aria-labelledby="welcome-defaults-title"
            className="bg-background rounded-xl w-full max-w-lg p-5 md:p-6 shadow-2xl"
          >
            <h2
              id="welcome-defaults-title"
              className="text-base md:text-lg font-semibold text-foreground mb-2"
            >
              Update the default settings?
            </h2>
            <p className="text-sm md:text-base text-muted-foreground mb-4">
              Do you want to update the default settings for all labelling
              jobs to match these settings?
            </p>
            <div className="flex items-center justify-between gap-2 md:gap-3">
              <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
                <CheckboxInput
                  checked={dontAsk}
                  onChange={(e) => setDontAsk(e.target.checked)}
                />
                Do not ask again for this task
              </label>
              <div className="flex items-center gap-2 md:gap-3">
                <button
                  onClick={close}
                  disabled={updating}
                  className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Only this task
                </button>
                <button
                  onClick={update}
                  disabled={updating}
                  className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {updating ? "Updating..." : "Update"}
                </button>
              </div>
            </div>
          </div>
          <div className="absolute inset-0 -z-10" onClick={close} />
        </div>
      )}
    </section>
  );

  return { saveButton, content };
}
