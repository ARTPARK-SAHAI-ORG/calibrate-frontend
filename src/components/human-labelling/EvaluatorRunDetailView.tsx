"use client";

/**
 * Shared presentational view for an evaluator-run job. Used by both the
 * authenticated detail page (`/human-alignment/tasks/{taskUuid}/evaluator-runs/{runUuid}`)
 * and the public viewer page (`/public/annotation-eval/{share_token}`). Owns
 * UI state (current item, disagreement filter, source selection) but is
 * data-agnostic — caller fetches the job & task and passes them in.
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { EvaluatorVerdictCard } from "@/components/EvaluatorVerdictCard";
import { Tooltip } from "@/components/Tooltip";
import { EvaluatorPreviewModal } from "@/components/evaluators/EvaluatorPreviewModal";
import {
  binaryScaleFor,
  getBinaryLabel,
  toRatingScale,
} from "@/lib/binaryLabels";
import type { EvaluatorResultStat } from "@/components/human-labelling/AgreementStatCard";
import { TabRow } from "@/components/ui/TabRow";
import {
  EvaluatorRunSummaryTable,
  type RunSummaryRow,
} from "@/components/human-labelling/AgreementOverviewTable";
import { summariseValues } from "@/lib/evaluatorResultStat";
import {
  exportTextOf,
  payloadHasVersions,
  payloadHasVoiceNote,
} from "@/lib/messageVersions";
import {
  DID_NOT_RUN_CARD,
  DID_NOT_RUN_TEXT,
  DidNotRunName,
} from "@/components/traces/TraceScorePanel";
import { evaluatorFitsItem } from "@/lib/labellingItem";
import {
  actualToolCallsCell,
  toolCallsCell,
} from "@/components/human-labelling/itemsCsv";
import {
  ItemPane,
  itemPaneHasOwnPadding,
  type Item,
} from "@/components/human-labelling/AnnotationJobView";
import {
  ItemValueFilter,
  matchesAllValueFilters,
  usableValueFilters,
  valueFilterEvaluators,
} from "@/components/human-labelling/ItemValueFilter";
import {
  DISAGREEMENTS_PARAM,
  readUrlParam,
  useUrlValueFilters,
  writeUrlParam,
} from "@/components/human-labelling/valueFilterUrl";
import { ErrorNote, InfoNote, type MetadataEntry } from "@/components/ui";
import { CannotRateCard } from "./CannotRateCard";
import { hasItemDetails, ItemDetailsBlock } from "./ItemDetailsBlock";
import type { ReviewItem } from "./SendForReviewFlow";
import type { KappaFields } from "@/lib/agreementKappa";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type EvaluatorRunRow = {
  uuid: string;
  job_id: string;
  item_id: string;
  evaluator_id: string;
  evaluator_version_id: string;
  /** `skipped` is set instead of `value` on an item the evaluator did not
   * judge, with why in `reasoning`. Older runs give no reason. */
  value: {
    value?: unknown;
    reasoning?: unknown;
    skipped?: unknown;
  } | null;
  status: string;
  created_at: string;
  completed_at: string | null;
};

/**
 * One entry in the run-job's top-level `evaluators[]`. Pinned to the
 * version the job actually ran against. Mirrors the labelling-job
 * viewer's shape so the same renderer code can consume both. The page
 * builds a `Record<evaluator_id, JobEvaluator>` lookup once and reads
 * scale / labels / name / description / variables from there instead of
 * the (now removed) per-run `evaluator` and `evaluator_version` blobs.
 */
export type JobEvaluator = {
  uuid: string;
  name: string;
  description?: string | null;
  evaluator_type?: string;
  output_type?: "binary" | "rating" | string;
  evaluator_version_id?: string;
  version_number?: number;
  scale_min?: number | null;
  scale_max?: number | null;
  output_config?: {
    scale?: {
      value: boolean | number | string;
      name?: string | null;
      description?: string | null;
      color?: string | null;
    }[];
  } | null;
  variables?:
    | {
        name: string;
        description?: string | null;
        default?: string | null;
      }[]
    | null;
};

export type EvaluatorRunItemSnapshot = {
  uuid: string;
  payload: unknown;
  is_tool_call?: boolean;
  metadata?: MetadataEntry[] | null;
};

export type HumanAnnotationValue = {
  value?: unknown;
  reasoning?: unknown;
} | null;

export type HumanAnnotation = {
  annotation_id: string;
  annotator_id: string;
  annotator_name: string | null;
  job_id: string;
  value: HumanAnnotationValue;
  reasoning?: string | null;
  updated_at: string;
};

export type HumanAgreementEvaluatorSummary = KappaFields & {
  evaluator_id: string;
  evaluator_version_id: string | null;
  agreement: number | null;
  pair_count: number;
  item_count: number;
};

export type HumanAgreementItemEvaluator = {
  evaluator_id: string;
  agreement: number | null;
  pair_count: number;
  human_annotations: HumanAnnotation[];
  human_agreement?: number | null;
  evaluator_agreement?: number | null;
};

export type HumanAgreementItem = {
  item_id: string;
  annotator_count: number;
  evaluators: HumanAgreementItemEvaluator[];
};

export type HumanAgreement = {
  evaluators: HumanAgreementEvaluatorSummary[];
  items: HumanAgreementItem[];
};

export type EvaluatorRunJob = {
  uuid: string;
  task_id: string;
  status: "queued" | "in_progress" | "completed" | "failed";
  details: {
    item_count?: number;
    s3_prefix?: string;
    item_ids?: string[];
  } | null;
  error: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  /** Per-evaluator pinned-version metadata (output_config, scale_min,
   * scale_max, variables, version_number). Promoted from
   * `details.evaluators` to the top level. */
  evaluators?: JobEvaluator[];
  runs: EvaluatorRunRow[];
  items?: EvaluatorRunItemSnapshot[];
  human_agreement?: HumanAgreement;
  is_public?: boolean;
  share_token?: string | null;
};

export type LabellingTaskFull = {
  uuid: string;
  name: string;
  type: "llm" | "llm-general" | "stt" | "tts" | "conversation";
  description?: string | null;
  evaluators?: { uuid: string; name: string }[];
  items?: Item[];
};

// ---------------------------------------------------------------------------
// Helpers (shared with the auth page's export flow)
// ---------------------------------------------------------------------------

export function evaluatorDisplayName(
  ev: { evaluator_id: string; name?: string },
  nameByEvaluatorId: Record<string, string>,
): string {
  for (const candidate of [ev.name, nameByEvaluatorId[ev.evaluator_id]]) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return ev.evaluator_id.slice(0, 8);
}

export function snapshotToItem(
  snap: EvaluatorRunItemSnapshot,
  taskId: string,
): Item {
  return {
    id: 0,
    uuid: snap.uuid,
    task_id: taskId,
    payload: snap.payload,
    created_at: "",
    deleted_at: null,
    is_tool_call: snap.is_tool_call,
    metadata: snap.metadata,
  };
}

export function orderedSnapshotsForRun(
  job: EvaluatorRunJob,
): EvaluatorRunItemSnapshot[] {
  const snaps = job.items ?? [];
  if (snaps.length === 0) return [];
  const byUuid = new Map(snaps.map((s) => [s.uuid, s]));
  const seen = new Set<string>();
  const out: EvaluatorRunItemSnapshot[] = [];

  const pushIds = (ids: string[]) => {
    for (const id of ids) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const s = byUuid.get(id);
      out.push(s ?? { uuid: id, payload: {} });
    }
  };

  const subset = job.details?.item_ids;
  if (subset && subset.length > 0) {
    pushIds(subset);
  } else {
    const fromRuns: string[] = [];
    const runSeen = new Set<string>();
    for (const r of job.runs ?? []) {
      if (!r.item_id || runSeen.has(r.item_id)) continue;
      runSeen.add(r.item_id);
      fromRuns.push(r.item_id);
    }
    if (fromRuns.length > 0) pushIds(fromRuns);
  }

  for (const s of snaps) {
    if (!seen.has(s.uuid)) {
      seen.add(s.uuid);
      out.push(s);
    }
  }

  const cap = job.details?.item_count;
  if (typeof cap === "number" && cap >= 0 && cap < out.length) {
    return out.slice(0, cap);
  }
  return out;
}

export function statusPillClass(status: EvaluatorRunJob["status"]): string {
  switch (status) {
    case "completed":
      return "border-green-200 bg-green-100 text-green-700 dark:border-green-500/30 dark:bg-green-500/20 dark:text-green-400";
    case "failed":
      return "border-red-200 bg-red-100 text-red-700 dark:border-red-500/30 dark:bg-red-500/20 dark:text-red-400";
    case "in_progress":
      return "border-yellow-200 bg-yellow-100 text-yellow-700 dark:border-yellow-500/30 dark:bg-yellow-500/20 dark:text-yellow-400";
    default:
      return "border-gray-200 bg-gray-100 text-gray-700 dark:border-gray-500/30 dark:bg-gray-500/20 dark:text-gray-300";
  }
}

export function statusLabel(status: EvaluatorRunJob["status"]): string {
  if (status === "queued") return "Queued";
  if (status === "in_progress") return "In progress";
  if (status === "completed") return "Completed";
  if (status === "failed") return "Failed";
  return status;
}

export function formatAgreement(value: number | null | undefined): string {
  if (value == null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}

export function runOutputType(
  run: EvaluatorRunRow | undefined,
  evaluator?: JobEvaluator | null,
): "binary" | "rating" {
  const v = run?.value?.value;
  if (typeof v === "boolean") return "binary";
  if (typeof v === "number") return "rating";
  if (evaluator?.output_type === "rating") return "rating";
  return "binary";
}

export function valuesComparable(
  a: unknown,
  b: unknown,
  outputType: "binary" | "rating",
): boolean {
  if (outputType === "binary") {
    return typeof a === "boolean" && typeof b === "boolean";
  }
  return (
    typeof a === "number" &&
    typeof b === "number" &&
    Number.isFinite(a) &&
    Number.isFinite(b)
  );
}

export function valuesMatchOutput(
  a: unknown,
  b: unknown,
  outputType: "binary" | "rating",
): boolean {
  if (!valuesComparable(a, b, outputType)) return false;
  return a === b;
}

export function computeInterAnnotatorAgreement(
  annotations: HumanAnnotation[],
  outputType: "binary" | "rating",
): number | null {
  const vals = annotations
    .map((x) => x.value?.value)
    .filter(
      (v) =>
        typeof v === "boolean" ||
        (typeof v === "number" && Number.isFinite(v)),
    );
  if (vals.length < 2) return null;
  let agree = 0;
  let total = 0;
  for (let i = 0; i < vals.length; i++) {
    for (let j = i + 1; j < vals.length; j++) {
      if (!valuesComparable(vals[i], vals[j], outputType)) continue;
      total++;
      if (valuesMatchOutput(vals[i], vals[j], outputType)) agree++;
    }
  }
  return total > 0 ? agree / total : null;
}

export function computeEvaluatorHumanAgreement(
  annotations: HumanAnnotation[],
  machineVal: unknown,
  outputType: "binary" | "rating",
): number | null {
  let comparable = 0;
  let aligned = 0;
  for (const a of annotations) {
    const h = a.value?.value;
    if (!valuesComparable(h, machineVal, outputType)) continue;
    comparable++;
    if (valuesMatchOutput(h, machineVal, outputType)) aligned++;
  }
  return comparable > 0 ? aligned / comparable : null;
}

/**
 * Roll one evaluator's outputs across every item in the run into a single
 * number: the share of items it marked true (binary), or the mean score
 * (rating). Returns null when the evaluator produced no usable values.
 */
export function summariseEvaluatorRuns(
  runs: EvaluatorRunRow[],
  ev: { evaluator_id: string; evaluator_version_id?: string },
  jobEvaluator: JobEvaluator | null,
): EvaluatorResultStat | null {
  const values = runs
    .filter(
      (r) =>
        r.evaluator_id === ev.evaluator_id &&
        (!ev.evaluator_version_id ||
          r.evaluator_version_id === ev.evaluator_version_id),
    )
    .map((r) => r.value?.value);

  return summariseValues(values, jobEvaluator);
}

export function isBelowFullEvaluatorAgreement(
  evHumanData: HumanAgreementItemEvaluator | undefined,
): boolean {
  if (!evHumanData || evHumanData.human_annotations.length === 0) return false;
  const ag = evHumanData.agreement;
  return typeof ag === "number" && ag < 1;
}

export function agreementExportCell(
  fromApi: number | null | undefined,
  computed: number | null,
): string {
  if (fromApi !== undefined) return formatAgreement(fromApi);
  return formatAgreement(computed);
}

export function extractEvaluatorVariables(
  payload: unknown,
): Record<string, Record<string, string>> {
  if (!payload || typeof payload !== "object") return {};
  const ev = (payload as Record<string, unknown>).evaluator_variables;
  if (!ev || typeof ev !== "object") return {};
  const out: Record<string, Record<string, string>> = {};
  for (const [evId, raw] of Object.entries(ev as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object") continue;
    const flat: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string") flat[k] = v;
      else if (v != null) flat[k] = String(v);
    }
    if (Object.keys(flat).length > 0) out[evId] = flat;
  }
  return out;
}

export function exportInputCols(
  taskType: LabellingTaskFull["type"],
): string[] {
  if (taskType === "stt")
    return ["reference_transcript", "predicted_transcript"];
  if (taskType === "tts") return ["text", "audio_path"];
  if (taskType === "llm")
    return [
      "conversation_history",
      "agent_response",
      "actual_tool_calls",
      "expected_tool_calls",
    ];
  if (taskType === "llm-general")
    return ["input", "output", "actual_tool_calls", "expected_tool_calls"];
  return ["transcript"];
}

export function serializeMessages(messages: unknown[]): string {
  return messages
    .map((msg) => {
      if (!msg || typeof msg !== "object") return null;
      const m = msg as Record<string, unknown>;
      const role = typeof m.role === "string" ? m.role : "unknown";
      if (Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
        const calls = m.tool_calls
          .map((tc: unknown) => {
            if (!tc || typeof tc !== "object") return "";
            const t = tc as Record<string, unknown>;
            const fn = t.function as Record<string, unknown> | undefined;
            return fn ? `${fn.name}(${fn.arguments})` : "";
          })
          .join("; ");
        return `${role} (tool_call): ${calls}`;
      }
      return `${role}: ${exportTextOf(m)}`;
    })
    .filter(Boolean)
    .join("\n");
}

export function extractPayloadInputValues(
  payload: unknown,
  taskType: LabellingTaskFull["type"],
): unknown[] {
  const p =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  if (taskType === "stt") {
    return [
      typeof p.reference_transcript === "string"
        ? p.reference_transcript
        : "",
      typeof p.predicted_transcript === "string"
        ? p.predicted_transcript
        : "",
    ];
  }
  if (taskType === "tts") {
    return [
      typeof p.text === "string" ? p.text : "",
      typeof p.audio_path === "string" ? p.audio_path : "",
    ];
  }
  if (taskType === "llm") {
    const history = Array.isArray(p.chat_history)
      ? serializeMessages(p.chat_history)
      : "";
    return [
      history,
      exportTextOf(p.agent_response),
      actualToolCallsCell(p),
      toolCallsCell(p.expected_tool_calls),
    ];
  }
  if (taskType === "llm-general") {
    return [
      exportTextOf(p.input),
      exportTextOf(p.output),
      actualToolCallsCell(p),
      toolCallsCell(p.expected_tool_calls),
    ];
  }
  return [Array.isArray(p.transcript) ? serializeMessages(p.transcript) : ""];
}

export function annotatorDisplayName(a: {
  annotator_name: string | null;
  annotator_id: string;
}): string {
  if (a.annotator_name && a.annotator_name.trim().length > 0)
    return a.annotator_name;
  return a.annotator_id.slice(0, 8);
}

function isAnnotationAligned(
  humanVal: unknown,
  machineVal: unknown,
  outputType: "binary" | "rating",
): boolean {
  if (outputType === "binary") {
    return (
      typeof humanVal === "boolean" &&
      typeof machineVal === "boolean" &&
      humanVal === machineVal
    );
  }
  return (
    typeof humanVal === "number" &&
    typeof machineVal === "number" &&
    humanVal === machineVal
  );
}

/**
 * Project a raw verdict source (annotation or evaluator run) onto the
 * `match` / `score` / `reasoning` props the verdict card expects. Shared
 * by the per-version card path and the grouped-evaluator card path.
 */
type CardDisplay = {
  match: boolean | null;
  score: number | null;
  reasoning: string | null;
};

function resolveCardDisplay(
  source: { value: unknown; reasoning: string | null } | null,
  outputType: "binary" | "rating",
): CardDisplay {
  if (!source) return { match: null, score: null, reasoning: null };
  let match: boolean | null = null;
  let score: number | null = null;
  if (outputType === "binary" && typeof source.value === "boolean") {
    match = source.value;
  } else if (outputType === "rating" && typeof source.value === "number") {
    score = source.value;
  }
  const trimmed = source.reasoning?.trim();
  return {
    match,
    score,
    reasoning: trimmed && trimmed.length > 0 ? source.reasoning : null,
  };
}

function annotationToSource(a: HumanAnnotation): {
  value: unknown;
  reasoning: string | null;
} {
  const topLevel = typeof a.reasoning === "string" ? a.reasoning : null;
  const nested =
    typeof a.value?.reasoning === "string"
      ? (a.value.reasoning as string)
      : null;
  return { value: a.value?.value, reasoning: topLevel ?? nested };
}

function runToSource(r: EvaluatorRunRow | null | undefined): {
  value: unknown;
  reasoning: string | null;
} | null {
  if (!r) return null;
  const reasoning =
    typeof r.value?.reasoning === "string"
      ? (r.value.reasoning as string)
      : null;
  return { value: r.value?.value, reasoning };
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function AgreementGlyph({
  perfect,
  agreement,
  pairCount,
}: {
  perfect: boolean;
  agreement: number | null;
  pairCount: number;
}) {
  const tooltip =
    agreement == null
      ? "No comparisons"
      : `Agreement ${formatAgreement(agreement)} · ${pairCount} comparison${pairCount === 1 ? "" : "s"}`;
  // The hover text carries the agreement number and how many comparisons it
  // came from, neither of which is on screen beside the mark.
  const mark = perfect ? (
    <span
      className="inline-flex items-center justify-center w-5 h-5 rounded-full text-green-600 dark:text-green-400"
      aria-label="Annotators agree with evaluator"
    >
      <svg
        className="w-4 h-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={3}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
      </svg>
    </span>
  ) : (
    <span
      className="inline-flex items-center justify-center w-5 h-5 rounded-full text-red-600 dark:text-red-400"
      aria-label="At least one annotator disagrees with evaluator"
    >
      <svg
        className="w-4 h-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={3}
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M6 18L18 6M6 6l12 12"
        />
      </svg>
    </span>
  );
  return (
    <Tooltip content={tooltip} className="inline-flex shrink-0">
      {mark}
    </Tooltip>
  );
}

function SourcePill({
  primaryLabel,
  monoSuffix,
  selected,
  onClick,
  tone,
}: {
  primaryLabel: string;
  monoSuffix?: string | null;
  selected: boolean;
  onClick: () => void;
  tone?: "aligned" | "misaligned";
}) {
  let labelToneClass = "";
  if (!selected && tone === "aligned") {
    labelToneClass = "text-green-700 dark:text-green-400";
  } else if (!selected && tone === "misaligned") {
    labelToneClass = "text-red-700 dark:text-red-400";
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
        selected
          ? "border-foreground bg-foreground text-background"
          : "border-border bg-muted/40 hover:bg-muted hover:border-foreground/30"
      } ${selected ? "" : "text-foreground"}`}
    >
      <span className={`truncate max-w-[160px] ${labelToneClass}`}>
        {primaryLabel}
      </span>
      {monoSuffix && (
        <span
          className={`font-mono text-[10px] px-1.5 py-0.5 rounded-md border ${
            selected
              ? "border-background/40 bg-background/90 text-foreground"
              : "border-foreground/20 bg-background text-foreground"
          }`}
        >
          {monoSuffix}
        </span>
      )}
    </button>
  );
}

export function EvaluatorResultsPane({
  itemDetails,
  evaluators,
  evaluatorNamesById,
  getJobEvaluator,
  runs,
  versionLabels,
  jobStatus,
  humanAgreementForItem,
  evaluatorVariablesByEvaluatorId,
  filterDisagreements,
  linkEvaluators,
  hideAgreementGlyph = false,
  alwaysShowSourcePills = false,
  showVersionInSourcePill = false,
  groupVersionsByEvaluator = false,
  annotatorFilterActive = false,
  singleAnnotatorFiltered = false,
  itemComments = [],
}: {
  evaluators: {
    evaluator_id: string;
    evaluator_version_id?: string;
    name?: string;
    /** Annotators may leave this evaluator blank, so it is hidden on an
     * item where nobody labelled it and no run scored it. */
    is_optional?: boolean;
  }[];
  evaluatorNamesById: Record<string, string>;
  /** Lookup helper: given a run row or evaluator descriptor, return the
   * matching `JobEvaluator` entry (the pinned-version metadata block).
   * Different versions of the same evaluator can carry different
   * labels / rubrics, so this is keyed by (evaluator_id, version_id),
   * not just evaluator_id. Source of truth for description /
   * output_type / scale_min / scale_max / output_config / variables
   * now that per-run `evaluator` and `evaluator_version` blobs are
   * gone from the API. */
  getJobEvaluator: (key: {
    evaluator_id: string;
    evaluator_version_id?: string;
  }) => JobEvaluator | null;
  runs: EvaluatorRunRow[];
  versionLabels: Record<string, string>;
  jobStatus: EvaluatorRunJob["status"];
  humanAgreementForItem: HumanAgreementItem | null;
  evaluatorVariablesByEvaluatorId: Record<string, Record<string, string>>;
  filterDisagreements: boolean;
  linkEvaluators: boolean;
  /** The item's description and metadata, drawn above the comments. */
  itemDetails?: React.ReactNode;
  /** Suppress the per-evaluator agreement tick/cross next to the source pills. */
  hideAgreementGlyph?: boolean;
  /** Always render the source-pill row even when no human annotations exist. */
  alwaysShowSourcePills?: boolean;
  /** Move the evaluator version label into the "Evaluator" source pill (as
   *  a mono suffix) and hide it from the card. */
  showVersionInSourcePill?: boolean;
  /** Render all versions of the same evaluator side-by-side in one row. */
  groupVersionsByEvaluator?: boolean;
  /** Parent has narrowed annotations to a subset — lets grouped cards
   *  hide a solitary annotator pill when only one annotation remains. */
  annotatorFilterActive?: boolean;
  /** True when the annotator filter is narrowed to exactly one
   * annotator. Drives the comments-block pill hide rule (we drop the
   * solitary pill regardless of how many annotators actually have
   * comments for the item). */
  singleAnnotatorFiltered?: boolean;
  /** Per-annotator item-level free-text comments (the
   * `evaluator_id IS NULL` slot). Already filtered by the parent's
   * annotator picker; ordered by the summary's annotator list. */
  itemComments?: {
    annotator_id: string;
    annotator_name: string;
    comment: string;
  }[];
}) {
  const [selectionByEvaluator, setSelectionByEvaluator] = useState<
    Record<string, string>
  >({});


  const commentsBlock =
    itemComments.length > 0 ? (
      <CommentsBlock
        comments={itemComments}
        singleAnnotatorFiltered={singleAnnotatorFiltered}
      />
    ) : null;

  if (evaluators.length === 0) {
    return (
      <div className="space-y-3">
        {itemDetails}
        {commentsBlock}
        <div className="border border-border rounded-xl p-4 text-sm text-muted-foreground">
          No evaluators in this run.
        </div>
      </div>
    );
  }

  const visibleEvaluators = !filterDisagreements
    ? evaluators
    : evaluators.filter((ev) => {
        const humansForEv = humanAgreementForItem?.evaluators.find(
          (e) => e.evaluator_id === ev.evaluator_id,
        );
        return (
          !!humansForEv &&
          humansForEv.human_annotations.length > 0 &&
          humansForEv.agreement !== null &&
          humansForEv.agreement !== 1
        );
      });

  // An evaluator counts as answered when a person labelled it or a run
  // scored it. An optional one says "Not answered" only once every required
  // one on this item is answered.
  const answeredIds = new Set<string>([
    ...(jobStatus === "completed"
      ? (humanAgreementForItem?.evaluators ?? [])
          .filter((e) => e.human_annotations.length > 0)
          .map((e) => e.evaluator_id)
      : []),
    ...runs
      .filter((x) => x.value?.value !== null && x.value?.value !== undefined)
      .map((x) => x.evaluator_id),
  ]);
  const requiredAllAnswered = evaluators.every(
    (ev) => ev.is_optional === true || answeredIds.has(ev.evaluator_id),
  );
  const notAnsweredFor = (ev: { evaluator_id: string; is_optional?: boolean }) =>
    ev.is_optional === true &&
    requiredAllAnswered &&
    !answeredIds.has(ev.evaluator_id);

  if (visibleEvaluators.length === 0) {
    return (
      <div className="space-y-3">
        {itemDetails}
        {commentsBlock}
        <div className="border border-border rounded-xl p-4 text-sm text-muted-foreground">
          All evaluators agree with human annotations on this item.
        </div>
      </div>
    );
  }

  const renderEvaluatorCard = (ev: {
    evaluator_id: string;
    evaluator_version_id?: string;
    name?: string;
    is_optional?: boolean;
  }) => {
    const versionLabel = ev.evaluator_version_id
      ? versionLabels[ev.evaluator_version_id]
      : null;
    const r = runs.find(
      (x) =>
        x.evaluator_id === ev.evaluator_id &&
        (!ev.evaluator_version_id ||
          x.evaluator_version_id === ev.evaluator_version_id),
    );
    const jobEvaluator = getJobEvaluator(ev);
    const displayName = evaluatorDisplayName(ev, evaluatorNamesById);
    // Prefer the evaluator's declared output type so annotations still
    // render with the right pill when the evaluator itself produced no
    // value yet (e.g. items labelled by humans before a run).
    let outputType: "binary" | "rating" =
      jobEvaluator?.output_type === "rating" ? "rating" : "binary";
    if (r) {
      const v = r.value?.value;
      if (typeof v === "boolean") outputType = "binary";
      else if (typeof v === "number") outputType = "rating";
    }
    // outputType above can flip to binary on a boolean-valued row, so
    // gate the binary lookups on the evaluator's declared type instead.
    const binaryScale = binaryScaleFor(
      jobEvaluator?.output_type,
      jobEvaluator?.output_config?.scale,
    );

    const stillRunning =
      !r && (jobStatus === "in_progress" || jobStatus === "queued");
    if (stillRunning) {
      return (
        <div
          key={`${ev.evaluator_id}-${ev.evaluator_version_id ?? ""}`}
          className="border border-border rounded-xl p-4 space-y-2"
        >
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <h3 className="text-sm font-semibold">{displayName}</h3>
            {versionLabel && (
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-border bg-muted/40 text-muted-foreground">
                {versionLabel}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3 py-1">
            <svg
              className="w-5 h-5 animate-spin text-muted-foreground"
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
            <p className="text-sm text-muted-foreground">Running evaluator</p>
          </div>
        </div>
      );
    }

        const evaluatorName = displayName;

        if (!r) {
          return (
            <div
              key={`${ev.evaluator_id}-${ev.evaluator_version_id ?? ""}`}
              className="border border-red-500/30 bg-red-500/5 rounded-xl p-4 space-y-1.5"
            >
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <h3 className="text-sm font-semibold">{evaluatorName}</h3>
                {versionLabel && (
                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-foreground/20 bg-background text-foreground">
                    {versionLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-red-600 dark:text-red-400">
                No result recorded for this item.
              </p>
            </div>
          );
        }

        // The judge did not run on this row, so there is no score to draw.
        if (r.value?.skipped === true) {
          return (
            <DidNotRunCard
              key={`${ev.evaluator_id}-${ev.evaluator_version_id ?? ""}`}
              name={evaluatorName}
              versionLabel={versionLabel}
              reason={r.value.reasoning}
            />
          );
        }

        const humansForEvaluator =
          humanAgreementForItem?.evaluators.find(
            (e) => e.evaluator_id === ev.evaluator_id,
          ) ?? null;
        const annotations =
          jobStatus === "completed"
            ? (humansForEvaluator?.human_annotations ?? [])
            : [];
        const annotationPills = filterDisagreements
          ? annotations.filter(
              (a) =>
                !isAnnotationAligned(
                  a.value?.value,
                  r.value?.value,
                  outputType,
                ),
            )
          : annotations;
        const hasHumans = annotationPills.length > 0;
        const evaluatorValue = r.value?.value;
        const hasEvaluatorLabel =
          evaluatorValue !== null && evaluatorValue !== undefined;

        // If the row only has human annotations (evaluator hasn't produced a
        // value), drop the "Evaluator" pill and default the selection to the
        // first annotator so the card has something meaningful to show.
        const defaultSelection =
          !hasEvaluatorLabel && hasHumans
            ? annotationPills[0].annotator_id
            : "evaluator";
        const rawSelection =
          selectionByEvaluator[ev.evaluator_id] ?? defaultSelection;
        const selectedAnnotation =
          rawSelection !== "evaluator"
            ? annotationPills.find((a) => a.annotator_id === rawSelection)
            : undefined;
        const showHuman = !!selectedAnnotation;
        const selection: string =
          rawSelection === "evaluator" || selectedAnnotation
            ? rawSelection
            : defaultSelection;

        const setSelection = (sel: string) =>
          setSelectionByEvaluator((prev) => ({
            ...prev,
            [ev.evaluator_id]: sel,
          }));

        const scaleMin =
          typeof jobEvaluator?.scale_min === "number"
            ? jobEvaluator.scale_min
            : undefined;
        const scaleMax =
          typeof jobEvaluator?.scale_max === "number"
            ? jobEvaluator.scale_max
            : undefined;

        const {
          match: displayMatch,
          score: displayScore,
          reasoning: displayReasoning,
        } = resolveCardDisplay(
          showHuman && selectedAnnotation
            ? annotationToSource(selectedAnnotation)
            : runToSource(r),
          outputType,
        );

    return (
      <div
        key={`${ev.evaluator_id}-${ev.evaluator_version_id ?? ""}`}
        className="space-y-2"
      >
        {(hasHumans || alwaysShowSourcePills) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {!hideAgreementGlyph && hasHumans && (
              <AgreementGlyph
                perfect={humansForEvaluator?.agreement === 1}
                agreement={humansForEvaluator?.agreement ?? null}
                pairCount={humansForEvaluator?.pair_count ?? 0}
              />
            )}
            {hasEvaluatorLabel && (
              <SourcePill
                selected={selection === "evaluator"}
                onClick={() => setSelection("evaluator")}
                primaryLabel="Evaluator"
                monoSuffix={showVersionInSourcePill ? versionLabel : null}
              />
            )}
            {annotationPills.map((a) => {
              const aligned = isAnnotationAligned(
                a.value?.value,
                r.value?.value,
                outputType,
              );
              return (
                <SourcePill
                  key={a.annotation_id}
                  primaryLabel={annotatorDisplayName(a)}
                  selected={selection === a.annotator_id}
                  onClick={() => setSelection(a.annotator_id)}
                  tone={aligned ? "aligned" : "misaligned"}
                />
              );
            })}
          </div>
        )}
        <EvaluatorVerdictCard
          mode="read"
          name={evaluatorName}
          isOptional={ev.is_optional === true}
          notAnswered={notAnsweredFor(ev)}
          description={jobEvaluator?.description ?? null}
          versionLabel={showVersionInSourcePill ? null : versionLabel}
          outputType={outputType}
          evaluatorUuid={ev.evaluator_id}
          enableLink={linkEvaluators}
          variableValues={
            evaluatorVariablesByEvaluatorId[ev.evaluator_id] ?? null
          }
          match={displayMatch}
          score={displayScore}
          scaleMin={scaleMin}
          scaleMax={scaleMax}
          trueLabel={getBinaryLabel(binaryScale, true)}
          falseLabel={getBinaryLabel(binaryScale, false)}
          binaryScale={binaryScale}
          ratingScale={toRatingScale(jobEvaluator?.output_config?.scale)}
          reasoning={displayReasoning}
        />
      </div>
    );
  };

  if (groupVersionsByEvaluator) {
    // Preserve input order of evaluator ids; collect versions per id.
    const order: string[] = [];
    const byEvaluator = new Map<string, typeof visibleEvaluators>();
    for (const ev of visibleEvaluators) {
      if (!byEvaluator.has(ev.evaluator_id)) {
        order.push(ev.evaluator_id);
        byEvaluator.set(ev.evaluator_id, []);
      }
      byEvaluator.get(ev.evaluator_id)!.push(ev);
    }
    return (
      <div className="space-y-4">
        {itemDetails}
        {commentsBlock}
        {order.map((id) => (
          <GroupedEvaluatorCard
            key={id}
            evaluators={byEvaluator.get(id)!}
            runs={runs}
            versionLabels={versionLabels}
            evaluatorNamesById={evaluatorNamesById}
            getJobEvaluator={getJobEvaluator}
            humanAgreementForItem={humanAgreementForItem}
            evaluatorVariablesByEvaluatorId={evaluatorVariablesByEvaluatorId}
            jobStatus={jobStatus}
            linkEvaluators={linkEvaluators}
            annotatorFilterActive={annotatorFilterActive}
            notAnswered={notAnsweredFor(byEvaluator.get(id)![0])}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {itemDetails}
      {commentsBlock}
      {visibleEvaluators.map((ev) => renderEvaluatorCard(ev))}
    </div>
  );
}

/** An evaluator that did not judge the item, and why. */
function DidNotRunCard({
  name,
  versionLabel,
  reason,
}: {
  name: string;
  versionLabel?: string | null;
  reason: unknown;
}) {
  return (
    <div className={`${DID_NOT_RUN_CARD} space-y-2`}>
      <DidNotRunName name={name}>
        {versionLabel && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-foreground/20 bg-background text-foreground">
            {versionLabel}
          </span>
        )}
      </DidNotRunName>
      <p className={DID_NOT_RUN_TEXT}>
        {typeof reason === "string" && reason
          ? reason
          : "This item was not judged."}
      </p>
    </div>
  );
}

/**
 * Item-level "Comments" block — heading + per-annotator pills that
 * switch the displayed comment. Matches the source-pill UX on the
 * evaluator cards: clicking a pill highlights it and swaps the body
 * text. We hide the pill row only when the parent's filter has
 * narrowed selection to exactly one annotator — i.e. the user has
 * already committed to a specific annotator at the dialog level.
 * If the filter has multiple annotators selected but only one of
 * them actually commented, the pill still shows so the reader
 * knows whose comment they're looking at.
 */
function CommentsBlock({
  comments,
  singleAnnotatorFiltered,
}: {
  comments: {
    annotator_id: string;
    annotator_name: string;
    comment: string;
  }[];
  singleAnnotatorFiltered: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);

  // Clamp the selection whenever the list of comments changes (e.g.
  // the annotator filter narrows). Falls back to the first available
  // annotator so the body text is never empty.
  const activeId =
    selected && comments.some((c) => c.annotator_id === selected)
      ? selected
      : (comments[0]?.annotator_id ?? null);
  const active = comments.find((c) => c.annotator_id === activeId) ?? null;
  if (!active) return null;

  const showPills = !singleAnnotatorFiltered;

  return (
    <div className="space-y-1.5">
      <h3 className="text-sm font-semibold">Comments</h3>
      {showPills && (
        <div className="flex flex-wrap items-center gap-1.5">
          {comments.map((c) => (
            <SourcePill
              key={c.annotator_id}
              primaryLabel={c.annotator_name || "Annotator"}
              selected={c.annotator_id === active.annotator_id}
              onClick={() => setSelected(c.annotator_id)}
            />
          ))}
        </div>
      )}
      <p className="text-sm text-foreground whitespace-pre-wrap break-words">
        {active.comment}
      </p>
    </div>
  );
}

/**
 * Single card that lets the user toggle between every version of the same
 * evaluator AND each annotator. The version pills sit alongside the
 * annotator pills above one shared verdict card. Used when the modal /
 * task per-item view wants to surface multiple evaluator versions without
 * duplicating the card.
 */
function GroupedEvaluatorCard({
  evaluators,
  runs,
  versionLabels,
  evaluatorNamesById,
  getJobEvaluator,
  humanAgreementForItem,
  evaluatorVariablesByEvaluatorId,
  jobStatus,
  linkEvaluators,
  annotatorFilterActive = false,
  notAnswered = false,
}: {
  evaluators: {
    evaluator_id: string;
    evaluator_version_id?: string;
    name?: string;
    is_optional?: boolean;
  }[];
  notAnswered?: boolean;
  runs: EvaluatorRunRow[];
  versionLabels: Record<string, string>;
  evaluatorNamesById: Record<string, string>;
  getJobEvaluator: (key: {
    evaluator_id: string;
    evaluator_version_id?: string;
  }) => JobEvaluator | null;
  humanAgreementForItem: HumanAgreementItem | null;
  evaluatorVariablesByEvaluatorId: Record<string, Record<string, string>>;
  jobStatus: EvaluatorRunJob["status"];
  linkEvaluators: boolean;
  /** When true, callers have filtered annotations to a subset; the card
   * may then hide a solitary annotator pill since the user has already
   * committed to that annotator at the parent level. */
  annotatorFilterActive?: boolean;
}) {
  const evaluatorId = evaluators[0]?.evaluator_id ?? "";

  // Per-version run + label data.
  const versions = evaluators.map((ev) => {
    const r =
      runs.find(
        (x) =>
          x.evaluator_id === ev.evaluator_id &&
          (!ev.evaluator_version_id ||
            x.evaluator_version_id === ev.evaluator_version_id),
      ) ?? null;
    const versionLabel = ev.evaluator_version_id
      ? (versionLabels[ev.evaluator_version_id] ?? null)
      : null;
    const v = r?.value?.value;
    // A version that could not run still has something to show: the reason.
    const hasValue =
      (v !== null && v !== undefined) || r?.value?.skipped === true;
    return { ev, r, versionLabel, hasValue };
  });

  const humansForEvaluator =
    humanAgreementForItem?.evaluators.find(
      (e) => e.evaluator_id === evaluatorId,
    ) ?? null;
  const annotations =
    jobStatus === "completed"
      ? (humansForEvaluator?.human_annotations ?? [])
      : [];

  // Use the first evaluator entry (typically all share the same evaluator
  // anyway, since this is grouped by evaluator_id) to resolve the
  // declared output type.
  const outputType: "binary" | "rating" =
    getJobEvaluator(evaluators[0])?.output_type === "rating"
      ? "rating"
      : "binary";

  // Selection token: "v:<version_id>" or "a:<annotator_id>". Default to
  // the first version with a value, then any version, then first annotator.
  const firstVersionWithValue = versions.find((x) => x.hasValue) ?? versions[0];
  const defaultSelection = firstVersionWithValue?.hasValue
    ? `v:${firstVersionWithValue.ev.evaluator_version_id ?? ""}`
    : annotations[0]
      ? `a:${annotations[0].annotator_id}`
      : `v:${versions[0]?.ev.evaluator_version_id ?? ""}`;

  const [storedSelection, setSelection] = useState<string>(defaultSelection);

  // When the available versions or annotations change (e.g. the parent
  // toggles "Live versions only" or filters annotators, removing the
  // previously-selected pill), the stored token can dangle and the card
  // renders blank. Resolve to the default at render time instead — no
  // effect needed.
  const availableTokens = useMemo(() => {
    const tokens = new Set<string>();
    for (const x of versions) {
      if (x.hasValue) tokens.add(`v:${x.ev.evaluator_version_id ?? ""}`);
    }
    for (const a of annotations) tokens.add(`a:${a.annotator_id}`);
    return tokens;
  }, [versions, annotations]);

  const selection =
    availableTokens.size === 0 || availableTokens.has(storedSelection)
      ? storedSelection
      : defaultSelection;

  const selectedVersion = selection.startsWith("v:")
    ? (versions.find(
        (x) => `v:${x.ev.evaluator_version_id ?? ""}` === selection,
      ) ?? null)
    : null;
  const selectedAnnotation = selection.startsWith("a:")
    ? (annotations.find((a) => `a:${a.annotator_id}` === selection) ?? null)
    : null;

  // The card's "anchor" run (for output value / reasoning) is either the
  // selected version or the first version that has run data. Metadata
  // (description / scale_min / scale_max / output_config) comes from the
  // top-level jobEvaluatorById lookup, not the run row.
  const anchorRun =
    selectedVersion?.r ?? versions.find((x) => x.r)?.r ?? null;
  // Resolve the JobEvaluator for the version actually being shown so
  // labels / scale come from THIS version, not a sibling.
  const anchorEv =
    selectedVersion?.ev ?? versions.find((x) => x.r)?.ev ?? evaluators[0];
  const jobEvaluator = getJobEvaluator(anchorEv);
  // Never read a rating evaluator's scale as true/false, whichever way
  // outputType above resolved.
  const binaryScale = binaryScaleFor(
    jobEvaluator?.output_type,
    jobEvaluator?.output_config?.scale,
  );
  const evaluatorName = evaluatorDisplayName(
    evaluators[0],
    evaluatorNamesById,
  );
  const scaleMin =
    typeof jobEvaluator?.scale_min === "number"
      ? jobEvaluator.scale_min
      : undefined;
  const scaleMax =
    typeof jobEvaluator?.scale_max === "number"
      ? jobEvaluator.scale_max
      : undefined;

  const {
    match: displayMatch,
    score: displayScore,
    reasoning: displayReasoning,
  } = resolveCardDisplay(
    selectedAnnotation
      ? annotationToSource(selectedAnnotation)
      : runToSource(selectedVersion?.r ?? null),
    outputType,
  );

  // Hide a solitary annotator pill only when the parent has narrowed
  // annotations via a filter — there's nothing to switch between and
  // the user already knows who they picked. Outside of that case the
  // pill still surfaces the annotator's name.
  const hasAnyVersionPill = versions.some((x) => x.hasValue);
  const showAnnotatorPills =
    !(annotatorFilterActive && annotations.length === 1);
  const pillCount =
    (hasAnyVersionPill ? versions.filter((x) => x.hasValue).length : 0) +
    (showAnnotatorPills ? annotations.length : 0);

  return (
    <div className="space-y-2">
      {pillCount > 0 && (
      <div className="flex flex-wrap items-center gap-1.5">
        {versions.map((x) => {
          if (!x.hasValue) return null;
          const token = `v:${x.ev.evaluator_version_id ?? ""}`;
          return (
            <SourcePill
              key={token}
              selected={selection === token}
              onClick={() => setSelection(token)}
              primaryLabel="Evaluator"
              monoSuffix={x.versionLabel}
            />
          );
        })}
        {showAnnotatorPills && annotations.map((a) => {
          const token = `a:${a.annotator_id}`;
          return (
            <SourcePill
              key={token}
              primaryLabel={annotatorDisplayName(a)}
              selected={selection === token}
              onClick={() => setSelection(token)}
            />
          );
        })}
      </div>
      )}
      {selectedVersion?.r?.value?.skipped === true ? (
        <DidNotRunCard
          name={evaluatorName}
          reason={selectedVersion.r.value.reasoning}
        />
      ) : (
        <EvaluatorVerdictCard
          mode="read"
          name={evaluatorName}
          isOptional={evaluators[0]?.is_optional === true}
          notAnswered={notAnswered}
          description={jobEvaluator?.description ?? null}
          outputType={outputType}
          evaluatorUuid={evaluatorId}
          enableLink={linkEvaluators}
          variableValues={
            evaluatorVariablesByEvaluatorId[evaluatorId] ?? null
          }
          match={displayMatch}
          score={displayScore}
          scaleMin={scaleMin}
          scaleMax={scaleMax}
          trueLabel={getBinaryLabel(binaryScale, true)}
          falseLabel={getBinaryLabel(binaryScale, false)}
          binaryScale={binaryScale}
          ratingScale={toRatingScale(jobEvaluator?.output_config?.scale)}
          reasoning={displayReasoning}
        />
      )}
    </div>
  );
}

/**
 * Two-column item view: ItemPane (conversation / transcript / payload) on
 * the left, EvaluatorResultsPane (per-evaluator cards with annotator pills)
 * on the right. Used both by the evaluator-run detail page and the
 * labelling-task per-item page. Stateless — caller passes the resolved item
 * and pre-shaped evaluator / annotation data.
 */
export function ItemDetailPane({
  itemDetailsInOwnColumn = false,
  item,
  taskType,
  evaluators,
  evaluatorNamesById,
  getJobEvaluator,
  runs,
  versionLabels,
  jobStatus,
  humanAgreementForItem,
  evaluatorVariablesByEvaluatorId,
  filterDisagreements = false,
  linkEvaluators = true,
  hideAgreementGlyph = false,
  alwaysShowSourcePills = false,
  showVersionInSourcePill = false,
  groupVersionsByEvaluator = false,
  annotatorFilterActive = false,
  singleAnnotatorFiltered = false,
  itemComments = [],
  cannotRate = [],
  showJudgeNote = false,
}: {
  /** Draw the description and metadata in a column of their own on the
   *  left, instead of above the evaluator results. */
  itemDetailsInOwnColumn?: boolean;
  /** Say that the evaluator read only the default text. Only on an evaluator run. */
  showJudgeNote?: boolean;
  item: Item;
  taskType: LabellingTaskFull["type"];
  evaluators: {
    evaluator_id: string;
    evaluator_version_id?: string;
    name?: string;
    /** Marks the card Optional, and "Not answered" once the required ones are. */
    is_optional?: boolean;
  }[];
  evaluatorNamesById: Record<string, string>;
  getJobEvaluator: (key: {
    evaluator_id: string;
    evaluator_version_id?: string;
  }) => JobEvaluator | null;
  runs: EvaluatorRunRow[];
  versionLabels: Record<string, string>;
  jobStatus: EvaluatorRunJob["status"];
  humanAgreementForItem: HumanAgreementItem | null;
  evaluatorVariablesByEvaluatorId: Record<string, Record<string, string>>;
  filterDisagreements?: boolean;
  linkEvaluators?: boolean;
  hideAgreementGlyph?: boolean;
  alwaysShowSourcePills?: boolean;
  showVersionInSourcePill?: boolean;
  groupVersionsByEvaluator?: boolean;
  annotatorFilterActive?: boolean;
  /** True when the annotator filter has narrowed selection to exactly
   * one annotator. Used to hide the solitary pill row on the comments
   * block — the user has already committed to that annotator at the
   * dialog level. Distinct from `annotatorFilterActive` (any subset
   * selected). */
  singleAnnotatorFiltered?: boolean;
  /** Per-annotator item-level free-text comments to surface in the
   * results pane. Empty = no comments for this item. */
  itemComments?: {
    annotator_id: string;
    annotator_name: string;
    comment: string;
  }[];
  /** Who marked this item as one they cannot rate, and why. */
  cannotRate?: { name: string; reason: string }[];
}) {

  // The llm / conversation panes render `TestDetailView`, which brings its own
  // padding and a `sticky top-0` UI/JSON toggle. Adding top padding here would
  // leave a band above the toggle that content scrolls through, so the left
  // pane drops it for those types (same as the annotation job view).
  const paneHasOwnPadding = itemPaneHasOwnPadding(taskType);
  const topMargin = paneHasOwnPadding ? "mt-4 md:mt-6" : "";
  const judgedTranscript =
    showJudgeNote &&
    payloadHasVoiceNote(item.payload) &&
    runs.some((r) => r.value?.value !== null && r.value?.value !== undefined);

  return (
    <div className="flex flex-col md:flex-row min-h-0 flex-1 md:overflow-hidden">
      {itemDetailsInOwnColumn && hasItemDetails(item.payload, item.metadata) && (
        <div
          data-testid="item-detail-about-pane"
          className="order-last md:order-none md:w-80 border-t md:border-t-0 md:border-r border-border md:min-h-0 md:overflow-y-auto shrink-0 p-4 md:p-6 space-y-4"
        >
          <ItemDetailsBlock
            payload={item.payload}
            metadata={item.metadata}
            defaultOpen
            columns={1}
          />
        </div>
      )}
      <div
        data-testid="item-detail-left-pane"
        className={`md:flex-[5] md:min-h-0 md:overflow-y-auto md:border-r border-border px-4 md:px-6 ${
          paneHasOwnPadding ? "pb-4 md:pb-6" : "py-4 md:py-6"
        }`}
      >
        {showJudgeNote && payloadHasVersions(item.payload) && (
          <div
            className={`mb-3 rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground ${topMargin}`}
          >
            The evaluator read the default text of each message. Other
            versions are shown for comparison and were not sent to it
          </div>
        )}
        {judgedTranscript && (
          <InfoNote className={`mb-3 ${topMargin}`}>
            The evaluator read the transcript of the voice note, not the audio
          </InfoNote>
        )}
        <ItemPane item={item} taskType={taskType} />
      </div>
      <div className="md:flex-[3] md:min-h-0 md:overflow-y-auto p-4 md:p-6 space-y-3">
        {cannotRate.length > 0 && <CannotRateCard entries={cannotRate} />}
        {/* Nothing else to show for a person who only marked the item. */}
        {(cannotRate.length === 0 ||
          evaluators.length > 0 ||
          itemComments.length > 0) && (
          <EvaluatorResultsPane
            evaluators={evaluators}
            evaluatorNamesById={evaluatorNamesById}
            getJobEvaluator={getJobEvaluator}
            runs={runs}
            versionLabels={versionLabels}
            jobStatus={jobStatus}
            humanAgreementForItem={humanAgreementForItem}
            evaluatorVariablesByEvaluatorId={evaluatorVariablesByEvaluatorId}
            filterDisagreements={filterDisagreements}
            linkEvaluators={linkEvaluators}
            itemDetails={
              itemDetailsInOwnColumn ? null : (
                <ItemDetailsBlock
                  payload={item.payload}
                  metadata={item.metadata}
                  columns={1}
                />
              )
            }
            hideAgreementGlyph={hideAgreementGlyph}
            alwaysShowSourcePills={alwaysShowSourcePills}
            showVersionInSourcePill={showVersionInSourcePill}
            groupVersionsByEvaluator={groupVersionsByEvaluator}
            annotatorFilterActive={annotatorFilterActive}
            singleAnnotatorFiltered={singleAnnotatorFiltered}
            itemComments={itemComments}
          />
        )}
      </div>
    </div>
  );
}

/** The "Evaluator results" heading, with the run's status beside it and the
 * page's buttons on the right. */
function EvaluatorResultsHeading({
  headerActions,
  statusPill,
}: {
  headerActions?: React.ReactNode;
  statusPill?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 flex-wrap">
      {/* Shrinks rather than pushing the buttons onto their own row. The
          buttons keep themselves right-aligned, so this does not need to
          grow, which would squeeze the heading off narrow screens. */}
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h2 className="text-sm font-semibold">Evaluator results</h2>
          {statusPill}
        </div>
        <p className="text-xs text-muted-foreground mt-1 max-w-xl">
          What each evaluator scored, and how often it matched the people who
          labelled the same items
        </p>
      </div>
      {headerActions}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export interface EvaluatorRunDetailViewProps {
  job: EvaluatorRunJob;
  task: LabellingTaskFull;
  versionLabels: Record<string, string>;
  /** When true, evaluator names link out to /evaluators/{id}. Auth pages enable this; public pages disable it. */
  linkEvaluators?: boolean;
  /** Slot rendered next to the status pill on the right (typically unused now that Share lives in `actionsSlot`). */
  shareSlot?: React.ReactNode;
  /** Slot rendered right-aligned after the status pill (Re-run / Export / Share). */
  actionsSlot?: React.ReactNode;
  /** Optional banner shown above the body (e.g. caller's export error). */
  topError?: string | null;
  /** Hide the in-body status pill — useful when the host page already
   * surfaces it (e.g. public pages render it in the title bar via
   * PublicPageLayout's `pills` slot). */
  hideStatusPill?: boolean;
  /** Called with the items the filters leave visible, so the signed-in page
   * can offer to send exactly those for review. Only that page passes it, so
   * the public shared-link page never acts on it. */
  onVisibleItemsChange?: (items: ReviewItem[]) => void;
}

/**
 * Pure presentational view of an evaluator-run detail. Owns its own UI
 * state (current item, disagreement filter). Does not fetch data — caller
 * passes in `job`, `task`, and any version labels.
 */
export function EvaluatorRunDetailView({
  job,
  task,
  versionLabels,
  linkEvaluators = true,
  shareSlot,
  actionsSlot,
  topError,
  hideStatusPill = false,
  onVisibleItemsChange,
}: EvaluatorRunDetailViewProps) {
  const [currentIndex, setCurrentIndex] = useState(0);
  // Which evaluator's judging details are open in the preview modal, if
  // any. Only used when `linkEvaluators` is true — on public pages the
  // pill row stays plain text and this never gets set.
  const [previewEvaluator, setPreviewEvaluator] = useState<{
    uuid: string;
    name: string;
  } | null>(null);
  // Both filters live in the address bar, so a reload or a shared link opens
  // the run narrowed the same way.
  const [filterDisagreements, setFilterDisagreements] = useState(
    () => readUrlParam(DISAGREEMENTS_PARAM) === "1",
  );
  const [valueFilters, setValueFilters] = useUrlValueFilters();

  const toggleDisagreements = useCallback(() => {
    const next = !filterDisagreements;
    setFilterDisagreements(next);
    writeUrlParam(DISAGREEMENTS_PARAM, next ? "1" : null);
  }, [filterDisagreements]);

  // Reset when either filter changes.
  React.useEffect(() => {
    setCurrentIndex(0);
  }, [filterDisagreements, valueFilters]);

  const evaluatorNamesById = useMemo(() => {
    const m: Record<string, string> = {};
    for (const ev of task?.evaluators ?? []) {
      const n = ev.name?.trim();
      if (ev.uuid && n) m[ev.uuid] = n;
    }
    return m;
  }, [task?.evaluators]);

  // Top-level evaluators block (with pinned version + output_config +
  // scale_min/max + variables). Source of truth for per-evaluator
  // metadata now that per-run `evaluator` / `evaluator_version` blobs
  // are gone from the API.
  //
  // Keyed by `${evaluator_id}:${evaluator_version_id}` so different
  // versions of the same evaluator carry their own labels / rubrics.
  // Falls back to a no-version key (`${evaluator_id}:`) so callers
  // without a pinned version still resolve to *some* entry.
  const getJobEvaluator = useMemo(() => {
    const byCompositeKey = new Map<string, JobEvaluator>();
    const byEvaluatorId = new Map<string, JobEvaluator>();
    for (const e of job?.evaluators ?? []) {
      if (e.evaluator_version_id) {
        byCompositeKey.set(`${e.uuid}:${e.evaluator_version_id}`, e);
      }
      if (!byEvaluatorId.has(e.uuid)) byEvaluatorId.set(e.uuid, e);
    }
    return (key: {
      evaluator_id: string;
      evaluator_version_id?: string;
    }): JobEvaluator | null => {
      if (key.evaluator_version_id) {
        const hit = byCompositeKey.get(
          `${key.evaluator_id}:${key.evaluator_version_id}`,
        );
        if (hit) return hit;
      }
      return byEvaluatorId.get(key.evaluator_id) ?? null;
    };
  }, [job?.evaluators]);

  // The summary is ready once the run has finished. Opening a finished run
  // starts on it, unless the link narrows the items, which live on Items; a
  // run that finishes while open keeps the reader on Items.
  const [tab, setTab] = useState<"summary" | "items">(() =>
    job?.status === "completed" &&
    (job.evaluators?.length ?? 0) > 0 &&
    !filterDisagreements &&
    valueFilters.length === 0
      ? "summary"
      : "items",
  );
  const detailsEvaluators = useMemo(
    () =>
      (job?.evaluators ?? []).map((e) => ({
        evaluator_id: e.uuid,
        evaluator_version_id: e.evaluator_version_id,
        name: e.name,
      })),
    [job?.evaluators],
  );

  const itemsForRun = useMemo<Item[]>(() => {
    if (!job) return [];
    const taskId = task?.uuid ?? job.task_id;
    const embedded = job.items;
    if (embedded && embedded.length > 0) {
      return orderedSnapshotsForRun(job).map((s) => snapshotToItem(s, taskId));
    }
    if (!task?.items) return [];
    const subset = job.details?.item_ids;
    if (subset && subset.length > 0) {
      const set = new Set(subset);
      return task.items.filter((i) => set.has(i.uuid));
    }
    const fromRuns = new Set<string>();
    for (const r of job.runs ?? []) {
      if (r.item_id) fromRuns.add(r.item_id);
    }
    if (fromRuns.size > 0) {
      return task.items.filter((i) => fromRuns.has(i.uuid));
    }
    const cap = job.details?.item_count;
    if (typeof cap === "number" && cap >= 0 && cap < task.items.length) {
      return task.items.slice(0, cap);
    }
    return task.items;
  }, [job, task]);

  const hasDisagreements = useMemo(
    () =>
      !!(
        job?.human_agreement &&
        job.human_agreement.items.some((item) =>
          item.evaluators.some(
            (e) =>
              e.human_annotations.length > 0 &&
              e.agreement !== null &&
              e.agreement !== 1,
          ),
        )
      ),
    [job],
  );

  // The disagreements filter counts only while its button is on screen. A
  // link can carry it in, and without the button there would be no way to
  // turn it off. Same rule as `canFilterByValue` below. Everything that
  // narrows anything reads this, never `filterDisagreements` on its own.
  const showDisagreementsOnly = filterDisagreements && hasDisagreements;

  // Both filters apply together: an item has to satisfy every active one.
  const jobEvaluators = useMemo(() => job?.evaluators ?? [], [job]);

  // There is nothing to filter by until the run has finished and produced
  // scores, so the control waits for the same moment as the result cards.
  // It also renders nothing without items to narrow or an evaluator whose
  // values can be picked, and the toolbar row must not appear for it alone.
  const canFilterByValue =
    job?.status === "completed" &&
    itemsForRun.length > 0 &&
    valueFilterEvaluators(jobEvaluators).length > 0;

  const filteredItemsForRun = useMemo(() => {
    let items = itemsForRun;
    if (showDisagreementsOnly) {
      items = items.filter((it) => {
        const itemAgreement = job?.human_agreement?.items.find(
          (i) => i.item_id === it.uuid,
        );
        if (!itemAgreement) return false;
        return itemAgreement.evaluators.some(
          (e) =>
            e.human_annotations.length > 0 &&
            e.agreement !== null &&
            e.agreement !== 1,
        );
      });
    }
    // Gated on `canFilterByValue` too: without it a filter picked on one
    // run keeps hiding items after you move to a run whose bar is hidden,
    // and there is no control on screen to clear it.
    if (canFilterByValue && usableValueFilters(valueFilters, jobEvaluators).length > 0) {
      // An evaluator can have several version rows per item; any one of
      // them matching keeps the item.
      const scoresFor = (itemUuid: string, evaluatorId: string) =>
        (job?.runs ?? [])
          .filter(
            (r) => r.item_id === itemUuid && r.evaluator_id === evaluatorId,
          )
          .map((r) => r.value?.value);
      items = items.filter((it) =>
        matchesAllValueFilters(it.uuid, valueFilters, jobEvaluators, scoresFor),
      );
    }
    return items;
  }, [
    showDisagreementsOnly,
    valueFilters,
    itemsForRun,
    job,
    canFilterByValue,
    jobEvaluators,
  ]);

  const originalIndexByUuid = useMemo(
    () => new Map(itemsForRun.map((it, i) => [it.uuid, i + 1])),
    [itemsForRun],
  );

  // Report the filtered list up so the signed-in page can offer to send
  // exactly those items for review. The run is polled, so the list is rebuilt
  // often; only report when the items themselves actually differ, otherwise
  // every poll would re-render the page around us.
  const reportedItemsRef = React.useRef<string>("");
  useEffect(() => {
    const key = filteredItemsForRun.map((it) => it.uuid).join(",");
    if (key === reportedItemsRef.current) return;
    reportedItemsRef.current = key;
    onVisibleItemsChange?.(filteredItemsForRun);
  }, [filteredItemsForRun, onVisibleItemsChange]);

  const total = filteredItemsForRun.length;
  const safeIndex = Math.min(Math.max(currentIndex, 0), Math.max(total - 1, 0));
  const currentItem: Item | undefined = filteredItemsForRun[safeIndex];

  const runsByItem = useMemo(() => {
    const m: Record<string, EvaluatorRunRow[]> = {};
    for (const r of job?.runs ?? []) {
      (m[r.item_id] = m[r.item_id] ?? []).push(r);
    }
    return m;
  }, [job]);

  // An evaluator shows on an item it fits, and on any item where the run
  // recorded a result for it. One whose type is unknown, such as a deleted
  // evaluator, shows only where it has a result.
  const evaluatorsForItem = (item: Item) => {
    const rs = runsByItem[item.uuid] ?? [];
    return detailsEvaluators.filter((e) => {
      const type = getJobEvaluator(e)?.evaluator_type;
      return (
        (type != null && evaluatorFitsItem(type, item.is_tool_call === true)) ||
        rs.some((r) => r.evaluator_id === e.evaluator_id)
      );
    });
  };

  // An item counts as done as soon as every evaluator on it has a finished
  // score, even while the rest of the run is still going.
  const itemDone = (item: Item): boolean => {
    if (!job) return false;
    const rs = runsByItem[item.uuid] ?? [];
    const evs = evaluatorsForItem(item);
    if (rs.length === 0 || evs.length === 0) return false;
    return evs.every((e) =>
      rs.some(
        (r) =>
          r.evaluator_id === e.evaluator_id &&
          (!e.evaluator_version_id ||
            r.evaluator_version_id === e.evaluator_version_id) &&
          r.status === "completed",
      ),
    );
  };

  if (
    !(
      task.type === "stt" ||
      task.type === "tts" ||
      task.type === "llm" ||
      task.type === "llm-general" ||
      task.type === "conversation"
    )
  ) {
    return null;
  }

  // Once the run has finished its summary names the evaluators, so the status
  // pill and the action buttons move up onto the "Evaluator results" heading
  // row instead of sitting on their own line.
  const summaryReady =
    job.status === "completed" && detailsEvaluators.length > 0;

  const agreementByEvaluator = new Map(
    (job.human_agreement?.evaluators ?? []).map((e) => [e.evaluator_id, e]),
  );
  const summaryRows: RunSummaryRow[] = summaryReady
    ? detailsEvaluators.map((ev) => {
        const row = agreementByEvaluator.get(ev.evaluator_id);
        const versionId = row?.evaluator_version_id ?? ev.evaluator_version_id;
        return {
          key: `${ev.evaluator_id}-${ev.evaluator_version_id ?? ""}`,
          evaluatorId: ev.evaluator_id,
          name: evaluatorDisplayName(ev, evaluatorNamesById),
          versionLabel: versionId ? (versionLabels[versionId] ?? null) : null,
          score: summariseEvaluatorRuns(
            job.runs ?? [],
            ev,
            getJobEvaluator(ev),
          ),
          agreement: row ? { ...row, current: row.agreement ?? null } : null,
        };
      })
    : [];

  const doneCount = itemsForRun.filter(itemDone).length;
  const showDoneCount =
    (job.status === "in_progress" || job.status === "queued") &&
    itemsForRun.length > 0;

  const statusPill = !hideStatusPill ? (
    <>
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${statusPillClass(
          job.status,
        )}`}
      >
        {statusLabel(job.status)}
      </span>
      {showDoneCount && (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border tabular-nums border-yellow-200 bg-yellow-50 text-yellow-800 dark:border-yellow-500/20 dark:bg-yellow-500/10 dark:text-yellow-300">
          {doneCount}/{itemsForRun.length}
        </span>
      )}
    </>
  ) : null;

  const headerActions =
    shareSlot || actionsSlot ? (
      <div className="flex items-center gap-2 flex-wrap shrink-0 ml-auto">
        {shareSlot}
        {actionsSlot}
      </div>
    ) : null;

  return (
    <>
      {!summaryReady && (
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            {detailsEvaluators.length === 0 ? (
              <span className="text-sm text-muted-foreground">—</span>
            ) : (
              detailsEvaluators.map((e) => {
                const name = evaluatorDisplayName(e, evaluatorNamesById);
                const label = e.evaluator_version_id
                  ? versionLabels[e.evaluator_version_id]
                  : null;
                const pillClass =
                  "inline-flex items-center gap-1 flex-wrap px-2 py-0.5 rounded-md text-sm font-semibold border border-border bg-muted/40 text-foreground shrink-0 text-left";
                const inner = (
                  <>
                    <span className="break-words whitespace-normal">
                      {name}
                    </span>
                    {label && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {label}
                      </span>
                    )}
                  </>
                );
                if (linkEvaluators) {
                  return (
                    <button
                      key={`${e.evaluator_id}-${e.evaluator_version_id ?? ""}`}
                      type="button"
                      onClick={() =>
                        setPreviewEvaluator({
                          uuid: e.evaluator_id,
                          name,
                        })
                      }
                      className={`${pillClass} hover:bg-muted hover:border-foreground/30 transition-colors cursor-pointer`}
                    >
                      {inner}
                    </button>
                  );
                }
                return (
                  <span
                    key={`${e.evaluator_id}-${e.evaluator_version_id ?? ""}`}
                    className={pillClass}
                  >
                    {inner}
                  </span>
                );
              })
            )}
            {statusPill}
          </div>
          {headerActions}
        </div>
      )}
      {topError && (
        <ErrorNote>
          {topError}
        </ErrorNote>
      )}

      {summaryReady && (
        <>
          <EvaluatorResultsHeading
            headerActions={headerActions}
            statusPill={statusPill}
          />
          <TabRow
            tabs={[
              { id: "summary", label: "Summary" },
              { id: "items", label: `Items (${itemsForRun.length})` },
            ]}
            active={tab}
            onChange={setTab}
          />
        </>
      )}

      {summaryReady && tab === "summary" ? (
        <div className="space-y-4">
          <EvaluatorRunSummaryTable
            rows={summaryRows}
            onOpenEvaluator={
              linkEvaluators ? (ev) => setPreviewEvaluator(ev) : undefined
            }
          />
        </div>
      ) : (
        <div className="border border-border rounded-xl [overflow:clip] flex flex-col flex-1 min-h-0">
          <div className="flex flex-col flex-1 min-h-0">
            {(hasDisagreements || canFilterByValue) && (
              <div className="border-b border-border px-4 md:px-6 py-2.5 flex items-center gap-2 flex-wrap">
                {hasDisagreements && (
                  <button
                    onClick={toggleDisagreements}
                    className={`h-8 px-3 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      filterDisagreements
                        ? "border-red-400 bg-red-500/10 text-red-700 dark:border-red-500/50 dark:bg-red-500/20 dark:text-red-400"
                        : "border-foreground/20 bg-muted/60 text-foreground hover:bg-muted hover:border-foreground/30"
                    }`}
                  >
                    {filterDisagreements
                      ? "Showing disagreements only"
                      : "Show disagreements only"}
                  </button>
                )}
                {canFilterByValue && (
                  <ItemValueFilter
                    evaluators={jobEvaluators}
                    filters={valueFilters}
                    onChange={setValueFilters}
                  />
                )}
              </div>
            )}
            <header className="border-b border-border px-4 md:px-6 py-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground truncate min-w-0">
                {(() => {
                  const p =
                    currentItem?.payload &&
                    typeof currentItem.payload === "object"
                      ? (currentItem.payload as Record<string, unknown>)
                      : null;
                  const name =
                    p && typeof p.name === "string" ? p.name.trim() : "";
                  return name || "Item";
                })()}
              </h2>
              <div className="flex items-center gap-2 justify-self-center">
                <button
                  onClick={() => setCurrentIndex(Math.max(0, currentIndex - 1))}
                  disabled={currentIndex === 0 || total === 0}
                  className="h-9 px-3 rounded-md text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Previous
                </button>
                <span className="text-sm text-muted-foreground tabular-nums px-2">
                  Item {Math.min(safeIndex + 1, Math.max(total, 1))} of {total}
                </span>
                <button
                  onClick={() =>
                    setCurrentIndex(Math.min(total - 1, currentIndex + 1))
                  }
                  disabled={currentIndex >= total - 1 || total === 0}
                  className="h-9 px-3 rounded-md text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Next
                </button>
              </div>
              <div />
            </header>

            <div className="flex flex-col md:flex-row flex-1 min-h-0">
              <div className="md:hidden w-full max-h-32 border-b border-border bg-muted/20 overflow-y-auto">
                <div className="p-2 grid grid-cols-8 gap-2">
                  {filteredItemsForRun.map((it, i) => {
                    const done = itemDone(it);
                    const isCurrent = i === safeIndex;
                    const label = originalIndexByUuid.get(it.uuid) ?? i + 1;
                    return (
                      <Tooltip
                        key={it.uuid}
                        content={`Item ${label}${done ? " (completed)" : ""}`}
                      >
                        <button
                          onClick={() => setCurrentIndex(i)}
                          aria-label={`Item ${label}${done ? " (completed)" : ""}`}
                          className={`h-10 w-full rounded-md border text-sm font-medium transition-colors cursor-pointer flex items-center justify-center ${
                            isCurrent
                              ? "border-foreground bg-foreground text-background"
                              : done
                                ? "border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/20 dark:text-blue-400"
                                : "border-border bg-background text-foreground hover:bg-muted/50"
                          }`}
                        >
                          {label}
                        </button>
                      </Tooltip>
                    );
                  })}
                </div>
              </div>
              <div className="hidden md:block relative w-20 flex-shrink-0 border-r border-border bg-muted/20">
                <div className="absolute inset-0 overflow-y-auto">
                  <div className="p-3 grid grid-cols-1 gap-2">
                    {filteredItemsForRun.map((it, i) => {
                      const done = itemDone(it);
                      const isCurrent = i === safeIndex;
                      const label = originalIndexByUuid.get(it.uuid) ?? i + 1;
                      return (
                        <Tooltip
                          key={it.uuid}
                          content={`Item ${label}${done ? " (completed)" : ""}`}
                          position="right"
                        >
                          <button
                            onClick={() => setCurrentIndex(i)}
                            aria-label={`Item ${label}${done ? " (completed)" : ""}`}
                            className={`h-10 w-full rounded-md border text-sm font-medium transition-colors cursor-pointer flex items-center justify-center ${
                              isCurrent
                                ? "border-foreground bg-foreground text-background"
                                : done
                                  ? "border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/20 dark:text-blue-400"
                                  : "border-border bg-background text-foreground hover:bg-muted/50"
                            }`}
                          >
                            {label}
                          </button>
                        </Tooltip>
                      );
                    })}
                  </div>
                </div>
              </div>

              <main className="flex-1 flex flex-col md:flex-row min-h-0 overflow-y-auto md:overflow-hidden">
                {!currentItem ? (
                  <div className="flex items-center justify-center h-full p-8 text-sm text-muted-foreground">
                    {(canFilterByValue &&
                      usableValueFilters(valueFilters, jobEvaluators).length >
                        0) ||
                    showDisagreementsOnly
                      ? "No items match this filter."
                      : "No items in this run."}
                  </div>
                ) : (
                  <ItemDetailPane
                    showJudgeNote
                    item={currentItem}
                    taskType={task.type}
                    evaluators={evaluatorsForItem(currentItem)}
                    evaluatorNamesById={evaluatorNamesById}
                    getJobEvaluator={getJobEvaluator}
                    runs={runsByItem[currentItem.uuid] ?? []}
                    versionLabels={versionLabels}
                    jobStatus={job.status}
                    humanAgreementForItem={
                      job.human_agreement?.items.find(
                        (i) => i.item_id === currentItem.uuid,
                      ) ?? null
                    }
                    evaluatorVariablesByEvaluatorId={extractEvaluatorVariables(
                      currentItem.payload,
                    )}
                    filterDisagreements={showDisagreementsOnly}
                    linkEvaluators={linkEvaluators}
                  />
                )}
              </main>
            </div>
          </div>
        </div>
      )}

      {job.status === "failed" && job.error && (
        <ErrorNote>
          <h2 className="font-semibold mb-2">
            Run failed
          </h2>
          <pre className="font-mono whitespace-pre-wrap break-words">
            {job.error}
          </pre>
        </ErrorNote>
      )}

      {linkEvaluators && (
        <EvaluatorPreviewModal
          evaluatorUuid={previewEvaluator?.uuid ?? null}
          evaluatorName={previewEvaluator?.name}
          onClose={() => setPreviewEvaluator(null)}
        />
      )}
    </>
  );
}
