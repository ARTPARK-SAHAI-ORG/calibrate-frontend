"use client";

import React, { useRef, useState } from "react";
import { CheckIcon, CloseIcon, PaperclipIcon } from "@/components/icons";
import type { TurnFile } from "@/lib/messageVersions";
import {
  ITEM_FILE_ACCEPT,
  itemFileKind,
  itemFileProblem,
  uploadFailedMessage,
  uploadItemFile,
} from "@/lib/itemFiles";
import { isPlainObject } from "./itemConversation";

const ORANGE = "text-orange-700 dark:text-orange-300";

// A message (a turn with a role, or a reply with content) that names its file
// in the CSV, such as {"role": "user", "content": "", "file": "rash.jpg"}.
// Tool messages take no file.
function namedFile(message: unknown): string | null {
  if (!isPlainObject(message) || typeof message.file !== "string") return null;
  if (!("role" in message) && !("content" in message)) return null;
  if (message.role === "tool") return null;
  return message.file.trim() || null;
}

const messagesOf = (value: unknown) => (Array.isArray(value) ? value : [value]);

/** The distinct file names the given content values name, in order. */
export function namedFiles(values: unknown[]): string[] {
  const names = values
    .flatMap(messagesOf)
    .map(namedFile)
    .filter((n): n is string => !!n);
  return Array.from(new Set(names));
}

/** A content value with each named file swapped for the uploaded one. */
export function withUploadedFiles(
  value: unknown,
  uploaded: Map<string, TurnFile>,
): unknown {
  const swap = (m: unknown) => {
    const name = namedFile(m);
    const file = name ? uploaded.get(name) : undefined;
    // A message that is only a file still carries its (empty) text.
    return file ? { content: "", ...(m as object), file } : m;
  };
  return Array.isArray(value) ? value.map(swap) : swap(value);
}

/**
 * The files a CSV names, the ones the reader has added so far, and the upload
 * of all of them once Upload is pressed.
 */
export function useBulkItemFiles(
  names: string[],
  taskUuid: string,
  accessToken: string,
) {
  const [added, setAdded] = useState<Map<string, File>>(new Map());
  const [problems, setProblems] = useState<string[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  const add = (files: File[]) => {
    const next = new Map(added);
    const found: string[] = [];
    for (const file of files) {
      const problem = names.includes(file.name)
        ? itemFileProblem(file)
        : `${file.name} is not named in the CSV, so it was not added`;
      if (problem) found.push(problem);
      else next.set(file.name, file);
    }
    setAdded(next);
    setProblems(found);
  };
  const remove = (name: string) => {
    const next = new Map(added);
    next.delete(name);
    setAdded(next);
  };
  const clear = () => {
    setAdded(new Map());
    setProblems([]);
  };

  /** Uploads every named file once. Throws the sentence to show on failure. */
  const uploadAll = async () => {
    const uploaded = new Map<string, TurnFile>();
    try {
      for (let i = 0; i < names.length; i++) {
        setProgress(i + 1);
        const name = names[i];
        let stored: TurnFile;
        try {
          stored = await uploadItemFile(
            taskUuid,
            added.get(name)!,
            accessToken,
          );
        } catch {
          throw new Error(uploadFailedMessage(name));
        }
        uploaded.set(name, { type: stored.type, path: stored.path });
      }
    } finally {
      setProgress(null);
    }
    return uploaded;
  };

  return {
    names,
    added,
    missing: names.filter((n) => !added.has(n)),
    problems,
    add,
    remove,
    clear,
    uploadAll,
    uploadingLabel:
      progress === null
        ? undefined
        : `Uploading file ${progress} of ${names.length}`,
  };
}

export type BulkItemFiles = ReturnType<typeof useBulkItemFiles>;

const plural = (n: number) => (n === 1 ? "file" : "files");

/** Where the reader adds the files the CSV names. Nothing when it names none. */
export function BulkItemFilesSection({ files }: { files: BulkItemFiles }) {
  const input = useRef<HTMLInputElement>(null);
  const total = files.names.length;
  if (total === 0) return null;
  const addedNames = files.names.filter((n) => files.added.has(n));
  const pick = () => input.current?.click();

  return (
    <div className="mt-4 space-y-2">
      <h3 className="text-sm font-medium text-foreground">
        {total === 1
          ? "Add the file named in the CSV"
          : `Add the ${total} files named in the CSV`}
      </h3>
      <div
        data-testid="item-files-dropzone"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          files.add(Array.from(e.dataTransfer.files ?? []));
        }}
        onClick={addedNames.length === 0 ? pick : undefined}
        className={`border-2 border-dashed border-border rounded-xl text-center px-4 ${
          addedNames.length === 0
            ? "py-5 cursor-pointer hover:border-muted-foreground"
            : "py-3"
        }`}
      >
        <input
          ref={input}
          type="file"
          multiple
          accept={ITEM_FILE_ACCEPT}
          className="hidden"
          data-testid="item-files-input"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            e.target.value = "";
            files.add(picked);
          }}
        />
        {addedNames.length === 0 ? (
          <>
            <p className="text-sm font-medium text-foreground">
              Drop the files here or click to browse
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Images, videos and voice notes, up to 25 MB each
            </p>
          </>
        ) : (
          <p className="text-sm text-foreground">
            {addedNames.length} of {total} {plural(total)} added{" "}
            <button
              type="button"
              onClick={pick}
              className="ml-1 underline underline-offset-2 font-medium text-blue-700 dark:text-blue-300 cursor-pointer"
            >
              Add more
            </button>
          </p>
        )}
      </div>
      {addedNames.length > 0 && (
        <ul className="space-y-1">
          {addedNames.map((name) => (
            <li
              key={name}
              className="flex items-center gap-2 text-xs text-foreground"
            >
              <CheckIcon className="w-3.5 h-3.5 text-emerald-600" />
              <span className="truncate">{name}</span>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => files.remove(name)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {addedNames.length > 0 && files.missing.length > 0 && (
        <p className={`text-xs font-medium ${ORANGE}`}>
          Still missing: {files.missing.join(", ")}
        </p>
      )}
      {files.names
        .filter((n) => !itemFileKind(n))
        .map((n) => (
          <p key={n} className="text-xs text-red-500">
            The CSV names {n}, which cannot be added. Change it in the CSV to
            an image, a video or a voice note.
          </p>
        ))}
      {files.problems.map((p) => (
        <p key={p} className="text-xs text-red-500">
          {p}
        </p>
      ))}
    </div>
  );
}

/** Under an item in the preview: whether each file it names has been added. */
export function ItemFileLines({
  names,
  added,
}: {
  names: string[];
  added: Map<string, File>;
}) {
  if (names.length === 0) return null;
  return (
    <div
      className="flex flex-wrap gap-x-4 gap-y-1"
      style={{ gridColumn: "1 / -1" }}
    >
      {names.map((name) =>
        added.has(name) ? (
          <span
            key={name}
            className="inline-flex items-center gap-1 text-foreground"
          >
            <CheckIcon className="w-3.5 h-3.5 text-emerald-600" />
            {name}
          </span>
        ) : (
          <span
            key={name}
            className={`inline-flex items-center gap-1 ${ORANGE}`}
          >
            <PaperclipIcon className="w-3.5 h-3.5" />
            {name} is not added yet
          </span>
        ),
      )}
    </div>
  );
}

/** For the CSV guidelines, beside the role and content of a message. */
export const MESSAGE_FILE_GUIDELINE =
  'file: (optional) the name of an image, video or voice note sent with the message, such as "rash.jpg". You add the files in the next step';
