"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CheckIcon, CloseIcon, EditIcon } from "@/components/icons";
import { Tooltip } from "@/components/Tooltip";
import { VersionTag } from "@/components/VersionTags";
import {
  versionNameTaken,
  versionTags,
  type TurnExtras,
} from "@/lib/messageVersions";

export const TAKEN_MESSAGE =
  "The heading or another version already has this name";

/** True when every version has text. */
export function versionsComplete(extras: TurnExtras): boolean {
  return Object.values(extras.versions ?? {}).every((text) => text.trim());
}

/** Whether two headings-and-versions are the same, in order. */
export function sameExtras(a: TurnExtras, b: TurnExtras): boolean {
  return (
    (a.label ?? "") === (b.label ?? "") &&
    JSON.stringify(a.versions ?? {}) === JSON.stringify(b.versions ?? {})
  );
}

/** The tick and cross beside a typed heading or version name. */
export function ConfirmCancel({
  what,
  onConfirm,
  onCancel,
  canConfirm = true,
}: {
  what: string;
  onConfirm: () => void;
  onCancel: () => void;
  canConfirm?: boolean;
}) {
  return (
    <>
      <button
        type="button"
        aria-label={`Confirm ${what}`}
        onClick={onConfirm}
        disabled={!canConfirm}
        className="w-7 h-7 shrink-0 rounded-md flex items-center justify-center cursor-pointer text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <CheckIcon className="w-4 h-4" />
      </button>
      <button
        type="button"
        aria-label={`Cancel ${what}`}
        onClick={onCancel}
        className="w-7 h-7 shrink-0 rounded-md flex items-center justify-center cursor-pointer text-muted-foreground hover:bg-muted transition-colors"
      >
        <CloseIcon className="w-4 h-4" />
      </button>
    </>
  );
}

const NAME_BUTTON_CLASS =
  "w-6 h-6 shrink-0 rounded flex items-center justify-center cursor-pointer hover:bg-foreground/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed";

/**
 * Every version of an item, each named once. Renaming or removing one here
 * changes it on every message of the item, so the names under the messages
 * are only labels.
 */
export function VersionNamesRow({
  turns,
  removeFrom,
  onRename,
  onRemove,
  onPendingChange,
  disabled = false,
}: {
  turns: TurnExtras[];
  /** Where a removed version is removed from, as the question names it. */
  removeFrom: string;
  onRename: (from: string, to: string) => void;
  onRemove: (name: string) => void;
  /** Told whether a typed name is waiting for its tick. */
  onPendingChange?: (pending: boolean) => void;
  disabled?: boolean;
}) {
  // A name is being edited while it has a draft here.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [toRemove, setToRemove] = useState<string | null>(null);
  const tags = versionTags(turns);

  const setDraft = (name: string, value: string) =>
    setDrafts((d) => ({ ...d, [name]: value }));
  const dropDraft = (name: string) =>
    setDrafts((d) =>
      Object.fromEntries(Object.entries(d).filter(([k]) => k !== name)),
    );

  const pending = Object.entries(drafts).some(
    ([name, draft]) => tags.has(name) && draft.trim() !== name,
  );
  useEffect(() => {
    onPendingChange?.(pending);
    return () => onPendingChange?.(false);
  }, [pending, onPendingChange]);

  // Keys pressed while the remove question is up must not reach the edit
  // window behind it, where the arrow keys step to another item.
  useEffect(() => {
    if (toRemove === null) return;
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") setToRemove(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [toRemove]);

  if (tags.size === 0) return null;

  const confirmName = (from: string) => {
    const to = drafts[from].trim();
    if (versionNameTaken(turns, from, to)) return;
    dropDraft(from);
    if (to && to !== from) onRename(from, to);
  };
  const anyTaken = Object.entries(drafts).some(
    ([name, draft]) =>
      tags.has(name) && versionNameTaken(turns, name, draft.trim()),
  );

  return (
    <div className="shrink-0 border-b border-border bg-background px-4 md:px-6 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted-foreground">Versions</span>
        {[...tags].map(([name, color]) =>
          Object.hasOwn(drafts, name) ? (
            <div key={name} className="flex max-w-full items-center">
              <input
                type="text"
                autoFocus
                value={drafts[name]}
                aria-label="Version name"
                disabled={disabled}
                onChange={(e) => setDraft(name, e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === "Enter") confirmName(name);
                  if (e.key === "Escape") dropDraft(name);
                }}
                className="h-7 w-48 min-w-0 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-accent"
              />
              <ConfirmCancel
                what="version name"
                onConfirm={() => confirmName(name)}
                onCancel={() => dropDraft(name)}
                canConfirm={
                  !disabled &&
                  !versionNameTaken(turns, name, drafts[name].trim())
                }
              />
            </div>
          ) : (
            <span
              key={name}
              className={`flex h-7 max-w-full items-center rounded-md pl-2 pr-0.5 text-xs font-medium ${color}`}
            >
              <span className="mr-1 min-w-0 truncate">{name}</span>
              <Tooltip content="Rename version" position="top">
                <button
                  type="button"
                  aria-label={`Rename ${name}`}
                  disabled={disabled}
                  onClick={() => setDraft(name, name)}
                  className={NAME_BUTTON_CLASS}
                >
                  <EditIcon className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <Tooltip content="Remove version" position="top">
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  disabled={disabled}
                  onClick={() => setToRemove(name)}
                  className={NAME_BUTTON_CLASS}
                >
                  <CloseIcon className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </span>
          ),
        )}
      </div>
      {anyTaken && (
        <p className="mt-1 text-xs text-red-500">{TAKEN_MESSAGE}</p>
      )}

      {toRemove !== null && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setToRemove(null)}
          />
          <div className="relative bg-background rounded-xl shadow-2xl border border-border p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-semibold text-foreground mb-2 break-words">
              {`Remove "${toRemove}" from ${removeFrom}?`}
            </h3>
            <p className="text-sm text-muted-foreground mb-6">
              Annotators will no longer see it
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setToRemove(null)}
                className="h-10 px-4 rounded-lg text-sm font-medium bg-background text-foreground hover:bg-muted transition-colors cursor-pointer border border-border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onRemove(toRemove);
                  setToRemove(null);
                }}
                className="h-10 px-4 rounded-lg text-sm font-medium bg-red-500 text-white hover:bg-red-600 transition-colors cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The text of each version, joined under the box that holds the main text. */
export function VersionTextBoxes({
  versions,
  tags,
  onTextChange,
  showEmpty,
  textClass,
  disabled = false,
}: {
  versions: Record<string, string>;
  tags: Map<string, string>;
  onTextChange: (name: string, text: string) => void;
  /** Whether a version with no text is marked. */
  showEmpty: boolean;
  /** The text size of the main box. */
  textClass: string;
  disabled?: boolean;
}) {
  return (
    <>
      {Object.entries(versions).map(([name, text]) => {
        const empty = showEmpty && !text.trim();
        return (
          <div
            key={name}
            className={`shrink-0 space-y-1.5 border-x border-b border-border bg-muted/40 px-4 py-2.5 last:rounded-b-xl focus-within:ring-1 focus-within:ring-inset ${
              empty
                ? "ring-1 ring-inset ring-red-500 focus-within:ring-red-500"
                : "focus-within:ring-accent"
            }`}
          >
            <VersionTag name={name} color={tags.get(name)} />
            {/* The hidden copy of the text gives the box its height. */}
            <div className="grid">
              <textarea
                value={text}
                aria-label="Version text"
                rows={1}
                disabled={disabled}
                placeholder="Enter this version"
                onChange={(e) => onTextChange(name, e.target.value)}
                className={`[grid-area:1/1/2/2] w-full resize-none overflow-hidden bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none disabled:opacity-50 ${textClass}`}
              />
              <div
                aria-hidden="true"
                className={`[grid-area:1/1/2/2] invisible whitespace-pre-wrap break-words ${textClass}`}
              >
                {text || "Enter this version"}{" "}
              </div>
            </div>
            {empty && (
              <p className="text-xs text-red-500">Version cannot be empty</p>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * The heading and other versions of one text box (a basic-agent item's input
 * or output). The heading sits above the box and the versions join on below
 * it. A heading is typed into a draft and applied only by its tick or Enter.
 * There is no way to add a version here: they come in through the API.
 */
export function TextVersionsEditor({
  field,
  extras,
  tags,
  onChange,
  onPendingChange,
  disabled = false,
  headingAside,
  versionsClassName,
  children,
}: {
  field: "input" | "output";
  extras: TurnExtras;
  tags: Map<string, string>;
  onChange: (next: TurnExtras) => void;
  /** Told whether a typed heading is waiting for its tick. */
  onPendingChange?: (pending: boolean) => void;
  disabled?: boolean;
  /** A small button drawn at the end of the heading's row. */
  headingAside?: ReactNode;
  /** Lines the versions up with the main box when a button sits beside it. */
  versionsClassName?: string;
  children: ReactNode;
}) {
  const [headingDraft, setHeadingDraft] = useState<string | undefined>();
  // A heading box just filled with its default, to select once it is drawn,
  // so typing replaces the default rather than adding to it.
  const selectOnDraw = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    selectOnDraw.current?.select();
    selectOnDraw.current = null;
  }, [headingDraft]);

  const pending = headingDraft !== undefined;
  useEffect(() => {
    onPendingChange?.(pending);
    return () => onPendingChange?.(false);
  }, [pending, onPendingChange]);

  const versions = extras.versions ?? {};
  const label = extras.label ?? "";
  // What annotators see when there is no heading, shown in the box so it is
  // clear what goes there. Keeping it stores no heading.
  const defaultHeading = field === "input" ? "Input" : "Output";
  const headingUnchanged = (to: string) =>
    to === label || (!label && to === defaultHeading);
  const headingDirty =
    headingDraft !== undefined && !headingUnchanged(headingDraft.trim());
  const headingTaken =
    headingDirty && Object.hasOwn(versions, headingDraft.trim());
  const confirmHeading = () => {
    if (headingDraft === undefined || headingTaken) return;
    setHeadingDraft(undefined);
    const to = headingDraft.trim();
    if (headingUnchanged(to)) return;
    onChange({
      ...(to ? { label: to } : {}),
      ...(extras.versions ? { versions: extras.versions } : {}),
      ...(extras.file ? { file: extras.file } : {}),
    });
  };

  const onKey =
    (confirm: () => void, cancel: () => void) =>
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Enter") confirm();
      if (e.key === "Escape") cancel();
    };

  return (
    <>
      <div className="flex items-center gap-1 mb-3">
        <input
          type="text"
          value={headingDraft ?? label}
          placeholder={defaultHeading}
          aria-label={`Heading for the ${field}`}
          disabled={disabled}
          onFocus={(e) => {
            if (headingDraft !== undefined) return;
            setHeadingDraft(label || defaultHeading);
            if (!label) selectOnDraw.current = e.currentTarget;
          }}
          onChange={(e) => setHeadingDraft(e.target.value)}
          onBlur={() => {
            if (headingDraft !== undefined && !headingDirty)
              setHeadingDraft(undefined);
          }}
          onKeyDown={onKey(confirmHeading, () => setHeadingDraft(undefined))}
          className="h-7 pl-4 pr-2 flex-1 min-w-0 rounded-md text-sm font-medium text-foreground bg-transparent border border-transparent hover:border-border focus:border-border focus:outline-none focus:ring-1 focus:ring-accent placeholder:text-muted-foreground"
        />
        {headingDirty && (
          <ConfirmCancel
            what="heading"
            onConfirm={confirmHeading}
            onCancel={() => setHeadingDraft(undefined)}
            canConfirm={!headingTaken}
          />
        )}
        {headingAside}
      </div>
      {headingTaken && (
        <p className="text-xs text-red-500 px-4 -mt-1 mb-3">{TAKEN_MESSAGE}</p>
      )}

      {Object.keys(versions).length === 0 ? (
        children
      ) : (
        <div className="shrink-0 flex flex-col">
          {children}
          <div className={versionsClassName}>
            <VersionTextBoxes
              versions={versions}
              tags={tags}
              textClass="text-base"
              showEmpty
              disabled={disabled}
              onTextChange={(name, text) =>
                onChange({ ...extras, versions: { ...versions, [name]: text } })
              }
            />
          </div>
        </div>
      )}
    </>
  );
}
