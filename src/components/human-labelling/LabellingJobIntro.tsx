"use client";

import type { ReactNode } from "react";
import { useDialogNavKeys } from "@/hooks/useDialogNavKeys";
import type { LabellingJobKind } from "@/lib/onboarding/tours/labellingJob";
import {
  BRAND_FILL,
  DEFAULT_WELCOME_HEADING,
  brandStyle,
  isBlankHtml,
  lineAsHtml,
  type WelcomeForm,
} from "@/lib/branding";
import { RichTextView } from "@/components/rich-text/RichText";

const CARD =
  "bg-background text-foreground rounded-2xl p-3.5 shadow-md text-[13px] w-full md:w-auto";
const CAPTION = "text-[11px] font-semibold mt-2 first:mt-0";

function Asked({ children }: { children: ReactNode }) {
  return (
    <p className="bg-muted rounded-lg px-2.5 py-1.5 mt-1.5 ml-6">{children}</p>
  );
}
function Replied({ children }: { children: ReactNode }) {
  return (
    <p className="border border-border rounded-lg px-2.5 py-1.5 mt-1.5 mr-3">
      {children}
    </p>
  );
}
function ToolCall({ day }: { day: string }) {
  return (
    <div className="bg-muted rounded-lg px-2.5 py-2 mt-1">
      <p className="font-semibold">book_visit</p>
      <p className="bg-background rounded px-2 py-1 mt-1">{day}</p>
    </div>
  );
}
const WAVE = [6, 12, 18, 9, 16, 22, 11, 7, 15, 20, 10, 5, 14, 19, 8, 12, 17, 6];

/** What the labeller is told to do, and a small example of it, per kind of job.
 *  `pickSecond` marks the examples where the second answer is the right one. */
const INTRO: Record<
  LabellingJobKind,
  {
    line: string;
    item: ReactNode;
    question: string;
    answers: [string, string];
    pickSecond?: boolean;
  }
> = {
  llm: {
    line: "Read each conversation and answer the questions about it",
    question: "Is the reply correct?",
    answers: ["Correct", "Wrong"],
    item: (
      <>
        <Asked>What time does the clinic open?</Asked>
        <p className={CAPTION}>Agent</p>
        <Replied>The clinic opens at 9 in the morning.</Replied>
      </>
    ),
  },
  conversation: {
    line: "Read each conversation and answer the questions about it",
    question: "Was the agent polite?",
    answers: ["Yes", "No"],
    item: (
      <>
        <Asked>My baby has a fever</Asked>
        <p className={CAPTION}>Agent</p>
        <Replied>When was the last vaccine?</Replied>
        <Asked>Yesterday</Asked>
      </>
    ),
  },
  "llm-general": {
    line: "Read each input and output and answer the questions about them",
    question: "Is the output correct?",
    answers: ["Correct", "Wrong"],
    item: (
      <>
        <p className={CAPTION}>Input</p>
        <p className="mt-1">Summarise: the clinic opens at 9.</p>
        <p className={CAPTION}>Output</p>
        <p className="mt-1">Opens at 9.</p>
      </>
    ),
  },
  stt: {
    line: "Compare each pair of transcripts and answer the questions about them",
    question: "Do they match?",
    answers: ["Yes", "No"],
    pickSecond: true,
    item: (
      <>
        <p className={CAPTION}>What the speaker said</p>
        <p className="mt-1">
          The clinic opens at{" "}
          <b className="rounded bg-green-100 px-1 dark:bg-green-500/20">nine</b>
        </p>
        <p className={CAPTION}>What the system wrote</p>
        <p className="mt-1">
          The clinic opens at{" "}
          <b className="rounded bg-red-100 px-1 dark:bg-red-500/20">five</b>
        </p>
      </>
    ),
  },
  tts: {
    line: "Listen to each audio clip and answer the questions about it",
    question: "Does the audio match?",
    answers: ["Yes", "No"],
    item: (
      <>
        <div className="flex items-center gap-2 bg-muted rounded-full p-1.5 pr-3">
          <span className="w-7 h-7 rounded-full bg-foreground flex items-center justify-center shrink-0">
            <span className="w-0 h-0 ml-0.5 border-l-[9px] border-l-background border-y-[6px] border-y-transparent" />
          </span>
          <span className="flex items-center gap-0.5 h-6">
            {WAVE.map((height, i) => (
              <span
                key={i}
                className="w-[3px] rounded-sm bg-indigo-500"
                style={{ height }}
              />
            ))}
          </span>
        </div>
        <p className={CAPTION}>It should say</p>
        <p className="mt-1">The clinic opens at 9.</p>
      </>
    ),
  },
  "tool-call": {
    line: "Compare the agent's answer with the expected one, then answer the questions about it",
    question: "Is the answer right?",
    answers: ["Correct", "Wrong"],
    pickSecond: true,
    item: (
      <>
        <p className={CAPTION}>Agent&apos;s answer</p>
        <ToolCall day="Tuesday" />
        <p className={CAPTION}>Expected answer</p>
        <ToolCall day="Monday" />
      </>
    ),
  },
};

/** The standard line for each kind of job, shown until a workspace or a task
 *  writes its own description. */
export function standardWelcomeLine(kind: LabellingJobKind): string {
  return INTRO[kind].line;
}

/** The welcome window for a kind of job when nobody has changed it. */
export function standardWelcome(kind: LabellingJobKind): WelcomeForm {
  return {
    heading: DEFAULT_WELCOME_HEADING,
    description: lineAsHtml(INTRO[kind].line),
    showExampleImage: true,
  };
}

/** The first thing a labeller sees on a job: what they are here to do. Skipping
 *  ends here; Begin goes on to the walkthrough of the real page.
 *
 *  `contained` draws it inside its parent rather than over the whole screen,
 *  for the preview in the settings, where its buttons do nothing. */
export function LabellingJobIntro({
  kind,
  onSkip,
  onStart,
  heading,
  description,
  showExampleImage = true,
  logoUrl,
  colour,
  phone = false,
  contained = false,
}: {
  kind: LabellingJobKind;
  onSkip: () => void;
  onStart: () => void;
  heading?: string | null;
  /** Formatted text; empty shows the standard line for the kind of job. */
  description?: string | null;
  showExampleImage?: boolean;
  logoUrl?: string | null;
  colour?: string | null;
  phone?: boolean;
  contained?: boolean;
}) {
  useDialogNavKeys({ isOpen: !contained, onClose: onSkip });
  const { line, item, question, answers, pickSecond } = INTRO[kind];
  const answer = (text: string, picked: boolean) => (
    <span
      className={`flex-1 rounded-lg py-2 text-center ${
        !picked
          ? "border border-border"
          : pickSecond
            ? "bg-red-600 text-white font-medium"
            : "bg-green-600 text-white font-medium"
      }`}
    >
      {text}
    </span>
  );
  const BUTTON =
    "h-11 rounded-md text-[15px] flex items-center gap-2 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-foreground/30";
  return (
    <div
      style={brandStyle(colour)}
      className={`${contained ? "absolute" : "fixed"} inset-0 z-50 flex bg-black/50 ${
        phone ? "items-end" : "items-center justify-center p-4"
      }`}
    >
      <div
        role={contained ? "group" : "dialog"}
        aria-modal={contained ? undefined : "true"}
        aria-labelledby={contained ? undefined : "labelling-intro-title"}
        aria-label={contained ? "Preview of the welcome window" : undefined}
        className={`bg-background w-full shadow-2xl overflow-hidden max-h-full overflow-y-auto ${
          phone ? "rounded-t-2xl" : "max-w-[560px] rounded-2xl"
        }`}
      >
        {showExampleImage && (
          <div
            aria-hidden
            className={`flex items-center justify-center gap-3 bg-gradient-to-br from-blue-50 to-emerald-50 dark:from-blue-500/10 dark:to-emerald-500/10 ${
              phone ? "flex-col p-5" : "flex-row p-6"
            }`}
          >
            <div className={`${CARD} ${phone ? "w-full" : "w-60 shrink-0"}`}>
              {item}
            </div>
            <svg
              className={`w-6 h-6 shrink-0 text-foreground ${phone ? "rotate-90" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M5 12h14m-6-6l6 6-6 6"
              />
            </svg>
            <div className={`${CARD} ${phone ? "w-full" : "w-48 shrink-0"}`}>
              <p className="font-semibold mb-2.5">{question}</p>
              <div className="flex gap-1.5">
                {answer(answers[0], !pickSecond)}
                {answer(answers[1], !!pickSecond)}
              </div>
            </div>
          </div>
        )}
        <div className={phone ? "px-5 pt-5 pb-6" : "px-10 pt-9 pb-10"}>
          {logoUrl && (
            // A logo is any shape: it keeps its own proportions at a fixed height.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt=""
              className={`block w-auto object-contain ${
                phone ? "h-9 max-w-[180px] mb-3.5" : "h-12 max-w-[220px] mb-5"
              }`}
            />
          )}
          <h2
            id={contained ? undefined : "labelling-intro-title"}
            className={`font-bold tracking-[-0.01em] text-foreground ${
              phone ? "text-[22px] leading-7" : "text-[28px] leading-[34px]"
            }`}
          >
            {heading || DEFAULT_WELCOME_HEADING}
          </h2>
          <div
            className={`mt-3 text-muted-foreground ${
              phone ? "text-[15px] leading-[22px]" : "text-base leading-6"
            }`}
          >
            {description && !isBlankHtml(description) ? (
              <RichTextView html={description} />
            ) : (
              <p>{line}</p>
            )}
          </div>
          <div className="mt-7 flex gap-2">
            <button
              type="button"
              autoFocus={!contained}
              onClick={onStart}
              className={`${BUTTON} ${BRAND_FILL} px-[22px] font-semibold hover:opacity-90 transition-opacity`}
            >
              Begin
              <svg
                aria-hidden
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={onSkip}
              className={`${BUTTON} px-[18px] font-medium border border-border bg-background text-foreground hover:bg-muted/50 transition-colors`}
            >
              Skip
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
