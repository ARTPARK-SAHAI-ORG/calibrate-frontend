"use client";

import { parseBackendTime } from "@/lib/relativeTime";
import { GrabHandle } from "./phone/PhoneJobLayout";

type JobInfo = { labeller: string; itemCount: number; createdAt: string };

/** Who the job is for, how big it is and when it was made: the rows both the
 *  "i" on a computer and the sheet on a phone show. */
function jobInfoRows({
  labeller,
  itemCount,
  createdAt,
}: JobInfo): [string, string | number][] {
  return [
    ["Labeller", labeller],
    ["Items to label", itemCount],
    [
      "Date created",
      parseBackendTime(createdAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    ],
  ];
}

/** An "i" beside the job's progress. Hovering, tapping or tabbing to it shows who the job is for, how
 *  big it is and when it was made. */
export function JobInfoButton(props: JobInfo) {
  const rows = jobInfoRows(props);

  // Hover for a mouse, focus for a keyboard or a tap on a phone.
  return (
    <div className="group relative shrink-0">
      <button
        type="button"
        aria-label="About this job"
        className="w-9 h-9 flex items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-muted/50 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
      >
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
          aria-hidden
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
          />
        </svg>
      </button>
      <div
        data-testid="job-info-box"
        className="hidden group-hover:block group-focus-within:block absolute right-0 top-full z-40 pt-2 w-72 max-w-[calc(100vw-2rem)]"
      >
        <div className="rounded-xl border border-border bg-background text-foreground shadow-lg overflow-hidden">
          <h2 className="px-4 py-3 text-base font-semibold bg-muted border-b border-border">
            About this job
          </h2>
          <dl className="divide-y divide-border">
            {rows.map(([name, value]) => (
              <div
                key={name}
                className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm"
              >
                <dt>{name}</dt>
                <dd className="font-medium text-right break-words min-w-0">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

/** The same rows in a panel that slides up from the bottom of a phone, with
 *  a button that opens the introduction again. */
export function JobInfoSheet({
  open,
  onClose,
  onHowItWorks,
  ...info
}: JobInfo & {
  open: boolean;
  onClose: () => void;
  onHowItWorks: () => void;
}) {
  if (!open) return null;
  return (
    <>
      <div
        aria-hidden
        data-testid="job-info-scrim"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/40 cursor-pointer"
      />
      <div
        role="dialog"
        aria-label="About this job"
        className="fixed inset-x-0 bottom-0 z-50 bg-background text-foreground rounded-t-[20px] px-5 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))]"
      >
        <GrabHandle />
        <div className="flex items-center justify-between -mr-3 mt-1 mb-1">
          <h2 className="text-lg font-semibold">About this job</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-md text-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <dl className="text-[15px] leading-[22px]">
          {jobInfoRows(info).map(([name, value]) => (
            <div
              key={name}
              className="flex justify-between gap-4 py-[13px] border-b border-border"
            >
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="font-medium text-right break-words min-w-0">
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={onHowItWorks}
          className="mt-4 w-full h-12 rounded-xl border border-border bg-background text-base font-medium text-foreground hover:bg-muted/50 transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
        >
          How this works
        </button>
      </div>
    </>
  );
}
