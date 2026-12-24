import { readTurnExtras } from "@/lib/messageVersions";

/** The name of one version of a message, in the colour `versionTags` gave it. */
export function VersionTag({ name, color }: { name: string; color?: string }) {
  return (
    <span
      className={`block w-fit max-w-full break-words rounded px-1.5 py-0.5 text-[11px] font-medium ${color ?? ""}`}
    >
      {name}
    </span>
  );
}

/** The other versions of a message, drawn as the lower part of the same box as
 * its main text. The box itself carries the border and the round corners. */
export function VersionRows({
  versions,
  tags,
  className,
}: {
  versions: unknown;
  tags: Map<string, string>;
  /** The padding of the box's main text. */
  className: string;
}) {
  const { versions: safe } = readTurnExtras({ versions });
  if (!safe) return null;
  return (
    <>
      {Object.entries(safe).map(([name, text]) => (
        <div
          key={name}
          className={`${className} space-y-1.5 border-t border-border bg-muted/40 last:rounded-b-xl`}
        >
          <VersionTag name={name} color={tags.get(name)} />
          <p className="text-sm text-foreground whitespace-pre-wrap break-words">
            {text}
          </p>
        </div>
      ))}
    </>
  );
}

/** Marks the main text as the part the evaluator read, above its versions. */
export function ReadByEvaluator() {
  return (
    <span className="mb-1 block text-[11px] font-medium text-muted-foreground">
      Read by the evaluator
    </span>
  );
}
