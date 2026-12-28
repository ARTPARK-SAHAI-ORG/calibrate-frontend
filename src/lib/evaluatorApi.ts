import { signOut } from "next-auth/react";
import { loginPathAfterSignOut } from "@/lib/postLoginRedirect";
import { apiPut, getBackendUrl, getDefaultHeaders, unwrapList } from "@/lib/api";
import type { ScaleRow } from "@/lib/evaluatorScale";
import { createRequestCache } from "@/lib/requestCache";
import type { EvaluatorType } from "@/components/EvaluatorPills";

/**
 * One variable an evaluator's prompt expects a value for. Matches the shape
 * `AddTestDialog` already declares so the two can be passed around freely.
 */
export type EvaluatorVariableDef = {
  name: string;
  description?: string;
  default?: string;
};

/**
 * The list-level shape of an evaluator, shared by the `/evaluators` page, the
 * create/duplicate flows, and the agent Evaluators tab. Deliberately a subset
 * of the full evaluator record — enough to render cards, pills, and run
 * duplicate-name validation.
 */
export type EvaluatorData = {
  uuid: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  /**
   * Returned by the list API but no longer meaningful for categorization: it's
   * set on EVERY evaluator now (defaults are per-org forks that carry an owner),
   * so it can't distinguish default from custom — use `is_default` for that.
   */
  owner_user_id?: string | null;
  /** True for org default (forked seed) evaluators. The ONLY default marker. */
  is_default?: boolean;
  /**
   * Provenance of a forked default: the seed it came from (`source_default_slug`)
   * or, for a legacy unforked seed, its own `slug`. Use `defaultOriginSlug` to
   * resolve WHICH built-in default this is (e.g. seed a picker with
   * `default-llm-next-reply`) — `is_default` only says it is one.
   */
  slug?: string | null;
  source_default_slug?: string | null;
  data_type?: "text" | "audio";
  kind?: "single" | "side_by_side";
  output_type?: "binary" | "rating";
  evaluator_type?: EvaluatorType;
  /**
   * True on an evaluator the product needs, such as Tool call correctness:
   * nobody may delete it, and what it judges is fixed. Absent means neither
   * rule applies, which is how every evaluator behaved before this existed.
   * The backend enforces both; this only decides what the screens offer.
   */
  is_protected?: boolean | null;
  /** Returned by `GET /evaluators?include_defaults=true`. */
  live_version?: { variables?: EvaluatorVariableDef[] | null } | null;
  /**
   * On `GET /agents/{uuid}/evaluators` only: which part of a trace fills each
   * variable for this agent, such as `{ nurse_reply: "metadata.expert_answer" }`.
   */
  trace_variables?: Record<string, string> | null;
};

/**
 * Whether this is an org default (a forked seed). `is_default` is the sole
 * discriminator — `owner_user_id` is now set on every evaluator (defaults are
 * per-org forks) so it can't be used. This is the ONE place the default vs
 * custom test lives; every list/picker/pre-select site must call this (or its
 * inverse `isOwnedEvaluator`) rather than re-reading `is_default` inline, so a
 * future change to the marker is a single edit here.
 *
 * Accepts any object exposing `is_default` so the STT/TTS/test pickers can pass
 * their trimmed row shapes, not just the full `EvaluatorData`.
 *
 * NOTE: categorization only — NOT a permissions check. Org defaults are
 * editable/deletable forks, so edit/delete/new-version are allowed on both.
 */
export function isDefaultEvaluator(e: {
  is_default?: boolean | null;
}): boolean {
  return !!e.is_default;
}

/** Whether this is a user-created (custom) evaluator — the inverse of default. */
export function isOwnedEvaluator(e: { is_default?: boolean | null }): boolean {
  return !isDefaultEvaluator(e);
}

/**
 * Whether this evaluator may be deleted. Unlike `isDefaultEvaluator`, this IS
 * a permissions check, and it is the one place the rule lives: every screen
 * offering a Delete on an evaluator must ask here rather than reading the
 * field itself, so protecting the next evaluator is a backend change alone.
 *
 * Only an explicit `true` protects it. Absent leaves the evaluator deletable,
 * which is how everything behaved before the field existed, so a list endpoint
 * that does not send it yet cannot lock the button by accident.
 */
export function canDeleteEvaluator(e: {
  is_protected?: boolean | null;
}): boolean {
  return !e.is_protected;
}

/**
 * Signs the user out on a 401 and returns true so callers can bail early.
 */
async function handledUnauthorized(response: Response): Promise<boolean> {
  if (response.status === 401) {
    await signOut({ callbackUrl: loginPathAfterSignOut() });
    return true;
  }
  return false;
}

/** Extract a human-readable error message from a failed evaluator response. */
export async function getEvaluatorErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const contentType = response.headers.get("content-type");
  if (contentType?.includes("application/json")) {
    const data = await response.json().catch(() => null);
    if (data && typeof data.detail === "string") return data.detail;
  }

  const text = await response.text().catch(() => "");
  return text || fallback;
}

/** True when the failure is specifically a duplicate-name conflict. */
export function isEvaluatorNameConflict(
  response: Response,
  message: string,
): boolean {
  return response.status === 409 && message === "Evaluator name already exists";
}

/**
 * In-flight dedup for the evaluator library. Deliberately dedup-only (no
 * persisted result): the `/evaluators` page, the agent Evaluators tab, and the
 * Tests tab all call `fetchAllEvaluators` and can mount in the same tick, so
 * without this they fire duplicate fetches of a large list. A persisted cache
 * is avoided on purpose — evaluators are created, duplicated, and deleted from
 * many scattered call sites, so a stale cache would be hard to invalidate
 * reliably. Once the shared promise settles, the next call fetches fresh.
 */
const evaluatorLibraryFetch = createRequestCache<EvaluatorData[]>();

/**
 * Fetch the full evaluator library (owner-created + seeded defaults). Used by
 * the create/duplicate name checks and the "add existing" picker.
 */
export async function fetchAllEvaluators(
  accessToken: string,
): Promise<EvaluatorData[]> {
  return evaluatorLibraryFetch.fetch(accessToken, async () => {
    const response = await fetch(
      `${getBackendUrl()}/evaluators?include_defaults=true`,
      { method: "GET", headers: getDefaultHeaders(accessToken) },
    );
    if (await handledUnauthorized(response)) return [];
    if (!response.ok) throw new Error("Failed to fetch evaluators");
    return unwrapList<EvaluatorData>(await response.json());
  });
}

/** One saved version of an evaluator: how it judges and what it scores. */
export type EvaluatorVersionDetail = {
  uuid: string;
  version_number: number;
  judge_model: string;
  system_prompt: string;
  output_config: {
    scale: {
      value: boolean | number | string;
      name: string;
      description?: string;
      color?: string | null;
    }[];
  } | null;
  variables?: EvaluatorVariableDef[] | null;
};

/**
 * One evaluator with every saved version. `live_version_index` points at the
 * version in use; the list endpoints do not carry the prompt text, so anything
 * showing a prompt has to read it from here.
 */
export type EvaluatorDetail = {
  uuid: string;
  name: string;
  description?: string | null;
  output_type?: "binary" | "rating";
  evaluator_type?: EvaluatorType;
  live_version_index?: number | null;
  versions?: EvaluatorVersionDetail[];
  /** On the same shared base every evaluator response returns. See canDeleteEvaluator. */
  is_protected?: boolean | null;
};

/** Fetch one evaluator with its versions. */
export async function fetchEvaluatorDetail(
  uuid: string,
  accessToken: string,
): Promise<EvaluatorDetail> {
  const response = await fetch(`${getBackendUrl()}/evaluators/${uuid}`, {
    method: "GET",
    headers: getDefaultHeaders(accessToken),
  });
  if (!response.ok) throw new Error("Failed to fetch evaluator");
  return (await response.json()) as EvaluatorDetail;
}

/** Fetch the evaluators currently attached to an agent. */
export async function fetchAgentEvaluators(
  agentUuid: string,
  accessToken: string,
): Promise<EvaluatorData[]> {
  const response = await fetch(
    `${getBackendUrl()}/agents/${agentUuid}/evaluators`,
    { method: "GET", headers: getDefaultHeaders(accessToken) },
  );
  if (await handledUnauthorized(response)) return [];
  if (!response.ok) throw new Error("Failed to fetch agent evaluators");
  return unwrapList<EvaluatorData>(await response.json());
}

/**
 * Add one or more evaluators to an agent in a single call (add-only; never
 * removes). The backend validates every id up front — a bad/foreign id fails
 * the whole request and links nothing — and returns which ids were newly
 * `linked` vs skipped as `already_linked`.
 */
export async function addEvaluatorsToAgent(
  agentUuid: string,
  evaluatorIds: string[],
  accessToken: string,
): Promise<{ linked: string[]; already_linked: string[] }> {
  const response = await fetch(
    `${getBackendUrl()}/agents/${agentUuid}/evaluators`,
    {
      method: "POST",
      headers: {
        ...getDefaultHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ evaluator_ids: evaluatorIds }),
    },
  );
  if (await handledUnauthorized(response)) {
    return { linked: [], already_linked: [] };
  }
  if (!response.ok) {
    throw new Error(
      await getEvaluatorErrorMessage(response, "Failed to add evaluators"),
    );
  }
  return response.json();
}

/** Detach an evaluator from an agent (the evaluator itself is kept). */
export async function detachEvaluatorFromAgent(
  agentUuid: string,
  evaluatorId: string,
  accessToken: string,
): Promise<void> {
  const response = await fetch(
    `${getBackendUrl()}/agents/${agentUuid}/evaluators/${evaluatorId}`,
    { method: "DELETE", headers: getDefaultHeaders(accessToken) },
  );
  if (await handledUnauthorized(response)) return;
  if (!response.ok) {
    throw new Error(
      await getEvaluatorErrorMessage(response, "Failed to remove evaluator"),
    );
  }
}

/** Replace which part of a trace fills each variable; `{}` clears them all. */
export async function saveEvaluatorTraceVariables(
  agentUuid: string,
  evaluatorUuid: string,
  traceVariables: Record<string, string>,
  accessToken: string,
): Promise<void> {
  const response = await fetch(
    `${getBackendUrl()}/agents/${agentUuid}/evaluators/${evaluatorUuid}/trace-variables`,
    {
      method: "PUT",
      headers: {
        ...getDefaultHeaders(accessToken),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ trace_variables: traceVariables }),
    },
  );
  if (await handledUnauthorized(response)) return;
  if (!response.ok) {
    throw new Error(
      await getEvaluatorErrorMessage(response, "Failed to save trace values"),
    );
  }
}

/** Permanently delete an evaluator. */
export async function deleteEvaluator(
  evaluatorId: string,
  accessToken: string,
): Promise<void> {
  const response = await fetch(`${getBackendUrl()}/evaluators/${evaluatorId}`, {
    method: "DELETE",
    headers: getDefaultHeaders(accessToken),
  });
  if (await handledUnauthorized(response)) return;
  if (!response.ok) {
    throw new Error(
      await getEvaluatorErrorMessage(response, "Failed to delete evaluator"),
    );
  }
}

/**
 * Permanently delete one saved version of an evaluator. The backend refuses to
 * delete the current version (400): another version has to be made current
 * first, so the page hides the control on that row and shows the backend's own
 * wording if it comes back anyway. Finished runs keep naming the version they
 * used.
 */
export async function deleteEvaluatorVersion(
  evaluatorId: string,
  versionId: string,
  accessToken: string,
): Promise<void> {
  const response = await fetch(
    `${getBackendUrl()}/evaluators/${evaluatorId}/versions/${versionId}`,
    { method: "DELETE", headers: getDefaultHeaders(accessToken) },
  );
  if (await handledUnauthorized(response)) return;
  if (!response.ok) {
    throw new Error(
      await getEvaluatorErrorMessage(response, "Failed to delete version"),
    );
  }
}

/** Saves the order and colours of a version's options on that same version. */
export function saveScaleDisplay(
  evaluatorId: string,
  versionId: string,
  rows: readonly ScaleRow[],
  accessToken: string,
): Promise<EvaluatorVersionDetail> {
  return apiPut(
    `/evaluators/${evaluatorId}/versions/${versionId}/scale-display`,
    accessToken,
    {
      scale: rows.map(({ value, color }) => ({
        value,
        ...(color ? { color } : {}),
      })),
    },
  );
}

/**
 * Whether an evaluator of this type can carry `{{variable}}` placeholders in
 * its judge prompt. The LLM-judged types and the tool call judge can, since a
 * test or a trace can fill each value in; the STT/TTS/conversation judges have
 * no per-test place to fill values in. This is the ONE place the
 * rule lives. The create flow and the new-version form on the evaluator detail
 * page both call it, so they cannot drift apart. They did: edit used to accept
 * `llm` only, which hid the variable fields on an `llm-general` evaluator and
 * made saving a new version fail, since the backend refuses a version whose
 * variable names differ from the previous one.
 */
export function supportsEvaluatorVariables(
  type: EvaluatorType | undefined | null,
): boolean {
  return type === "llm" || type === "llm-general" || type === "tool-call";
}

/**
 * The one warning shown before an evaluator is deleted for good, wherever the
 * delete is started from, so no two screens describe the same delete
 * differently.
 */
export function deleteEvaluatorWarning(name: string): string {
  return `Permanently deleting "${name}" will remove it from everywhere it is used and cannot be undone.`;
}
