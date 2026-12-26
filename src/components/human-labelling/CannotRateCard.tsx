export function FlagIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 21V4m0 0h12l-2.5 4.5L17 13H5"
      />
    </svg>
  );
}

/** Who said an item cannot be rated, and why. */
export function CannotRateCard({
  entries,
}: {
  entries: { name?: string; reason: string }[];
}) {
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50 dark:bg-red-500/10 px-4 py-3.5 text-sm">
      <div className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-300">
        <FlagIcon className="w-4 h-4 shrink-0" />
        Cannot be rated
      </div>
      {entries.map(({ name, reason }, i) => (
        <div key={i} className="mt-2.5 text-foreground">
          {name && (
            <div className="mb-0.5 text-xs text-muted-foreground">{name}</div>
          )}
          <p className="whitespace-pre-wrap break-words">{reason}</p>
        </div>
      ))}
    </div>
  );
}
