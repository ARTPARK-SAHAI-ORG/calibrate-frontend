"use client";

import {
  MessagesPerDayInfo,
  MessagesPerDayTooHigh,
  overMessagesPerDayMaximum,
} from "@/components/chat/MessagesPerDayParts";

/**
 * The messages a day an agent's chat link answers, for every agent in the
 * workspace that has no number of its own. Saved with the rest of the General
 * tab by its Save button.
 */
export function TalkToAgentSection({
  value,
  onChange,
  maximum,
}: {
  /** What is in the box, as typed. */
  value: string;
  onChange: (next: string) => void;
  maximum: number | null;
}) {
  const tooHigh = overMessagesPerDayMaximum(Number(value), maximum);
  return (
    <section className="space-y-3">
      <div>
        <div className="flex items-center gap-1.5">
          <h2 className="text-base md:text-lg font-semibold text-foreground">
            Agent conversations
          </h2>
          <MessagesPerDayInfo maximum={maximum} />
        </div>
        <p className="text-sm text-muted-foreground">
          Default limit on the number of messages allowed per day when talking
          to an agent on Calibrate. Every new agent starts with this limit, and
          it can be changed for each agent from its own Settings tab.
        </p>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-3">
          <input
            type="number"
            min="1"
            aria-label="Default messages per day"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`w-16 md:w-20 h-9 md:h-10 px-2 md:px-3 text-center rounded-lg border bg-background text-sm md:text-base text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 disabled:cursor-not-allowed ${
              tooHigh ? "border-red-500/60" : "border-border"
            }`}
          />
          <span className="text-sm text-muted-foreground">
            messages per day
          </span>
        </div>
        {tooHigh && <MessagesPerDayTooHigh />}
      </div>
    </section>
  );
}
