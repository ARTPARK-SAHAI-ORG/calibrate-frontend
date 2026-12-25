"use client";

import { ratingRank } from "@/lib/ratingRank";
import type { ReasoningMode } from "@/lib/orgs";
import { Tooltip } from "@/components/Tooltip";
import { AutoGrowTextarea, ErrorNote } from "@/components/ui";

// Single source of truth for the per-evaluator card surface used in:
//
//   - LLM / benchmark test results        (read mode)
//   - Public labelling annotation UI      (write mode for binary / rating)
//   - Admin "view submitted" labelling    (read mode)
//
// Two modes:
//
//   "read"  — the verdict is final. Show coloured surface, verdict pill
//             (Pass/Fail or score / max), optional variables block, and
//             reasoning behind a "See reasoning" toggle.
//
//   "write" — annotator picks a verdict and may add reasoning. Surface
//             stays neutral until they pick. Reasoning sits behind an
//             "Add reasoning" toggle to match the read-mode card visually.
//
// `ReasoningToggleButton` and `ReasoningExpandedContent` are exported so
// other callers (tool-call verdicts in test-results/shared.tsx) reuse the
// exact same toggle visual without duplicating it.

import { useState, type ReactNode } from "react";
import {
  binaryValues,
  coerceBinaryValue,
  defaultBinaryLabel,
  ratingOptions,
  ratingShowsNamesOnly,
  type BinaryScaleEntryLike,
  type RatingOption,
} from "@/lib/binaryLabels";
import {
  OPTION_COLORS,
  pickedColor,
  type OptionColor,
} from "@/lib/optionColors";
import { EvaluatorPreviewModal } from "@/components/evaluators/EvaluatorPreviewModal";
import { useIsNameClipped } from "@/hooks/useIsNameClipped";

export type EvaluatorOutputType = "binary" | "rating";

type CommonProps = {
  /** Evaluator's display name. */
  name: string;
  /** Short evaluator description, shown under the name. */
  description?: string | null;
  /** This card's place in a list of questions someone is answering. Makes the
   * name a heading above a quieter description, and draws the number in a
   * circle that fills in once answered, whichever answer was picked. A list of one draws no circle. */
  question?: { number: number; total: number; answered: boolean };
  /** Marks the card red and says it needs an answer. */
  answerMissing?: boolean;
  /** Outlines the card as the next one to answer. */
  isNextQuestion?: boolean;
  /** Optional version label (e.g. "v3") shown as a small monospace pill
   * next to the name. Use this when annotators are evaluating against a
   * specific evaluator version so it stays visually distinct from the
   * evaluator's display name. */
  versionLabel?: string | null;
  /** Marks the evaluator as one an annotator may leave blank. Shown as
   * a muted pill beside the name, same shape as the version chip. */
  isOptional?: boolean;
  /** Read mode only: show a grey "Not answered" pill where the verdict
   * would sit. The caller decides when, since it needs the other evaluators. */
  notAnswered?: boolean;
  /** "binary" → Correct/Wrong, "rating" → 1..scaleMax buttons. */
  outputType: EvaluatorOutputType;
  /** Evaluator uuid — used for linking the name to its detail page. */
  evaluatorUuid?: string;
  /** When true, the name links to /evaluators/<uuid>. Default false. */
  enableLink?: boolean;
  /** Variable substitutions used by the evaluator for this item. */
  variableValues?: Record<string, string> | null;
  /** Lower bound of a rating scale; only meaningful for rating evaluators. */
  scaleMin?: number;
  /** Upper bound of a rating scale; rating buttons render 1..scaleMax. */
  scaleMax?: number;
  /** Custom labels for binary verdicts. Defaults to Correct / Wrong. */
  trueLabel?: string | null;
  falseLabel?: string | null;
  /** A binary evaluator's own scale, for the order of its two options and the
   * colours picked for them. */
  binaryScale?: readonly BinaryScaleEntryLike[] | null;
  /** Rating-scale entries with per-level display names and optional
   * per-level rubrics. When names are present we also show the label
   * next to each rating button and beside the score / max pill so
   * annotators see what each number means. */
  ratingScale?: RatingOption[] | null;
  /** Pre-resolved label for the rating verdict pill. Wins over the
   * `ratingScale` lookup so callers can surface a backend-resolved
   * value (e.g. judge_results[].value_name) even if it disagrees with
   * the current evaluator's scale. */
  ratingLabel?: string | null;
};

type ReadProps = CommonProps & {
  mode: "read";
  /** Binary verdict — true=pass, false=fail, null/undefined=no verdict. */
  match?: boolean | null;
  /** Rating verdict — number when scored, null/undefined for no verdict. */
  score?: number | null;
  /** Reasoning attached to the verdict, if any. */
  reasoning?: string | null;
};

type WriteProps = CommonProps & {
  mode: "write";
  /** Per-option rubric for binary verdicts, authored on the evaluator
   * version. Shown under each option while the annotator is choosing.
   * A result card never shows it, which is why it is not a read prop. */
  trueDescription?: string | null;
  falseDescription?: string | null;
  /** Current value the annotator picked. Boolean for binary, number for rating. */
  value?: boolean | number | null;
  /** Current free-text reasoning the annotator entered. */
  comment?: string;
  /** Called when the annotator picks a new verdict, or with null when they
   * click the option already picked to remove their answer. */
  onValueChange?: (v: boolean | number | null) => void;
  /** Called when the reasoning textarea changes. */
  onCommentChange?: (s: string) => void;
  /** Renders the controls but disables interaction (e.g. saving in flight). */
  disabled?: boolean;
  /** How the reasoning box behaves on this job. Absent means optional, which is how every job created before this behaves. */
  reasoningMode?: ReasoningMode;
  /** Marks the reasoning box red, after a save was refused because it is
   * empty on a job that requires reasoning. */
  reasoningMissing?: boolean;
  /** False shows each rating option by name alone. */
  showRatingScores?: boolean;
  /** "phone" draws the question as a plain block with larger options, for the
   *  labelling page on a phone. */
  layout?: "card" | "phone";
};

export type EvaluatorVerdictCardProps = ReadProps | WriteProps;

export type Tone = OptionColor | "neutral";

/** The colour picked for the option an answer landed on, if any. */
function answerColor(p: {
  match?: boolean | null;
  score?: number | null;
  binaryScale?: readonly BinaryScaleEntryLike[] | null;
  ratingScale?: readonly RatingOption[] | null;
}): OptionColor | null {
  const option =
    typeof p.match === "boolean"
      ? p.binaryScale?.find((e) => coerceBinaryValue(e.value) === p.match)
      : p.ratingScale?.find((e) => e.value === p.score);
  return pickedColor(option?.color);
}

export function readVerdictTone(p: {
  match?: boolean | null;
  score?: number | null;
  scaleMin?: number;
  scaleMax?: number;
  binaryScale?: readonly BinaryScaleEntryLike[] | null;
  ratingScale?: readonly RatingOption[] | null;
}): Tone {
  const picked = answerColor(p);
  if (picked) return picked;
  const isBinary = p.match !== null && p.match !== undefined;
  const isRating = p.score !== null && p.score !== undefined;
  if (isBinary) return p.match ? "green" : "red";
  if (isRating) {
    if (p.scaleMax !== undefined && p.score === p.scaleMax) return "green";
    if (p.scaleMin !== undefined && p.score === p.scaleMin) return "red";
    return "amber";
  }
  return "neutral";
}

export function evaluatorCardSurfaceClass(tone: Tone): string {
  const base = "rounded-lg border shadow-md dark:shadow-lg transition-colors";
  if (tone === "neutral")
    return `${base} border-border bg-muted/30 dark:bg-muted/40 dark:border-border dark:shadow-black/25`;
  return `${base} ${OPTION_COLORS[tone].surface}`;
}

export function EvaluatorVerdictCard(props: EvaluatorVerdictCardProps) {
  const tone: Tone = props.mode === "read" ? readVerdictTone(props) : "neutral";

  const hasVariables =
    !!props.variableValues &&
    typeof props.variableValues === "object" &&
    Object.keys(props.variableValues).length > 0;

  // Read mode shows at most one toggle. When reasoning is present the
  // toggle is labelled "See reasoning" and expanding it also reveals any
  // variables. When reasoning is absent but variables are present the
  // toggle is labelled "See variables". Write mode shows everything
  // inline so annotators can see variables and write reasoning in one
  // pass — no toggle.
  const hasReasoning = props.mode === "read" && !!props.reasoning?.trim();
  const toggleKind: "reasoning" | "variables" | null =
    props.mode === "read"
      ? hasReasoning
        ? "reasoning"
        : hasVariables
          ? "variables"
          : null
      : null;

  const [open, setOpen] = useState(false);

  // The evaluator whose prompt is on show, opened from the name in the
  // header. Null until the name is clicked. Only relevant when the card
  // was rendered with `enableLink` — see NameLabel.
  const [previewEvaluator, setPreviewEvaluator] = useState<{
    uuid: string;
    name: string;
  } | null>(null);

  const surface = evaluatorCardSurfaceClass(tone);
  const phone = props.mode === "write" && props.layout === "phone";
  // On a phone every numbered question has its circle, and everything under
  // the name lines up with the name, past the circle.
  const showCircle =
    !!props.question && (phone || props.question.total > 1);
  const indent = phone && showCircle ? "ml-[34px]" : "";
  const optionalPill = props.isOptional && (
    <span className="flex-shrink-0 text-[10px] px-1.5 py-0.5 rounded-md border border-border bg-muted/40 text-muted-foreground whitespace-nowrap font-medium">
      Optional
    </span>
  );
  const circle = showCircle && props.question && (
    <span
      aria-label={`Question ${props.question.number} of ${props.question.total}`}
      className={`flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold ${
        props.question.answered
          ? "bg-foreground text-background"
          : phone
            ? `border-[1.5px] bg-background ${
                props.answerMissing
                  ? "border-red-500 text-red-600 dark:text-red-400"
                  : "border-foreground/30 text-muted-foreground"
              }`
            : "border border-foreground/30 bg-background text-foreground"
      }`}
    >
      {props.question.number}
    </span>
  );

  // The span is what shortens a long name with an ellipsis, so it is the one
  // to measure: `ref` goes on it whether the name inside is a button or plain
  // text.
  const { ref: nameRef, clipped: nameClipped } = useIsNameClipped(props.name);
  const nameBlock = (
    <span ref={nameRef} className="min-w-0 truncate block">
      <NameLabel
        name={props.name}
        uuid={props.evaluatorUuid}
        enableLink={props.enableLink}
        onOpenPreview={setPreviewEvaluator}
        asHeading={!!props.question}
      />
    </span>
  );

  const writeBody = props.mode === "write" && (
    <>
      <WriteControls
        outputType={props.outputType}
        scaleMin={props.scaleMin}
        scaleMax={props.scaleMax}
        value={props.value}
        onChange={(v) => props.onValueChange?.(v)}
        disabled={props.disabled}
        trueLabel={props.trueLabel}
        falseLabel={props.falseLabel}
        trueDescription={props.trueDescription}
        falseDescription={props.falseDescription}
        binaryScale={props.binaryScale}
        ratingScale={props.ratingScale}
        showRatingScores={props.showRatingScores}
        phone={phone}
      />
      {hasVariables && (
        <VariableValuesBlock values={props.variableValues!} />
      )}
      {props.reasoningMode !== "hidden" && (
        <WriteReasoning
          value={props.comment ?? ""}
          onChange={(s) => props.onCommentChange?.(s)}
          disabled={props.disabled}
          required={props.reasoningMode === "required"}
          missing={props.reasoningMissing}
          answered={props.value !== undefined && props.value !== null}
        />
      )}
    </>
  );

  return (
    <div
      className={`space-y-3 ${
        phone
          ? props.answerMissing
            ? "ring-2 ring-red-500 rounded-xl p-3 -mx-3"
            : ""
          : `${surface} p-3 ${
              props.answerMissing
                ? "ring-2 ring-red-500"
                : props.isNextQuestion
                  ? "ring-2 ring-foreground/60"
                  : ""
            }`
      }`}
    >
      {phone ? (
        // On a phone the name wraps rather than being cut short.
        <div className="space-y-1">
          <div className="flex items-start gap-2.5">
            {circle}
            <span className="min-w-0 mt-px text-base leading-[22px] font-semibold break-words">
              {props.name}
              {props.versionLabel && (
                <span className="ml-2 align-[2px] font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-foreground/20 bg-background text-foreground whitespace-nowrap">
                  {props.versionLabel}
                </span>
              )}
              {optionalPill && (
                <span className="ml-2 inline-block align-[2px]">
                  {optionalPill}
                </span>
              )}
            </span>
          </div>
          {props.description && (
            <p
              className={`${indent} text-sm text-muted-foreground whitespace-normal break-words`}
            >
              {props.description}
            </p>
          )}
        </div>
      ) : (
      /* Header: name + verdict pill + toggle on one row; description
          on its own row below so it can use the full card width. */
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          {circle}
          {/* Name and version pill on one line. A long name is shortened
              with an ellipsis so the version pill always stays whole: it
              used to be clipped mid-character by a sideways scroll box
              whose scrollbar was hidden, which just looked broken. */}
          <div className="flex-1 min-w-0 flex items-center gap-1.5">
            {nameClipped ? (
              // Only a name the card has had to cut short goes in hover text,
              // and never the browser's own box. Repeating a name that is
              // already fully readable just covers the card.
              <Tooltip
                content={props.name}
                position="top"
                className="min-w-0"
                onPhoneTap="openRow"
              >
                {nameBlock}
              </Tooltip>
            ) : (
              nameBlock
            )}
            {props.versionLabel && (
              <span className="flex-shrink-0 font-mono text-[10px] px-1.5 py-0.5 rounded-md border border-foreground/20 bg-background text-foreground whitespace-nowrap">
                {props.versionLabel}
              </span>
            )}
            {optionalPill}
          </div>
          <div
            className="flex-shrink-0 flex items-center gap-1.5"
            data-evaluator-verdict-chips
          >
            {props.mode === "read" && props.notAnswered && (
              <span className="flex-shrink-0 inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-muted text-muted-foreground whitespace-nowrap">
                Not answered
              </span>
            )}
            {props.mode === "read" && (
              <ReadVerdictPill
                outputType={props.outputType}
                match={props.match}
                score={props.score}
                scaleMin={props.scaleMin}
                scaleMax={props.scaleMax}
                trueLabel={props.trueLabel}
                falseLabel={props.falseLabel}
                binaryScale={props.binaryScale}
                ratingScale={props.ratingScale}
                ratingLabel={props.ratingLabel}
              />
            )}
            {toggleKind && (
              <ReasoningToggleButton
                kind={toggleKind}
                open={open}
                onToggle={() => setOpen((o) => !o)}
              />
            )}
          </div>
        </div>
        {props.description && (
          <p
            className={`${
              props.question
                ? "text-sm text-muted-foreground"
                : "text-xs text-muted-foreground"
            } whitespace-normal break-words`}
          >
            {props.description}
          </p>
        )}
      </div>
      )}

      {phone ? (
        <div className={`space-y-3 ${indent}`}>{writeBody}</div>
      ) : (
        writeBody
      )}

      {props.answerMissing && (
        <p
          className={`${indent} text-xs font-medium text-red-600 dark:text-red-400`}
        >
          This question needs an answer
        </p>
      )}

      {props.mode === "read" && open && toggleKind && (
        <div
          data-reasoning-body
          className="pt-2 border-t border-foreground/15 space-y-3"
        >
          {hasVariables && (
            <VariableValuesBlock values={props.variableValues!} />
          )}
          {hasReasoning && props.reasoning?.trim() && (
            <ReasoningExpandedContent
              text={props.reasoning}
              showReasoningLabel
              mutedBody={false}
            />
          )}
        </div>
      )}

      <EvaluatorPreviewModal
        evaluatorUuid={previewEvaluator?.uuid ?? null}
        evaluatorName={previewEvaluator?.name}
        onClose={() => setPreviewEvaluator(null)}
      />
    </div>
  );
}

function NameLabel({
  name,
  uuid,
  enableLink,
  onOpenPreview,
  asHeading,
}: {
  name: string;
  uuid?: string;
  enableLink?: boolean;
  onOpenPreview: (evaluator: { uuid: string; name: string }) => void;
  asHeading?: boolean;
}) {
  const cls =
    // Stays inline so the wrapper around it can shorten a long name with an
    // ellipsis and keep the version pill beside it whole.
    `${asHeading ? "text-base font-semibold" : "text-sm font-medium"} text-foreground align-middle`;
  if (enableLink && uuid) {
    return (
      <button
        type="button"
        onClick={() => onOpenPreview({ uuid, name })}
        className={`${cls} cursor-pointer`}
      >
        {name}
      </button>
    );
  }
  return <span className={cls}>{name}</span>;
}

function ReadVerdictPill({
  outputType,
  match,
  score,
  scaleMin,
  scaleMax,
  trueLabel,
  falseLabel,
  binaryScale,
  ratingScale,
  ratingLabel,
}: {
  outputType: EvaluatorOutputType;
  match?: boolean | null;
  score?: number | null;
  scaleMin?: number;
  scaleMax?: number;
  trueLabel?: string | null;
  falseLabel?: string | null;
  binaryScale?: readonly BinaryScaleEntryLike[] | null;
  ratingScale?: readonly RatingOption[] | null;
  ratingLabel?: string | null;
}) {
  if (outputType === "binary") {
    if (match === null || match === undefined) return null;
    const label =
      (match ? trueLabel : falseLabel)?.trim() || defaultBinaryLabel(match);
    const picked = answerColor({ match, binaryScale });
    return (
      <span
        className={`flex-shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${
          OPTION_COLORS[picked ?? (match ? "green" : "red")].pill
        }`}
      >
        {/* A tick or cross would contradict a colour picked for this option. */}
        {!picked &&
          (match ? (
            <CheckIcon className="w-3 h-3" />
          ) : (
            <XIcon className="w-3 h-3" />
          ))}
        {label}
      </span>
    );
  }
  if (score === null || score === undefined) return null;
  const rank = ratingRank(score, scaleMin, scaleMax);
  const color =
    answerColor({ score, ratingScale }) ??
    (rank === "best" ? "green" : rank === "worst" ? "red" : "amber");
  // Prefer the caller-provided pre-resolved label (e.g. backend's
  // value_name) over the scale lookup so a stale local scale can't
  // override the actually-recorded label.
  const resolvedRatingLabel =
    ratingLabel?.trim() ||
    ratingScale?.find((e) => e.value === score)?.name?.trim() ||
    null;
  // One pill, not two: the label already says what the score means, so the
  // number only shows when the scale has no name for it.
  return (
    <span
      className={`flex-shrink-0 inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium ${OPTION_COLORS[color].pill}`}
    >
      {resolvedRatingLabel ??
        (scaleMax !== undefined ? `${score} / ${scaleMax}` : `Score: ${score}`)}
    </span>
  );
}

const OPTION_BTN =
  "rounded-md border transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-foreground/30";
// Shared classes for an option button that carries a rubric underneath.
// Left-aligned so the description has room to wrap, and full width of its grid
// cell so every option is the same size, even one alone on the last row.
const DESCRIBED_OPTION_BTN = `${OPTION_BTN} w-full text-left px-3 py-2`;
// Two equal columns, or one when the column is too narrow for two. Answer
// buttons never pick up the browser's own blue outline when clicked.
const DESCRIBED_OPTIONS_GRID = "grid grid-cols-1 @xs:grid-cols-2 gap-2";

function OptionDescription({
  text,
  active,
  activeClass,
}: {
  text: string;
  active: boolean;
  activeClass: string;
}) {
  return (
    <span
      className={`block text-xs font-normal leading-snug mt-1 whitespace-pre-wrap break-words ${
        active ? activeClass : "text-muted-foreground"
      }`}
    >
      {text}
    </span>
  );
}

// Every option sits inside a Tooltip at all times, so picking one does not
// rebuild the button and drop keyboard focus. Only the picked option has hover
// text; on the others the popup is hidden.
function PickedOptionTooltip({
  picked,
  className,
  children,
}: {
  picked: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <Tooltip
      content={picked ? "Click again to unselect" : null}
      contentStyle={picked ? undefined : { display: "none" }}
      position="top"
      className={className}
    >
      {children}
    </Tooltip>
  );
}

function WriteControls({
  outputType,
  scaleMin,
  scaleMax,
  value,
  onChange,
  disabled,
  trueLabel,
  falseLabel,
  trueDescription,
  falseDescription,
  binaryScale,
  ratingScale,
  showRatingScores = true,
  phone = false,
}: {
  outputType: EvaluatorOutputType;
  scaleMin?: number;
  scaleMax?: number;
  value?: boolean | number | null;
  onChange: (v: boolean | number | null) => void;
  disabled?: boolean;
  trueLabel?: string | null;
  falseLabel?: string | null;
  trueDescription?: string | null;
  falseDescription?: string | null;
  binaryScale?: readonly BinaryScaleEntryLike[] | null;
  ratingScale?: readonly RatingOption[] | null;
  showRatingScores?: boolean;
  phone?: boolean;
}) {
  if (outputType === "binary") {
    const trueText = trueDescription?.trim() || null;
    const falseText = falseDescription?.trim() || null;
    if (phone)
      return (
        <PhoneOptions
          disabled={disabled}
          options={binaryValues(binaryScale).map((option) => {
            const active = value === option;
            const color =
              answerColor({ match: option, binaryScale }) ??
              (option ? "green" : "red");
            return {
              key: String(option),
              active,
              activeClass: OPTION_COLORS[color].solid,
              label:
                (option ? trueLabel : falseLabel)?.trim() ||
                defaultBinaryLabel(option),
              description: option ? trueText : falseText,
              onClick: () => onChange(active ? null : option),
            };
          })}
        />
      );
    // Only widen the buttons when there is a rubric to show. Evaluators
    // without descriptions keep the original compact pair.
    const described = !!(trueText || falseText);
    const baseBtn = described
      ? `${DESCRIBED_OPTION_BTN} text-sm font-medium`
      : `${OPTION_BTN} h-9 px-4 text-sm font-medium`;
    return (
      <div className="@container">
        <div
          className={
            described ? DESCRIBED_OPTIONS_GRID : "flex items-center gap-2"
          }
        >
          {binaryValues(binaryScale).map((option) => {
            const active = value === option;
            const text = option ? trueText : falseText;
            const color =
              answerColor({ match: option, binaryScale }) ??
              (option ? "green" : "red");
            return (
              <PickedOptionTooltip
                key={String(option)}
                picked={active && !disabled}
                className="flex"
              >
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => onChange(active ? null : option)}
                  className={`${baseBtn} ${
                    active
                      ? OPTION_COLORS[color].solid
                      : "border-border bg-background text-foreground hover:bg-muted/50"
                  }`}
                >
                  {(option ? trueLabel : falseLabel)?.trim() ||
                    defaultBinaryLabel(option)}
                  {text && (
                    <OptionDescription
                      text={text}
                      active={active}
                      activeClass="text-white/80"
                    />
                  )}
                </button>
              </PickedOptionTooltip>
            );
          })}
        </div>
      </div>
    );
  }
  // The colours need both ends of the scale. We refuse to
  // guess: if the caller didn't provide both bounds we surface an error
  // rather than rendering a misleading 1..5 default that may not match
  // the evaluator's actual rubric.
  if (typeof scaleMin !== "number" || typeof scaleMax !== "number") {
    return (
      <ErrorNote>
        Rating scale is missing for this evaluator. Reload the page; if the
        problem persists, the evaluator&apos;s scale config wasn&apos;t returned
        by the backend.
      </ErrorNote>
    );
  }
  if (scaleMax < scaleMin) {
    return (
      <ErrorNote>
        Invalid rating scale ({scaleMin}..{scaleMax}) — max is below min.
      </ErrorNote>
    );
  }
  const options = ratingOptions(ratingScale, scaleMin, scaleMax);
  const hasLabels = !!ratingScale?.some((e) => e.name?.trim());
  const namesOnly = ratingShowsNamesOnly(showRatingScores, options);
  // Any level carrying a rubric switches the whole row to the wider,
  // left-aligned layout so every option lines up.
  const described = !!ratingScale?.some((e) => e.description?.trim());
  // The picked level wears the same colour the read view gives it.
  const activeClassFor = (n: number) => {
    const tone = readVerdictTone({ score: n, scaleMin, scaleMax, ratingScale });
    return tone === "neutral" ? "" : OPTION_COLORS[tone].solid;
  };
  if (phone)
    return (
      <PhoneOptions
        disabled={disabled}
        options={options.map(({ value: n, name, description }) => {
          const active = value === n;
          return {
            key: String(n),
            active,
            activeClass: activeClassFor(n),
            label: name?.trim() ?? "",
            score: namesOnly ? undefined : n,
            description: description?.trim() || null,
            onClick: () => onChange(active ? null : n),
          };
        })}
      />
    );
  return (
    <div className="@container">
      <div
        className={
          described
            ? DESCRIBED_OPTIONS_GRID
            : "flex items-stretch gap-1.5 flex-wrap"
        }
      >
        {options.map(({ value: n, name, description }) => {
          const active = value === n;
          const label = name?.trim() || null;
          const text = description?.trim() || null;
          const activeClass = activeClassFor(n);
          return (
            <PickedOptionTooltip
              key={n}
              picked={active && !disabled}
              className="flex"
            >
              <button
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onChange(active ? null : n)}
                className={`${
                  described
                    ? DESCRIBED_OPTION_BTN
                    : namesOnly
                      ? `${OPTION_BTN} min-h-9 h-auto py-1.5 px-4`
                      : hasLabels
                        ? `${OPTION_BTN} min-w-[3.25rem] px-2.5 h-auto py-1.5 flex flex-col items-center gap-0.5`
                        : `${OPTION_BTN} w-9 h-9`
                } text-sm font-medium ${
                  active
                    ? activeClass
                    : "border-border bg-background hover:bg-muted/50"
                }`}
              >
                {namesOnly ? (
                  <span>{label}</span>
                ) : described ? (
                  <span>{label ? `${n} · ${label}` : n}</span>
                ) : (
                  <span>{n}</span>
                )}
                {described
                  ? text && (
                      <OptionDescription
                        text={text}
                        active={active}
                        activeClass="text-white/80"
                      />
                    )
                  : hasLabels &&
                    !namesOnly && (
                      <span
                        className={`text-[10px] font-normal leading-tight ${
                          active ? "text-white/80" : "text-muted-foreground"
                        }`}
                      >
                        {label ?? ""}
                      </span>
                    )}
              </button>
            </PickedOptionTooltip>
          );
        })}
      </div>
    </div>
  );
}

type PhoneOption = {
  key: string;
  active: boolean;
  /** The picked option's colour, chosen the same way as on a computer. */
  activeClass: string;
  label: string;
  /** A rating's number, drawn above its name. Absent when only names show. */
  score?: number;
  description?: string | null;
  onClick: () => void;
};

/** A question's options on a phone: big buttons side by side, one per line
 *  when a label is long, an option has a description or more than three
 *  options show only their names, and five to a row when a long rating shows
 *  its scores. */
function PhoneOptions({
  options,
  disabled,
}: {
  options: PhoneOption[];
  disabled?: boolean;
}) {
  // More than three names side by side do not fit a phone's width.
  const shownByName = options.some((o) => o.score === undefined);
  const stack =
    options.some((o) => o.description || o.label.length > 14) ||
    (shownByName && options.length > 3);
  // Scores sit above their names in narrow buttons, five to a row.
  const wrap =
    !stack &&
    options.length > 5 &&
    options.every((o) => o.score !== undefined);
  return (
    <div
      className={`flex gap-2 ${stack ? "flex-col" : wrap ? "flex-wrap" : ""}`}
    >
      {options.map((o) => {
        const scoreOnTop = !stack && o.score !== undefined;
        const title =
          stack && o.score !== undefined
            ? o.label
              ? `${o.score} · ${o.label}`
              : String(o.score)
            : o.label;
        return (
          <PickedOptionTooltip
            key={o.key}
            picked={o.active && !disabled}
            className={`flex min-w-0 ${
              wrap ? "basis-[calc(20%-6.4px)]" : stack ? "" : "flex-1"
            }`}
          >
            <button
              type="button"
              disabled={disabled}
              aria-pressed={o.active}
              onClick={o.onClick}
              className={`w-full min-h-[46px] rounded-xl border text-[15px] leading-5 font-medium flex flex-col justify-center gap-0.5 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 ${
                stack
                  ? "items-start text-left px-3.5 py-2.5 break-words"
                  : // A name too long for a narrow phone wraps inside its own
                    // button rather than running into the next one.
                    `items-center text-center whitespace-normal break-words ${
                      scoreOnTop ? "px-0.5 py-1.5" : "px-2 py-2.5"
                    }`
              } ${
                o.active
                  ? o.activeClass
                  : "border-foreground/20 bg-background text-foreground hover:bg-muted/50"
              }`}
            >
              {scoreOnTop ? (
                <>
                  <span className="text-base font-semibold">{o.score}</span>
                  {o.label && (
                    <span
                      className={`text-[11px] leading-[14px] font-normal whitespace-normal ${
                        o.active ? "text-white/85" : "text-muted-foreground"
                      }`}
                    >
                      {o.label}
                    </span>
                  )}
                </>
              ) : (
                <span className={o.description ? "font-semibold" : ""}>
                  {title}
                </span>
              )}
              {o.description && (
                <span
                  className={`text-[13px] leading-[18px] font-normal whitespace-pre-wrap ${
                    o.active ? "text-white/85" : "text-muted-foreground"
                  }`}
                >
                  {o.description}
                </span>
              )}
            </button>
          </PickedOptionTooltip>
        );
      })}
    </div>
  );
}

function VariableValuesBlock({ values }: { values: Record<string, string> }) {
  const names = Object.keys(values);
  return (
    <div className="space-y-2">
      {names.map((name) => (
        <div key={name}>
          <span className="font-mono text-[10px] text-muted-foreground">
            {`{{${name}}}`}
          </span>
          <p className="text-xs text-foreground whitespace-pre-wrap break-words mt-0.5">
            {String(values[name])}
          </p>
        </div>
      ))}
    </div>
  );
}

function WriteReasoning({
  value,
  onChange,
  disabled,
  required,
  missing,
  answered,
}: {
  value: string;
  onChange: (s: string) => void;
  disabled?: boolean;
  required?: boolean;
  missing?: boolean;
  answered?: boolean;
}) {
  // A reason is only asked for once there is an answer to explain.
  const visible = !!(disabled || answered || value);
  // Only a box that arrives because of an answer just given is highlighted,
  // never one already there when the item opened. An answer unselected and
  // picked again counts as arriving.
  const [hasBeenHidden, setHasBeenHidden] = useState(!visible);
  if (!visible && !hasBeenHidden) setHasBeenHidden(true);
  if (!visible) return null;
  return (
    <div data-tutorial="reason-box" className="space-y-1.5">
      {/* The same size as a question's help line: smaller is hard to read. */}
      <div className="text-sm font-medium text-muted-foreground">
        Reasoning{disabled || required ? "" : " (optional)"}
      </div>
      <AutoGrowTextarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder={disabled ? "" : "Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"}
        className={`block w-full text-sm rounded-md border bg-background px-3 py-2 resize-none focus:outline-none focus:ring-2 focus:ring-foreground/20 disabled:opacity-60 ${
          hasBeenHidden ? "reason-box-appear " : ""
        }${missing ? "border-red-500" : "border-border"}`}
      />
      {missing && (
        <p className="text-sm text-red-500">
          Add your reasoning for this score
        </p>
      )}
    </div>
  );
}

/** Toggle button used to expand/collapse the variables + reasoning body
 * on every evaluator verdict surface. Same visual everywhere — read
 * mode test cards, write mode labelling cards, and the standalone
 * tool-call reasoning strip in test-results/shared.tsx. */
export function ReasoningToggleButton({
  open,
  onToggle,
  kind = "reasoning",
}: {
  open: boolean;
  onToggle: () => void;
  kind?: "reasoning" | "variables";
}) {
  const labels =
    kind === "variables"
      ? { open: "Hide variables", closed: "See variables" }
      : { open: "Hide reasoning", closed: "See reasoning" };
  const label = open ? labels.open : labels.closed;
  // Variables toggle uses a violet palette so it reads as a distinct
  // surface from the reasoning toggle when both appear on the same card.
  const toneClass =
    kind === "variables"
      ? open
        ? "border-violet-500/50 bg-violet-500/16 text-violet-950 dark:border-violet-500/45 dark:bg-violet-500/18 dark:text-violet-100 hover:bg-violet-500/26 dark:hover:bg-violet-500/28"
        : "border-indigo-500/50 bg-indigo-500/14 text-indigo-950 dark:border-indigo-500/45 dark:bg-indigo-500/16 dark:text-indigo-100 hover:bg-indigo-500/24 dark:hover:bg-indigo-500/22"
      : open
        ? "border-fuchsia-500/50 bg-fuchsia-500/16 text-fuchsia-950 dark:border-fuchsia-500/45 dark:bg-fuchsia-500/18 dark:text-fuchsia-100 hover:bg-fuchsia-500/26 dark:hover:bg-fuchsia-500/28"
        : "border-cyan-500/50 bg-cyan-500/14 text-cyan-950 dark:border-cyan-500/45 dark:bg-cyan-500/16 dark:text-cyan-100 hover:bg-cyan-500/24 dark:hover:bg-cyan-500/22";
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-expanded={open}
      className={`inline-flex items-center gap-1.5 max-w-[min(100%,14rem)] rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer shrink-0 ${toneClass}`}
    >
      {/* Both labels occupy the same grid cell, so the button keeps the
          width of the longer one ("Hide reasoning") in both states. Without
          this the button grows on open and pushes the card header's name and
          version pill onto separate lines. */}
      <span className="grid min-w-0">
        <span className="col-start-1 row-start-1 invisible" aria-hidden>
          {open ? labels.closed : labels.open}
        </span>
        <span className="col-start-1 row-start-1 truncate">{label}</span>
      </span>
      <ChevronDownIcon
        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
          open ? "rotate-180" : ""
        }`}
      />
    </button>
  );
}

/** Read-only reasoning body — shared with the tool-call collapsible
 * strip in shared.tsx so all reasoning content uses the same typography. */
export function ReasoningExpandedContent({
  text,
  showReasoningLabel = false,
  mutedBody = true,
  italic = false,
}: {
  text: string;
  showReasoningLabel?: boolean;
  mutedBody?: boolean;
  italic?: boolean;
}) {
  return (
    <div className="space-y-1">
      {showReasoningLabel && (
        <span className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide block">
          Reasoning
        </span>
      )}
      <p
        className={`${
          mutedBody
            ? "text-xs text-muted-foreground whitespace-pre-wrap break-words"
            : "text-xs text-foreground whitespace-pre-wrap break-words"
        }${italic ? " italic" : ""}`}
      >
        {text}
      </p>
    </div>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={3}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

function XIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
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
  );
}

function ChevronDownIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19.5 8.25l-7.5 7.5-7.5-7.5"
      />
    </svg>
  );
}
