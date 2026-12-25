"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccessToken, useBulkDeletion } from "@/hooks";
import { reportError } from "@/lib/reportError";
import { DeleteConfirmationDialog } from "@/components/DeleteConfirmationDialog";
import { CreateEvaluatorFlow } from "@/components/evaluators/CreateEvaluatorFlow";
import { CreateEvaluatorButton } from "@/components/evaluators/EvaluatorListButtons";
import { EvaluatorsTable } from "@/components/evaluators/EvaluatorsTable";
import {
  DuplicateEvaluatorButton,
  EVALUATOR_CARD_BUTTON_CLASS,
} from "@/components/evaluators/DuplicateEvaluatorButton";
import { TrashIcon } from "@/components/icons";
import { ErrorNote, SearchInput } from "@/components/ui";
import {
  canDeleteEvaluator,
  deleteEvaluator,
  deleteEvaluatorWarning,
  fetchAllEvaluators,
  type EvaluatorData,
} from "@/lib/evaluatorApi";
import type { EvaluatorType } from "@/components/EvaluatorPills";

type EvaluatorLibraryPanelProps = {
  /** Only evaluators of these kinds are listed and created here. */
  evaluatorTypes: EvaluatorType[];
  /** One line saying what these evaluators are for. */
  description: string;
} & (
  | {
      /** The panel is the whole page, so it draws the page header too. */
      title: string;
      createOpen?: undefined;
      onCreateOpenChange?: undefined;
    }
  | {
      /** The panel is one tab of a page whose own header holds the Create
       *  evaluator button, so that page says when the form is open. */
      title?: undefined;
      createOpen: boolean;
      onCreateOpenChange: (open: boolean) => void;
    }
);

/**
 * Every evaluator of the given kinds, with view, duplicate, delete and create.
 * Used by the two Evaluators pages in the sidebar and by the Evaluators tab on
 * the Speech-to-Text and Text-to-Speech pages.
 */
export function EvaluatorLibraryPanel({
  evaluatorTypes,
  title,
  description,
  createOpen,
  onCreateOpenChange,
}: EvaluatorLibraryPanelProps) {
  const backendAccessToken = useAccessToken();
  const [evaluators, setEvaluators] = useState<EvaluatorData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ownCreateOpen, setOwnCreateOpen] = useState(false);
  const createFlowOpen = createOpen ?? ownCreateOpen;
  const setCreateFlowOpen = onCreateOpenChange ?? setOwnCreateOpen;
  const [deleteTarget, setDeleteTarget] = useState<EvaluatorData | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  const load = useCallback(async () => {
    if (!backendAccessToken) return;
    try {
      setIsLoading(true);
      setError(null);
      const all = await fetchAllEvaluators(backendAccessToken);
      const kinds = new Set(evaluatorTypes);
      setEvaluators(
        all.filter(
          (e) => e.evaluator_type != null && kinds.has(e.evaluator_type),
        ),
      );
    } catch (err) {
      reportError("Error loading evaluators:", err);
      setError(
        err instanceof Error ? err.message : "Failed to load evaluators",
      );
    } finally {
      setIsLoading(false);
    }
    // The list of kinds is rebuilt on every render, so depend on its contents
    // rather than the array itself or every render would refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backendAccessToken, evaluatorTypes.join(",")]);

  useEffect(() => {
    load();
  }, [load]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !backendAccessToken) return;
    try {
      setIsDeleting(true);
      setDeleteError(null);
      await deleteEvaluator(deleteTarget.uuid, backendAccessToken);
      setEvaluators((prev) => prev.filter((e) => e.uuid !== deleteTarget.uuid));
      setDeleteTarget(null);
    } catch (err) {
      reportError("Error deleting evaluator:", err);
      // Keep the dialog open and say what failed rather than closing as if it
      // had worked.
      setDeleteError(
        err instanceof Error ? err.message : "Failed to delete evaluator",
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const query = searchQuery.trim().toLowerCase();
  const shown = query
    ? evaluators.filter(
        (e) =>
          e.name.toLowerCase().includes(query) ||
          (e.description ?? "").toLowerCase().includes(query),
      )
    : evaluators;

  // Deletes every ticked evaluator in one call: all of them or none.
  const bulkDeletion = useBulkDeletion<EvaluatorData>({
    items: shown,
    onDeleted: (uuids) =>
      setEvaluators((prev) => prev.filter((e) => !uuids.includes(e.uuid))),
    accessToken: backendAccessToken,
    // Replaced by each row's own "Select <name>".
    selectLabel: "Select evaluator",
    isEligible: canDeleteEvaluator,
    ineligibleTooltip: () => "This evaluator cannot be deleted",
    buildBulkRequest: (backendUrl, uuids) => ({
      url: `${backendUrl}/evaluators/bulk-delete`,
      method: "POST",
      body: JSON.stringify({ evaluator_ids: uuids }),
    }),
    // Required by the hook; deleting one evaluator keeps its own dialog below.
    buildSingleRequest: (backendUrl, uuid) => ({
      url: `${backendUrl}/evaluators/${uuid}`,
      method: "DELETE",
    }),
    failureMessage:
      "Could not delete these evaluators. Nothing was deleted. Please try again.",
  });
  const bulkUuids = bulkDeletion.itemsToDeleteBulk;

  return (
    <div className="flex flex-col">
      {title && (
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4 md:mb-6">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold">{title}</h1>
            <p className="text-muted-foreground text-sm md:text-base leading-relaxed mt-1">
              {description}
            </p>
          </div>
          <CreateEvaluatorButton onClick={() => setCreateFlowOpen(true)} />
        </div>
      )}

      <SearchInput
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Search evaluators"
        className="max-w-md mb-5 md:mb-6"
      />

      {isLoading ? (
        <div className="flex-1 border border-border rounded-xl p-6 md:p-12 flex items-center justify-center bg-muted/20">
          <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        </div>
      ) : error ? (
        <div className="flex-1 border border-border rounded-xl p-6 md:p-12 flex flex-col items-center justify-center bg-muted/20">
          <p className="text-sm md:text-base text-red-500 mb-2">{error}</p>
          <button
            type="button"
            onClick={load}
            className="text-sm md:text-base text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            Retry
          </button>
        </div>
      ) : shown.length === 0 ? (
        <div className="flex-1 border border-border rounded-xl p-6 md:p-12 flex flex-col items-center justify-center bg-muted/20">
          <h3 className="text-base md:text-lg font-semibold text-foreground mb-1">
            {query ? "No evaluators found" : "No evaluators yet"}
          </h3>
          <p className="text-sm md:text-base text-muted-foreground mb-3 md:mb-4 text-center max-w-md">
            {query
              ? "No evaluators match your search."
              : `${description}. Create one to use it in your next evaluation.`}
          </p>
        </div>
      ) : (
        <EvaluatorsTable
          evaluators={shown}
          bulk={{
            selection: bulkDeletion,
            verb: "Delete",
            onClick: bulkDeletion.openBulkDeleteDialog,
          }}
          renderActions={(evaluator) => (
            <>
              <DuplicateEvaluatorButton
                evaluator={evaluator}
                onCreated={() => load()}
              />
              {canDeleteEvaluator(evaluator) && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(evaluator);
                  }}
                  className={EVALUATOR_CARD_BUTTON_CLASS}
                >
                  <TrashIcon className="w-4 h-4" />
                  Delete
                </button>
              )}
            </>
          )}
        />
      )}

      {/* Delete the ticked evaluators for good */}
      <DeleteConfirmationDialog
        isOpen={bulkDeletion.deleteDialogOpen}
        onClose={bulkDeletion.closeDeleteDialog}
        onConfirm={bulkDeletion.deleteItems}
        title={
          bulkUuids.length === 1
            ? "Delete evaluator"
            : `Delete ${bulkUuids.length} evaluators`
        }
        message={
          bulkUuids.length === 1
            ? deleteEvaluatorWarning(
                evaluators.find((e) => e.uuid === bulkUuids[0])?.name ?? "",
              )
            : `Permanently deleting these ${bulkUuids.length} evaluators will remove them from everywhere they are used and cannot be undone.`
        }
        confirmText="Delete"
        isDeleting={bulkDeletion.isDeleting}
        extraContent={
          bulkDeletion.deleteError && (
            <ErrorNote>{bulkDeletion.deleteError}</ErrorNote>
          )
        }
      />

      <DeleteConfirmationDialog
        isOpen={!!deleteTarget}
        onClose={() => {
          if (isDeleting) return;
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={handleConfirmDelete}
        title="Delete evaluator"
        message={deleteEvaluatorWarning(deleteTarget?.name ?? "")}
        confirmText="Delete"
        isDeleting={isDeleting}
        extraContent={
          deleteError && <ErrorNote>{deleteError}</ErrorNote>
        }
      />

      <CreateEvaluatorFlow
        open={createFlowOpen}
        onClose={() => setCreateFlowOpen(false)}
        existingEvaluators={evaluators}
        useCaseTypes={evaluatorTypes}
        onCreated={() => {
          setCreateFlowOpen(false);
          load();
        }}
      />
    </div>
  );
}
