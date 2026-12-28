"use client";

import { RunModelsChoice } from "./RunModelsChoice";

/**
 * How a model comparison runs its models for every agent in this workspace.
 * Saved with the rest of the General tab by its Save button.
 */
export function RunModelsSection({
  value,
  onChange,
}: {
  /** true = the models run at the same time. */
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-base md:text-lg font-semibold text-foreground">
          LLM benchmarking
        </h2>
        <p className="text-sm text-muted-foreground">
          Running models in parallel is quicker, but it will increase the load
          on your agent server. Choose to run them sequentially to prevent
          overloading it.
        </p>
      </div>
      <div>
        <RunModelsChoice value={value} onChange={onChange} inline />
      </div>
    </section>
  );
}
