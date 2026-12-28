/**
 * A turn's text can come with a display name and other forms of itself.
 *
 * On a chat turn (`chat_history`, `transcript`) the keys sit beside `role`
 * and `content`. The reply fields `agent_response`, `input` and `output`
 * are either a plain string or `{ content, label?, versions? }`. `content`
 * is always the default text: it is what the judge reads and what every
 * screen shows first. `versions` maps a display name to another form of the
 * same text, such as a translation or a human rewrite. `file` is an image, a
 * video or a voice note sent with the message; `content` is then its caption
 * or, for a voice note, its transcript, and may be "".
 */
export type TurnFile = {
  type: "image" | "video" | "audio";
  /** Where the file is stored. Never changes. */
  path: string;
  /** A fresh address to open it from, sent with every read. */
  url?: string;
};

export const FILE_NOUN: Record<TurnFile["type"], string> = {
  image: "image",
  video: "video",
  audio: "voice note",
};

/** What an empty text box beside a file asks for. */
export const filePlaceholder = (file: TurnFile) =>
  file.type === "audio"
    ? "Add the transcript (optional)"
    : "Add a caption (optional)";

export type TurnExtras = {
  file?: TurnFile;
  label?: string;
  versions?: Record<string, string>;
};

export type TextField = TurnExtras & { content: string };

function readFile(raw: unknown): TurnFile | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { type, path, url } = raw as Record<string, unknown>;
  if (typeof type !== "string" || !Object.hasOwn(FILE_NOUN, type))
    return undefined;
  if (typeof path !== "string" || !path) return undefined;
  return {
    type: type as TurnFile["type"],
    path,
    ...(typeof url === "string" && url ? { url } : {}),
  };
}

/** Reads `label`, `versions` and `file` off a raw turn or text object, dropping
 * anything that is not the expected shape. */
export function readTurnExtras(raw: unknown): TurnExtras {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  const out: TurnExtras = {};
  if (typeof obj.label === "string" && obj.label.trim()) out.label = obj.label;
  if (
    obj.versions &&
    typeof obj.versions === "object" &&
    !Array.isArray(obj.versions)
  ) {
    const versions: Record<string, string> = {};
    for (const [k, v] of Object.entries(
      obj.versions as Record<string, unknown>,
    )) {
      if (typeof v === "string" && k.trim()) versions[k] = v;
    }
    if (Object.keys(versions).length > 0) out.versions = versions;
  }
  const file = readFile(obj.file);
  if (file) out.file = file;
  return out;
}

/** Reads a reply field that is a string or `{ content, label?, versions?, file? }`.
 * Returns null when there is neither text nor a file to show. */
export function readTextField(raw: unknown): TextField | null {
  if (typeof raw === "string") return { content: raw };
  if (!raw || typeof raw !== "object") return null;
  const content = (raw as Record<string, unknown>).content;
  const extras = readTurnExtras(raw);
  if (typeof content !== "string") {
    return extras.file ? { content: "", ...extras } : null;
  }
  return { content, ...extras };
}

/** True when a turn or reply field has something to show: text or a file. */
export function hasTextOrFile<T extends { content?: string; file?: TurnFile }>(
  field: T | null,
): field is T {
  return !!field && (!!field.content || !!field.file);
}

/** A turn or reply field as one line of plain text for an export, where a
 * file is named rather than left as an empty message. */
export function exportTextOf(raw: unknown): string {
  const field = readTextField(raw);
  if (!field?.file) return field?.content ?? "";
  return `[${FILE_NOUN[field.file.type]}] ${field.content}`.trim();
}

/** The default text of a reply field, or "" when there is none. */
export function textOf(raw: unknown): string {
  return readTextField(raw)?.content ?? "";
}

/** Writes a reply field back: a plain string when it carries no label, versions
 * or file, so an item saved before versions existed keeps its old shape. */
export function writeTextField(
  content: string,
  extras: TurnExtras = {},
): string | TextField {
  const label = extras.label?.trim();
  const versions = extras.versions;
  const hasVersions = !!versions && Object.keys(versions).length > 0;
  const file = extras.file;
  if (!label && !hasVersions && !file) return content;
  return {
    content,
    ...(label ? { label } : {}),
    ...(hasVersions ? { versions } : {}),
    ...(file ? { file } : {}),
  };
}

// Blue is the evaluation target, green and red are verdicts, and amber is the
// "Answer the questions" button, so none of them names a version.
const VERSION_TAG_COLORS = [
  "bg-teal-500/15 text-teal-800 dark:text-teal-300",
  "bg-purple-500/15 text-purple-800 dark:text-purple-300",
  "bg-pink-500/15 text-pink-800 dark:text-pink-300",
  "bg-orange-500/15 text-orange-800 dark:text-orange-300",
];

/** Each version name of an item once, in the order it first appears, with the
 * colour of its tag. After the fourth name the colours repeat. */
export function versionTags(
  turns: (TurnExtras | null | undefined)[],
): Map<string, string> {
  const names = new Set(
    turns.flatMap((t) => Object.keys(readTurnExtras(t).versions ?? {})),
  );
  return new Map(
    [...names].map((name, i) => [
      name,
      VERSION_TAG_COLORS[i % VERSION_TAG_COLORS.length],
    ]),
  );
}

/** Whether a version cannot be renamed to `to`, because a message holding it
 * already has a heading or a version called that. When only other messages
 * have a version called that, the rename joins the two into one. */
export function versionNameTaken(
  turns: TurnExtras[],
  from: string,
  to: string,
): boolean {
  if (!to || to === from) return false;
  return turns.some(
    (t) =>
      Object.hasOwn(t.versions ?? {}, from) &&
      (t.label === to || Object.hasOwn(t.versions ?? {}, to)),
  );
}

/** Renames a version on one turn, keeping its place, or removes it when `to`
 * is null. A turn without that version comes back as it is. */
export function changeVersion<T extends TurnExtras>(
  turn: T,
  from: string,
  to: string | null,
): T {
  if (!turn.versions || !Object.hasOwn(turn.versions, from)) return turn;
  const next = Object.entries(turn.versions).flatMap(([name, text]) =>
    name !== from ? [[name, text]] : to === null ? [] : [[to, text]],
  );
  return {
    ...turn,
    versions: next.length > 0 ? Object.fromEntries(next) : undefined,
  };
}

/** True when any turn or reply field of a labelling item is a voice note. */
export function payloadHasVoiceNote(payload: unknown): boolean {
  if (!payload || typeof payload !== "object") return false;
  const p = payload as Record<string, unknown>;
  return [
    ...(Array.isArray(p.chat_history) ? p.chat_history : []),
    ...(Array.isArray(p.transcript) ? p.transcript : []),
    p.agent_response,
    p.input,
    p.output,
  ].some((t) => readTurnExtras(t).file?.type === "audio");
}
