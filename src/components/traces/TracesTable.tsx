"use client";

import React from "react";
import {
  AngleBracketsIcon,
  ChatIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  ToolIcon,
} from "@/components/icons";
import { Tooltip } from "@/components/Tooltip";
import { useIsNameClipped } from "@/hooks/useIsNameClipped";
import { SelectCheckbox } from "@/components/ui/SelectCheckbox";
import { DeleteIconButton } from "@/components/ui";
import { Link } from "@/lib/nav";
import { openInPlace } from "@/lib/openInPlace";
import type {
  TraceFeedback,
  TraceSortOrder,
  TraceSource,
  TraceSummary,
  TraceToolCall,
} from "@/lib/tracesApi";
import {
  TraceScoreCells,
  TraceScoreMark,
  type TraceScoreColumn,
} from "./TraceScoringSummary";

type CheckboxProps = {
  checked: boolean;
  onToggle: () => void;
  disabled: boolean;
  label: string;
  tooltip?: string;
};

type TracesTableProps = {
  traces: TraceSummary[];
  /** Per-row selection checkbox props, from `useTraceDeletion`. */
  checkboxProps: (trace: TraceSummary) => CheckboxProps;
  allSelected: boolean;
  hasSelectableItems: boolean;
  onToggleSelectAll: () => void;
  /** Open the detail view for a trace. */
  onOpen: (traceUuid: string) => void;
  /** The agent the traces belong to, so each row can link to its own trace
   *  and open in a new tab. */
  agentUuid: string;
  /** Ask to delete a single trace. */
  onDelete: (trace: TraceSummary) => void;
  /** One column per evaluator that scores this agent's traces. None hides
   *  the score columns altogether. */
  scoreColumns?: TraceScoreColumn[];
  /** The evaluator the list is ordered by, if any. */
  sortByEvaluator?: string | null;
  /** Which way that order runs. */
  sortOrder?: TraceSortOrder;
  /** Order the list by this evaluator's scores. Leaving it out keeps the
   *  evaluator headings as plain text. */
  onSortByEvaluator?: (evaluatorUuid: string) => void;
};

/** The heading of one evaluator column, which orders the list when clicked.
 *  The arrow shows on the column the list is ordered by and points the way
 *  that order runs. */
function ScoreColumnHeading({
  column,
  sortByEvaluator,
  sortOrder,
  onSortByEvaluator,
}: {
  column: TraceScoreColumn;
  sortByEvaluator?: string | null;
  sortOrder?: TraceSortOrder;
  onSortByEvaluator?: (evaluatorUuid: string) => void;
}) {
  const headingClass =
    "text-sm font-medium text-muted-foreground whitespace-nowrap";
  const isSorted = sortByEvaluator === column.evaluator_uuid;
  if (!onSortByEvaluator)
    return <div className={headingClass}>{column.name}</div>;
  return (
    <button
      type="button"
      onClick={() => onSortByEvaluator(column.evaluator_uuid)}
      aria-label={
        isSorted
          ? `Sort traces by ${column.name}, ordered ${
              sortOrder === "asc" ? "lowest first" : "highest first"
            }`
          : `Sort traces by ${column.name}`
      }
      className={`${headingClass} flex items-center gap-1 text-left hover:text-foreground transition-colors cursor-pointer`}
    >
      <span className="truncate">{column.name}</span>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        className={`w-3.5 h-3.5 flex-shrink-0 ${
          isSorted ? "text-foreground" : "opacity-30"
        } ${isSorted && sortOrder === "asc" ? "rotate-180" : ""}`}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
      </svg>
    </button>
  );
}

/** Where a trace came from, "Chat" or "API": plain in the table, and as a
 *  small tag in the trace window. */
export function TraceSourceLabel({
  source,
  tag = false,
}: {
  source?: TraceSource;
  tag?: boolean;
}) {
  const chat = source === "chat";
  const Icon = chat ? ChatIcon : AngleBracketsIcon;
  if (tag) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium ${
          chat
            ? "bg-sky-500/15 text-sky-800 dark:text-sky-200"
            : "bg-muted text-muted-foreground"
        }`}
      >
        <Icon className="w-3 h-3" />
        {chat ? "Chat" : "API"}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-sm whitespace-nowrap ${
        chat ? "text-sky-800 dark:text-sky-300" : "text-muted-foreground"
      }`}
    >
      <Icon className="w-4 h-4 flex-shrink-0" />
      {chat ? "Chat" : "API"}
    </span>
  );
}

/** The thumb left on a reply in the chat link, green up or red down, with a
 *  dot at its corner when a comment came with it. */
export function TraceFeedbackThumb({ feedback }: { feedback: TraceFeedback }) {
  const up = feedback.is_correct;
  const Icon = up ? ThumbsUpIcon : ThumbsDownIcon;
  const color = up
    ? "text-green-700 dark:text-green-500"
    : "text-red-700 dark:text-red-500";
  const label = `${up ? "Thumbs up" : "Thumbs down"}${
    feedback.comment ? ", with a comment" : ""
  }`;
  return (
    <span
      role="img"
      aria-label={label}
      className={`relative inline-flex flex-shrink-0 ${color}`}
    >
      <Icon className="w-4 h-4" />
      {feedback.comment && (
        <span className="absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full bg-current ring-[1.5px] ring-background" />
      )}
    </span>
  );
}

/** The thumb at the start of the output, with the comment on hover. */
function FeedbackThumb({ trace }: { trace: TraceSummary }) {
  if (!trace.feedback) return null;
  const thumb = <TraceFeedbackThumb feedback={trace.feedback} />;
  return trace.feedback.comment ? (
    <Tooltip content={trace.feedback.comment} position="top">
      {thumb}
    </Tooltip>
  ) : (
    thumb
  );
}

export function formatTraceDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Compact `key: value` line for a tool's arguments. */
export function formatToolArgs(
  args?: Record<string, unknown> | null,
): string | null {
  if (!args || typeof args !== "object" || Array.isArray(args)) return null;
  const parts = Object.entries(args).map(([key, value]) => {
    let display: string;
    if (value === null || value === undefined) display = "null";
    else if (typeof value === "string") display = value;
    else {
      try {
        display = JSON.stringify(value);
      } catch {
        display = String(value);
      }
    }
    return `${key}: ${display}`;
  });
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** Text reply, else the tool names, so the Output column is never a placeholder. */
export function traceOutputPreview(trace: {
  response_preview: string | null;
  tool_names?: string[] | null;
}): string | null {
  const reply = trace.response_preview?.trim();
  if (reply) return reply;
  const names = (trace.tool_names ?? [])
    .map((name) => name.trim())
    .filter(Boolean);
  return names.length > 0 ? names.join(", ") : null;
}

/**
 * One line of text the column shortens with an ellipsis. The whole line is put
 * in hover text only when it has actually been cut short: repeating a line the
 * reader can already read in full just covers the row next to it.
 */
function ClippedLine({ text, className }: { text: string; className: string }) {
  const { ref, clipped } = useIsNameClipped(text);
  const line = (
    <div ref={ref} className={`${className} truncate`}>
      {text}
    </div>
  );
  return clipped ? (
    <Tooltip content={text} onPhoneTap="openRow">
      {line}
    </Tooltip>
  ) : (
    line
  );
}

function ToolCallPreview({ call }: { call: TraceToolCall }) {
  const argsLine = formatToolArgs(call.arguments);
  return (
    <div className="min-w-0 rounded-md bg-muted/50 px-2 py-1">
      <div className="flex items-center gap-1.5 min-w-0">
        <ToolIcon className="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" />
        <span className="text-xs font-medium font-mono text-foreground truncate">
          {call.tool}
        </span>
      </div>
      {argsLine && (
        <ClippedLine
          text={argsLine}
          className="text-xs text-muted-foreground mt-0.5 pl-5"
        />
      )}
    </div>
  );
}

function TraceOutputCell({ trace }: { trace: TraceSummary }) {
  const reply = trace.response_preview?.trim();
  if (reply) {
    return <div className="text-sm text-foreground truncate">{reply}</div>;
  }
  const calls = (trace.tool_calls ?? []).filter((call) => call.tool?.trim());
  if (calls.length > 0) {
    return (
      <div className="space-y-1 min-w-0">
        {calls.map((call, index) => (
          <ToolCallPreview key={`${call.tool}-${index}`} call={call} />
        ))}
      </div>
    );
  }
  const names = traceOutputPreview(trace);
  if (!names) return null;
  return <ClippedLine text={names} className="text-sm text-foreground" />;
}

/**
 * The traces list: a table on desktop and cards on mobile. Rows open the
 * detail view. Desktop markup matches the other resource lists (CSS grid,
 * not an HTML table).
 */
// Tailwind only compiles class names it can read in the source, so the column
// widths are an inline style; everything fixed stays a class.
const ROW_CLASS = "grid gap-4 px-4";

export function TracesTable({
  traces,
  checkboxProps,
  allSelected,
  hasSelectableItems,
  onToggleSelectAll,
  onOpen,
  agentUuid,
  onDelete,
  scoreColumns = [],
  sortByEvaluator = null,
  sortOrder = "desc",
  onSortByEvaluator,
}: TracesTableProps) {
  // Each evaluator column is as wide as its own name plus the arrow that
  // orders it, in the same template for every row, so nothing is cut and the
  // columns still line up.
  const evaluatorTracks = scoreColumns
    .map((column) => `${Math.max(10, column.name.length + 3)}ch`)
    .join(" ");
  const ROW_STYLE = {
    // Each row is its own grid, so no track may be sized to its content: it
    // would come out different on every row and the columns would not line up.
    // Input and Output share whatever width is left, so the table fits the
    // page, and only scrolls sideways once they are down to 200px each.
    gridTemplateColumns: `40px 72px minmax(200px, 1fr) minmax(200px, 1fr)${
      evaluatorTracks ? ` ${evaluatorTracks}` : ""
    } 160px 32px`,
  };
  const evaluatorWidths = scoreColumns
    .map((column) => ` + ${Math.max(10, column.name.length + 3)}ch`)
    .join("");
  // The narrowest the rows can get: every track at its smallest, the gaps
  // between them, and the side padding.
  const tableMinWidth = `calc(40px + 72px + 400px${evaluatorWidths} + 160px + 32px + ${
    5 + scoreColumns.length
  }rem + 2rem)`;
  // Each row's text is a link, so a right-click, middle-click or Cmd-click opens
  // the trace in a new tab, while a plain click opens the window in place. The
  // row keeps its own click for the parts that are not links (the score cells,
  // the gaps), and the links stop theirs from reaching it so nothing opens twice.
  const linkProps = (traceUuid: string) => ({
    href: `/agents/${agentUuid}?tab=monitoring&traceId=${traceUuid}`,
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      openInPlace(e, () => onOpen(traceUuid));
    },
  });
  return (
    <>
      {/* Desktop table */}
      <div className="hidden md:block border border-border rounded-xl overflow-x-auto">
        <div style={{ minWidth: tableMinWidth }}>
          <div
            style={ROW_STYLE}
            className={`${ROW_CLASS} py-2 border-b border-border bg-muted/30 items-center`}
          >
            <div className="flex items-center">
              <SelectCheckbox
                checked={allSelected}
                onToggle={onToggleSelectAll}
                disabled={!hasSelectableItems}
                label="Select all traces"
              />
            </div>
            <div className="text-sm font-medium text-muted-foreground">
              Source
            </div>
            <div className="text-sm font-medium text-muted-foreground">
              Input
            </div>
            <div className="text-sm font-medium text-muted-foreground">
              Output
            </div>
            {scoreColumns.map((column) => (
              <ScoreColumnHeading
                key={column.evaluator_uuid}
                column={column}
                sortByEvaluator={sortByEvaluator}
                sortOrder={sortOrder}
                onSortByEvaluator={onSortByEvaluator}
              />
            ))}
            <div className="text-sm font-medium text-muted-foreground">
              Created
            </div>
            <div className="w-8" />
          </div>
          {traces.map((trace) => {
            return (
              <div
                key={trace.uuid}
                onClick={() => onOpen(trace.uuid)}
                style={ROW_STYLE}
                className={`${ROW_CLASS} border-b border-border last:border-b-0 hover:bg-muted/20 transition-colors cursor-pointer items-center`}
              >
                <div className="flex items-center">
                  <SelectCheckbox {...checkboxProps(trace)} />
                </div>
                <Link
                  {...linkProps(trace.uuid)}
                  className="self-stretch py-2.5 flex items-center"
                >
                  <TraceSourceLabel source={trace.source} />
                </Link>
                <Link
                  {...linkProps(trace.uuid)}
                  className="min-w-0 self-stretch py-2.5 flex items-center gap-2"
                >
                  <TraceScoreMark trace={trace} />
                  {trace.input_preview && (
                    <div className="text-sm font-medium text-foreground truncate">
                      {trace.input_preview}
                    </div>
                  )}
                </Link>
                <Link
                  {...linkProps(trace.uuid)}
                  className="min-w-0 self-stretch py-2.5 flex items-center gap-2"
                >
                  <FeedbackThumb trace={trace} />
                  <div className="min-w-0 flex-1">
                    <TraceOutputCell trace={trace} />
                  </div>
                </Link>
                <TraceScoreCells
                  trace={trace}
                  columns={scoreColumns}
                  layout="row"
                />
                <Link
                  {...linkProps(trace.uuid)}
                  className="self-stretch py-2.5 flex items-center text-sm text-muted-foreground whitespace-nowrap"
                >
                  {formatTraceDate(trace.created_at)}
                </Link>
                <div className="flex items-center">
                  <DeleteIconButton
                    onClick={() => onDelete(trace)}
                    title="Delete trace"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile cards */}
      <div className="md:hidden space-y-3">
        {traces.map((trace) => {
          return (
            <div
              key={trace.uuid}
              onClick={() => onOpen(trace.uuid)}
              className="border border-border rounded-xl p-3 bg-background hover:bg-muted/20 transition-colors cursor-pointer"
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  {...linkProps(trace.uuid)}
                  className="min-w-0 flex items-start gap-2"
                >
                  <TraceScoreMark trace={trace} />
                  {trace.input_preview && (
                    <p className="text-sm font-medium text-foreground line-clamp-2">
                      {trace.input_preview}
                    </p>
                  )}
                </Link>
                <SelectCheckbox {...checkboxProps(trace)} />
              </div>
              <Link
                {...linkProps(trace.uuid)}
                className="mt-2 flex items-start gap-2"
              >
                <FeedbackThumb trace={trace} />
                <div className="min-w-0 flex-1">
                  <TraceOutputCell trace={trace} />
                </div>
              </Link>
              <TraceScoreCells
                trace={trace}
                columns={scoreColumns}
                layout="card"
              />
              <div className="flex items-center gap-3 mt-2">
                <TraceSourceLabel source={trace.source} />
                <Link
                  {...linkProps(trace.uuid)}
                  className="text-xs text-muted-foreground"
                >
                  {formatTraceDate(trace.created_at)}
                </Link>
                <div className="ml-auto">
                  <DeleteIconButton
                    onClick={() => onDelete(trace)}
                    title="Delete trace"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
