import { textOf } from "@/lib/messageVersions";

export type LabellingTaskType =
  | "llm"
  | "llm-general"
  | "stt"
  | "tts"
  | "conversation";

function field(payload: unknown, key: string): unknown {
  return payload && typeof payload === "object"
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

/** The item's name, or "" when it has none. */
export function itemNameOf(payload: unknown): string {
  const name = field(payload, "name");
  return typeof name === "string" ? name.trim() : "";
}

/** The text of every user turn in a list of chat turns, in order. */
function userTurns(turns: unknown): string[] {
  if (!Array.isArray(turns)) return [];
  return turns
    .filter((t) => t && typeof t === "object" && t.role === "user")
    .map((t) => textOf((t as Record<string, unknown>).content));
}

/** The text a row in the list of items shows for one item: what the user
 *  said or what was being judged, falling back to the item's name. */
export function itemPreviewText(
  taskType: LabellingTaskType,
  item: { payload: unknown; is_tool_call?: boolean },
): string {
  const { payload } = item;
  let text = "";
  if (taskType === "conversation") {
    text = userTurns(field(payload, "transcript"))[0] ?? "";
  } else if (taskType === "llm") {
    text = userTurns(field(payload, "chat_history")).at(-1) ?? "";
  } else if (taskType === "llm-general") {
    text = textOf(field(payload, "input"));
  } else if (taskType === "stt") {
    text = textOf(field(payload, "reference_transcript"));
  } else if (taskType === "tts") {
    text = textOf(field(payload, "text"));
  }
  return text.replace(/\s+/g, " ").trim() || itemNameOf(payload);
}
