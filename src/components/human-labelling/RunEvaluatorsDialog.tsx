"use client";

import { useEffect, useMemo, useState } from "react";
import { useHideFloatingButton } from "@/components/AppLayout";
import { Tooltip } from "@/components/Tooltip";
import { useIsNameClipped } from "@/hooks/useIsNameClipped";
import { SingleSelectPicker } from "@/components/SingleSelectPicker";
import { apiClient } from "@/lib/api";
import { liveVersionOf } from "@/lib/evaluatorVersions";
import { evaluatorFitsItem } from "@/lib/labellingItem";

type LinkedEvaluator = {
  uuid: string;
  name: string;
  evaluator_type?: string | null;
};

type EvaluatorVersion = {
  uuid: string;
  version_number: number;
};

type EvaluatorDetail = {
  uuid: string;
  live_version_id: string | null;
  // Index into `versions[]` for the live version. Replaces the
  // previously flattened `live_version` blob.
  live_version_index: number | null;
  versions?: EvaluatorVersion[];
};

export type RunEvaluatorsSelection = {
  evaluator_id: string;
  evaluator_version_id: string;
};

function parseApiError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const match = err.message.match(/Request failed: \d+ - (.+)$/);
  if (match) {
    try {
      const parsed = JSON.parse(match[1]);
      if (parsed && typeof parsed.detail === "string") return parsed.detail;
    } catch {
      // not JSON
    }
    return match[1];
  }
  return err.message || fallback;
}

type EvaluatorVersionInfo = {
  versions: EvaluatorVersion[];
  liveVersionId: string | null;
};

type RunEvaluatorsDialogProps = {
  isOpen: boolean;
  accessToken: string;
  /** Task uuid — used to fetch every linked evaluator (with versions and
   * live_version) in one request via
   * `GET /annotation-tasks/{taskUuid}/evaluators`. */
  taskUuid: string;
  evaluators: LinkedEvaluator[];
  /** The items the run is for, to say how many no ticked evaluator fits. */
  items?: { is_tool_call?: boolean }[];
  submitting: boolean;
  submitError: string | null;
  onClose: () => void;
  onConfirm: (selections: RunEvaluatorsSelection[]) => void | Promise<void>;
};

/**
 * The evaluator's name, cut to fit the row. The whole of it goes on hover only
 * when it is actually cut off: repeating a readable name covers the row below
 * and says nothing.
 */
function EvaluatorName({ name }: { name: string }) {
  const { ref, clipped } = useIsNameClipped(name);
  const label = (
    <span ref={ref} className="block text-sm font-medium truncate">
      {name}
    </span>
  );
  return clipped ? (
    <Tooltip content={name} onPhoneTap="openRow">
      {label}
    </Tooltip>
  ) : (
    label
  );
}

export function VersionLabel({
  version,
  liveVersionId,
}: {
  version: EvaluatorVersion;
  liveVersionId: string | null;
}) {
  const isLive = version.uuid === liveVersionId;
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0">
      <span className="truncate">v{version.version_number}</span>
      {isLive && (
        <span className="inline-flex items-center text-[10px] font-semibold px-1.5 py-0.5 rounded bg-green-500/10 text-green-600 dark:text-green-400 leading-none flex-shrink-0">
          Live
        </span>
      )}
    </span>
  );
}

export function RunEvaluatorsDialog({
  isOpen,
  accessToken,
  taskUuid,
  evaluators,
  items = [],
  submitting,
  submitError,
  onClose,
  onConfirm,
}: RunEvaluatorsDialogProps) {
  useHideFloatingButton(isOpen);

  // evaluator_uuid -> versions + live id
  const [info, setInfo] = useState<Record<string, EvaluatorVersionInfo>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // evaluator_uuid -> picked (default true)
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  // evaluator_uuid -> chosen version uuid (defaults to live)
  const [chosenVersion, setChosenVersion] = useState<Record<string, string>>(
    {},
  );

  // The parent rebuilds the `evaluators` array on every render, so we
  // depend on a stable string key derived from the actual UUIDs. Without
  // this, parent re-renders during the dialog's lifetime (e.g. submit
  // sets `submitting=true`) would re-fire the effect and wipe the user's
  // picks/version selections back to defaults.
  const evaluatorIdsKey = evaluators
    .map((e) => e.uuid)
    .slice()
    .sort()
    .join(",");

  useEffect(() => {
    if (!isOpen) return;
    setLoadError(null);
    setPicked(Object.fromEntries(evaluators.map((e) => [e.uuid, true])));
    setChosenVersion({});
    if (!taskUuid) return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        // Single task-level call returns every linked evaluator as a full
        // EvaluatorDetailResponse (versions[] + live_version[_id]). Replaces
        // the previous N-parallel `/evaluators/{uuid}` fan-out.
        const all = await apiClient<EvaluatorDetail[]>(
          `/annotation-tasks/${taskUuid}/evaluators`,
          accessToken,
        );
        if (cancelled) return;
        const next: Record<string, EvaluatorVersionInfo> = {};
        const initialChosen: Record<string, string> = {};
        for (const data of all) {
          // Resolve the live version BEFORE sorting so we hit the
          // backend's `live_version_index` (an offset into the
          // unsorted `versions[]`).
          const liveVersion = liveVersionOf(data);
          const versions = data.versions ? [...data.versions] : [];
          versions.sort((a, b) => b.version_number - a.version_number);
          const liveVersionId =
            data.live_version_id ?? liveVersion?.uuid ?? null;
          next[data.uuid] = { versions, liveVersionId };
          const fallback = liveVersionId ?? versions[0]?.uuid ?? null;
          if (fallback) initialChosen[data.uuid] = fallback;
        }
        setInfo(next);
        setChosenVersion(initialChosen);
      } catch (err) {
        if (!cancelled)
          setLoadError(parseApiError(err, "Failed to load evaluator versions"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
    // `evaluators` is intentionally excluded — we re-key on the stable
    // `evaluatorIdsKey` instead. Including the array reference would
    // re-fire the effect on every parent render and wipe state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, accessToken, taskUuid, evaluatorIdsKey]);

  const pickedCount = useMemo(
    () => Object.values(picked).filter(Boolean).length,
    [picked],
  );

  if (!isOpen) return null;

  const togglePicked = (id: string) => {
    setPicked((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allPicked =
    evaluators.length > 0 && evaluators.every((e) => picked[e.uuid]);
  const somePicked = pickedCount > 0 && !allPicked;
  // Anything picked (all or just some) → clearing is the useful action.
  const toggleSelectAll = () => {
    const next: Record<string, boolean> = {};
    const target = pickedCount === 0;
    for (const e of evaluators) next[e.uuid] = target;
    setPicked(next);
  };

  // The backend leaves these out of the run.
  const unfittedCount = items.filter(
    (it) =>
      !evaluators.some(
        (e) =>
          picked[e.uuid] &&
          evaluatorFitsItem(e.evaluator_type, it.is_tool_call === true),
      ),
  ).length;
  const nothingFits = items.length > 0 && unfittedCount === items.length;

  const handleConfirm = async () => {
    if (pickedCount === 0 || nothingFits || submitting) return;
    const selections: RunEvaluatorsSelection[] = [];
    for (const e of evaluators) {
      if (!picked[e.uuid]) continue;
      const versionId = chosenVersion[e.uuid];
      if (!versionId) continue;
      selections.push({
        evaluator_id: e.uuid,
        evaluator_version_id: versionId,
      });
    }
    if (selections.length === 0) return;
    await onConfirm(selections);
  };

  const subtitle =
    "Decide which evaluators to run and which versions to use for each";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={() => {
        if (!submitting) onClose();
      }}
    >
      <div
        className="bg-background border border-border rounded-xl shadow-2xl w-full max-w-lg flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold">Run evaluators</h2>
            <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div className="p-4 md:p-6 space-y-2 overflow-y-auto">
          {loading ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <svg
                className="w-4 h-4 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              Loading evaluator versions
            </div>
          ) : loadError ? (
            <p className="text-sm text-red-500">{loadError}</p>
          ) : evaluators.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No evaluators are linked to this task.
            </p>
          ) : (
            <>
              {evaluators.length > 1 && (
                <label className="flex items-center gap-3 px-3 py-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allPicked}
                    ref={(el) => {
                      if (el) el.indeterminate = somePicked;
                    }}
                    onChange={toggleSelectAll}
                    aria-label={
                      pickedCount > 0
                        ? "Unselect all evaluators"
                        : "Select all evaluators"
                    }
                    className="w-4 h-4 cursor-pointer accent-foreground"
                  />
                  <span className="text-xs font-medium text-muted-foreground">
                    {pickedCount > 0 ? "Unselect all" : "Select all"}
                  </span>
                </label>
              )}
              {evaluators.map((ev) => {
                const evInfo = info[ev.uuid];
                const versions = evInfo?.versions ?? [];
                const liveVersionId = evInfo?.liveVersionId ?? null;
                const isPicked = !!picked[ev.uuid];
                const value =
                  chosenVersion[ev.uuid] ??
                  liveVersionId ??
                  versions[0]?.uuid ??
                  "";
                return (
                  // Plain clickable surface — the real interactive
                  // controls (checkbox + version picker) are inside, so
                  // this wrapper isn't an ARIA "button". Clicking it
                  // toggles the checkbox via its native label-like
                  // behaviour; keyboard users use the inner controls
                  // directly.
                  <div
                    key={ev.uuid}
                    onClick={() => togglePicked(ev.uuid)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-md border transition-colors cursor-pointer hover:bg-muted/30 ${
                      isPicked
                        ? "border-border bg-background"
                        : "border-border bg-muted/20 opacity-60"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isPicked}
                      onChange={() => togglePicked(ev.uuid)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Pick ${ev.name}`}
                      className="w-4 h-4 cursor-pointer accent-foreground"
                    />
                    <div className="flex-1 min-w-0">
                      <EvaluatorName name={ev.name} />
                    </div>
                    {versions.length === 0 ? (
                      <span className="text-xs text-muted-foreground">
                        No versions
                      </span>
                    ) : (
                      <div onClick={(e) => e.stopPropagation()}>
                        <SingleSelectPicker<EvaluatorVersion>
                          items={versions}
                          selectedId={value}
                          onSelect={(v) =>
                            setChosenVersion((prev) => ({
                              ...prev,
                              [ev.uuid]: v.uuid,
                            }))
                          }
                          getId={(v) => v.uuid}
                          disabled={!isPicked}
                          ariaLabel={`Version for ${ev.name}`}
                          placeholder="Select version"
                          className="w-36 shrink-0"
                          compact
                          renderTrigger={(v) =>
                            v ? (
                              <VersionLabel
                                version={v}
                                liveVersionId={liveVersionId}
                              />
                            ) : (
                              ""
                            )
                          }
                          renderOption={(v, isSel) => (
                            <>
                              <VersionLabel
                                version={v}
                                liveVersionId={liveVersionId}
                              />
                              {isSel && (
                                <svg
                                  className="w-4 h-4 text-foreground flex-shrink-0"
                                  fill="none"
                                  viewBox="0 0 24 24"
                                  stroke="currentColor"
                                  strokeWidth={2}
                                >
                                  <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M4.5 12.75l6 6 9-13.5"
                                  />
                                </svg>
                              )}
                            </>
                          )}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </>
          )}
          {pickedCount > 0 && unfittedCount > 0 && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-foreground">
              {nothingFits
                ? "None of the chosen items fit the ticked evaluators"
                : unfittedCount === 1
                  ? "1 of the chosen items fits none of the ticked evaluators, so it will be left out of this run"
                  : `${unfittedCount} of the chosen items fit none of the ticked evaluators, so they will be left out of this run`}
            </div>
          )}
          {submitError && <p className="text-sm text-red-500">{submitError}</p>}
        </div>
        <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            disabled={submitting}
            className="h-10 px-4 rounded-md text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={
              pickedCount === 0 ||
              nothingFits ||
              submitting ||
              loading
            }
            className="h-10 px-4 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "Starting..." : "Run"}
          </button>
        </div>
      </div>
    </div>
  );
}
