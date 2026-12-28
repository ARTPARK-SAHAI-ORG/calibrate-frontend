"use client";

import { useEffect, useRef, useState } from "react";
import { Tooltip } from "@/components/Tooltip";
import { SpinnerIcon } from "@/components/icons";

/** The Launch button on a simulation, and the text or voice choice under it. */
export function LaunchSimulationMenu({
  agent,
  isLaunching,
  onLaunch,
  hasUnsavedChanges = false,
  hasNoEvaluators = false,
}: {
  agent: { type?: string; verified?: boolean } | null;
  isLaunching: boolean;
  onLaunch: (type: "text" | "voice") => void;
  /** A run uses the saved setup, so Launch waits until changes are saved. */
  hasUnsavedChanges?: boolean;
  /** A run needs something to score its conversations. */
  hasNoEvaluators?: boolean;
}) {
  const isAgentUnverified = agent?.verified === false;
  const blockedReason = hasUnsavedChanges
    ? "Save your changes first"
    : hasNoEvaluators
      ? "Add at least one evaluator"
      : isAgentUnverified
        ? "Agent must be verified before launching a simulation"
        : "";
  const voiceUnsupported = agent?.type === "connection";
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close launch dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const launch = (type: "text" | "voice") => {
    setOpen(false);
    onLaunch(type);
  };

  return (
    <div className="relative" ref={menuRef}>
      <Tooltip content={blockedReason} position="bottom" alignEnd>
        <button
          onClick={() => !blockedReason && setOpen(!open)}
          disabled={isLaunching || Boolean(blockedReason)}
          className="h-8 px-4 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed flex items-center gap-2"
        >
          {isLaunching ? (
            <>
              <SpinnerIcon className="w-4 h-4 animate-spin" />
              <span>Launching...</span>
            </>
          ) : (
            <>
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M8 5v14l11-7z" />
              </svg>
              <span>Launch</span>
              <svg
                className={`w-4 h-4 transition-transform ${
                  open ? "rotate-180" : ""
                }`}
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
            </>
          )}
        </button>
      </Tooltip>

      {/* Dropdown Menu */}
      {open && (
        <div className="absolute right-0 top-full mt-2 bg-background border border-border rounded-xl shadow-xl z-50 min-w-[180px]">
          <button
            onClick={() => launch("text")}
            disabled={isLaunching}
            className="w-full px-4 py-3 text-left text-sm text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-3"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z"
              />
            </svg>
            Text Simulation
          </button>
          <Tooltip
            content={
              voiceUnsupported &&
              "Agent connections do not support voice simulations yet"
            }
            position="bottom"
          >
            <button
              onClick={() => launch("voice")}
              disabled={isLaunching || voiceUnsupported}
              className="w-full px-4 py-3 text-left text-sm text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-3 rounded-b-xl"
            >
              <svg
                className="w-5 h-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={1.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"
                />
              </svg>
              Voice Simulation
            </button>
          </Tooltip>
        </div>
      )}
    </div>
  );
}
