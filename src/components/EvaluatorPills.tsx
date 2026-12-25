"use client";

import React from "react";
import { Tooltip } from "@/components/Tooltip";

type Kind = "single" | "side_by_side";
type OutputType = "binary" | "rating";
export type EvaluatorType =
  "tts" | "stt" | "llm" | "llm-general" | "conversation" | "tool-call";

const baseClasses =
  "inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-md text-[10px] md:text-[11px] font-medium uppercase tracking-wide";

export const EVALUATOR_TYPE_LABELS: Record<EvaluatorType, string> = {
  tts: "Text to Speech",
  stt: "Speech to Text",
  llm: "Conversation reply",
  "llm-general": "Agent Response",
  conversation: "Full conversation",
  "tool-call": "Tool call",
};

export const EVALUATOR_TYPE_TOOLTIPS: Record<EvaluatorType, string> = {
  tts: "Evaluate the quality of generated audio",
  stt: "Evaluate the output of transcription of an audio",
  llm: "Evaluate the agent's next reply in a conversation",
  "llm-general": "Evaluate a basic agent's output for a given input",
  conversation: "Evaluate the agent's performance in a whole conversation",
  "tool-call":
    "Evaluate whether the agent called the right tools with the right values",
};

const EVALUATOR_TYPE_COLORS: Record<EvaluatorType, string> = {
  tts: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
  stt: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
  llm: "bg-orange-500/10 text-orange-600 dark:text-orange-400",
  "llm-general": "bg-teal-500/10 text-teal-600 dark:text-teal-400",
  conversation: "bg-pink-500/10 text-pink-600 dark:text-pink-400",
  "tool-call": "bg-slate-500/15 text-slate-600 dark:text-slate-300",
};

const EVALUATOR_TYPE_ICON_PATHS: Record<EvaluatorType, string> = {
  // Speaker
  tts: "M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z",
  // Microphone
  stt: "M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z",
  // One speech bubble
  llm: "M2.25 12.76c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.076-4.076a1.526 1.526 0 0 1 1.037-.443 48.282 48.282 0 0 0 5.68-.494c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z",
  // Arrow in a circle
  "llm-general":
    "m12.75 15 3-3m0 0-3-3m3 3h-7.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  // Two speech bubbles
  conversation:
    "M20.25 8.511c.884.284 1.5 1.128 1.5 2.097v4.286c0 1.136-.847 2.1-1.98 2.193-.34.027-.68.052-1.02.072v3.091l-3-3c-1.354 0-2.694-.055-4.02-.163a2.115 2.115 0 0 1-.825-.242m9.345-8.334a2.126 2.126 0 0 0-.476-.095 48.64 48.64 0 0 0-8.048 0c-1.131.094-1.976 1.057-1.976 2.192v4.286c0 .837.46 1.58 1.155 1.951m9.345-8.334V6.637c0-1.621-1.152-3.026-2.76-3.235A48.455 48.455 0 0 0 11.25 3c-2.115 0-4.198.137-6.24.402-1.608.209-2.76 1.614-2.76 3.235v6.226c0 1.621 1.152 3.026 2.76 3.235.577.075 1.157.14 1.74.194V21l4.155-4.155",
  // Wrench
  "tool-call":
    "M21.75 6.75a4.5 4.5 0 0 1-4.884 4.484c-1.076-.091-2.264.071-2.95.904l-7.152 8.684a2.548 2.548 0 1 1-3.586-3.586l8.684-7.152c.833-.686.995-1.874.904-2.95a4.5 4.5 0 0 1 6.336-4.486l-3.276 3.276a3.004 3.004 0 0 0 2.25 2.25l3.276-3.276c.256.565.398 1.192.398 1.852Z",
};

/** An evaluator's type as an icon in its own colour. The name of the type and
 *  what it judges show on hover. */
export function EvaluatorTypePill({
  evaluatorType,
  showName = false,
}: {
  evaluatorType: EvaluatorType;
  /** Writes the type's name beside the icon, for a column that holds only
   *  the type and so has room for it. */
  showName?: boolean;
}) {
  return (
    <Tooltip
      content={
        <>
          <div className="font-semibold">
            {EVALUATOR_TYPE_LABELS[evaluatorType]}
          </div>
          <div>{EVALUATOR_TYPE_TOOLTIPS[evaluatorType]}</div>
        </>
      }
      position="top"
      className="inline-block align-middle shrink-0"
    >
      <span className="flex items-center gap-2 cursor-pointer">
        <span
          // With the name written beside it, the icon would only repeat it.
          role={showName ? undefined : "img"}
          aria-label={
            showName ? undefined : EVALUATOR_TYPE_LABELS[evaluatorType]
          }
          aria-hidden={showName || undefined}
          className={`flex items-center justify-center w-5 h-5 rounded-md ${EVALUATOR_TYPE_COLORS[evaluatorType]}`}
        >
          <svg
            className="w-3.5 h-3.5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={EVALUATOR_TYPE_ICON_PATHS[evaluatorType]} />
          </svg>
        </span>
        {showName && (
          <span className="text-sm text-foreground">
            {EVALUATOR_TYPE_LABELS[evaluatorType]}
          </span>
        )}
      </span>
    </Tooltip>
  );
}

const KIND_TOOLTIPS: Record<Kind, string> = {
  single: "Evaluates a single response from the agent.",
  side_by_side: "Compares two outputs side by side and picks a winner.",
};

const KIND_LABELS: Record<Kind, string> = {
  single: "Single",
  side_by_side: "Side by side",
};

export function KindPill({ kind }: { kind: Kind }) {
  return (
    <Tooltip
      content={KIND_TOOLTIPS[kind]}
      position="top"
      className="inline-block"
    >
      <span
        className={`${baseClasses} bg-muted text-muted-foreground cursor-pointer`}
      >
        {KIND_LABELS[kind]}
      </span>
    </Tooltip>
  );
}

const OUTPUT_TYPE_TOOLTIPS: Record<OutputType, string> = {
  binary: "Returns a pass or fail judgement for each evaluation",
  rating: "Returns a numeric score on a rating scale",
};

const OUTPUT_TYPE_LABELS: Record<OutputType, string> = {
  binary: "Binary",
  rating: "Rating",
};

export function OutputTypePill({ outputType }: { outputType: OutputType }) {
  const color =
    outputType === "rating"
      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400"
      : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  return (
    <Tooltip
      content={OUTPUT_TYPE_TOOLTIPS[outputType]}
      position="top"
      className="inline-block"
    >
      <span className={`${baseClasses} ${color} cursor-pointer`}>
        {OUTPUT_TYPE_LABELS[outputType]}
      </span>
    </Tooltip>
  );
}
