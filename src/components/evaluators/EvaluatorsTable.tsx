"use client";

import { useState, type ReactNode } from "react";
import { EvaluatorTypePill } from "@/components/EvaluatorPills";
import { EvaluatorPreviewModal } from "@/components/evaluators/EvaluatorPreviewModal";
import { EVALUATOR_CARD_BUTTON_CLASS } from "@/components/evaluators/DuplicateEvaluatorButton";
import { EyeIcon, TrashIcon, XIcon } from "@/components/icons";
import { SelectCheckbox } from "@/components/ui/SelectCheckbox";
import type { RowSelection } from "@/hooks/useRowSelection";
import { type EvaluatorData } from "@/lib/evaluatorApi";

// The table is one grid and each row takes its columns from it, so the
// buttons column is as wide as the row with the most buttons and every row
// lines up. Those buttons leave the name and the description too little room
// below `xl`. Until then a row is the tick box beside the name, with the
// description and the buttons below the name.
const GRID_WITH_TICKS =
  "grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.4fr)_auto]";
const GRID_WITHOUT_TICKS =
  "grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]";
const ROW_GRID =
  "col-span-full grid grid-cols-subgrid gap-y-2 items-center px-4";

type Props = {
  evaluators: EvaluatorData[];
  /** What can be done to the ticked rows. Without it there are no tick boxes. */
  bulk?: {
    selection: RowSelection<EvaluatorData>;
    /** Remove takes them off this list, Delete deletes them for good. */
    verb: "Remove" | "Delete";
    onClick: () => void;
  };
  /** Buttons at the right of the count, above the table. */
  toolbar?: ReactNode;
  /** Drawn after View on each row, such as Duplicate and Remove. */
  renderActions?: (evaluator: EvaluatorData) => ReactNode;
};

/**
 * Every list of evaluators in the app: the agent's Evaluators tab, the
 * evaluator pages, and the evaluators chosen for a run. Clicking a row opens
 * how the evaluator judges, the same window the View button opens.
 */
export function EvaluatorsTable({
  evaluators,
  bulk,
  toolbar,
  renderActions,
}: Props) {
  const [preview, setPreview] = useState<EvaluatorData | null>(null);
  const selectedCount = bulk?.selection.selectedUuids.size ?? 0;
  const BulkIcon = bulk?.verb === "Delete" ? TrashIcon : XIcon;
  // Under the name rather than under the tick box, while rows are stacked.
  const underName = bulk ? "col-start-2 xl:col-start-auto" : "";

  return (
    <div>
      {/* The count line is as tall as a button even without one, and on a
          phone the toolbar has a line of its own, so ticking a row does not
          move the table. */}
      <div className="flex flex-wrap items-center gap-2 md:gap-3 mb-3">
        <p className="mr-auto flex items-center min-h-9 md:min-h-10 text-sm text-muted-foreground">
          {`${evaluators.length} ${evaluators.length === 1 ? "evaluator" : "evaluators"}`}
        </p>
        {bulk && selectedCount > 0 && (
          <button
            type="button"
            onClick={bulk.onClick}
            className="h-9 md:h-10 px-3 md:px-4 rounded-md text-sm md:text-base font-medium border transition-colors flex items-center gap-2 border-red-500/30 bg-red-500/10 text-red-500 hover:bg-red-500/20 cursor-pointer"
          >
            <BulkIcon className="w-4 h-4" />
            {bulk.verb} selected ({selectedCount})
          </button>
        )}
        {toolbar && (
          <div className="flex flex-wrap items-center gap-2 md:gap-3 w-full sm:w-auto">
            {toolbar}
          </div>
        )}
      </div>

      <div
        className={`grid gap-x-4 ${bulk ? GRID_WITH_TICKS : GRID_WITHOUT_TICKS} border border-border rounded-xl overflow-hidden`}
      >
        <div className={`${ROW_GRID} py-2 bg-muted/30`}>
          {bulk && (
            <SelectCheckbox
              checked={bulk.selection.allSelected}
              onToggle={bulk.selection.toggleSelectAll}
              disabled={!bulk.selection.hasSelectableItems}
              label="Select all evaluators"
            />
          )}
          <div className="text-sm font-medium text-muted-foreground">Name</div>
          <div className="hidden xl:block text-sm font-medium text-muted-foreground">
            Description
          </div>
        </div>

        {evaluators.map((evaluator) => (
          <div
            key={evaluator.uuid}
            data-tour="evaluator-card"
            data-evaluator-name={evaluator.name}
            onClick={() => setPreview(evaluator)}
            className={`${ROW_GRID} py-3 border-t border-border hover:bg-muted/20 transition-colors cursor-pointer`}
          >
            {bulk && (
              <SelectCheckbox
                {...bulk.selection.checkboxProps(evaluator)}
                label={`Select ${evaluator.name}`}
              />
            )}
            <button
              type="button"
              aria-label={`Open ${evaluator.name}`}
              className="flex items-center gap-2 flex-wrap text-left cursor-pointer"
            >
              <span className="text-sm font-medium text-foreground">
                {evaluator.name}
              </span>
              {evaluator.evaluator_type && (
                <EvaluatorTypePill evaluatorType={evaluator.evaluator_type} />
              )}
            </button>
            {/* Holds its column on a wide screen even when empty. */}
            <p
              className={`${underName} text-sm text-muted-foreground ${
                evaluator.description ? "" : "hidden xl:block"
              }`}
            >
              {evaluator.description}
            </p>
            {/* The row opens the evaluator on a click; these buttons, and
                any window they open, do their own thing. */}
            <div
              className={`${underName} flex flex-wrap items-center xl:justify-end gap-1`}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setPreview(evaluator)}
                className={EVALUATOR_CARD_BUTTON_CLASS}
              >
                <EyeIcon className="w-4 h-4" />
                View
              </button>
              {renderActions?.(evaluator)}
            </div>
          </div>
        ))}
      </div>

      <EvaluatorPreviewModal
        evaluatorUuid={preview?.uuid ?? null}
        evaluatorName={preview?.name ?? ""}
        onClose={() => setPreview(null)}
      />
    </div>
  );
}
