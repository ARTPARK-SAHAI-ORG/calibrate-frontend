// Rolls one labelling job's saved answers into the number shown on each
// evaluator's card, so a job reads the same way as an evaluator run.

import { summariseValues } from "@/lib/evaluatorResultStat";
import type { EvaluatorResultScale } from "@/lib/evaluatorResultStat";
import type { EvaluatorScoreCard } from "@/components/human-labelling/EvaluatorScoreCards";

type JobEvaluator = EvaluatorResultScale & { uuid: string; name: string };

type JobAnnotation = {
  item_id: string;
  /** Null on the item's own comment, which is not a judgement. */
  evaluator_id: string | null;
  /** Either the bare answer or `{ value, comment }`. */
  value: unknown;
};

/** An answer is stored either bare or wrapped alongside its comment. */
export function readSavedValue(v: unknown): unknown {
  if (v && typeof v === "object" && "value" in (v as Record<string, unknown>)) {
    return (v as Record<string, unknown>).value;
  }
  return v;
}

/** Why the annotator could not rate the item, when this row is that mark. */
export function readCannotRateReason(a: JobAnnotation): string | null {
  const v = a.value as {
    cannot_rate?: unknown;
    cannot_rate_reason?: unknown;
  } | null;
  if (a.evaluator_id || v?.cannot_rate !== true) return null;
  return typeof v.cannot_rate_reason === "string" ? v.cannot_rate_reason : "";
}

/** One card per evaluator the annotator scored, in the order given. An item
 *  they marked as one they cannot rate is left out. */
export function buildJobHumanScoreCards(
  evaluators: readonly JobEvaluator[],
  annotations: readonly JobAnnotation[],
): EvaluatorScoreCard[] {
  const cards: EvaluatorScoreCard[] = [];
  const cannotRate = new Set(
    annotations
      .filter((a) => readCannotRateReason(a) !== null)
      .map((a) => a.item_id),
  );
  for (const ev of evaluators) {
    // The backend keeps at most one answer per item and evaluator, and a job
    // has one annotator, so every matching row is a separate item's answer.
    const values = annotations
      .filter(
        (a) => a.evaluator_id === ev.uuid && !cannotRate.has(a.item_id),
      )
      .map((a) => readSavedValue(a.value));
    const stat = summariseValues(values, ev, "label");
    if (stat) cards.push({ evaluatorId: ev.uuid, name: ev.name, stat });
  }
  return cards;
}
