"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { loginPathAfterSignOut } from "@/lib/postLoginRedirect";
import { reportError } from "@/lib/reportError";
import { useRowSelection, type UseRowSelectionArgs } from "./useRowSelection";

/** A delete request the caller wants issued — the hook adds auth headers and,
 *  when a `body` is present, the JSON `Content-Type`. */
type DeleteRequest = {
  url: string;
  method: string;
  body?: string;
};

type UseBulkDeletionArgs<T extends { uuid: string }> = UseRowSelectionArgs<T> & {
  /** Prune the given uuids from the caller's list after a successful delete.
   *  Awaited, so a caller that re-reads the list from the backend keeps the
   *  confirmation on screen until the rows are actually gone. */
  onDeleted: (uuids: string[]) => void | Promise<void>;
  /** Backend JWT used for the delete requests. */
  accessToken: string | null;
  /** Builds the bulk-delete request from the selected uuids. */
  buildBulkRequest: (backendUrl: string, uuids: string[]) => DeleteRequest;
  /** Builds the single-delete request. */
  buildSingleRequest: (backendUrl: string, uuid: string) => DeleteRequest;
  /** HTTP status a bulk request returns when it rejects the whole batch
   *  (all-or-nothing). When the response matches, `formatBulkRejection` turns
   *  the parsed `detail` into the shown error and nothing is pruned. */
  bulkRejectionStatus?: number;
  formatBulkRejection?: (detail: unknown) => string;
  /** What the dialog says when the request fails for any other reason. */
  failureMessage?: string;
};

/**
 * Shared selection + single/bulk delete logic for resource list pages. Manages
 * row selection (single + select-all), the delete dialog state, and the delete
 * calls, while the caller supplies the resource-specific bits: endpoints,
 * eligibility gating, copy, and the all-or-nothing rejection shape.
 *
 * `useJobDeletion` (STT/TTS evaluations) and `useAgentDeletion` (agents) are
 * thin wrappers over this so the two lists share one implementation.
 */
export function useBulkDeletion<T extends { uuid: string }>({
  items,
  onDeleted,
  accessToken,
  selectLabel,
  isEligible,
  keepSelectionAcrossPages,
  ineligibleTooltip,
  buildBulkRequest,
  buildSingleRequest,
  bulkRejectionStatus,
  formatBulkRejection,
  failureMessage = "Something went wrong while deleting. Please try again.",
}: UseBulkDeletionArgs<T>) {
  const selection = useRowSelection({
    items,
    selectLabel,
    isEligible,
    keepSelectionAcrossPages,
    ineligibleTooltip,
  });
  const { selectedUuids, clearSelection } = selection;
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<T | null>(null);
  const [itemsToDeleteBulk, setItemsToDeleteBulk] = useState<string[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openDeleteDialog = (item: T) => {
    setDeleteError(null);
    setItemToDelete(item);
    setItemsToDeleteBulk([]);
    setDeleteDialogOpen(true);
  };

  const openBulkDeleteDialog = () => {
    if (selectedUuids.size === 0) return;
    setDeleteError(null);
    setItemToDelete(null);
    setItemsToDeleteBulk(Array.from(selectedUuids));
    setDeleteDialogOpen(true);
  };

  const closeDeleteDialog = () => {
    if (isDeleting) return;
    setDeleteDialogOpen(false);
    setItemToDelete(null);
    setItemsToDeleteBulk([]);
    setDeleteError(null);
  };

  const deleteItems = async () => {
    const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
    if (!backendUrl) return;

    const isBulk = itemsToDeleteBulk.length > 0;
    const uuidsToDelete = isBulk
      ? itemsToDeleteBulk
      : itemToDelete
        ? [itemToDelete.uuid]
        : [];
    if (uuidsToDelete.length === 0) return;

    const request = isBulk
      ? buildBulkRequest(backendUrl, uuidsToDelete)
      : buildSingleRequest(backendUrl, uuidsToDelete[0]);

    setIsDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(request.url, {
        method: request.method,
        headers: {
          accept: "application/json",
          Authorization: `Bearer ${accessToken}`,
          ...(request.body ? { "Content-Type": "application/json" } : {}),
        },
        ...(request.body ? { body: request.body } : {}),
      });

      if (response.status === 401) {
        await signOut({ callbackUrl: loginPathAfterSignOut() });
        return;
      }

      // All-or-nothing bulk rejection: nothing was removed, so surface the
      // reason and leave the dialog open instead of pruning the list.
      if (
        isBulk &&
        bulkRejectionStatus !== undefined &&
        response.status === bulkRejectionStatus
      ) {
        const data = await response.json().catch(() => null);
        setDeleteError(
          formatBulkRejection
            ? formatBulkRejection(data?.detail)
            : "Nothing was deleted.",
        );
        return;
      }

      if (!response.ok) {
        throw new Error("Failed to delete");
      }

      await onDeleted(uuidsToDelete);
      clearSelection();
      setDeleteDialogOpen(false);
      setItemToDelete(null);
      setItemsToDeleteBulk([]);
    } catch (err) {
      reportError("Error deleting:", err);
      setDeleteError(failureMessage);
    } finally {
      setIsDeleting(false);
    }
  };

  return {
    ...selection,
    deleteDialogOpen,
    itemToDelete,
    itemsToDeleteBulk,
    isDeleting,
    deleteError,
    openDeleteDialog,
    openBulkDeleteDialog,
    closeDeleteDialog,
    deleteItems,
  };
}
