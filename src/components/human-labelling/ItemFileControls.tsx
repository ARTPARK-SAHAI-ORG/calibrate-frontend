"use client";

import { useRef, useState } from "react";
import { MessageFile } from "@/components/MessageFile";
import { Tooltip } from "@/components/Tooltip";
import { CloseIcon, PaperclipIcon, SpinnerIcon } from "@/components/icons";
import { FILE_NOUN, type TurnFile } from "@/lib/messageVersions";
import {
  ITEM_FILE_ACCEPT,
  itemFileProblem,
  uploadFailedMessage,
} from "@/lib/itemFiles";

/** Stores one picked file and hands back what a message takes. */
export type UploadItemFile = (file: File) => Promise<TurnFile>;

const BLUE =
  "border bg-blue-500/12 border-blue-500/45 text-blue-700 dark:text-blue-300 hover:bg-blue-500/22 dark:hover:bg-blue-500/18";

/**
 * Picks, checks and uploads the file for one message. `uploading` is the name
 * of the file on its way, `error` why the last one could not be added.
 */
export function useAttachFile(
  upload: UploadItemFile | undefined,
  onAttached: (file: TurnFile) => void,
) {
  const [uploading, setUploading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Counts resets, so an upload started before one is dropped when it ends.
  const round = useRef(0);
  const attach = async (file: File) => {
    const problem = itemFileProblem(file);
    setError(problem);
    if (problem || !upload) return;
    const mine = round.current;
    setUploading(file.name);
    try {
      const stored = await upload(file);
      if (mine === round.current) onAttached(stored);
    } catch {
      if (mine === round.current) setError(uploadFailedMessage(file.name));
    } finally {
      if (mine === round.current) setUploading(null);
    }
  };
  /** Clears the error and drops an upload still on its way, for a new item. */
  const reset = () => {
    round.current += 1;
    setUploading(null);
    setError(null);
  };
  return { uploading, error, attach, reset };
}

/** The paperclip beside a message, or "Add a file" above an input or output. */
export function AttachFileButton({
  onPick,
  labelled = false,
  disabled = false,
}: {
  onPick: (file: File) => void;
  labelled?: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const picker = (
    <input
      ref={input}
      type="file"
      accept={ITEM_FILE_ACCEPT}
      className="hidden"
      data-testid="attach-file-input"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) onPick(file);
      }}
    />
  );
  if (labelled)
    return (
      <>
        <button
          type="button"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className={`inline-flex items-center gap-1.5 h-8 px-3 self-start rounded-md text-sm font-medium cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BLUE}`}
        >
          <PaperclipIcon className="w-4 h-4" />
          Add a file
        </button>
        {picker}
      </>
    );
  return (
    <>
      <Tooltip content="Add an image, video or voice note" position="top">
        <button
          type="button"
          aria-label="Add an image, video or voice note"
          disabled={disabled}
          onClick={() => input.current?.click()}
          className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BLUE}`}
        >
          <PaperclipIcon className="w-4 h-4" />
        </button>
      </Tooltip>
      {picker}
    </>
  );
}

/** The box a file takes while it uploads. */
export function UploadingFile({ name }: { name: string }) {
  return (
    <div
      role="status"
      className="w-60 max-w-full h-[158px] flex flex-col items-center justify-center gap-2 rounded-md border border-border bg-muted text-foreground text-xs font-medium"
    >
      <SpinnerIcon className="w-5 h-5 animate-spin" />
      <span>Uploading {name}</span>
    </div>
  );
}

/** A file added to a message, with a button to take it off. */
export function AttachedFile({
  file,
  onRemove,
}: {
  file: TurnFile;
  onRemove: () => void;
}) {
  return (
    <div className="relative w-fit max-w-full">
      <MessageFile file={file} />
      <button
        type="button"
        aria-label={`Remove ${FILE_NOUN[file.type]}`}
        onClick={onRemove}
        className="absolute -top-2.5 -right-2.5 w-[26px] h-[26px] flex items-center justify-center rounded-full border border-border bg-background text-foreground shadow-md cursor-pointer hover:bg-muted"
      >
        <CloseIcon className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/** Why the last file could not be added, under the message. */
export function AttachFileError({ message }: { message: string | null }) {
  if (!message) return null;
  return <p className="text-xs text-red-500 mt-1">{message}</p>;
}
