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

function payloadExtras(payload: unknown): TurnExtras[] {
  if (!payload || typeof payload !== "object") return [];
  const p = payload as Record<string, unknown>;
  return [
    ...(Array.isArray(p.chat_history) ? p.chat_history : []),
    ...(Array.isArray(p.transcript) ? p.transcript : []),
    p.agent_response,
    p.input,
    p.output,
  ].map(readTurnExtras);
}

/** True when any turn or reply field of a labelling item carries versions. */
export function payloadHasVersions(payload: unknown): boolean {
  return payloadExtras(payload).some((t) => t.versions !== undefined);
}

/** True when any turn or reply field of a labelling item is a voice note. */
export function payloadHasVoiceNote(payload: unknown): boolean {
  return payloadExtras(payload).some((t) => t.file?.type === "audio");
}
