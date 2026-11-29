"use client";
import { reportError } from "@/lib/reportError";
import { Tooltip } from "@/components/Tooltip";
import type { AgentRunLauncherSettings } from "@/components/agent-tabs/useAgentRunLaunchers";

import React, { useState, useEffect, useRef } from "react";
import { Link, useSearchParams, useRouter } from "@/lib/nav";
import { signOut } from "next-auth/react";
import { loginPathAfterSignOut } from "@/lib/postLoginRedirect";
import { toast } from "sonner";
import {
  useAccessToken,
  useActiveOrgUuid,
  useOrgLimits,
  useOrganizations,
} from "@/hooks";
import { workspaceDefaultMessagesPerDay } from "@/lib/orgs";
import { useAgentTraceScoring } from "@/hooks/useAgentTraceScoring";
import { configWithTraceScoring, traceScoringEnabled } from "@/lib/tracesApi";
import {
  parseBackendErrorResponse,
  readNameConflictMessage,
} from "@/lib/parseBackendError";
import { friendlyUrlError } from "@/lib/urlErrorMessage";
import {
  AgentTabContent,
  AgentConnectionTabContent,
  ToolsTabContent,
  KnowledgeBaseTabContent,
  // DataExtractionTabContent, // TODO: temporarily disabled — extraction UI removed for now
  TestsTabContent,
  RunsTabContent,
  TracesTabContent,
  EvaluatorsTabContent,
  SettingsTabContent,
} from "@/components/agent-tabs";
import type {
  LLMModel,
  DataExtractionFieldData,
} from "@/components/agent-tabs";
import { resolveSavedModel } from "@/lib/modelAvailability";
import {
  knowledgeBaseOverBy,
  knowledgeBaseTooLongToDuplicate,
  knowledgeBaseTooLongToSave,
} from "@/lib/knowledgeBase";
import {
  useOpenRouterModels,
  useVerifyConnection,
  usePageErrorState,
  useAgentHasRuns,
} from "@/hooks";
import {
  SpinnerIcon,
  CheckCircleIcon,
  CopyIcon,
  SaveIcon,
} from "@/components/icons";
import { NotFoundState, InteractionTypePill } from "@/components/ui";
import { DuplicateAgentDialog } from "@/components/DuplicateAgentDialog";
import { VerifyErrorPopover } from "@/components/VerifyErrorPopover";
import {
  VerifyRequestPreviewDialog,
  type MessageRow,
} from "@/components/VerifyRequestPreviewDialog";
import type { ConnectionConfig } from "@/components/agent-tabs/AgentConnectionTabContent";
import { useHideFloatingButton } from "@/components/AppLayout";

export type AgentDetailHeaderState = {
  agentName: string;
  interactionType?: "conversation" | "general";
  activeTab: string;
  isLoading: boolean;
  hasError: boolean;
  isSaving: boolean;
  onSave: () => void;
  onEditName: () => void;
  onDuplicate: () => void;
  isConnectionUnverified: boolean;
  /** Goes up by one each time the agent is saved. A passed connection check
   *  from the Connection tab is only stored by the save after it. */
  saveCount: number;
  isVerifying: boolean;
  onVerify: () => void;
  verifyError: string | null;
  verifySampleResponse: Record<string, unknown> | null;
  onDismissVerifyError: () => void;
};

type AgentDetailProps = {
  agentUuid: string;
  onHeaderStateChange?: (state: AgentDetailHeaderState) => void;
};

type AgentData = {
  uuid: string;
  name: string;
  type?: "agent" | "connection";
  interaction_type?: "conversation" | "general";
  config: Record<string, any>;
  created_at: string;
  updated_at: string;
};

type ToolData = {
  uuid: string;
  name: string;
  config: Record<string, any>;
  created_at: string;
  updated_at: string;
};

type TabType =
  | "agent"
  | "connection"
  | "tools"
  | "knowledge-base"
  | "data-extraction"
  | "tests"
  | "runs"
  | "monitoring"
  | "evaluators"
  | "settings";

const tabLabels: Record<TabType, string> = {
  agent: "Agent",
  connection: "Connection",
  tools: "Tools",
  "knowledge-base": "Knowledge base",
  "data-extraction": "Data extraction",
  tests: "Tests",
  runs: "Evaluations",
  monitoring: "Monitoring",
  evaluators: "Evaluators",
  settings: "Settings",
};

// Evaluations, then Tests, then Evaluators: past runs are what the reader
// comes back for, and the tests and evaluators behind them follow. Agent and
// Tools stay in front of all three on a build agent, since that is where it is
// put together.
const calibrateTabs: TabType[] = [
  "agent",
  "tools",
  "knowledge-base",
  // "data-extraction", // TODO: temporarily disabled — extraction UI removed for now
  "runs",
  "tests",
  "evaluators",
  "monitoring",
  "settings",
];
// Connection sits next to Settings: it is set up once, while evaluations,
// tests and evaluators are what the reader comes back to. Tools sits right
// after it — a connection agent's own code decides what it can call, but the
// tools registered here are still what its tool-call tests are built against.
const connectionTabs: TabType[] = [
  "runs",
  "tests",
  "evaluators",
  "monitoring",
  "connection",
  "tools",
  "settings",
];

export function AgentDetail({
  agentUuid,
  onHeaderStateChange,
}: AgentDetailProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const backendAccessToken = useAccessToken();

  // Get initial tab from URL or default based on agent type
  const getInitialTab = (): TabType => {
    const tabParam = searchParams.get("tab");
    if (
      tabParam &&
      [...calibrateTabs, ...connectionTabs].includes(tabParam as TabType)
    ) {
      return tabParam as TabType;
    }
    return "agent";
  };

  const { providers: llmProviders } = useOpenRouterModels();
  // The Evaluations tab is hidden until this agent has at least one run:
  // an empty tab tells the reader nothing.
  const { hasRuns, markHasRuns } = useAgentHasRuns(
    agentUuid,
    backendAccessToken,
  );

  const [agent, setAgent] = useState<AgentData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const {
    errorCode,
    reset: resetErrorCode,
    captureResponse,
  } = usePageErrorState();
  const [activeTab, setActiveTab] = useState<TabType>(getInitialTab);
  const traceScoring = useAgentTraceScoring({
    accessToken: backendAccessToken,
    agentUuid,
    enabled: traceScoringEnabled(agent?.config),
    config: agent?.config ?? {},
    onEnabledChange: (enabled) => {
      setAgent((current) =>
        current
          ? {
              ...current,
              config: configWithTraceScoring(current.config, enabled),
            }
          : current,
      );
      // A connection agent's Save sends this copy of the config back, so it
      // must not hold the value the switch has just replaced.
      setConnectionConfig(
        (prev) => configWithTraceScoring(prev, enabled) as ConnectionConfig,
      );
    },
    isActive: activeTab === "monitoring" || activeTab === "settings",
  });
  // Keep-alive: track which tabs have been opened. Each tab is mounted the
  // first time it's opened and then hidden (not unmounted) when switching
  // away, so its fetched data and in-tab UI state (search, filters,
  // selections) survive tab switches. A fresh fetch only happens on a full
  // page/URL reload, when the whole component remounts.
  const [visitedTabs, setVisitedTabs] = useState<Set<TabType>>(
    () => new Set([getInitialTab()]),
  );
  useEffect(() => {
    setVisitedTabs((prev) =>
      prev.has(activeTab) ? prev : new Set(prev).add(activeTab),
    );
  }, [activeTab]);
  // Render a tab if it's the active one (always, so a programmatic tab switch
  // shows immediately without waiting for the effect above) or if it was
  // opened earlier (kept mounted-but-hidden for keep-alive).
  const shouldRenderTab = (tab: TabType) =>
    activeTab === tab || visitedTabs.has(tab);

  // Nothing has been run yet, so the Evaluations tab is gone: land on the
  // first tab that is still there.
  useEffect(() => {
    if (hasRuns === false && activeTab === "runs" && agent) {
      performTabSwitch(agent.type === "connection" ? "tests" : "agent");
    }
  }, [hasRuns, activeTab, agent]);

  // Bumped when the Monitoring tab turns traces into tests, so the Tests tab shows
  // them even when it was already open earlier in this visit.
  const [testsReloadKey, setTestsReloadKey] = useState(0);

  // Bumped when a run starts on the Tests tab, so the Runs tab shows it even
  // when it was already open earlier in this visit.
  const [runsReloadKey, setRunsReloadKey] = useState(0);

  // Bumped when the Tests tab attaches an evaluator to the agent (via the
  // agent defaults prompt), so the Evaluators tab shows it even when it was
  // already open earlier in this visit.
  const [evaluatorsReloadKey, setEvaluatorsReloadKey] = useState(0);

  // Name editing dialog state
  const [isEditNameDialogOpen, setIsEditNameDialogOpen] = useState(false);
  const [editedName, setEditedName] = useState("");
  // Duplicate-name 409 messages render inline under the rename input.
  const [renameNameConflictError, setRenameNameConflictError] = useState<
    string | null
  >(null);

  // Track the last-saved benchmark provider so we can detect unsaved changes
  const [savedBenchmarkProvider, setSavedBenchmarkProvider] = useState<
    string | undefined
  >(undefined);

  // Unsaved changes dialog state (shown when switching tabs with unsaved benchmark provider)
  const [unsavedChangesDialogOpen, setUnsavedChangesDialogOpen] =
    useState(false);
  const [pendingTab, setPendingTab] = useState<TabType | null>(null);

  const [isDuplicateDialogOpen, setIsDuplicateDialogOpen] = useState(false);
  // Bumped when the Monitoring tab sends the reader to raise the daily limit.
  const [highlightMessagesPerDay, setHighlightMessagesPerDay] = useState(0);

  // Hide the floating "Talk to Us" button while a dialog is open
  useHideFloatingButton(isEditNameDialogOpen);
  useHideFloatingButton(isDuplicateDialogOpen);

  // Helper to perform the actual tab switch + URL update. Read from the live
  // address, not the router snapshot, so params the Tests tab just wrote are
  // never dropped or resurrected.
  const performTabSwitch = (tab: TabType) => {
    setActiveTab(tab);
    const params = new URLSearchParams(window.location.search);
    params.set("tab", tab);
    // `testId` belongs to the Tests tab and `runId` to Evaluations. Leaving
    // either on the address while the reader is elsewhere would re-open that
    // test or run the next time its tab is shown, and after a reload nothing
    // would clear them.
    if (tab !== "tests") params.delete("testId");
    if (tab !== "runs") params.delete("runId");
    window.history.replaceState(null, "", `?${params.toString()}`);
  };

  // Update URL when tab changes, with unsaved-changes guard for benchmark provider
  const handleTabChange = (tab: TabType) => {
    if (
      agent?.type === "connection" &&
      activeTab === "connection" &&
      connectionConfig.benchmark_provider !== savedBenchmarkProvider
    ) {
      setPendingTab(tab);
      setUnsavedChangesDialogOpen(true);
      return;
    }
    performTabSwitch(tab);
  };

  // Agent tab state
  const [systemPrompt, setSystemPrompt] = useState("");
  const [sttProvider, setSttProvider] = useState<string>("google");
  const [ttsProvider, setTtsProvider] = useState<string>("google");
  const [selectedLLM, setSelectedLLM] = useState<LLMModel | null>({
    id: "google/gemini-3-flash-preview",
    name: "Gemini 3 Flash Preview",
  });

  // Settings tab state
  const [endConversationEnabled, setEndConversationEnabled] = useState(true);
  const [agentSpeaksFirst, setAgentSpeaksFirst] = useState(false);
  const [maxAssistantTurns, setMaxAssistantTurns] = useState<number>(50);
  // The agent's own limit on chat link messages a day; null until someone
  // sets one, which leaves the workspace default in charge.
  const [messagesPerDay, setMessagesPerDay] = useState<number | null>(null);
  const [knowledgeBaseText, setKnowledgeBaseText] = useState("");
  const [activeOrgUuid] = useActiveOrgUuid();
  const { organizations } = useOrganizations(backendAccessToken);
  const orgLimits = useOrgLimits();
  const messagesPerDayMaximum = orgLimits.max_chat_replies_per_day;
  const knowledgeBaseMaxChars = orgLimits.max_knowledge_base_chars;
  const shownMessagesPerDay =
    messagesPerDay ??
    workspaceDefaultMessagesPerDay(
      organizations.find((org) => org.uuid === activeOrgUuid),
    );

  // Save state
  const [isSaving, setIsSaving] = useState(false);
  const [showSaveToast, setShowSaveToast] = useState(false);
  // Resolves to true when the save landed. Duplicating waits on this so the
  // copy carries what is on screen, not the older version on the server.
  const saveRef = useRef<(options?: { silent?: boolean }) => Promise<boolean>>(
    async () => true,
  );
  const isSavingRef = useRef(false);

  // Tracks the verified state of the connection agent at the moment data was
  // first fetched. Determines auto-save vs. confirmation-popup behavior.
  const [initialConnectionVerified, setInitialConnectionVerified] = useState<
    boolean | null
  >(null);

  // Snapshot used to skip redundant auto-save PUTs.
  const lastAutoSaveSnapshotRef = useRef<string>("");
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /**
   * Build the auto-save snapshot string. We strip three fields from the
   * config object — `agent_url`, `agent_headers`, `settings` — because the
   * post-save merge in `saveRef` doesn't echo them back into
   * `connectionConfig`. Without stripping, the snapshot computed on the
   * next render (`config: connectionConfig`, with stale agent_url) would
   * never equal the snapshot we just stored (`config: configPayload`, with
   * the freshly-typed agent_url) — and the auto-save effect would loop
   * forever after the user types into the URL field. The url + headers are
   * already tracked at the top level of the snapshot, so dropping them from
   * config doesn't lose any signal.
   */
  const computeAutoSaveSnapshot = (
    url: string,
    headers: Array<{ key: string; value: string }>,
    config: ConnectionConfig & Record<string, unknown>,
  ) => {
    const stripped: Record<string, unknown> = { ...config };
    delete stripped.agent_url;
    delete stripped.agent_headers;
    delete stripped.settings;
    return JSON.stringify({ url, headers, config: stripped });
  };

  // Snapshot of the last *saved* connection identity (URL + headers only).
  // Used by the post-verify flow to decide whether to prompt the user — if
  // they re-verified the same URL + headers that's already on the backend,
  // there's nothing to persist and we suppress the "Save new configuration?"
  // popup. Refreshed on initial load and after every successful save.
  const lastSavedConnectionIdentityRef = useRef<string>("");
  const computeConnectionIdentity = (
    url: string,
    headers: Array<{ key: string; value: string }>,
  ) => {
    const obj: Record<string, string> = {};
    for (const h of headers) {
      if (h.key.trim()) obj[h.key.trim()] = h.value;
    }
    // Sort keys so re-ordering headers doesn't register as a change.
    const sortedKeys = Object.keys(obj).sort();
    const normalizedHeaders = sortedKeys.map((k) => [k, obj[k]]);
    return JSON.stringify({
      url: url.trim(),
      headers: normalizedHeaders,
    });
  };

  // Popup shown when an initially-verified agent is re-verified after edits,
  // asking the user to confirm saving the new configuration.
  const [saveAfterVerifyDialogOpen, setSaveAfterVerifyDialogOpen] =
    useState(false);

  // Set when verification succeeds and we want to immediately persist the
  // newly-verified config. We can't call saveRef.current() inline because
  // setConnectionConfig from the verify hasn't been committed yet, and
  // saveRef is a closure over the previous render's connectionConfig — saving
  // synchronously would write the stale `connection_verified: false`. Instead,
  // we flag this and let an effect fire the save once the verified state has
  // landed and saveRef has been rebuilt.
  const [pendingSaveAfterVerify, setPendingSaveAfterVerify] = useState(false);
  const [saveCount, setSaveCount] = useState(0);

  // Tools linked to this agent
  const [agentTools, setAgentTools] = useState<ToolData[]>([]);
  // Start true so the Tools tab shows the loading spinner on first paint
  // rather than briefly flashing the "No tools" empty state before the
  // fetch effect below runs. The effect flips it back to false when done.
  const [agentToolsLoading, setAgentToolsLoading] = useState(true);
  const [agentToolsError, setAgentToolsError] = useState<string | null>(null);

  // All available tools (for the add tool dialog)
  const [allTools, setAllTools] = useState<ToolData[]>([]);
  const [allToolsLoading, setAllToolsLoading] = useState(false);
  const [allToolsError, setAllToolsError] = useState<string | null>(null);

  // Data extraction fields list state
  const [dataExtractionFields, setDataExtractionFields] = useState<
    DataExtractionFieldData[]
  >([]);
  // TODO: temporarily disabled — extraction UI removed for now
  // const [dataExtractionFieldsLoading, setDataExtractionFieldsLoading] =
  //   useState(false);
  // const [dataExtractionFieldsError, setDataExtractionFieldsError] = useState<
  //   string | null
  // >(null);

  // Agent connection state
  const [connectionUrl, setConnectionUrl] = useState("");
  const [connectionHeaders, setConnectionHeaders] = useState<
    Array<{ key: string; value: string }>
  >([{ key: "", value: "" }]);
  const [connectionConfig, setConnectionConfig] = useState<ConnectionConfig>(
    {},
  );

  // Connection verification via shared hook
  const verify = useVerifyConnection();

  const isConnectionUnverified =
    agent?.type === "connection" &&
    connectionConfig.connection_verified !== true;

  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);

  const handleVerifyClick = () => {
    setVerifyDialogOpen(true);
  };

  const handleVerifyConfirm = async (
    messages: MessageRow[],
    inputs?: Record<string, unknown>,
  ) => {
    const success = await verify.verifySavedAgent(agentUuid, messages, inputs);
    if (success) {
      setConnectionConfig((prev) => ({
        ...prev,
        connection_verified: true,
        connection_verified_at: new Date().toISOString(),
        connection_verified_error: null,
      }));
      setVerifyDialogOpen(false);
    }
  };

  // Fetch agent data
  useEffect(() => {
    const fetchAgent = async () => {
      if (!backendAccessToken) return;

      try {
        setIsLoading(true);
        setError(null);
        resetErrorCode();
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendUrl) {
          throw new Error("BACKEND_URL environment variable is not set");
        }

        const response = await fetch(`${backendUrl}/agents/${agentUuid}`, {
          method: "GET",
          headers: {
            accept: "application/json",
            Authorization: `Bearer ${backendAccessToken}`,
          },
        });

        if (captureResponse(response)) return;

        if (!response.ok) {
          throw new Error("Failed to fetch agent");
        }

        const data: AgentData = await response.json();
        setAgent(data);

        // Set initial tab based on agent type. A Connect agent opens on
        // Evaluations, its first tab: its connection is set up once, while its
        // past runs are what the reader comes back for.
        const currentTab = searchParams.get("tab") as TabType | null;
        if (data.type === "connection") {
          if (!currentTab || !connectionTabs.includes(currentTab)) {
            setActiveTab("runs");
          }
        } else {
          if (!currentTab || !calibrateTabs.includes(currentTab)) {
            setActiveTab("agent");
          }
        }

        // Initialize connection fields if agent is a connection type
        if (data.type === "connection" && data.config) {
          const url = data.config.agent_url || "";
          const headers = data.config.agent_headers || {};
          const parsed = Object.entries(headers).map(([key, value]) => ({
            key,
            value: String(value),
          }));
          const headerRows =
            parsed.length > 0 ? parsed : [{ key: "", value: "" }];
          setConnectionUrl(url);
          setConnectionHeaders(headerRows);
          setConnectionConfig(data.config);
          setSavedBenchmarkProvider(data.config.benchmark_provider);
          setInitialConnectionVerified(
            data.config.connection_verified === true,
          );
          // Seed snapshot so the auto-save effect does not fire on initial load.
          lastAutoSaveSnapshotRef.current = computeAutoSaveSnapshot(
            url,
            headerRows,
            data.config,
          );
          lastSavedConnectionIdentityRef.current = computeConnectionIdentity(
            url,
            headerRows,
          );
        }

        // Initialize form fields from agent config if available
        if (data.config) {
          if (data.config.system_prompt) {
            setSystemPrompt(data.config.system_prompt);
          }
          if (data.config.stt?.provider) {
            setSttProvider(data.config.stt.provider);
          }
          if (data.config.tts?.provider) {
            setTtsProvider(data.config.tts.provider);
          }
          if (data.config.llm?.model) {
            setSelectedLLM({
              id: data.config.llm.model,
              name: data.config.llm.model,
            });
          }
          if (data.config.settings?.agent_speaks_first !== undefined) {
            setAgentSpeaksFirst(data.config.settings.agent_speaks_first);
          }
          if (data.config.settings?.max_assistant_turns !== undefined) {
            setMaxAssistantTurns(data.config.settings.max_assistant_turns);
          }
          if (data.config.talk_to_agent?.messages_per_day !== undefined) {
            setMessagesPerDay(data.config.talk_to_agent.messages_per_day);
          }
          if (typeof data.config.knowledge_base?.text === "string") {
            setKnowledgeBaseText(data.config.knowledge_base.text);
          }
          if (data.config.system_tools?.end_call !== undefined) {
            setEndConversationEnabled(data.config.system_tools.end_call);
          }
          // Load data extraction fields from config
          if (data.config.data_extraction_fields) {
            const fields = data.config.data_extraction_fields.map(
              (field: any) => ({
                uuid: field.uuid || crypto.randomUUID(),
                type: field.type,
                name: field.name,
                description: field.description,
                required: field.required ?? true,
                agent_id: agentUuid,
                created_at: field.created_at || new Date().toISOString(),
                updated_at: field.updated_at || new Date().toISOString(),
              }),
            );
            setDataExtractionFields(fields);
          }
        }
      } catch (err) {
        reportError("Error fetching agent:", err);
        setError(err instanceof Error ? err.message : "Failed to load agent");
      } finally {
        setIsLoading(false);
      }
    };

    if (agentUuid && backendAccessToken) {
      fetchAgent();
    }
  }, [agentUuid, backendAccessToken, resetErrorCode, captureResponse]);

  // Fetch tools linked to this agent
  useEffect(() => {
    const fetchAgentTools = async () => {
      if (!agentUuid || !backendAccessToken) return;

      try {
        setAgentToolsLoading(true);
        setAgentToolsError(null);
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendUrl) {
          throw new Error("BACKEND_URL environment variable is not set");
        }

        const response = await fetch(
          `${backendUrl}/agent-tools/agent/${agentUuid}/tools`,
          {
            method: "GET",
            headers: {
              accept: "application/json",
              Authorization: `Bearer ${backendAccessToken}`,
            },
          },
        );

        if (response.status === 401) {
          await signOut({ callbackUrl: loginPathAfterSignOut() });
          return;
        }

        if (!response.ok) {
          throw new Error("Failed to fetch agent tools");
        }

        const data: ToolData[] = await response.json();
        setAgentTools(data);
      } catch (err) {
        reportError("Error fetching agent tools:", err);
        setAgentToolsError(
          err instanceof Error ? err.message : "Failed to load agent tools",
        );
      } finally {
        setAgentToolsLoading(false);
      }
    };

    fetchAgentTools();
  }, [agentUuid, backendAccessToken]);

  // Fetch all available tools (for the add tool dialog)
  useEffect(() => {
    const fetchAllTools = async () => {
      if (!backendAccessToken) return;

      try {
        setAllToolsLoading(true);
        setAllToolsError(null);
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendUrl) {
          throw new Error("BACKEND_URL environment variable is not set");
        }

        const response = await fetch(`${backendUrl}/tools`, {
          method: "GET",
          headers: {
            accept: "application/json",
            Authorization: `Bearer ${backendAccessToken}`,
          },
        });

        if (response.status === 401) {
          await signOut({ callbackUrl: loginPathAfterSignOut() });
          return;
        }

        if (!response.ok) {
          throw new Error("Failed to fetch tools");
        }

        const data: ToolData[] = await response.json();
        setAllTools(data);
      } catch (err) {
        reportError("Error fetching tools:", err);
        setAllToolsError(
          err instanceof Error ? err.message : "Failed to load tools",
        );
      } finally {
        setAllToolsLoading(false);
      }
    };

    fetchAllTools();
  }, [backendAccessToken]);

  // Update save function ref when relevant state changes
  useEffect(() => {
    saveRef.current = async (options?: { silent?: boolean }) => {
      if (!agent) return false;
      const silent = options?.silent === true;

      // Checked here so the backend's refusal is never the first thing seen.
      const messagesPerDayProblem =
        messagesPerDay === null
          ? null
          : messagesPerDay < 1
            ? "Messages per day must be at least 1"
            : messagesPerDayMaximum !== null &&
                messagesPerDay > messagesPerDayMaximum
              ? `Messages per day cannot be more than ${messagesPerDayMaximum.toLocaleString("en-US")}, the most your workspace allows`
              : null;
      if (messagesPerDayProblem) {
        if (!silent) toast.error(messagesPerDayProblem);
        return false;
      }
      if (agent.type !== "connection") {
        const over = knowledgeBaseOverBy(knowledgeBaseText, knowledgeBaseMaxChars);
        if (over > 0) {
          if (!silent) toast.error(knowledgeBaseTooLongToSave(over));
          return false;
        }
      }
      // Written only once someone has set a number for this agent.
      const talkToAgent =
        messagesPerDay === null
          ? {}
          : { talk_to_agent: { messages_per_day: messagesPerDay } };

      try {
        setIsSaving(true);
        isSavingRef.current = true;
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendUrl) {
          throw new Error("BACKEND_URL environment variable is not set");
        }

        // Build config based on agent type
        const configPayload =
          agent.type === "connection"
            ? {
                ...connectionConfig,
                agent_url: connectionUrl.trim(),
                agent_headers: Object.fromEntries(
                  connectionHeaders
                    .filter((h) => h.key.trim())
                    .map((h) => [h.key.trim(), h.value]),
                ),
                settings: {
                  agent_speaks_first: agentSpeaksFirst,
                  max_assistant_turns: maxAssistantTurns,
                },
                ...talkToAgent,
              }
            : {
                system_prompt: systemPrompt,
                stt: { provider: sttProvider },
                tts: { provider: ttsProvider },
                llm: { model: selectedLLM?.id || "" },
                settings: {
                  agent_speaks_first: agentSpeaksFirst,
                  max_assistant_turns: maxAssistantTurns,
                },
                ...talkToAgent,
                knowledge_base: { text: knowledgeBaseText },
                system_tools: { end_call: endConversationEnabled },
                data_extraction_fields: dataExtractionFields.map((field) => ({
                  name: field.name,
                  type: field.type,
                  description: field.description,
                  required: field.required,
                })),
              };

        const response = await fetch(`${backendUrl}/agents/${agentUuid}`, {
          method: "PUT",
          headers: {
            accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Bearer ${backendAccessToken}`,
          },
          body: JSON.stringify({
            name: agent.name,
            config: configPayload,
            ...(agent.type === "connection" && {
              connection_verified:
                connectionConfig.connection_verified === true,
            }),
          }),
        });

        if (response.status === 401) {
          await signOut({ callbackUrl: loginPathAfterSignOut() });
          return false;
        }

        if (!response.ok) {
          throw new Error(
            friendlyUrlError(
              await parseBackendErrorResponse(response, "Error saving agent"),
            ),
          );
        }

        const savedAgent = await response.json();

        if (agent.type === "connection" && savedAgent.config) {
          setConnectionConfig((prev) => ({
            ...prev,
            connection_verified: savedAgent.config.connection_verified ?? false,
            connection_verified_at:
              savedAgent.config.connection_verified_at ?? null,
            connection_verified_error:
              savedAgent.config.connection_verified_error ?? null,
            benchmark_models_verified:
              savedAgent.config.benchmark_models_verified ?? {},
          }));
          setSavedBenchmarkProvider(connectionConfig.benchmark_provider);
        }

        // Refresh the auto-save snapshot so the next debounced effect run
        // does not re-fire for the state we just persisted.
        if (agent.type === "connection") {
          lastAutoSaveSnapshotRef.current = computeAutoSaveSnapshot(
            connectionUrl,
            connectionHeaders,
            configPayload,
          );
          lastSavedConnectionIdentityRef.current = computeConnectionIdentity(
            connectionUrl,
            connectionHeaders,
          );
        }

        if (!silent) {
          setShowSaveToast(true);
        }
        setSaveCount((n) => n + 1);
        return true;
      } catch (err) {
        reportError("Error saving agent:", err);
        if (!silent) {
          alert(err instanceof Error ? err.message : "Failed to save agent");
        }
        return false;
      } finally {
        setIsSaving(false);
        isSavingRef.current = false;
      }
    };
  }, [
    agent,
    agentUuid,
    systemPrompt,
    sttProvider,
    ttsProvider,
    selectedLLM,
    agentSpeaksFirst,
    maxAssistantTurns,
    messagesPerDay,
    messagesPerDayMaximum,
    knowledgeBaseText,
    knowledgeBaseMaxChars,
    endConversationEnabled,
    dataExtractionFields,
    connectionUrl,
    connectionHeaders,
    connectionConfig,
    backendAccessToken,
  ]);

  // Cmd+S / Ctrl+S saves the agent, same as the header Save button.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "s" || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      e.preventDefault();
      if (isSavingRef.current) return;
      saveRef.current();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Auto-save the benchmarking toggle every time it changes, regardless of
  // verification state. Toggling `supports_benchmark` doesn't change the
  // connection identity (URL + headers), so there's no risk of persisting a
  // configuration the user hasn't re-verified. For initially-unverified
  // agents the debounced auto-save below already covers this; this effect
  // is what lets verified agents persist the toggle without going through
  // the Save button or the re-verify popup.
  const lastAutoSavedBenchmarkRef = useRef<boolean | null | undefined>(
    undefined,
  );
  useEffect(() => {
    if (!agent || agent.type !== "connection") return;
    if (isLoading) return;
    // Skip the initially-unverified path — it already auto-saves config
    // changes (with debounce) and we don't want a double-save race.
    if (initialConnectionVerified === false) {
      lastAutoSavedBenchmarkRef.current = connectionConfig.supports_benchmark;
      return;
    }
    const current = connectionConfig.supports_benchmark;
    // Seed the ref on first run so the initial render doesn't trigger a
    // save of the value we just loaded from the backend.
    if (lastAutoSavedBenchmarkRef.current === undefined) {
      lastAutoSavedBenchmarkRef.current = current;
      return;
    }
    if (lastAutoSavedBenchmarkRef.current === current) return;
    lastAutoSavedBenchmarkRef.current = current;
    if (isSavingRef.current) return;
    saveRef.current({ silent: true });
  }, [
    agent,
    isLoading,
    initialConnectionVerified,
    connectionConfig.supports_benchmark,
  ]);

  // Auto-save changes for initially-unverified connection agents.
  // Intentionally skipped when the agent was already verified at fetch time —
  // those changes only persist after the user re-verifies and confirms.
  useEffect(() => {
    if (!agent || agent.type !== "connection") return;
    if (initialConnectionVerified !== false) return;
    if (isLoading) return;

    const snapshot = computeAutoSaveSnapshot(
      connectionUrl,
      connectionHeaders,
      connectionConfig,
    );
    if (snapshot === lastAutoSaveSnapshotRef.current) return;

    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      if (isSavingRef.current) return;
      saveRef.current({ silent: true });
    }, 800);

    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [
    agent,
    initialConnectionVerified,
    isLoading,
    connectionUrl,
    connectionHeaders,
    connectionConfig,
  ]);

  // Called when an ad-hoc verify in the Connection tab succeeds.
  const handleConnectionVerifySuccess = () => {
    if (initialConnectionVerified === false) {
      // Flush any pending debounce. Defer the actual save to an effect — the
      // verified connectionConfig hasn't been committed to React state yet,
      // so saving synchronously would persist a stale connection_verified=false.
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      setPendingSaveAfterVerify(true);
    } else if (initialConnectionVerified === true) {
      // If the user re-verified the same URL + headers that's already on the
      // backend, there's nothing new to persist — skip the popup so we don't
      // ask them to "save" a no-op.
      const currentIdentity = computeConnectionIdentity(
        connectionUrl,
        connectionHeaders,
      );
      if (currentIdentity === lastSavedConnectionIdentityRef.current) {
        return;
      }
      setSaveAfterVerifyDialogOpen(true);
    }
  };

  // Fires the deferred save once the verified connectionConfig has landed.
  // Declared after the saveRef-updating effect, so by the time this runs
  // saveRef.current already reflects the verified config.
  useEffect(() => {
    if (!pendingSaveAfterVerify) return;
    if (connectionConfig.connection_verified !== true) return;
    setPendingSaveAfterVerify(false);
    saveRef.current();
  }, [pendingSaveAfterVerify, connectionConfig]);

  // Handle name edit dialog open
  const handleOpenEditNameDialog = () => {
    if (agent) {
      setEditedName(agent.name);
      setRenameNameConflictError(null);
      setIsEditNameDialogOpen(true);
    }
  };

  // Handle name save from dialog
  const handleSaveName = async () => {
    if (!agent || !editedName.trim() || editedName.trim() === agent.name) {
      setIsEditNameDialogOpen(false);
      return;
    }

    try {
      setIsSaving(true);
      setRenameNameConflictError(null);
      const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
      if (!backendUrl) {
        throw new Error("BACKEND_URL environment variable is not set");
      }

      const response = await fetch(`${backendUrl}/agents/${agentUuid}`, {
        method: "PUT",
        headers: {
          accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${backendAccessToken}`,
        },
        body: JSON.stringify({
          name: editedName.trim(),
          config: agent.config || {},
        }),
      });

      if (response.status === 401) {
        await signOut({ callbackUrl: loginPathAfterSignOut() });
        return;
      }

      if (!response.ok) {
        const conflict = await readNameConflictMessage(response);
        if (conflict) {
          setRenameNameConflictError(conflict);
          setIsSaving(false);
          return;
        }
        throw new Error("Failed to save agent name");
      }

      // Update local state with new name
      setAgent({ ...agent, name: editedName.trim() });
      setIsEditNameDialogOpen(false);
      setShowSaveToast(true);
    } catch (err) {
      reportError("Error saving agent name:", err);
      alert(err instanceof Error ? err.message : "Failed to save agent name");
    } finally {
      setIsSaving(false);
    }
  };

  // Handle dialog cancel
  const handleCancelEditName = () => {
    setIsEditNameDialogOpen(false);
    setEditedName("");
    setRenameNameConflictError(null);
  };

  // Unsaved benchmark provider dialog: discard changes and switch tab
  const handleDiscardAndSwitchTab = () => {
    setConnectionConfig((prev) => ({
      ...prev,
      benchmark_provider: savedBenchmarkProvider,
    }));
    setUnsavedChangesDialogOpen(false);
    if (pendingTab) {
      performTabSwitch(pendingTab);
      setPendingTab(null);
    }
  };

  // Unsaved benchmark provider dialog: save changes then switch tab
  const handleSaveAndSwitchTab = async () => {
    await saveRef.current();
    setUnsavedChangesDialogOpen(false);
    if (pendingTab) {
      performTabSwitch(pendingTab);
      setPendingTab(null);
    }
  };

  // Auto-dismiss toast after 3 seconds
  useEffect(() => {
    if (showSaveToast) {
      const timer = setTimeout(() => {
        setShowSaveToast(false);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [showSaveToast]);

  // Notify parent of header state changes
  useEffect(() => {
    if (onHeaderStateChange) {
      onHeaderStateChange({
        agentName: agent?.name || "Loading...",
        interactionType: agent?.interaction_type,
        activeTab,
        isLoading,
        hasError: errorCode !== null,
        isSaving,
        onSave: () => saveRef.current(),
        onEditName: handleOpenEditNameDialog,
        onDuplicate: () => setIsDuplicateDialogOpen(true),
        isConnectionUnverified,
        saveCount,
        isVerifying: verify.isVerifying,
        onVerify: handleVerifyClick,
        verifyError: verify.verifyError,
        verifySampleResponse: verify.verifySampleResponse,
        onDismissVerifyError: verify.dismiss,
      });
    }
  }, [
    agent?.name,
    agent?.interaction_type,
    errorCode,
    activeTab,
    isLoading,
    isSaving,
    onHeaderStateChange,
    isConnectionUnverified,
    saveCount,
    verify.isVerifying,
    verify.verifyError,
    verify.verifySampleResponse,
  ]);

  if (errorCode) {
    return <NotFoundState errorCode={errorCode} />;
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex items-center gap-3">
          <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            ></circle>
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            ></path>
          </svg>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <p className="text-base text-red-500 mb-2">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="text-base text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  // The Tests and Evaluations tabs can both start a run or a model comparison,
  // so both get the same agent settings. A passing connection check is recorded
  // here, and turning benchmarking on is persisted by the auto-save effects
  // above for both verified and unverified agents.
  const isConnection = agent?.type === "connection";
  const launcherSettings: AgentRunLauncherSettings = {
    agentUuid,
    agentName: agent?.name ?? "",
    agentType: agent?.type,
    agentNature: agent?.interaction_type ?? "conversation",
    connectionVerified: isConnection
      ? connectionConfig.connection_verified === true
      : undefined,
    supportsBenchmark: isConnection
      ? connectionConfig.supports_benchmark === true
      : undefined,
    benchmarkModelsVerified: isConnection
      ? connectionConfig.benchmark_models_verified
      : undefined,
    benchmarkProvider: isConnection
      ? connectionConfig.benchmark_provider
      : undefined,
    onConnectionVerified: () =>
      setConnectionConfig((prev) => ({
        ...prev,
        connection_verified: true,
        connection_verified_at: new Date().toISOString(),
        connection_verified_error: null,
      })),
    onBenchmarkModelVerified: (modelId, entry) =>
      setConnectionConfig((prev) => ({
        ...prev,
        benchmark_models_verified: {
          ...prev.benchmark_models_verified,
          [modelId]: entry,
        },
      })),
    onGoToConnectionSettings: () => performTabSwitch("connection"),
    onEnableBenchmark: isConnection
      ? (provider: string) =>
          setConnectionConfig((prev) => ({
            ...prev,
            supports_benchmark: true,
            benchmark_provider: provider,
          }))
      : undefined,
  };

  if (!agent) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-base text-muted-foreground">Agent not found</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 md:space-y-6 py-4 md:py-6">
      {/* Agent Header - only shown when not using external header */}
      {!onHeaderStateChange && (
        <div className="flex items-center justify-between gap-3 -mt-2 md:-mt-4">
          <div className="flex items-center gap-2 md:gap-3 min-w-0">
            <Tooltip
              content="Back to agents"
              position="top"
              className="flex-shrink-0"
            >
              <Link
                href="/agents"
                aria-label="Back to agents"
                className="flex items-center justify-center w-8 h-8 rounded-md hover:bg-muted transition-colors cursor-pointer flex-shrink-0"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M15.75 19.5L8.25 12l7.5-7.5"
                  />
                </svg>
              </Link>
            </Tooltip>
            {/* `min-w-0` on the wrapper keeps the name cutting short in a
                narrow header, which it did as the flex child itself. */}
            <Tooltip
              content="Click to edit name"
              position="top"
              className="min-w-0"
            >
              <h1
                className="text-lg md:text-xl font-semibold cursor-pointer hover:opacity-70 transition-opacity truncate"
                onClick={handleOpenEditNameDialog}
              >
                {agent.name}
              </h1>
            </Tooltip>
            <InteractionTypePill
              interactionType={agent.interaction_type}
              className="px-1.5 py-0.5 rounded flex-shrink-0"
            />
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={() => setIsDuplicateDialogOpen(true)}
              className="h-8 md:h-9 px-3 md:px-4 rounded-md text-xs md:text-sm font-medium border border-border bg-background text-foreground hover:bg-accent transition-colors cursor-pointer flex items-center gap-2"
            >
              <CopyIcon className="w-4 h-4" />
              Duplicate
            </button>
            {isConnectionUnverified && (
              <div className="relative">
                <button
                  onClick={handleVerifyClick}
                  disabled={verify.isVerifying}
                  className="h-8 md:h-9 px-3 md:px-4 rounded-md text-xs md:text-sm font-medium bg-yellow-500 text-black hover:bg-yellow-400 transition-colors cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {verify.isVerifying ? (
                    <>
                      <SpinnerIcon className="w-4 h-4 animate-spin" />
                      <span>Verifying...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircleIcon className="w-4 h-4" />
                      <span>Verify</span>
                    </>
                  )}
                </button>
                <VerifyErrorPopover
                  error={verify.verifyError}
                  sampleResponse={verify.verifySampleResponse}
                  onDismiss={verify.dismiss}
                />
              </div>
            )}
            <button
              onClick={() => saveRef.current()}
              disabled={isSaving}
              className="h-8 md:h-9 px-4 md:px-6 rounded-md text-xs md:text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {isSaving ? (
                <SpinnerIcon className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <SaveIcon className="w-4 h-4" />
                  Save
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Tabs Navigation */}
      <div
        className="hide-scrollbar flex items-center gap-3 md:gap-4 lg:gap-6 border-b border-border overflow-x-auto -mx-4 md:mx-0 px-4 md:px-0"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        {(agent.type === "connection" ? connectionTabs : calibrateTabs)
          .filter((tab) => tab !== "runs" || hasRuns !== false)
          .map((tab) => (
            <button
              key={tab}
              data-tour={`agent-tab-${tab}`}
              onClick={() => handleTabChange(tab)}
              className={`pb-3 px-1 text-sm md:text-base font-medium transition-colors cursor-pointer whitespace-nowrap flex-shrink-0 ${
                activeTab === tab
                  ? "text-foreground border-b-2 border-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {tabLabels[tab]}
            </button>
          ))}
      </div>

      {/* Tab Content Container — the outer wrapper's `space-y` already sets
          the gap below the tab bar, so no extra top padding here. pb clears
          the fixed "Talk to us" FAB so it never overlaps the end of the page
          content (e.g. the connection format docs). */}
      <div className="pb-24">
        {/* Connection Tab Content */}
        {agent.type === "connection" && shouldRenderTab("connection") && (
          <div className={activeTab === "connection" ? undefined : "hidden"}>
            <AgentConnectionTabContent
              agentUuid={agentUuid}
              agentNature={agent.interaction_type ?? "conversation"}
              agentUrl={connectionUrl}
              onAgentUrlChange={setConnectionUrl}
              agentHeaders={connectionHeaders}
              onAgentHeadersChange={setConnectionHeaders}
              connectionConfig={connectionConfig}
              onConnectionConfigChange={setConnectionConfig}
              onSave={async () => {
                await saveRef.current();
              }}
              isSaving={isSaving}
              onVerificationSuccess={handleConnectionVerifySuccess}
            />
          </div>
        )}

        {/* Agent Tab Content */}
        {agent.type !== "connection" && shouldRenderTab("agent") && (
          <div className={activeTab === "agent" ? undefined : "hidden"}>
            <AgentTabContent
              systemPrompt={systemPrompt}
              setSystemPrompt={setSystemPrompt}
              sttProvider={sttProvider}
              setSttProvider={setSttProvider}
              ttsProvider={ttsProvider}
              setTtsProvider={setTtsProvider}
              selectedLLM={
                selectedLLM && resolveSavedModel(selectedLLM.id, llmProviders)
              }
              setSelectedLLM={setSelectedLLM}
            />
          </div>
        )}

        {/* Tools Tab Content */}
        {shouldRenderTab("tools") && (
          <div className={activeTab === "tools" ? undefined : "hidden"}>
            <ToolsTabContent
              agentUuid={agentUuid}
              agentTools={agentTools}
              setAgentTools={setAgentTools}
              agentToolsLoading={agentToolsLoading}
              agentToolsError={agentToolsError}
              allTools={allTools}
              allToolsLoading={allToolsLoading}
              endConversationEnabled={endConversationEnabled}
              setEndConversationEnabled={setEndConversationEnabled}
            />
          </div>
        )}

        {/* Knowledge Base Tab Content */}
        {agent.type !== "connection" && shouldRenderTab("knowledge-base") && (
          <div
            className={activeTab === "knowledge-base" ? undefined : "hidden"}
          >
            <KnowledgeBaseTabContent
              text={knowledgeBaseText}
              onTextChange={setKnowledgeBaseText}
              maxChars={knowledgeBaseMaxChars}
              isBasicAgent={agent.interaction_type === "general"}
            />
          </div>
        )}

        {/* Data Extraction Tab Content */}
        {/* TODO: temporarily disabled — extraction UI removed for now
        {activeTab === "data-extraction" && (
          <DataExtractionTabContent
            agentUuid={agentUuid}
            dataExtractionFields={dataExtractionFields}
            setDataExtractionFields={setDataExtractionFields}
            dataExtractionFieldsLoading={dataExtractionFieldsLoading}
            dataExtractionFieldsError={dataExtractionFieldsError}
            saveRef={saveRef}
          />
        )}
        */}

        {/* Tests Tab Content */}
        {shouldRenderTab("tests") && (
          <div className={activeTab === "tests" ? undefined : "hidden"}>
            <TestsTabContent
              // Adding traces to tests creates tests linked to this agent. The
              // Tests tab loads its list once, so remount it to pick them up.
              key={testsReloadKey}
              {...launcherSettings}
              isActive={activeTab === "tests"}
              agentDefaultInputs={
                agent.type === "connection"
                  ? connectionConfig.default_inputs
                  : undefined
              }
              agentDefaultInputTypes={
                agent.type === "connection"
                  ? connectionConfig.default_input_types
                  : undefined
              }
              onRunStarted={() => {
                markHasRuns();
                setRunsReloadKey((k) => k + 1);
              }}
              // Closing the run window lands on Evaluations, where that run is
              // listed, rather than back on the tests that started it.
              onRunWindowClosed={() => {
                markHasRuns();
                setRunsReloadKey((k) => k + 1);
                performTabSwitch("runs");
              }}
              onAgentDefaultsAttached={() =>
                setEvaluatorsReloadKey((k) => k + 1)
              }
            />
          </div>
        )}

        {/* Runs Tab Content */}
        {hasRuns !== false && shouldRenderTab("runs") && (
          <div className={activeTab === "runs" ? undefined : "hidden"}>
            <RunsTabContent
              key={runsReloadKey}
              {...launcherSettings}
              isActive={activeTab === "runs"}
            />
          </div>
        )}

        {/* Traces Tab Content */}
        {shouldRenderTab("monitoring") && (
          <div className={activeTab === "monitoring" ? undefined : "hidden"}>
            <TracesTabContent
              agentUuid={agentUuid}
              agentNature={agent.interaction_type ?? "conversation"}
              traceScoring={traceScoring}
              onGoToEvaluators={() => performTabSwitch("evaluators")}
              onGoToSettings={() => {
                performTabSwitch("settings");
                setHighlightMessagesPerDay((n) => n + 1);
              }}
              isActive={activeTab === "monitoring"}
              onTestsCreated={() => setTestsReloadKey((k) => k + 1)}
              onAgentDefaultsAttached={() =>
                setEvaluatorsReloadKey((k) => k + 1)
              }
            />
          </div>
        )}

        {/* Evaluators Tab Content */}
        {shouldRenderTab("evaluators") && (
          <div className={activeTab === "evaluators" ? undefined : "hidden"}>
            <EvaluatorsTabContent
              traceScoringOn={traceScoring.enabled}
              isActive={activeTab === "evaluators"}
              key={evaluatorsReloadKey}
              agentUuid={agentUuid}
              agentName={agent.name}
              agentNature={agent.interaction_type ?? "conversation"}
            />
          </div>
        )}

        {/* Settings Tab Content - commented out to hide the tab */}
        {shouldRenderTab("settings") && (
          <div className={activeTab === "settings" ? undefined : "hidden"}>
            <SettingsTabContent
              agentSpeaksFirst={agentSpeaksFirst}
              setAgentSpeaksFirst={setAgentSpeaksFirst}
              maxAssistantTurns={maxAssistantTurns}
              setMaxAssistantTurns={setMaxAssistantTurns}
              traceScoring={traceScoring}
              messagesPerDay={shownMessagesPerDay}
              setMessagesPerDay={setMessagesPerDay}
              messagesPerDayMaximum={messagesPerDayMaximum}
              onGoToEvaluators={() => performTabSwitch("evaluators")}
              highlightMessagesPerDay={highlightMessagesPerDay}
            />
          </div>
        )}
      </div>

      {/* Duplicate Agent Dialog */}
      {isDuplicateDialogOpen && (
        <DuplicateAgentDialog
          agentUuid={agentUuid}
          agentName={agent.name}
          interactionType={agent.interaction_type}
          onClose={() => setIsDuplicateDialogOpen(false)}
          onDuplicated={(newAgentUuid) =>
            router.push(`/agents/${newAgentUuid}`)
          }
          // The copy is made from the agent stored on the server, so save what
          // is on screen first, and say why when that save cannot happen.
          onBeforeDuplicate={async () => {
            const over =
              agent.type === "connection"
                ? 0
                : knowledgeBaseOverBy(knowledgeBaseText, knowledgeBaseMaxChars);
            if (over > 0) return knowledgeBaseTooLongToDuplicate(over);
            return saveRef.current({ silent: true });
          }}
        />
      )}

      {/* Edit Name Dialog */}
      {isEditNameDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={handleCancelEditName}
        >
          <div
            className="bg-background border border-border rounded-xl p-5 md:p-6 max-w-md w-full shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base md:text-lg font-semibold mb-3 md:mb-4">
              Edit Agent Name
            </h2>
            <input
              type="text"
              value={editedName}
              onChange={(e) => {
                setEditedName(e.target.value);
                if (renameNameConflictError) {
                  setRenameNameConflictError(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  handleSaveName();
                } else if (e.key === "Escape") {
                  handleCancelEditName();
                }
              }}
              className={`w-full h-9 md:h-10 px-3 rounded-md text-sm border bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent ${
                renameNameConflictError
                  ? "border-red-500 mb-1"
                  : "border-border mb-4"
              }`}
              maxLength={50}
              autoFocus
            />
            {renameNameConflictError && (
              <p className="text-sm text-red-500 mb-4">
                {renameNameConflictError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2 md:gap-3">
              <button
                onClick={handleCancelEditName}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveName}
                disabled={!editedName.trim()}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unsaved Benchmark Provider Changes Dialog */}
      {unsavedChangesDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => {
            setUnsavedChangesDialogOpen(false);
            setPendingTab(null);
          }}
        >
          <div
            className="bg-background border border-border rounded-xl p-5 md:p-6 max-w-md w-full shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base md:text-lg font-semibold mb-2">
              Unsaved changes
            </h2>
            <p className="text-sm md:text-base text-muted-foreground mb-5 md:mb-6">
              You have unsaved changes to the benchmark provider. Would you like
              to save before switching tabs?
            </p>
            <div className="flex items-center justify-end gap-2 md:gap-3">
              <button
                onClick={handleDiscardAndSwitchTab}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer"
              >
                Discard
              </button>
              <button
                onClick={handleSaveAndSwitchTab}
                disabled={isSaving}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {isSaving && (
                  <svg
                    className="w-4 h-4 animate-spin"
                    fill="none"
                    viewBox="0 0 24 24"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    ></circle>
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                    ></path>
                  </svg>
                )}
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Save-After-Verify Confirmation Dialog */}
      {saveAfterVerifyDialogOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          onClick={() => setSaveAfterVerifyDialogOpen(false)}
        >
          <div
            className="bg-background border border-border rounded-xl p-5 md:p-6 max-w-md w-full shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-base md:text-lg font-semibold mb-2">
              Save new configuration?
            </h2>
            <p className="text-sm md:text-base text-muted-foreground mb-5 md:mb-6">
              Your new agent connection has been verified successfully. Would
              you like to save this new configuration?
            </p>
            <div className="flex items-center justify-end gap-2 md:gap-3">
              <button
                onClick={() => setSaveAfterVerifyDialogOpen(false)}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer"
              >
                Not now
              </button>
              <button
                onClick={async () => {
                  await saveRef.current();
                  setSaveAfterVerifyDialogOpen(false);
                }}
                disabled={isSaving}
                className="h-9 md:h-10 px-4 rounded-md text-xs md:text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {isSaving && <SpinnerIcon className="w-4 h-4 animate-spin" />}
                {isSaving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Success Toast */}
      {showSaveToast && (
        <div className="fixed top-16 right-6 z-50 animate-in slide-in-from-top-4 fade-in duration-300">
          <div className="flex items-center gap-3 bg-foreground text-background px-4 py-3 rounded-lg shadow-lg">
            <svg
              className="w-5 h-5 text-green-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span className="text-sm font-medium">Saved successfully</span>
            <button
              onClick={() => setShowSaveToast(false)}
              className="ml-2 hover:opacity-70 transition-opacity cursor-pointer"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>
      )}

      <VerifyRequestPreviewDialog
        agentNature={agent.interaction_type ?? "conversation"}
        open={verifyDialogOpen}
        onClose={() => setVerifyDialogOpen(false)}
        onConfirm={handleVerifyConfirm}
        initialInputs={connectionConfig.default_inputs}
        initialInputTypes={connectionConfig.default_input_types}
        isVerifying={verify.isVerifying}
        verifyError={verify.verifyError}
        verifySampleResponse={verify.verifySampleResponse}
      />
    </div>
  );
}
