"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { publicFetch } from "@/lib/publicFetch";
import { reportError } from "@/lib/reportError";
import { evaluatorFitsItem } from "@/lib/labellingItem";
import { EvaluatorVerdictCard } from "@/components/EvaluatorVerdictCard";
import { Tooltip } from "@/components/Tooltip";
import {
  AutoGrowTextarea,
  ErrorNote,
  type MetadataEntry,
} from "@/components/ui";
import { hasItemDetails, ItemDetailsBlock } from "./ItemDetailsBlock";
import { JobInfoButton, JobInfoSheet } from "./JobInfoButton";
import {
  ItemListButton,
  ItemListDrawer,
  TILE_CURRENT_CLASS,
  TILE_STATUS_CLASS,
  type ItemStatus,
} from "./ItemListDrawer";
import { useItemList } from "./useItemList";
import {
  itemNameOf,
  type LabellingTaskType,
} from "@/lib/labellingItemPreview";
import { useIsPhone } from "@/hooks/useIsPhone";
import {
  CompletedPill,
  PHONE_MAIN_BUTTON,
  PhoneFooter,
  PhoneQuestionsPanel,
  PhoneTopBar,
} from "./phone/PhoneJobLayout";
import { LabellingJobIntro } from "./LabellingJobIntro";
import { BRAND_FILL, brandStyle } from "@/lib/branding";
import { isTourActive, runTour, stopTour } from "@/lib/onboarding/engine";
import {
  buildLabellingJobTour,
  labellingJobTourId,
  type LabellingJobKind,
} from "@/lib/onboarding/tours/labellingJob";
import { ArrowDownIcon } from "@/components/icons";
import { useDialogNavKeys } from "@/hooks/useDialogNavKeys";
import { JobItemColumns } from "./JobItemColumns";
import {
  getBinaryDescription,
  getBinaryLabel,
  ratingOptions,
  ratingShowsNamesOnly,
  toRatingScale,
} from "@/lib/binaryLabels";
import { LlmItemPane } from "./item-panes/LlmItemPane";
import { LlmGeneralItemPane } from "./item-panes/LlmGeneralItemPane";
import { Section } from "./item-panes/shared";
import { ConversationItemPane } from "./item-panes/ConversationItemPane";
import { ToolCallItemPane } from "./item-panes/ToolCallItemPane";
import { SttItemPane } from "./item-panes/SttItemPane";
import { TtsItemPane } from "./item-panes/TtsItemPane";
import {
  ItemValueFilter,
  RATED_FILTER,
  matchesAllValueFilters,
  usableValueFilters,
  type ValueFilter,
  type ValueFilterEvaluator,
} from "./ItemValueFilter";
import {
  ITEM_PARAM,
  readUrlParam,
  useUrlValueFilters,
  writeUrlParam,
} from "./valueFilterUrl";
import { scheduleScrollToFirstFieldError } from "./scrollToFieldError";
import type { ReasoningMode } from "@/lib/orgs";
import type { ReviewItem } from "./SendForReviewFlow";
import {
  buildJobHumanScoreCards,
  readCannotRateReason,
  readSavedValue,
} from "./jobHumanScores";
import { CannotRateCard, FlagIcon } from "./CannotRateCard";
import { CannotRateDialog, CannotRateReasoning } from "./CannotRateDialog";
import type { EvaluatorScoreCard } from "./EvaluatorScoreCards";

function fireConfetti() {
  if (typeof window === "undefined") return;
  const burst = (originX: number) => {
    confetti({
      particleCount: 80,
      spread: 70,
      startVelocity: 45,
      origin: { x: originX, y: 0.7 },
      colors: ["#22c55e", "#3b82f6", "#a855f7", "#f59e0b", "#ef4444"],
    });
  };
  burst(0.2);
  burst(0.5);
  burst(0.8);
  setTimeout(() => burst(0.5), 250);
}

type Job = {
  uuid: string;
  status: "pending" | "in_progress" | "completed";
  created_at: string;
  completed_at: string | null;
  /** Backend marks the read-only viewer link state on completed jobs. */
  is_public?: boolean;
  view_token?: string | null;
  /** Whether the per-item comments box is offered to the annotator.
   * Absent means true, which is how every job created before this behaves. */
  comments_enabled?: boolean;
  /** False shows rating options by name alone. Absent means true. */
  show_rating_scores?: boolean;
  /** When the labeller first skipped or finished the intro. */
  welcome_seen_at?: string | null;
};

type Annotator = { uuid: string; name: string };

export type Task = {
  uuid: string;
  name: string;
  type: "llm" | "llm-general" | "stt" | "tts" | "conversation";
  description: string | null;
};

type Evaluator = {
  uuid: string;
  name: string;
  description: string | null;
  evaluator_type: string;
  output_type: "binary" | "rating" | string;
  /** When true the annotator may leave this one blank and still submit.
   * Frozen on the job at creation time; absent means required. */
  is_optional?: boolean;
  /** How this label's reasoning box behaves for the annotator. Resolved by the
   * backend: the label's own value, or the job's value on older jobs. */
  reasoning_mode?: ReasoningMode;
  // Rating bounds returned by the backend (null/absent for binary
  // evaluators). Threaded into EvaluatorVerdictCard so the rating
  // buttons render `scale_min..scale_max` instead of the default 1..5.
  scale_min?: number | null;
  scale_max?: number | null;
  // Full version output_config returned by the backend. For binary
  // evaluators the two entries (value: true / value: false) carry the
  // custom labels and per-level rubric descriptions; for rating
  // evaluators the entries carry the per-level rubric. Optional —
  // legacy rows may omit it entirely.
  output_config?: {
    scale?: {
      value: boolean | number | string;
      name?: string | null;
      description?: string | null;
      color?: string | null;
    }[];
  } | null;
};

export type Item = {
  id: number;
  uuid: string;
  task_id: string;
  payload: Record<string, unknown> | unknown;
  created_at: string;
  deleted_at: string | null;
  /** True when this row's answer was a tool call rather than a written
   * reply. Set by the backend; absent on an older response. */
  is_tool_call?: boolean;
  metadata?: MetadataEntry[] | null;
};

type Annotation = {
  uuid: string;
  job_id: string;
  item_id: string;
  evaluator_id: string | null;
  value: { value?: unknown; comment?: unknown } | unknown;
  created_at: string;
  updated_at: string;
};

type JobResponse = {
  job: Job;
  annotator: Annotator;
  task: Task;
  evaluators: Evaluator[];
  items: Item[];
  annotations: Annotation[];
  /** True when fetched via the read-only viewer token; false on the annotator route. */
  read_only?: boolean;
  /** Missing on an older backend: no logo, no colour. */
  branding?: { logo_url: string | null; primary_colour: string | null };
  /** Missing on an older backend: the standard welcome. */
  welcome?: {
    heading: string | null;
    description: string | null;
    show_example_image: boolean;
  };
};

type LoadState =
  | { status: "loading" }
  | { status: "ok"; data: JobResponse }
  | { status: "not_found" }
  | { status: "error"; message: string };

type FieldKey = string;
type FieldValue = { value: unknown; comment: string };

function fieldKey(itemId: string, evaluatorId: string): FieldKey {
  return `${itemId}:${evaluatorId}`;
}

/** The evaluators that apply to one row. The cards, the "is this row
 * finished?" checks and the submit guard all ask here, so they cannot disagree. */
function evaluatorsForItem(
  evaluators: Evaluator[],
  item: { is_tool_call?: boolean } | null | undefined,
): Evaluator[] {
  return evaluators.filter((ev) =>
    evaluatorFitsItem(ev.evaluator_type, item?.is_tool_call === true),
  );
}

/** The evaluators an annotator must answer before an item counts as done.
 * Everything that asks "is this item finished?" goes through here. */
function requiredOnly(evaluators: Evaluator[]): Evaluator[] {
  return evaluators.filter((ev) => ev.is_optional !== true);
}

function hasFieldValue(f?: FieldValue): boolean {
  return !!f && f.value !== undefined && f.value !== null && f.value !== "";
}

function GreenBar({
  label,
  done,
  total,
  className,
}: {
  label: string;
  done: number;
  total: number;
  className: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      className={`bg-muted ${className}`}
    >
      <div
        className="h-full bg-green-500 transition-[width] duration-300"
        style={{ width: `${total > 0 ? (done / total) * 100 : 0}%` }}
      />
    </div>
  );
}

/** Which intro a job gets. Tool-call items are not a kind of task of their own,
 *  so a job counts as one only when every item is a tool call. */
function introKind(data: JobResponse): LabellingJobKind {
  if (
    data.items.length > 0 &&
    data.items.every((it) => it.is_tool_call === true)
  )
    return "tool-call";
  const type = data.task.type;
  return type === "conversation" ||
    type === "llm-general" ||
    type === "stt" ||
    type === "tts"
    ? type
    : "llm";
}

function drawableOutputType(ev: Evaluator): "binary" | "rating" | null {
  return ev.output_type === "binary" || ev.output_type === "rating"
    ? ev.output_type
    : null;
}

/** The questions on an item and how many look answered, for the progress bar
 *  above the questions and the one at the bottom of a phone. */
function questionProgress(
  evaluators: Evaluator[],
  item: Item,
  fields: Record<FieldKey, FieldValue>,
  reasonsStillNeeded: Set<FieldKey>,
  previewAnswerUuid: string | null,
) {
  // An evaluator of a type this page cannot draw has nothing to answer, so it
  // gets no number and does not count towards the total.
  const questions = evaluatorsForItem(evaluators, item).filter(
    drawableOutputType,
  );
  // An answer the save would refuse for having no reason is not finished yet.
  // The walkthrough can show one question as answered: drawn, never stored.
  const looksAnswered = (ev: Evaluator) => {
    const k = fieldKey(item.uuid, ev.uuid);
    return (
      (hasFieldValue(fields[k]) && !reasonsStillNeeded.has(k)) ||
      previewAnswerUuid === ev.uuid
    );
  };
  return {
    questions,
    looksAnswered,
    answeredCount: questions.filter(looksAnswered).length,
  };
}

function AllQuestionsAnswered() {
  return (
    <span className="shrink-0 inline-flex items-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-400">
      <svg
        className="w-4 h-4"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
        aria-hidden
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4.5 12.75l6 6 9-13.5"
        />
      </svg>
      All questions answered
    </span>
  );
}

const ANSWER_BELOW_CLASS =
  "shrink-0 inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-full text-sm font-semibold border border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-300";

function readSavedComment(v: unknown): string {
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    if ("reasoning" in obj && typeof obj.reasoning === "string") {
      return obj.reasoning as string;
    }
    if ("comment" in obj && typeof obj.comment === "string") {
      return obj.comment as string;
    }
  }
  return "";
}

export type AnnotationJobMode = "public" | "admin" | "public-readonly";

export type AnnotationJobMeta = {
  task: { uuid: string; name: string; type: string };
  annotator: { uuid: string; name: string };
  jobStatus: "pending" | "in_progress" | "completed";
  evaluators: { uuid: string; name: string }[];
  /** One card per evaluator the annotator scored, for the read-only pages. */
  humanScores: EvaluatorScoreCard[];
  /** Job UUID + share state, threaded through so the admin wrapper can render
   * the visibility toggle for the read-only viewer link. */
  job: {
    uuid: string;
    is_public: boolean;
    view_token: string | null;
  };
};

/**
 * Shared status-pill styling for annotation jobs. Both the admin job page
 * and the public read-only viewer render the same pill — keep the colour
 * map + label here so they don't drift.
 */
export function jobStatusPillClass(
  status: AnnotationJobMeta["jobStatus"],
): string {
  switch (status) {
    case "completed":
      return "border-green-200 bg-green-100 text-green-700 dark:border-green-500/30 dark:bg-green-500/20 dark:text-green-400";
    case "in_progress":
      return "border-yellow-200 bg-yellow-100 text-yellow-700 dark:border-yellow-500/30 dark:bg-yellow-500/20 dark:text-yellow-400";
    default:
      return "border-gray-200 bg-gray-100 text-gray-700 dark:border-gray-500/30 dark:bg-gray-500/20 dark:text-gray-300";
  }
}

export function jobStatusLabel(status: AnnotationJobMeta["jobStatus"]): string {
  if (status === "in_progress") return "In progress";
  if (status === "completed") return "Completed";
  return "Pending";
}

/** Stable empty lists so the visible-items memo doesn't rerun while loading. */
const NO_ITEMS: Item[] = [];
const NO_EVALUATORS: Evaluator[] = [];

// How each item in the item list reads, by its state.
const ITEM_LIST_STATUS_TEXT: Record<ItemStatus, string> = {
  completed: "Completed",
  "in progress": "In progress",
  "cannot be rated": "Cannot be rated",
};

export function AnnotationJobView({
  token,
  mode,
  fillViewport = true,
  onLoaded,
  onVisibleItemsChange,
}: {
  token: string;
  mode: AnnotationJobMode;
  /** Use min-h-screen on the outer wrapper. Set false when embedded in AppLayout. */
  fillViewport?: boolean;
  /** Called once the job data is fetched. Useful for the admin wrapper to render task/annotator info above the card. */
  onLoaded?: (meta: AnnotationJobMeta) => void;
  /**
   * Called with the items the filters leave visible, so a signed-in page can
   * offer to send exactly those for review. Only those pages pass it, so the
   * annotator links that anyone can open never act on it.
   */
  onVisibleItemsChange?: (items: ReviewItem[]) => void;
}) {
  const [state, setState] = useState<LoadState>({ status: "loading" });
  // The open item, by id: a position would point at another item as soon as
  // the list it counts in changes.
  const [currentUuid, setCurrentUuid] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<FieldKey, FieldValue>>({});
  // What the server holds for each label, so an edit or a removal on screen
  // can be told apart from what was saved.
  const [saved, setSaved] = useState<Record<FieldKey, FieldValue>>({});
  // Per-item free-text comments, stored against the `evaluator_id IS NULL`
  // slot for each (job, item). `itemComments` holds the current editor
  // value; `savedComments` snapshots what the server has so we only POST
  // when it actually changed.
  const [itemComments, setItemComments] = useState<Record<string, string>>({});
  const [savedComments, setSavedComments] = useState<Record<string, string>>(
    {},
  );
  // The reasoning of every item marked as one that cannot be rated, on screen
  // and as saved. Kept on the same `evaluator_id IS NULL` slot as the comment.
  const [cannotRate, setCannotRate] = useState<Record<string, string>>({});
  const [savedCannotRate, setSavedCannotRate] = useState<
    Record<string, string>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  // Admin-only "show items scored X" filter over the annotator's answers.
  // Kept in the address bar so a reload keeps the same filters on.
  const [valueFilters, setValueFilters] = useUrlValueFilters();

  const isReadOnlyMode = mode === "admin" || mode === "public-readonly";
  // The filter is for whoever owns the task reviewing what came back. It is
  // deliberately NOT keyed off `isReadOnlyMode`, which also covers the
  // shared read-only link — that viewer gets the job as it was labelled,
  // with no controls of their own. It also waits for the first label,
  // since there is nothing to filter by on a job nobody has started.
  const canFilterByValue =
    mode === "admin" &&
    (Object.keys(saved).length > 0 || Object.keys(savedCannotRate).length > 0);

  const initialise = useCallback(
    (data: JobResponse) => {
      const next: Record<FieldKey, FieldValue> = {};
      const savedNow: Record<FieldKey, FieldValue> = {};
      const comments: Record<string, string> = {};
      const marks: Record<string, string> = {};
      for (const a of data.annotations) {
        if (!a.evaluator_id) {
          const c = readSavedComment(a.value);
          if (c) comments[a.item_id] = c;
          const reason = readCannotRateReason(a);
          if (reason !== null) marks[a.item_id] = reason;
          continue;
        }
        const value = readSavedValue(a.value);
        // A row saved with no value is an old blank answer: not answered.
        if (value === null || value === undefined) continue;
        const k = fieldKey(a.item_id, a.evaluator_id);
        next[k] = { value, comment: readSavedComment(a.value) };
        savedNow[k] = next[k];
      }
      setFields(next);
      setSaved(savedNow);
      setItemComments(comments);
      setSavedComments(comments);
      setCannotRate(marks);
      setSavedCannotRate(marks);

      // A reload or a shared link names the item that was open; honour that
      // over either default below, in every mode.
      const urlItemId = readUrlParam(ITEM_PARAM);
      if (urlItemId && data.items.some((it) => it.uuid === urlItemId)) {
        setCurrentUuid(urlItemId);
        return;
      }

      // Read-only views (admin, public-readonly) always start on the first
      // item — they're reviewing what's been labelled, not picking up where
      // the annotator left off. Write mode jumps to the first item that
      // still has at least one unlabelled evaluator.
      if (isReadOnlyMode) {
        setCurrentUuid(data.items[0]?.uuid ?? null);
        return;
      }
      const firstIncomplete = data.items.find(
        (it) =>
          !(it.uuid in marks) &&
          requiredOnly(evaluatorsForItem(data.evaluators, it)).some(
            (ev) => !(fieldKey(it.uuid, ev.uuid) in savedNow),
          ),
      );
      setCurrentUuid((firstIncomplete ?? data.items[0])?.uuid ?? null);
    },
    [isReadOnlyMode],
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    // The viewer-token endpoint is mounted under …/jobs/view/{token}; the
    // annotator's own (read+write) endpoint stays at …/jobs/{token}.
    const fetchPath =
      mode === "public-readonly"
        ? `/public/annotation-jobs/view/${encodeURIComponent(token)}`
        : `/public/annotation-jobs/${encodeURIComponent(token)}`;
    const run = async () => {
      const result = await publicFetch<JobResponse>(fetchPath);
      if (cancelled) return;
      if (!result.ok) {
        if (result.status === 404) setState({ status: "not_found" });
        else
          setState({
            status: "error",
            message: `Request failed (${result.status})`,
          });
        return;
      }
      initialise(result.data);
      setState({ status: "ok", data: result.data });
      onLoaded?.({
        task: {
          uuid: result.data.task.uuid,
          name: result.data.task.name,
          type: result.data.task.type,
        },
        annotator: {
          uuid: result.data.annotator.uuid,
          name: result.data.annotator.name,
        },
        jobStatus: result.data.job.status,
        evaluators: result.data.evaluators.map((e) => ({
          uuid: e.uuid,
          name: e.name,
        })),
        humanScores: buildJobHumanScoreCards(
          result.data.evaluators,
          result.data.annotations,
        ),
        job: {
          uuid: result.data.job.uuid,
          is_public: result.data.job.is_public ?? false,
          view_token: result.data.job.view_token ?? null,
        },
      });
    };
    run().catch((err) => {
      if (!cancelled)
        setState({
          status: "error",
          message: err instanceof Error ? err.message : "Network error",
        });
    });
    return () => {
      cancelled = true;
    };
  }, [token, initialise, onLoaded]);

  // Pulling down on the labeller's own page must not reload it: the answers
  // on screen are not saved yet. Embedded pages leave the setting alone.
  useEffect(() => {
    if (!fillViewport) return;
    const targets = [document.documentElement, document.body];
    const before = targets.map((el) => el.style.overscrollBehaviorY);
    targets.forEach((el) => (el.style.overscrollBehaviorY = "none"));
    return () =>
      targets.forEach((el, i) => (el.style.overscrollBehaviorY = before[i]));
  }, [fillViewport]);

  const allItems = state.status === "ok" ? state.data.items : NO_ITEMS;
  const allEvaluators =
    state.status === "ok" ? state.data.evaluators : NO_EVALUATORS;
  const filterEvaluators = useMemo(
    () => [...allEvaluators, RATED_FILTER],
    [allEvaluators],
  );
  // Only the items the annotator scored one of the picked values. An item
  // with no answer for that evaluator never matches, and neither does one they
  // could not rate, whose earlier answers no longer count.
  const itemsMatching = (filters: ValueFilter[]) => {
    if (
      !canFilterByValue ||
      usableValueFilters(filters, filterEvaluators).length === 0
    ) {
      return allItems;
    }
    const scoresFor = (itemUuid: string, evaluatorId: string) => {
      const marked = itemUuid in cannotRate;
      if (evaluatorId === RATED_FILTER.uuid) {
        const rated = allEvaluators.some((ev) =>
          hasFieldValue(fields[fieldKey(itemUuid, ev.uuid)]),
        );
        return marked ? [false] : rated ? [true] : [];
      }
      return marked ? [] : [fields[fieldKey(itemUuid, evaluatorId)]?.value];
    };
    return allItems.filter((it) =>
      matchesAllValueFilters(it.uuid, filters, filterEvaluators, scoresFor),
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const visibleItems = useMemo(
    () => itemsMatching(valueFilters),
    [
      allItems,
      filterEvaluators,
      fields,
      cannotRate,
      canFilterByValue,
      valueFilters,
    ],
  );

  // A filter change always lands the viewer on the first matching item.
  const handleValueFilterChange = (next: ValueFilter[]) => {
    setValueFilters(next);
    setCurrentUuid(itemsMatching(next)[0]?.uuid ?? null);
  };

  // Report the filtered list up so a signed-in page can offer to send exactly
  // those items for review. The list is rebuilt whenever an answer changes,
  // which would re-render the page around us on every keystroke, so only
  // report when the items themselves actually differ.
  const reportedItemsRef = useRef<string>("");
  useEffect(() => {
    const key = visibleItems.map((it) => it.uuid).join(",");
    if (key === reportedItemsRef.current) return;
    reportedItemsRef.current = key;
    onVisibleItemsChange?.(visibleItems);
  }, [visibleItems, onVisibleItemsChange]);

  const wrapperClass = fillViewport
    ? "h-dvh bg-background text-foreground flex flex-col overflow-hidden"
    : "flex flex-col flex-1 min-h-0";

  if (state.status === "loading") {
    return (
      <div className={`${wrapperClass} items-center justify-center p-6`}>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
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
          Loading
        </div>
      </div>
    );
  }

  if (state.status === "not_found") {
    return (
      <div className={`${wrapperClass} items-center justify-center p-6`}>
        <div className="max-w-md w-full text-center space-y-3">
          <h1 className="text-lg font-semibold">This link does not work</h1>
          <p className="text-sm text-muted-foreground">
            It is either wrong, or it has been removed.
          </p>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className={`${wrapperClass} items-center justify-center p-6`}>
        <div className="max-w-md w-full text-center space-y-2">
          <h1 className="text-lg font-semibold">Something went wrong</h1>
          <p className="text-sm text-muted-foreground">{state.message}</p>
        </div>
      </div>
    );
  }

  const { data } = state;
  // Inner view treats `isAdmin` as a generic read-only flag — both the admin
  // wrapper and the public read-only viewer should disable writes.
  const isAdmin = isReadOnlyMode;
  const evaluators = data.evaluators;
  const currentItem =
    visibleItems.find((it) => it.uuid === currentUuid) ?? visibleItems[0];

  return (
    <AnnotateView
      data={data}
      items={visibleItems}
      valueFilters={valueFilters}
      filterEvaluators={filterEvaluators}
      canFilterByValue={canFilterByValue}
      onValueFilterChange={handleValueFilterChange}
      isAdmin={isAdmin}
      onJumpTo={setCurrentUuid}
      currentItem={currentItem}
      evaluators={evaluators}
      fields={fields}
      setFields={setFields}
      saved={saved}
      setSaved={setSaved}
      itemComments={itemComments}
      setItemComments={setItemComments}
      savedComments={savedComments}
      setSavedComments={setSavedComments}
      cannotRate={cannotRate}
      setCannotRate={setCannotRate}
      savedCannotRate={savedCannotRate}
      setSavedCannotRate={setSavedCannotRate}
      submitting={submitting}
      setSubmitting={setSubmitting}
      topError={topError}
      setTopError={setTopError}
      token={token}
      fillViewport={fillViewport}
      onJobUpdate={(job) => setState({ status: "ok", data: { ...data, job } })}
    />
  );
}

type ViewProps = {
  data: JobResponse;
  /** The items to show — `data.items` unless the admin filter narrowed them. */
  items: Item[];
  valueFilters: ValueFilter[];
  /** What the items can be filtered by. */
  filterEvaluators: ValueFilterEvaluator[];
  /** Admin view only — the shared read-only link gets no filter. */
  canFilterByValue: boolean;
  onValueFilterChange: (next: ValueFilter[]) => void;
  isAdmin: boolean;
  fillViewport: boolean;
  /** Opens an item, by id. */
  onJumpTo: (uuid: string) => void;
  currentItem: Item | undefined;
  evaluators: Evaluator[];
  fields: Record<FieldKey, FieldValue>;
  setFields: React.Dispatch<React.SetStateAction<Record<FieldKey, FieldValue>>>;
  saved: Record<FieldKey, FieldValue>;
  setSaved: React.Dispatch<React.SetStateAction<Record<FieldKey, FieldValue>>>;
  itemComments: Record<string, string>;
  setItemComments: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  savedComments: Record<string, string>;
  setSavedComments: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  /** The reasoning of each item marked as one that cannot be rated. */
  cannotRate: Record<string, string>;
  setCannotRate: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  savedCannotRate: Record<string, string>;
  setSavedCannotRate: React.Dispatch<
    React.SetStateAction<Record<string, string>>
  >;
  submitting: boolean;
  setSubmitting: (b: boolean) => void;
  topError: string | null;
  setTopError: (s: string | null) => void;
  token: string;
  onJobUpdate: (job: Job) => void;
};

function AnnotateView({
  data,
  items,
  valueFilters,
  filterEvaluators,
  canFilterByValue,
  onValueFilterChange,
  isAdmin,
  fillViewport,
  onJumpTo,
  currentItem,
  evaluators,
  fields,
  setFields,
  saved,
  setSaved,
  itemComments,
  setItemComments,
  savedComments,
  setSavedComments,
  cannotRate,
  setCannotRate,
  savedCannotRate,
  setSavedCannotRate,
  submitting,
  setSubmitting,
  topError,
  setTopError,
  token,
  onJobUpdate,
}: ViewProps) {
  const isCompleted = data.job.status === "completed";
  // Frozen on the job. Absent keeps the comments box offered.
  const commentsEnabled = data.job.comments_enabled !== false;
  const showRatingScores = data.job.show_rating_scores !== false;
  const filterActive =
    canFilterByValue &&
    usableValueFilters(valueFilters, filterEvaluators).length > 0;
  // 1-based position in the unfiltered list, so a filtered strip still shows
  // each item's real number.
  const originalIndexByUuid = useMemo(
    () => new Map(data.items.map((it, i) => [it.uuid, i + 1])),
    [data.items],
  );

  // Keep the address bar pointed at whichever item is open, from every way
  // of getting there (initial load, Previous/Next, the sidebar, a filter
  // change), so reloading or sharing the link lands back on it.
  useEffect(() => {
    writeUrlParam(ITEM_PARAM, currentItem?.uuid ?? null);
  }, [currentItem?.uuid]);

  const prevStatus = useRef(data.job.status);
  useEffect(() => {
    if (
      !isAdmin &&
      prevStatus.current !== "completed" &&
      data.job.status === "completed"
    ) {
      fireConfetti();
    }
    prevStatus.current = data.job.status;
  }, [data.job.status, isAdmin]);

  // Which evaluators apply depends on the row, so these are looked up by
  // item id rather than held as one list.
  const itemById = useMemo(() => {
    const m = new Map<string, Item>();
    for (const it of data.items) m.set(it.uuid, it);
    return m;
  }, [data.items]);
  const evaluatorsFor = useCallback(
    (itemId: string) => evaluatorsForItem(evaluators, itemById.get(itemId)),
    [evaluators, itemById],
  );
  // Optional evaluators may be left blank, so every "is this item finished?"
  // question is asked of the required ones only.
  const requiredEvaluatorsFor = useCallback(
    (itemId: string) => requiredOnly(evaluatorsFor(itemId)),
    [evaluatorsFor],
  );

  // Shared answered / dirty checks, so the submit guard, the navigate guard,
  // and the button label all agree on what counts as answered or edited.
  const evaluatorAnswered = (itemId: string, ev: Evaluator) =>
    hasFieldValue(fields[fieldKey(itemId, ev.uuid)]);

  const isSaved = (itemId: string, ev: Evaluator) =>
    fieldKey(itemId, ev.uuid) in saved;
  // The label on screen differs from what the server holds: a new answer,
  // a changed answer or reasoning, or a saved answer that was removed.
  const fieldDirty = (itemId: string, ev: Evaluator) => {
    const k = fieldKey(itemId, ev.uuid);
    const f = fields[k];
    const s = saved[k];
    if (!s) return hasFieldValue(f);
    if (!hasFieldValue(f)) return true;
    return f.value !== s.value || (f.comment ?? "") !== (s.comment ?? "");
  };
  const commentChangedFor = (itemId: string) =>
    (itemComments[itemId] ?? "").trim() !==
    (savedComments[itemId] ?? "").trim();
  const isMarked = (itemId: string) => itemId in cannotRate;
  // Marked as one that cannot be rated when last saved, and since put back to
  // be rated on screen.
  const isUnmarked = (itemId: string) =>
    itemId in savedCannotRate && !isMarked(itemId);
  // The answers given before an item was marked do not count, so they do not
  // make it unsaved either.
  const itemDirty = (itemId: string) =>
    commentChangedFor(itemId) ||
    (isMarked(itemId)
      ? cannotRate[itemId].trim() !== savedCannotRate[itemId]
      : isUnmarked(itemId) ||
        evaluatorsFor(itemId).some((ev) => fieldDirty(itemId, ev)));

  // A row counts as finished only when every required evaluator is saved,
  // something was actually saved for it (a task whose evaluators are all
  // optional would otherwise read as finished before anyone touched it),
  // and nothing on screen differs from what was saved, so an edited or
  // removed answer leaves the row unfinished until it is saved.
  const itemCompleted = (itemId: string) => {
    if (isMarked(itemId)) return true;
    if (isUnmarked(itemId)) return false;
    const applicable = evaluatorsFor(itemId);
    const savedFor = (ev: Evaluator) => isSaved(itemId, ev);
    if (!requiredOnly(applicable).every(savedFor)) return false;
    if (!applicable.some(savedFor)) return false;
    return !applicable.some((ev) => fieldDirty(itemId, ev));
  };
  // Something changed, and every required evaluator is either answered or
  // was saved before (blank now because the annotator removed it).
  const canSaveItem = (itemId: string) =>
    itemDirty(itemId) &&
    requiredEvaluatorsFor(itemId).every(
      (ev) => evaluatorAnswered(itemId, ev) || isSaved(itemId, ev),
    );
  // How an item reads in the item list: finished, started (some answer on
  // screen, saved or not), or untouched.
  const itemListStatus = (itemId: string): ItemStatus | null =>
    isMarked(itemId)
      ? "cannot be rated"
      : itemCompleted(itemId)
        ? "completed"
        : evaluatorsFor(itemId).some((ev) => evaluatorAnswered(itemId, ev))
          ? "in progress"
          : null;
  // Worked out once per render: the phone list, the desktop list and the
  // count of unfinished items all read it.
  const statusByItem = new Map(
    items.map((it) => [it.uuid, itemListStatus(it.uuid)]),
  );

  const itemsDone = items.filter((it) => itemCompleted(it.uuid)).length;

  // The list of items: its search, tab and filter narrow what Previous, Next
  // and the numbers move through, never which item is open or its number.
  const itemList = useItemList(
    items,
    data.task.type as LabellingTaskType,
    itemCompleted,
    originalIndexByUuid,
  );
  const [listOpen, setListOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const isPhone = useIsPhone();
  const shown = itemList.shown;
  const currentIndex = currentItem ? items.indexOf(currentItem) : -1;
  const currentNumber = currentItem ? itemList.numberOf(currentItem.uuid) : 0;
  const before = shown.filter(
    (it) => itemList.numberOf(it.uuid) < currentNumber,
  );
  const prevItem = before[before.length - 1];
  const nextItem = shown.find(
    (it) => itemList.numberOf(it.uuid) > currentNumber,
  );

  // Labels whose reasoning box is empty, marked red after a save was
  // refused. Emptied as soon as the annotator starts typing in one.
  const [missingReasoningKeys, setMissingReasoningKeys] = useState<
    Set<FieldKey>
  >(new Set());
  const evaluatorsPaneRef = useRef<HTMLDivElement | null>(null);
  const [cannotRateOpen, setCannotRateOpen] = useState(false);
  // The reasoning of a marked item was emptied and Update pressed.
  const [reasoningMissing, setReasoningMissing] = useState(false);
  // Required questions marked red after Submit was pressed without them.
  // Emptied one by one as they are answered, and when the item changes.
  const [missingAnswerKeys, setMissingAnswerKeys] = useState<Set<FieldKey>>(
    new Set(),
  );

  const setField = (key: FieldKey, partial: Partial<FieldValue>) => {
    // Removing an answer empties its reasoning box too.
    if (partial.value === null) partial = { value: null, comment: "" };
    if (partial.value !== undefined && partial.value !== null) {
      setMissingAnswerKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
    if (
      partial.value === null ||
      (typeof partial.comment === "string" && partial.comment.trim())
    ) {
      setMissingReasoningKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
    setFields((prev) => ({
      ...prev,
      [key]: {
        value: prev[key]?.value,
        comment: prev[key]?.comment ?? "",
        ...partial,
      },
    }));
  };

  /** Labels on this item that require reasoning, differ from what is saved,
   * and have none. A label that arrived already answered with no reasoning (a
   * bulk upload of existing labels can carry a score alone) is not asked for
   * it unless the annotator changes it: it is not theirs to explain, and
   * asking would leave them unable to save the item at all. */
  const reasoningMissingFor = (itemId: string): FieldKey[] =>
    evaluatorsFor(itemId)
      .filter((ev) => {
        const f = fields[fieldKey(itemId, ev.uuid)];
        return (
          ev.reasoning_mode === "required" &&
          fieldDirty(itemId, ev) &&
          hasFieldValue(f) &&
          !(f?.comment ?? "").trim()
        );
      })
      .map((ev) => fieldKey(itemId, ev.uuid));

  // Only a question the page can draw can be gone to.
  const firstUnansweredRequired = (itemId: string) =>
    requiredEvaluatorsFor(itemId)
      .filter(drawableOutputType)
      .find((ev) => !evaluatorAnswered(itemId, ev));
  const scrollToQuestion = (ev: Evaluator, behavior: ScrollBehavior) =>
    document
      .getElementById(`question-${ev.uuid}`)
      ?.scrollIntoView({ behavior, block: "start" });

  // A new item starts from the top of the right column, so its details can be
  // read first. An item already started opens on the first required question
  // left. On a phone the columns are stacked, so the row holding them is what
  // scrolls.
  useEffect(() => {
    setQuestionsUp(false);
    const pane = evaluatorsPaneRef.current;
    if (!pane || !currentItem) return;
    pane.scrollTop = 0;
    if (pane.parentElement) pane.parentElement.scrollTop = 0;
    setMissingAnswerKeys(new Set());
    setReasoningMissing(false);
    if (isAdmin || isMarked(currentItem.uuid)) return;
    const started = evaluatorsFor(currentItem.uuid).some((ev) =>
      evaluatorAnswered(currentItem.uuid, ev),
    );
    const next = firstUnansweredRequired(currentItem.uuid);
    if (started && next) scrollToQuestion(next, "auto");
    // Only moving to another item lands the reader, never answering on this one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.uuid]);

  // Red borders are painted first, then the first one is scrolled into view,
  // the same as the item dialogs do with their invalid fields.
  useEffect(() => {
    if (missingReasoningKeys.size === 0) return;
    return scheduleScrollToFirstFieldError(evaluatorsPaneRef.current);
  }, [missingReasoningKeys]);

  // `advance` controls the auto-jump to the next item. It's true for the
  // explicit "Submit & Next" button, and false when we save silently because
  // the annotator navigated away: there we jump to wherever they clicked,
  // not to the next incomplete item. Returns whether the save succeeded so
  // the caller can decide whether to leave the item.
  // `markReason` marks the item as one that cannot be rated.
  const handleSubmitItem = async ({
    advance = true,
    markReason,
  }: { advance?: boolean; markReason?: string } = {}): Promise<boolean> => {
    if (isAdmin) return false;
    if (!currentItem || submitting) return false;
    setTopError(null);

    const reason = (markReason ?? cannotRate[currentItem.uuid])?.trim();
    const marking = reason !== undefined;
    if (reason === "") {
      setReasoningMissing(true);
      return false;
    }

    // Nothing is sent until every changed label that requires reasoning has
    // it. The boxes go red and the first one is scrolled to, so the
    // annotator is told where to write rather than only that something is
    // wrong.
    const missing = marking ? [] : reasoningMissingFor(currentItem.uuid);
    if (missing.length > 0) {
      setMissingReasoningKeys(new Set(missing));
      return false;
    }
    setMissingReasoningKeys(new Set());

    const annotationsBody: {
      evaluator_id: string | null;
      value: Record<string, unknown> | null;
    }[] = [];
    const sent: Record<FieldKey, FieldValue> = {};
    const removed: FieldKey[] = [];
    // The row's own evaluators, not the task's whole list: an AI judge that
    // does not apply to this row has no answer and would refuse the save.
    // A marked item sends none: its earlier answers stay stored, uncounted,
    // and come back if the mark is taken off.
    for (const ev of marking ? [] : evaluatorsFor(currentItem.uuid)) {
      const k = fieldKey(currentItem.uuid, ev.uuid);
      const f = fields[k];
      if (!hasFieldValue(f)) {
        // A blank answer that was saved before was removed: a null value
        // deletes it. A blank optional evaluator never saved is not sent; a
        // blank required one never saved means there is nothing to save yet.
        if (k in saved) {
          annotationsBody.push({ evaluator_id: ev.uuid, value: null });
          removed.push(k);
          continue;
        }
        if (ev.is_optional === true) continue;
        return false;
      }
      annotationsBody.push({
        evaluator_id: ev.uuid,
        value: {
          value: f.value,
          ...(f.comment ? { reasoning: f.comment } : {}),
        },
      });
      sent[k] = { value: f.value, comment: f.comment ?? "" };
    }

    // Item-level free-text comment lives on the `evaluator_id IS NULL`
    // slot. Only send when it actually changed since the last save — the
    // backend overwrites whatever's there, so an unchanged value is wasted
    // work, and we'd erase a saved comment if we sent an empty string for
    // an item that never had one edited.
    const currentComment = (itemComments[currentItem.uuid] ?? "").trim();
    const commentChanged = commentChangedFor(currentItem.uuid);
    // The comment and the mark share one stored value, so each is sent with
    // the other.
    const unmarking = isUnmarked(currentItem.uuid);
    if (marking) {
      annotationsBody.push({
        evaluator_id: null,
        value: {
          ...(currentComment ? { comment: currentComment } : {}),
          cannot_rate: true,
          cannot_rate_reason: reason,
        },
      });
    } else if (commentChanged || unmarking) {
      annotationsBody.push({
        evaluator_id: null,
        value:
          unmarking && !currentComment ? null : { comment: currentComment },
      });
    }
    // Nothing answered and nothing to remove: Submit & Next just moves on.
    if (annotationsBody.length === 0) {
      if (advance && nextItem) onJumpTo(nextItem.uuid);
      return true;
    }

    // Saving an item for the first time moves on to the next one; updating
    // an item that already had answers saved stays on it.
    const firstSave =
      markReason !== undefined ||
      unmarking ||
      (!marking &&
        !evaluatorsFor(currentItem.uuid).some((ev) =>
          isSaved(currentItem.uuid, ev),
        ));

    setSubmitting(true);
    try {
      const result = await publicFetch<{
        saved: string[];
        count: number;
        status: Job["status"];
      }>(`/public/annotation-jobs/${encodeURIComponent(token)}/annotations`, {
        method: "POST",
        body: {
          item_id: currentItem.uuid,
          annotations: annotationsBody,
        },
      });
      if (!result.ok) {
        setTopError(`Save failed (${result.status})`);
        return false;
      }

      const nextSaved = { ...saved, ...sent };
      for (const k of removed) delete nextSaved[k];
      setSaved(nextSaved);
      const nextCannotRate = { ...savedCannotRate };
      if (marking) nextCannotRate[currentItem.uuid] = reason;
      else delete nextCannotRate[currentItem.uuid];
      setSavedCannotRate(nextCannotRate);
      if (marking)
        setCannotRate((prev) => ({ ...prev, [currentItem.uuid]: reason }));
      if (commentChanged) {
        setSavedComments((prev) => ({
          ...prev,
          [currentItem.uuid]: currentComment,
        }));
      }

      if (result.data.status === "completed") {
        onJobUpdate({
          ...data.job,
          status: "completed",
          completed_at: data.job.completed_at ?? new Date().toISOString(),
        });
        return true;
      }
      // Removing an answer can reopen a job that was complete.
      if (isCompleted) {
        onJobUpdate({ ...data.job, status: "in_progress", completed_at: null });
      }

      if (advance && firstSave) {
        // Asked of the row's own evaluators, so a tool-call row already
        // answered is not offered again as the next unfinished one.
        const isItemDone = (itemId: string) =>
          itemId in nextCannotRate ||
          requiredEvaluatorsFor(itemId).every(
            (ev) => fieldKey(itemId, ev.uuid) in nextSaved,
          );
        const nextIncomplete = shown.find(
          (it) => it.uuid !== currentItem.uuid && !isItemDone(it.uuid),
        );
        if (nextIncomplete) onJumpTo(nextIncomplete.uuid);
        else if (nextItem) onJumpTo(nextItem.uuid);
      }
      return true;
    } finally {
      setSubmitting(false);
    }
  };

  // The item the annotator is trying to reach while the current item has
  // changes that will not be saved on the way out. Non-null shows the
  // confirmation overlay.
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  // Why the item cannot be saved, so the warning says the right thing.
  const [pendingNavReason, setPendingNavReason] = useState<
    "unanswered" | "reasoning" | "discard"
  >("unanswered");

  // Every way of leaving the current item (Previous, Next, the index list)
  // routes through here. Only an item with something unsaved on it stops:
  //   - It already had answers saved: ask whether to discard the changes, so
  //     it is never saved without the annotator pressing Update.
  //   - It can be saved (a new, changed or removed answer, with every
  //     required evaluator answered or saved): save it before moving on,
  //     otherwise the annotator believes it is recorded while the admin sees
  //     nothing. A failed save keeps them on the item so the error is visible.
  //   - It cannot be saved yet (a required evaluator still blank, or
  //     reasoning missing): warn before leaving.
  // Puts an item back to what is saved for it.
  const discardChanges = (itemId: string) => {
    const keys = evaluatorsFor(itemId).map((ev) => fieldKey(itemId, ev.uuid));
    setFields((prev) => {
      const next = { ...prev };
      for (const k of keys) {
        if (saved[k]) next[k] = saved[k];
        else delete next[k];
      }
      return next;
    });
    setItemComments((prev) => ({
      ...prev,
      [itemId]: savedComments[itemId] ?? "",
    }));
    if (itemId in savedCannotRate)
      setCannotRate((prev) => ({ ...prev, [itemId]: savedCannotRate[itemId] }));
    setMissingReasoningKeys((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => next.delete(k));
      return next;
    });
  };

  const navigateTo = async (target: string) => {
    if (target === currentItem?.uuid) return;
    // Ignore navigation while a save is in flight so a rapid second click
    // can't race the auto-save's own jump.
    if (submitting) return;
    if (!isAdmin && currentItem) {
      const uuid = currentItem.uuid;
      if (itemDirty(uuid)) {
        if (
          uuid in savedCannotRate ||
          evaluatorsFor(uuid).some((ev) => isSaved(uuid, ev))
        ) {
          setPendingNavReason("discard");
          setPendingNav(target);
          return;
        }
        // Reasoning is missing, so this item cannot be saved. Offer the
        // leave-without-saving choice rather than refusing to move, which
        // would strand the annotator on an item they cannot finish and
        // cannot leave.
        if (reasoningMissingFor(uuid).length > 0) {
          setPendingNavReason("reasoning");
          setPendingNav(target);
          return;
        }
        if (canSaveItem(uuid)) {
          const ok = await handleSubmitItem({ advance: false });
          if (!ok) return;
          onJumpTo(target);
          return;
        }
        setPendingNavReason("unanswered");
        setPendingNav(target);
        return;
      }
    }
    onJumpTo(target);
  };

  // A labeller's first visit to each job opens on the intro. The backend
  // remembers it on the job once skipped or finished, and How this works in the
  // top row opens it again. A seen flag this browser stored before that still
  // counts, and is sent to the backend once.
  const [legacySeen] = useState(() => {
    try {
      return (
        localStorage.getItem(
          `calibrate:onboarding:v1:${labellingJobTourId(data.job.uuid)}`,
        ) !== null
      );
    } catch {
      return false;
    }
  });
  const markWelcomeSeen = () => {
    if (isAdmin) return;
    publicFetch(
      `/public/annotation-jobs/${encodeURIComponent(token)}/welcome-seen`,
      { method: "POST" },
    )
      .then((r) => {
        if (!r.ok) reportError("Saving the labelling intro as seen failed", r);
      })
      .catch((e) =>
        reportError("Saving the labelling intro as seen failed", e),
      );
  };
  const [introOpen, setIntroOpen] = useState(
    () =>
      !isAdmin &&
      data.items.length > 0 &&
      data.job.status !== "completed" &&
      !data.job.welcome_seen_at &&
      !legacySeen,
  );
  useEffect(() => {
    if (legacySeen && !data.job.welcome_seen_at) markWelcomeSeen();
    // Once, on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => stopTour, []);
  // The question the walkthrough is showing as answered, to reveal its reason
  // box. It is only drawn that way: nothing goes into the answers.
  const [previewAnswerUuid, setPreviewAnswerUuid] = useState<string | null>(
    null,
  );
  const skipIntro = () => {
    setIntroOpen(false);
    markWelcomeSeen();
  };
  const startTutorial = () => {
    setIntroOpen(false);
    // Red marks from an earlier Submit would read as part of the walkthrough.
    setMissingAnswerKeys(new Set());
    if (!currentItem) return;
    // On a phone the walkthrough starts from the item, with the questions down.
    if (isPhone) setQuestionsUp(false);
    void runTour(
      buildLabellingJobTour({
        jobUuid: data.job.uuid,
        onSeen: markWelcomeSeen,
        onPhone: isPhone,
        hasItemList: items.length > 1,
        onShowQuestions: () => setQuestionsUp(true),
        onHideQuestions: () => setQuestionsUp(false),
        onPreviewAnswer: setPreviewAnswerUuid,
        kind: currentItem.is_tool_call === true ? "tool-call" : introKind(data),
        hasItemDetails: hasItemDetails(
          currentItem.payload,
          currentItem.metadata,
        ),
        commentsEnabled,
        canMarkUnrateable: !isMarked(currentItem.uuid),
        questions: (isMarked(currentItem.uuid)
          ? []
          : evaluatorsFor(currentItem.uuid)
        ).flatMap((ev) => {
          const outputType = drawableOutputType(ev);
          return outputType
            ? [
                {
                  uuid: ev.uuid,
                  outputType,
                  reasoningMode: ev.reasoning_mode ?? "optional",
                  trueLabel: getBinaryLabel(
                    ev.output_config?.scale ?? null,
                    true,
                  ),
                  falseLabel: getBinaryLabel(
                    ev.output_config?.scale ?? null,
                    false,
                  ),
                  scaleMin: ev.scale_min ?? undefined,
                  scaleMax: ev.scale_max ?? undefined,
                  namesOnly: ratingShowsNamesOnly(
                    showRatingScores,
                    ratingOptions(
                      toRatingScale(ev.output_config?.scale),
                      ev.scale_min ?? 1,
                      ev.scale_max ?? 1,
                    ),
                  ),
                },
              ]
            : [];
        }),
      }),
    );
  };

  // The arrows belong to the page only while nothing is on top of it.
  useDialogNavKeys({
    isOpen:
      pendingNav === null &&
      !introOpen &&
      !listOpen &&
      !infoOpen &&
      !cannotRateOpen,
    vertical: true,
    hasPrev: !!prevItem,
    onPrev: () => {
      if (prevItem && !isTourActive()) navigateTo(prevItem.uuid);
    },
    hasNext: !!nextItem,
    onNext: () => {
      if (nextItem && !isTourActive()) navigateTo(nextItem.uuid);
    },
  });

  const reasonsStillNeeded = new Set(
    currentItem ? reasoningMissingFor(currentItem.uuid) : [],
  );
  const progress = currentItem
    ? questionProgress(
        evaluators,
        currentItem,
        fields,
        reasonsStillNeeded,
        previewAnswerUuid,
      )
    : null;

  // On a phone the questions slide up over the end of the item. Every item
  // opens with them down, so the item is read first.
  const [questionsUp, setQuestionsUp] = useState(false);
  const phoneMainRef = useRef<HTMLElement | null>(null);
  // The end of the item stays in view above the questions.
  useEffect(() => {
    const main = phoneMainRef.current;
    if (isPhone && questionsUp && main) main.scrollTop = main.scrollHeight;
  }, [isPhone, questionsUp, currentItem?.uuid]);
  // A new item starts at its start. Declared after the effect above so it has
  // the last word when the item changes.
  useEffect(() => {
    const main = phoneMainRef.current;
    if (main) main.scrollTop = 0;
  }, [isPhone, currentItem?.uuid]);

  const wrapperClass = fillViewport
    ? "h-dvh bg-background text-foreground flex flex-col overflow-hidden"
    : "flex flex-col flex-1 min-h-0";

  // What the save button says and does, the same on both layouts.
  const cur = currentItem?.uuid;
  const currentHasSaved =
    !!cur && evaluatorsFor(cur).some((ev) => isSaved(cur, ev));
  const marked = !!cur && isMarked(cur);
  const markedUnedited = marked && !itemDirty(cur);
  const canSave = !!cur && canSaveItem(cur);
  // Finished before this edit: changing an answer on it updates it, it does
  // not finish the job.
  const wasFinished =
    !!cur &&
    (cur in savedCannotRate ||
      (currentHasSaved &&
        requiredEvaluatorsFor(cur).every((ev) => isSaved(cur, ev))));
  const isLastUnsaved =
    !!cur &&
    !itemCompleted(cur) &&
    !wasFinished &&
    items.length - itemsDone === 1;
  const allEvaluatorsAnswered =
    !!cur &&
    evaluatorsFor(cur).length > 0 &&
    requiredEvaluatorsFor(cur).every((ev) => evaluatorAnswered(cur, ev));
  // Answers left to give send the labeller to them. With nothing to answer
  // and nothing to save, pressing it would do nothing, so it is disabled.
  const unansweredRequired =
    cur && !marked && !allEvaluatorsAnswered && !canSave
      ? firstUnansweredRequired(cur)
      : undefined;
  const nothingToDo =
    !!cur &&
    !marked &&
    !allEvaluatorsAnswered &&
    !canSave &&
    !unansweredRequired;
  const saveLabel = submitting
    ? "Saving..."
    : markedUnedited
      ? "Rate this item"
      : marked
        ? "Update"
        : cur && isUnmarked(cur)
          ? "Submit & Next"
          : // Saving a removed required answer does not finish the job.
            isLastUnsaved && (allEvaluatorsAnswered || !currentHasSaved)
            ? "Mark as complete"
            : currentHasSaved
              ? "Update"
              : "Submit & Next";
  const onSave = () => {
    if (cur && markedUnedited) {
      setCannotRate((prev) => {
        const next = { ...prev };
        delete next[cur];
        return next;
      });
      return;
    }
    if (!currentItem || !unansweredRequired) {
      handleSubmitItem();
      return;
    }
    setMissingAnswerKeys(
      new Set(
        requiredEvaluatorsFor(currentItem.uuid)
          .filter((ev) => !evaluatorAnswered(currentItem.uuid, ev))
          .map((ev) => fieldKey(currentItem.uuid, ev.uuid)),
      ),
    );
    scrollToQuestion(unansweredRequired, "smooth");
  };
  const cannotRateButton = !isAdmin && currentItem && !marked && (
    <button
      type="button"
      data-tutorial="job-cannot-rate"
      onClick={() => {
        setTopError(null);
        setCannotRateOpen(true);
      }}
      disabled={submitting}
      className="h-9 px-3 rounded-lg md:rounded-md inline-flex items-center justify-center gap-1.5 whitespace-nowrap text-sm font-medium border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-400 dark:hover:bg-red-500/20 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <FlagIcon className="w-4 h-4 shrink-0" />
      Cannot rate this item
    </button>
  );
  const saveButton = (className: string) =>
    isAdmin ? null : (
      <button
        data-tutorial="job-save"
        onClick={onSave}
        disabled={submitting || items.length === 0 || nothingToDo}
        className={className}
      >
        {saveLabel}
      </button>
    );

  const positionText = `Item ${currentIndex + 1} of ${items.length}`;
  const listButton = (className?: string) => (
    <ItemListButton
      onClick={() => setListOpen(true)}
      narrowed={itemList.narrowed}
      className={className}
    />
  );
  const emptyText = filterActive
    ? "No items match this filter."
    : "No items in this job.";

  const evaluatorsPane = (phone: boolean) =>
    currentItem && (
      <EvaluatorsPane
        phone={phone}
        evaluators={evaluators}
        item={currentItem}
        fields={fields}
        setField={setField}
        readOnly={isAdmin}
        commentsEnabled={commentsEnabled}
        showRatingScores={showRatingScores}
        missingAnswerKeys={missingAnswerKeys}
        previewAnswerUuid={previewAnswerUuid}
        reasonsStillNeeded={reasonsStillNeeded}
        missingReasoningKeys={
          new Set(
            [...reasonsStillNeeded].filter((k) => missingReasoningKeys.has(k)),
          )
        }
        itemComment={itemComments[currentItem.uuid] ?? ""}
        onItemCommentChange={(s) =>
          setItemComments((prev) => ({
            ...prev,
            [currentItem.uuid]: s,
          }))
        }
        cannotRateReason={cannotRate[currentItem.uuid] ?? null}
        reasoningMissing={reasoningMissing}
        onCannotRateReasonChange={(s) => {
          setReasoningMissing(false);
          setCannotRate((prev) => ({ ...prev, [currentItem.uuid]: s }));
        }}
      />
    );

  const overlays = (
    <>
      <ItemListDrawer
        open={listOpen}
        onClose={() => setListOpen(false)}
        list={itemList}
        currentUuid={currentItem?.uuid}
        statusOf={(uuid) => statusByItem.get(uuid) ?? null}
        onPick={(uuid) => {
          setListOpen(false);
          navigateTo(uuid);
        }}
      />
      {introOpen && (
        <LabellingJobIntro
          kind={introKind(data)}
          onSkip={skipIntro}
          onStart={startTutorial}
          heading={data.welcome?.heading}
          description={data.welcome?.description}
          showExampleImage={data.welcome?.show_example_image ?? true}
          logoUrl={data.branding?.logo_url}
          colour={data.branding?.primary_colour}
          phone={isPhone}
        />
      )}
      {cannotRateOpen && (
        <CannotRateDialog
          submitting={submitting}
          error={topError}
          onClose={() => {
            setCannotRateOpen(false);
            setTopError(null);
          }}
          onSubmit={async (reason) => {
            if (await handleSubmitItem({ markReason: reason }))
              setCannotRateOpen(false);
          }}
        />
      )}
      {pendingNav !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setPendingNav(null)}
        >
          <div
            className="bg-background border border-border rounded-xl w-full max-w-sm shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-foreground">
              {pendingNavReason === "discard"
                ? "Discard your changes?"
                : "Review incomplete"}
            </h3>
            <p className="text-sm text-muted-foreground mt-1">
              {pendingNavReason === "discard"
                ? `You made changes to this item but did not press ${saveLabel}. If you leave, those changes are discarded.`
                : pendingNavReason === "reasoning"
                  ? "This item cannot be saved yet because some labels still need reasoning. If you leave, your answers will not be saved."
                  : "This item is not completely reviewed yet and a few questions are still unanswered. If you leave, your answers will not be saved."}
            </p>
            <div className="mt-5 flex items-center justify-end gap-2 md:gap-3">
              <button
                onClick={() => setPendingNav(null)}
                className="h-9 md:h-10 px-4 rounded-md text-sm md:text-base font-medium border border-border bg-background dark:bg-muted hover:bg-muted/50 dark:hover:bg-accent transition-colors cursor-pointer"
              >
                Stay
              </button>
              <button
                onClick={() => {
                  if (pendingNav === null) return;
                  const target = pendingNav;
                  setPendingNav(null);
                  if (pendingNavReason === "discard" && currentItem)
                    discardChanges(currentItem.uuid);
                  onJumpTo(target);
                }}
                className="h-9 md:h-10 px-4 rounded-md text-sm md:text-base font-medium bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer"
              >
                {pendingNavReason === "discard"
                  ? "Discard changes"
                  : "Leave without saving"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  const valueFilterRow = canFilterByValue && (
    <div className="border-b border-border px-4 md:px-6 py-2.5 flex items-center gap-2 flex-wrap">
      <ItemValueFilter
        evaluators={filterEvaluators}
        filters={valueFilters}
        onChange={onValueFilterChange}
      />
    </div>
  );

  const brand = brandStyle(data.branding?.primary_colour);

  if (isPhone) {
    const questionCount = progress?.questions.length ?? 0;
    const answered = progress?.answeredCount ?? 0;
    const left = questionCount - answered;
    // Someone only reading did not give the answers, so they see "the" answers;
    // the labeller sees their own labels.
    const askLabel = marked
      ? isAdmin
        ? "See the reasoning"
        : "See your reasoning"
      : isAdmin
        ? "See the answers"
        : cur && itemCompleted(cur)
          ? "See your labels"
          : answered > 0 && left > 0
            ? "Continue labelling"
            : "Label this item";
    return (
      <div className={`${wrapperClass} relative`} style={brand}>
        <PhoneTopBar
          title={data.task.name}
          positionText={positionText}
          completed={isCompleted}
          listButton={listButton("w-11")}
          onInfo={() => setInfoOpen(true)}
        />
        {!isAdmin && (
          <GreenBar
            label="Items done"
            done={itemsDone}
            total={items.length}
            className="h-1 shrink-0"
          />
        )}
        {valueFilterRow}
        {currentItem && (
          <ItemDetailsBlock
            key={currentItem.uuid}
            payload={currentItem.payload}
            metadata={currentItem.metadata}
            columns={1}
          />
        )}
        {/* The UI and JSON switch has no use on a phone screen. */}
        <main
          ref={phoneMainRef}
          className="flex-1 min-h-0 overflow-y-auto [&_[data-view-toggle]]:hidden"
        >
          {!currentItem ? (
            <div className="p-8 text-sm text-center text-muted-foreground">
              {emptyText}
            </div>
          ) : (
            <div
              data-tutorial="job-item"
              className={
                itemPaneHasOwnPadding(data.task.type) ? "px-4 pb-8" : "p-4 pb-8"
              }
            >
              <ItemPane item={currentItem} taskType={data.task.type} />
            </div>
          )}
        </main>
        {currentItem && progress && (
          <PhoneQuestionsPanel
            expanded={questionsUp}
            onExpand={() => setQuestionsUp(true)}
            onCollapse={() => setQuestionsUp(false)}
            answered={answered}
            total={questionCount}
            answeredFlags={progress.questions.map(progress.looksAnswered)}
            error={topError}
            itemKey={currentItem.uuid}
            cannotRate={marked}
            headingAction={cannotRateButton}
            footer={
              <PhoneFooter
                onPrev={() => prevItem && navigateTo(prevItem.uuid)}
                onNext={() => nextItem && navigateTo(nextItem.uuid)}
                prevDisabled={!prevItem}
                nextDisabled={!nextItem}
                main={
                  questionsUp ? (
                    (saveButton(PHONE_MAIN_BUTTON) ?? (
                      <div className="flex-1" />
                    ))
                  ) : (
                    <button
                      type="button"
                      data-tutorial="job-answer"
                      onClick={() => setQuestionsUp(true)}
                      className={PHONE_MAIN_BUTTON}
                    >
                      {askLabel}
                    </button>
                  )
                }
              />
            }
          >
            <div ref={evaluatorsPaneRef}>{evaluatorsPane(true)}</div>
          </PhoneQuestionsPanel>
        )}
        <JobInfoSheet
          open={infoOpen}
          onClose={() => setInfoOpen(false)}
          labeller={data.annotator.name}
          itemCount={items.length}
          createdAt={data.job.created_at}
          onHowItWorks={() => {
            setInfoOpen(false);
            setIntroOpen(true);
          }}
        />
        {overlays}
      </div>
    );
  }

  return (
    <div className={wrapperClass} style={brand}>
      {!isAdmin && (
        <div className="px-6 pt-6 pb-3 shrink-0 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            {data.branding?.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={data.branding.logo_url}
                alt=""
                className="h-8 w-auto max-w-[150px] object-contain mr-1"
              />
            )}
            <h1 className="text-xl font-semibold truncate">{data.task.name}</h1>
            {isCompleted && <CompletedPill />}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIntroOpen(true)}
              className="h-9 px-3 rounded-md text-sm font-medium border border-border bg-background text-foreground hover:bg-muted/50 transition-colors cursor-pointer whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
            >
              How this works
            </button>
            <JobInfoButton
              labeller={data.annotator.name}
              itemCount={items.length}
              createdAt={data.job.created_at}
            />
          </div>
        </div>
      )}
      <div
        className={
          isAdmin
            ? "contents"
            : "flex-1 min-h-0 flex flex-col overflow-hidden border border-border rounded-xl mx-6 mb-6"
        }
      >
        {!isAdmin && (
          <GreenBar
            label="Items done"
            done={itemsDone}
            total={items.length}
            className="h-1 shrink-0"
          />
        )}
        <header className="border-b border-border px-6 py-3 grid grid-cols-3 items-center gap-4">
          <div className="min-w-0 flex items-center gap-3">
            {currentItem && (
              <h2 className="text-sm font-semibold truncate">
                {itemNameOf(currentItem.payload) || "Item"}
              </h2>
            )}
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button
              onClick={() => prevItem && navigateTo(prevItem.uuid)}
              disabled={!prevItem}
              className="h-9 px-3 rounded-md text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="text-sm text-muted-foreground tabular-nums px-2">
              {positionText}
            </span>
            <button
              onClick={() => nextItem && navigateTo(nextItem.uuid)}
              disabled={!nextItem}
              className="h-9 px-3 rounded-md text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
          <div className="flex justify-end gap-2">
            {cannotRateButton}
            {saveButton(
              `h-9 px-4 rounded-md text-sm font-medium ${BRAND_FILL} hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`,
            )}
          </div>
        </header>

        {valueFilterRow}

        {topError && <ErrorNote className="mx-6 mt-3">{topError}</ErrorNote>}

        <div className="flex-1 flex min-h-0">
          {/* Height comes from the main pane, not from its own content. */}
          <div className="relative w-20 flex-shrink-0 border-r border-border bg-muted/20">
            <div className="absolute inset-0 overflow-y-auto">
              <div className="p-3 grid grid-cols-1 gap-2">
                {listButton()}
                {shown.map((it) => {
                  const status = statusByItem.get(it.uuid) ?? null;
                  const isCurrent = it.uuid === currentItem?.uuid;
                  const position = itemList.numberOf(it.uuid);
                  return (
                    <Tooltip
                      key={it.uuid}
                      content={status ? ITEM_LIST_STATUS_TEXT[status] : null}
                      position="right"
                    >
                      <button
                        onClick={() => navigateTo(it.uuid)}
                        aria-label={`Item ${position}${status ? ` (${status})` : ""}`}
                        className={`h-10 w-full rounded-md border text-sm font-medium transition-colors cursor-pointer flex items-center justify-center ${
                          isCurrent
                            ? TILE_CURRENT_CLASS
                            : status
                              ? TILE_STATUS_CLASS[status]
                              : "border-border bg-background text-foreground hover:bg-muted/50"
                        }`}
                      >
                        {position}
                      </button>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
          </div>

          <main className="flex-1 flex min-h-0 overflow-hidden">
            {!currentItem ? (
              <div className="flex items-center justify-center h-full p-8 text-sm text-muted-foreground w-full">
                {emptyText}
              </div>
            ) : (
              <JobItemColumns
                taskType={data.task.type}
                canResize={!isAdmin}
                leftHasOwnPadding={itemPaneHasOwnPadding(data.task.type)}
                rightRef={evaluatorsPaneRef}
                leftTop={
                  <ItemDetailsBlock
                    key={currentItem.uuid}
                    payload={currentItem.payload}
                    metadata={currentItem.metadata}
                  />
                }
                left={<ItemPane item={currentItem} taskType={data.task.type} />}
                right={evaluatorsPane(false)}
              />
            )}
          </main>
        </div>
      </div>
      {overlays}
    </div>
  );
}

/**
 * Whether an item pane draws its own padding. The conversation renderer
 * (`TestDetailView`, behind the llm and conversation panes) already pads
 * itself, so its container adds only the bottom. Every other pane starts
 * flush against its container and needs padding above and below, or its
 * first card sits against the top edge.
 */
export function itemPaneHasOwnPadding(taskType: Task["type"]): boolean {
  return taskType === "llm" || taskType === "conversation";
}

export function ItemPane({
  item,
  taskType,
  markEvaluatorText,
}: {
  item: Item;
  taskType: Task["type"];
  /** An evaluator scored this item, so say which text it read. */
  markEvaluatorText?: boolean;
}) {
  const payload = (item.payload ?? {}) as Record<string, unknown>;
  if (taskType === "stt") return <SttItemPane payload={payload} />;
  if (taskType === "tts") return <TtsItemPane payload={payload} />;
  // A basic agent item is input and output, never a conversation,
  // so its own pane draws the tool call too. Only a next-reply item swaps to
  // the tool-call pane, which reads `chat_history` / `agent_response`.
  if (taskType === "llm-general")
    return (
      <LlmGeneralItemPane
        payload={payload}
        markEvaluatorText={markEvaluatorText}
      />
    );
  if (item.is_tool_call === true)
    return (
      <ToolCallItemPane
        payload={payload}
        markEvaluatorText={markEvaluatorText}
      />
    );
  if (taskType === "llm")
    return (
      <LlmItemPane payload={payload} markEvaluatorText={markEvaluatorText} />
    );
  if (taskType === "conversation")
    return (
      <ConversationItemPane
        payload={payload}
        markEvaluatorText={markEvaluatorText}
      />
    );
  return (
    <div className="space-y-2">
      <Section title="Item payload">
        <pre className="text-xs font-mono whitespace-pre-wrap break-words text-muted-foreground">
          {JSON.stringify(payload, null, 2)}
        </pre>
      </Section>
    </div>
  );
}

function EvaluatorsPane({
  phone,
  evaluators,
  item,
  fields,
  setField,
  readOnly,
  commentsEnabled,
  showRatingScores,
  missingReasoningKeys,
  missingAnswerKeys,
  previewAnswerUuid,
  reasonsStillNeeded,
  itemComment,
  onItemCommentChange,
  cannotRateReason,
  reasoningMissing,
  onCannotRateReasonChange,
}: {
  /** The phone layout: questions in the panel at the bottom of the screen. */
  phone: boolean;
  evaluators: Evaluator[];
  item: Item;
  fields: Record<FieldKey, FieldValue>;
  setField: (key: FieldKey, partial: Partial<FieldValue>) => void;
  readOnly: boolean;
  /** Job setting: false hides the comments box from the annotator. */
  commentsEnabled: boolean;
  /** Job setting: false shows rating options by name alone. */
  showRatingScores: boolean;
  /** Labels whose empty reasoning box refused the last save, marked red. */
  missingReasoningKeys: Set<FieldKey>;
  /** Required questions marked red after Submit was pressed without them. */
  missingAnswerKeys: Set<FieldKey>;
  /** The walkthrough showing this question as answered, saving nothing. */
  previewAnswerUuid: string | null;
  /** Answers the save would refuse right now for having no reason. */
  reasonsStillNeeded: Set<FieldKey>;
  /** Current free-text comment for this item — backed by the
   * `evaluator_id IS NULL` annotation slot. */
  itemComment: string;
  onItemCommentChange: (s: string) => void;
  /** Why the item cannot be rated. Null when it is not marked as such. */
  cannotRateReason: string | null;
  /** The reasoning was left empty and Update was pressed. */
  reasoningMissing: boolean;
  onCannotRateReasonChange: (s: string) => void;
}) {
  // Per-item, per-evaluator variable values live on
  // `payload.evaluator_variables[<evaluator_uuid>]`. Surface them on
  // each card so annotators (and admins reviewing) can see the criteria
  // / variable values they're judging against.
  const itemPayload = (item.payload ?? {}) as Record<string, unknown>;

  const trimmedComment = itemComment.trim();
  // Read-only views show a comment only when one was written, so a job with
  // comments switched off has nothing to show there either way.
  const showCommentBlock = readOnly
    ? trimmedComment.length > 0
    : commentsEnabled;
  const commentBlock = showCommentBlock ? (
    <div data-tutorial="job-comments" className="space-y-1.5">
      <h3 className="text-sm font-semibold">
        Comments {readOnly ? "" : "(optional)"}
      </h3>
      {readOnly ? (
        <p className="text-sm text-foreground whitespace-pre-wrap break-words">
          {trimmedComment}
        </p>
      ) : (
        <AutoGrowTextarea
          value={itemComment}
          onChange={(e) => onItemCommentChange(e.target.value)}
          placeholder="Add any notes about this item"
          className={`w-full rounded-md border border-border bg-background px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-foreground/20 ${
            phone ? "text-[15px]" : "text-sm"
          }`}
        />
      )}
    </div>
  ) : null;

  if (cannotRateReason !== null) {
    const reasoning = (
      <CannotRateReasoning
        value={cannotRateReason}
        onChange={onCannotRateReasonChange}
        missing={reasoningMissing}
        phone={phone}
      />
    );
    return (
      <div className="space-y-4 pb-4">
        {readOnly && phone ? (
          // The panel's own heading already says it cannot be rated.
          <p className="text-[15px] whitespace-pre-wrap break-words">
            {cannotRateReason}
          </p>
        ) : readOnly ? (
          <CannotRateCard entries={[{ reason: cannotRateReason }]} />
        ) : phone ? (
          reasoning
        ) : (
          <div className="rounded-xl border border-red-300 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 p-4 space-y-3">
            <h3 className="flex items-center gap-2 text-base font-semibold text-red-700 dark:text-red-400">
              <FlagIcon className="w-[18px] h-[18px] shrink-0" />
              Cannot be rated
            </h3>
            {reasoning}
          </div>
        )}
        {commentBlock && (
          <div className={phone ? "pt-4 border-t border-border" : ""}>
            {commentBlock}
          </div>
        )}
      </div>
    );
  }

  if (evaluators.length === 0) {
    return (
      <div className="space-y-3">
        {commentBlock}
        <div className="border border-border rounded-xl p-4 text-sm text-muted-foreground">
          No evaluators are attached to this task.
        </div>
      </div>
    );
  }
  const itemEvaluatorVariables = (() => {
    const raw = itemPayload.evaluator_variables;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out: Record<string, Record<string, string>> = {};
    for (const [evUuid, vals] of Object.entries(
      raw as Record<string, unknown>,
    )) {
      if (!vals || typeof vals !== "object" || Array.isArray(vals)) continue;
      const inner: Record<string, string> = {};
      for (const [k, v] of Object.entries(vals as Record<string, unknown>)) {
        if (typeof v === "string") inner[k] = v;
        else if (v != null) inner[k] = String(v);
      }
      out[evUuid] = inner;
    }
    return out;
  })();

  const forItem = evaluatorsForItem(evaluators, item);
  const { questions, looksAnswered, answeredCount } = questionProgress(
    evaluators,
    item,
    fields,
    reasonsStillNeeded,
    previewAnswerUuid,
  );
  // A phone shows how many are answered in the panel's own header.
  const showGuidance = !phone && !readOnly && questions.length > 0;
  // The outline on the first question left is what says where to answer.
  const nextQuestion = questions.find((ev) => !looksAnswered(ev));

  return (
    <div
      className={
        phone && !readOnly
          ? "pb-2"
          : `space-y-3 ${phone ? "pb-2" : "pb-4 md:pb-6"}`
      }
    >
      {showGuidance && (
        <div
          data-tutorial="job-progress"
          // A phone shows this at the bottom of the screen instead.
          className="hidden md:block sticky top-0 md:-top-6 z-10 -mt-4 md:-mt-6 -mx-4 md:-mx-6 px-4 md:px-6 py-3 bg-background border-b border-border space-y-2"
        >
          <span className="sr-only">
            {answeredCount} of {questions.length} answered
          </span>
          {answeredCount > 0 && (
            <GreenBar
              label="Questions answered"
              done={answeredCount}
              total={questions.length}
              className="h-2 rounded-full overflow-hidden"
            />
          )}
          <div className="flex items-start justify-between gap-3">
            <div className="flex gap-1.5 min-w-0 overflow-x-auto">
              {questions.length > 1 &&
                questions.map((ev, i) => {
                  const k = fieldKey(item.uuid, ev.uuid);
                  return (
                    <button
                      key={ev.uuid}
                      type="button"
                      aria-label={`Go to question ${i + 1}`}
                      onClick={() =>
                        document
                          .getElementById(`question-${ev.uuid}`)
                          ?.scrollIntoView({
                            behavior: "smooth",
                            block: "start",
                          })
                      }
                      className={`shrink-0 w-7 h-7 rounded-md border text-xs font-medium cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 ${
                        missingAnswerKeys.has(k)
                          ? "border-red-500 text-red-600 dark:text-red-400"
                          : !looksAnswered(ev)
                            ? "border-border bg-background text-foreground hover:bg-muted/50"
                            : "border-foreground bg-foreground text-background"
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
            </div>
            {answeredCount === questions.length ? (
              <AllQuestionsAnswered />
            ) : answeredCount === 0 ? (
              <span className={ANSWER_BELOW_CLASS}>
                Answer the questions below
                <ArrowDownIcon className="w-4 h-4 motion-safe:animate-bounce" />
              </span>
            ) : (
              <span
                aria-hidden
                className="shrink-0 text-sm font-medium text-foreground"
              >
                {answeredCount}/{questions.length}
              </span>
            )}
          </div>
        </div>
      )}
      {readOnly && commentBlock}
      {forItem.map((ev) => {
        const k = fieldKey(item.uuid, ev.uuid);
        const f = fields[k];
        const variableValues = itemEvaluatorVariables[ev.uuid];
        // An optional evaluator says "Not answered" only once every required
        // one on this item is answered; before that, nothing is answered yet.
        const notAnswered =
          readOnly &&
          ev.is_optional === true &&
          !hasFieldValue(f) &&
          forItem.every(
            (other) =>
              other.is_optional === true ||
              hasFieldValue(fields[fieldKey(item.uuid, other.uuid)]),
          );
        const outputType = drawableOutputType(ev);
        if (!outputType) {
          return (
            <div
              key={ev.uuid}
              className="border border-border rounded-xl p-4 space-y-2"
            >
              <h3 className="text-sm font-semibold">{ev.name}</h3>
              <p className="text-xs text-muted-foreground">
                Unsupported evaluator type ({ev.output_type})
              </p>
            </div>
          );
        }

        const scaleMin =
          typeof ev.scale_min === "number" ? ev.scale_min : undefined;
        const scaleMax =
          typeof ev.scale_max === "number" ? ev.scale_max : undefined;
        const scale = ev.output_config?.scale ?? null;
        const trueLabel =
          outputType === "binary" ? getBinaryLabel(scale, true) : null;
        const falseLabel =
          outputType === "binary" ? getBinaryLabel(scale, false) : null;
        const trueDescription =
          outputType === "binary" ? getBinaryDescription(scale, true) : null;
        const falseDescription =
          outputType === "binary" ? getBinaryDescription(scale, false) : null;
        const ratingScale =
          outputType === "rating" ? toRatingScale(scale) : null;

        if (readOnly) {
          // Admin / "view submitted" surface — show the verdict the
          // annotator picked (and any reasoning) using the read view.
          return (
            <EvaluatorVerdictCard
              key={ev.uuid}
              mode="read"
              name={ev.name}
              isOptional={ev.is_optional === true}
              notAnswered={notAnswered}
              description={ev.description}
              outputType={outputType}
              evaluatorUuid={ev.uuid}
              scaleMin={scaleMin}
              scaleMax={scaleMax}
              variableValues={variableValues}
              match={
                outputType === "binary" && typeof f?.value === "boolean"
                  ? f.value
                  : null
              }
              score={
                outputType === "rating" && typeof f?.value === "number"
                  ? f.value
                  : null
              }
              reasoning={typeof f?.comment === "string" ? f.comment : null}
              trueLabel={trueLabel}
              falseLabel={falseLabel}
              binaryScale={outputType === "binary" ? scale : null}
              ratingScale={ratingScale}
            />
          );
        }
        const showPreview = previewAnswerUuid === ev.uuid && !hasFieldValue(f);
        return (
          <div
            key={k}
            id={`question-${ev.uuid}`}
            className={
              phone
                ? "py-4 border-t border-border first:border-t-0 first:pt-1"
                : ""
            }
          >
            <EvaluatorVerdictCard
              mode="write"
              layout={phone ? "phone" : "card"}
              name={ev.name}
              isOptional={ev.is_optional === true}
              description={ev.description}
              question={{
                number: questions.indexOf(ev) + 1,
                total: questions.length,
                answered: looksAnswered(ev),
              }}
              answerMissing={missingAnswerKeys.has(k)}
              isNextQuestion={!phone && ev === nextQuestion}
              outputType={outputType}
              evaluatorUuid={ev.uuid}
              scaleMin={scaleMin}
              scaleMax={scaleMax}
              variableValues={variableValues}
              value={
                showPreview
                  ? outputType === "binary" || (scaleMin ?? 1)
                  : (f?.value as boolean | number | undefined)
              }
              comment={typeof f?.comment === "string" ? f.comment : ""}
              reasoningMissing={missingReasoningKeys.has(k)}
              reasoningMode={ev.reasoning_mode ?? "optional"}
              onValueChange={(v) => setField(k, { value: v })}
              onCommentChange={(s) => setField(k, { comment: s })}
              trueLabel={trueLabel}
              falseLabel={falseLabel}
              binaryScale={outputType === "binary" ? scale : null}
              trueDescription={trueDescription}
              falseDescription={falseDescription}
              ratingScale={ratingScale}
              showRatingScores={showRatingScores}
            />
          </div>
        );
      })}
      {!readOnly && commentBlock && (
        <div className={phone ? "pt-4 border-t border-border" : "pt-1"}>
          {commentBlock}
        </div>
      )}
    </div>
  );
}
