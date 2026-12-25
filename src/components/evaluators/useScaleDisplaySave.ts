import { toast } from "sonner";
import { saveScaleDisplay } from "@/lib/evaluatorApi";
import {
  binaryRows,
  ratingRows,
  scaleChange,
  type ScaleRow,
} from "@/lib/evaluatorScale";
import { liveVersionOf } from "@/lib/evaluatorVersions";
import type { BinaryScaleEntryLike } from "@/lib/binaryLabels";
import { parseBackendErrorMessage } from "@/lib/parseBackendError";
import { reportError } from "@/lib/reportError";

type Version = {
  uuid: string;
  judge_model?: string | null;
  system_prompt?: string | null;
  output_config?: { scale?: BinaryScaleEntryLike[] | null } | null;
  variables?: { name: string; description?: string | null }[] | null;
};

/**
 * Order and colours do not change what the evaluator judges, so an edit to
 * only those is written on the current version instead of making a new one.
 * `onlyDisplayChanged` says whether the form holds such an edit, and `save`
 * writes it.
 */
export function useScaleDisplaySave<V extends Version>({
  evaluator,
  base,
  form,
  accessToken,
  setSaving,
  onSaved,
}: {
  evaluator: {
    uuid: string;
    output_type: "binary" | "rating";
    live_version_index?: number | null;
    versions?: V[];
  } | null;
  /** The version the form was filled in from. */
  base: V | null;
  form: {
    judgeModelId: string | undefined;
    systemPrompt: string;
    variableDescriptions: Record<string, string>;
    rows: readonly ScaleRow[];
  };
  accessToken: string | null;
  setSaving: (saving: boolean) => void;
  /** Called with the evaluator's versions as they are after the save. */
  onSaved: (versions: V[]) => void;
}) {
  const toRows = evaluator?.output_type === "rating" ? ratingRows : binaryRows;
  const onlyDisplayChanged =
    !!base &&
    base.uuid === liveVersionOf(evaluator)?.uuid &&
    (form.judgeModelId ?? "") === (base.judge_model ?? "") &&
    form.systemPrompt.trim() === (base.system_prompt ?? "").trim() &&
    (base.variables ?? []).every(
      (v) =>
        (form.variableDescriptions[v.name] ?? "").trim() ===
        (v.description ?? "").trim(),
    ) &&
    scaleChange(toRows(base.output_config?.scale), form.rows) === "display";

  const save = async () => {
    if (!accessToken || !evaluator || !base) return;
    setSaving(true);
    try {
      const saved = await saveScaleDisplay(
        evaluator.uuid,
        base.uuid,
        form.rows,
        accessToken,
      );
      onSaved(
        (evaluator.versions ?? []).map((v) =>
          v.uuid === base.uuid
            ? { ...v, output_config: saved.output_config }
            : v,
        ),
      );
    } catch (err) {
      reportError("Error saving the order and colours:", err);
      toast.error(
        parseBackendErrorMessage(
          err,
          "Could not save the order and colours. Try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  return { onlyDisplayChanged, save };
}
