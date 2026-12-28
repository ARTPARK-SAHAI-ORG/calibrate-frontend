/**
 * Workspace / organization state.
 *
 * The workspace a page belongs to is the first part of its address
 * (`/<workspace-uuid>/agents`, see `src/lib/routes.ts`), and that is what every
 * request sends back to the backend as the `X-Org-UUID` header (attached
 * automatically in `src/lib/api.ts`).
 *
 * The stored copy in localStorage is only a memory of the workspace last
 * opened, used to pick one when a link does not name it (an older link, or the
 * page someone lands on after signing in). It is never what a request goes by,
 * so a page can no longer load against a different workspace than the one in
 * the address.
 */

import { orgFromPath } from "@/lib/routes";
import { LIMITS } from "@/constants/limits";

export const ACTIVE_ORG_UUID_KEY = "activeOrgUuid";
export const ACTIVE_ORG_CHANGED_EVENT = "calibrate:active-org-changed";
/**
 * Fired when the user's set of workspaces (or one workspace's fields, e.g.
 * its name) changes locally. Any mounted `useOrganizations` instance
 * refetches when it sees this so the sidebar switcher stays in sync with
 * actions taken on the settings page, and vice versa.
 */
export const ORGANIZATIONS_CHANGED_EVENT = "calibrate:organizations-changed";

/**
 * Notify every mounted useOrganizations hook that the workspace list has
 * changed. Pass the originating hook instance's source token to let the
 * dispatcher's own listener skip the refetch (the mutator already applied
 * the change locally and updated the module cache).
 */
export function notifyOrganizationsChanged(source?: symbol): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(ORGANIZATIONS_CHANGED_EVENT, { detail: { source } }),
  );
}

/**
 * Backend paths that must NOT be scoped to a workspace.
 *
 * `/organizations` is the workspace-management surface (list, create, rename,
 * members) and sits above any single workspace. `/invites` is the same: the
 * workspace being joined is named by the link, and the invite page carries no
 * workspace in its address, so the header would carry over whichever workspace
 * the reader last had open.
 *
 * This list is the ONE rule. Both ways a request can reach the backend read
 * it: `apiClient` in `src/lib/api.ts`, and the wrapper around the browser's
 * own fetch in `src/lib/fetchInterceptor.ts`. Adding a path to only one of
 * them does nothing, because the wrapper puts the header back.
 */
const WORKSPACE_FREE_PREFIXES = ["/organizations", "/invites"];

/** True when a request to this backend path must not carry `X-Org-UUID`. */
export function isWorkspaceFreePath(path: string): boolean {
  return WORKSPACE_FREE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export type OrganizationRole = "owner" | "admin";

/**
 * Everything a workspace carries beyond its name, in named sections. The
 * backend always sends this filled in with its own defaults. Every part of it
 * is optional here because a backend that does not carry these settings yet
 * sends nothing at all, which reads as "not known".
 *
 * A `PATCH /organizations/{uuid}` is merged two levels deep, so sending one
 * setting never clears another.
 */
export type OrganizationSettings = {
  model_benchmarking?: {
    /** How this workspace runs the models in a comparison by default: true
     *  runs them at the same time, false one after another. It applies to
     *  agents you connect, whose own server answers each call. */
    run_models_in_parallel?: boolean;
  };
  talk_to_agent?: {
    /** Messages a day an agent's chat link answers, for every agent in this
     *  workspace that has no number of its own. */
    default_messages_per_day?: number;
  };
  /** The workspace's own colour, used on the main buttons of its labelling
   *  jobs. Empty means the app's usual black. */
  branding?: { primary_colour?: string | null };
  /** What a new labelling job starts with, and the welcome window every
   *  labelling job of the workspace opens on. */
  labelling_jobs?: Partial<LabellingDefaults & WelcomeSettings>;
};

/** The welcome window a labeller sees first. An empty heading or
 *  description means the standard one; on a task, it means "the same as the
 *  workspace". */
export type WelcomeSettings = {
  welcome_heading: string | null;
  /** Formatted text, as the description editor writes it. */
  welcome_description: string | null;
  show_example_image: boolean;
};

export type ReasoningMode = "optional" | "required" | "hidden";

export type LabellingDefaults = {
  comments_enabled: boolean;
  show_rating_scores: boolean;
  /** One choice, used for every label. */
  reasoning_mode: ReasoningMode;
};

export type Organization = {
  uuid: string;
  name: string;
  is_personal: boolean;
  settings?: OrganizationSettings;
  /** Where the workspace's logo can be read from, or null when it has none. */
  logo_url?: string | null;
  created_by_user_id: string;
  member_role: OrganizationRole;
  created_at: string;
  updated_at: string;
};

/**
 * Whether this workspace runs the models in a comparison at the same time.
 * Undefined when the workspace is not known yet, or when it came from a
 * backend that does not carry the setting: both read as "run them together".
 */
export function workspaceRunModelsInParallel(
  org: Organization | undefined,
): boolean | undefined {
  return org?.settings?.model_benchmarking?.run_models_in_parallel;
}

/** Messages a day an agent's chat link answers when the agent has no number
 *  of its own. Unknown reads as the backend's default. */
export function workspaceDefaultMessagesPerDay(
  org: Organization | undefined,
): number {
  return (
    org?.settings?.talk_to_agent?.default_messages_per_day ??
    LIMITS.DEFAULT_MAX_CHAT_REPLIES_PER_DAY
  );
}

/** What a new labelling job starts with in this workspace. */
export function workspaceLabellingDefaults(
  org: Organization | undefined,
): LabellingDefaults {
  const jobs = org?.settings?.labelling_jobs;
  return {
    comments_enabled: jobs?.comments_enabled ?? true,
    show_rating_scores: jobs?.show_rating_scores ?? true,
    reasoning_mode: jobs?.reasoning_mode ?? "optional",
  };
}

/** The welcome window this workspace's labelling jobs open on. */
export function workspaceWelcome(org: Organization | undefined): WelcomeSettings {
  const jobs = org?.settings?.labelling_jobs;
  return {
    welcome_heading: jobs?.welcome_heading ?? null,
    welcome_description: jobs?.welcome_description ?? null,
    show_example_image: jobs?.show_example_image ?? true,
  };
}

/** The workspace's own colour, or null for the app's usual black. */
export function workspacePrimaryColour(
  org: Organization | undefined,
): string | null {
  return org?.settings?.branding?.primary_colour ?? null;
}

export type OrganizationMember = {
  user_id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: OrganizationRole;
  created_at: string;
};

/**
 * A workspace-scoped API key, used by CI / GitHub Actions to authenticate as
 * the active workspace (scoped via the `X-Org-UUID` header, not the URL). The
 * list endpoint never returns the secret — only `masked_key` (e.g.
 * `sk_••••a2b3`) and its `last_four`. The full plaintext `key` is returned
 * exactly once, in the POST response (`OrganizationApiKeyWithSecret`).
 */
export type OrganizationApiKey = {
  uuid: string;
  name: string;
  last_four: string;
  masked_key: string;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
};

/** The create response, which additionally carries the plaintext key once. */
export type OrganizationApiKeyWithSecret = OrganizationApiKey & {
  key: string;
};

/** The AI providers a workspace can save its own key for. */
export type ProviderKeyProvider =
  | "openrouter"
  | "openai"
  | "deepgram"
  | "elevenlabs"
  | "sarvam"
  | "cartesia"
  | "smallest"
  | "groq"
  | "gemini"
  | "google";

/** A saved provider key. The key itself never comes back, only a masked form
 *  (for Google Cloud, the service account email). */
export type ProviderKey = {
  provider: ProviderKeyProvider;
  masked_value: string;
  updated_at: string;
};

/** `GET /provider-keys`. `uses_own_keys` is true once any key is saved. */
export type ProviderKeys = {
  uses_own_keys: boolean;
  keys: ProviderKey[];
};

/**
 * The workspace this page belongs to: the one named by the address, falling
 * back to the last one opened while a page that does not name a workspace
 * (login, a shared result page) is on screen.
 *
 * Reading the address rather than storage is what keeps a request and the page
 * that made it in the same workspace, including in a second tab opened on a
 * different workspace.
 */
export function getActiveOrgUuid(): string | null {
  if (typeof window === "undefined") return null;
  const fromUrl = orgFromPath(window.location.pathname);
  if (fromUrl) return fromUrl;
  try {
    return window.localStorage.getItem(ACTIVE_ORG_UUID_KEY);
  } catch {
    return null;
  }
}

/** The workspace last opened, ignoring the address. */
export function getRememberedOrgUuid(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_ORG_UUID_KEY);
  } catch {
    return null;
  }
}

export function setActiveOrgUuid(uuid: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACTIVE_ORG_UUID_KEY, uuid);
    window.dispatchEvent(
      new CustomEvent(ACTIVE_ORG_CHANGED_EVENT, { detail: { uuid } }),
    );
  } catch {
    // ignore
  }
}

export function clearActiveOrgUuid(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_ORG_UUID_KEY);
    window.dispatchEvent(
      new CustomEvent(ACTIVE_ORG_CHANGED_EVENT, { detail: { uuid: null } }),
    );
  } catch {
    // ignore
  }
}

/**
 * Pick the org whose uuid should become active when no choice has been made
 * yet. Prefer the personal workspace; fall back to the first entry.
 */
export function pickDefaultOrg(orgs: Organization[]): Organization | null {
  if (orgs.length === 0) return null;
  return orgs.find((o) => o.is_personal) ?? orgs[0];
}
