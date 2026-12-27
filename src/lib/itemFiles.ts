import { getBackendUrl, getDefaultHeaders } from "@/lib/api";
import type { TurnFile } from "@/lib/messageVersions";

/** The largest file the backend takes for a message, 25 MB. */
export const ITEM_FILE_MAX_BYTES = 25 * 1024 * 1024;

// The endings the backend takes, by kind. Kept to its list.
const KINDS: Record<TurnFile["type"], string[]> = {
  image: [".jpg", ".jpeg", ".png", ".webp", ".gif"],
  video: [".mp4", ".webm", ".mov"],
  audio: [".mp3", ".m4a", ".aac", ".wav", ".ogg", ".oga", ".opus", ".weba"],
};

/** For the file picker, so it offers only files a message can take. */
export const ITEM_FILE_ACCEPT = Object.values(KINDS).flat().join(",");

const ending = (name: string) => {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
};

/** The kind of file a name is, or null when a message cannot take it. */
export function itemFileKind(name: string): TurnFile["type"] | null {
  const e = ending(name);
  const kind = (Object.keys(KINDS) as TurnFile["type"][]).find((k) =>
    KINDS[k].includes(e),
  );
  return kind ?? null;
}

/** Why a file cannot be added to a message, or null when it can. */
export function itemFileProblem(file: File): string | null {
  if (!itemFileKind(file.name))
    return `${file.name} cannot be added. Choose an image, a video or a voice note.`;
  if (file.size > ITEM_FILE_MAX_BYTES)
    return `${file.name} is larger than 25 MB. Choose a smaller file.`;
  return null;
}

export const uploadFailedMessage = (name: string) =>
  `${name} could not be uploaded. Try again.`;

/**
 * Stores a file for a message of one of the task's items and returns the
 * `file` the message takes. `url` is a preview made in the browser so the
 * file shows before the item is saved; the backend ignores it when sent.
 */
export async function uploadItemFile(
  taskUuid: string,
  file: File,
  accessToken: string,
): Promise<TurnFile> {
  const body = new FormData();
  body.append("file", file);
  const response = await fetch(
    `${getBackendUrl()}/annotation-tasks/${taskUuid}/files`,
    { method: "POST", headers: getDefaultHeaders(accessToken), body },
  );
  if (!response.ok) throw new Error(uploadFailedMessage(file.name));
  const stored = (await response.json()) as { type: TurnFile["type"]; path: string };
  return { type: stored.type, path: stored.path, url: URL.createObjectURL(file) };
}
