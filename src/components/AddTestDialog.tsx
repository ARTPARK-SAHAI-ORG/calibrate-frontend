"use client";
import { PendingToolCallEvaluatorCard } from "@/components/human-labelling/PendingToolCallEvaluatorCard";
import { reportError } from "@/lib/reportError";
import { Tooltip } from "@/components/Tooltip";

import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { signOut } from "next-auth/react";
import { loginPathAfterSignOut } from "@/lib/postLoginRedirect";
import { useAccessToken, useDialogNavKeys } from "@/hooks";
import { getDefaultHeaders, unwrapList } from "@/lib/api";
import {
  DEFAULT_LLM_GENERAL_SLUG,
  isDefaultLLMNextReplyEvaluator,
  matchesDefaultSlug,
} from "@/lib/defaultEvaluators";
import { DialogNavRow, showsDialogNav } from "@/components/ui";
import { ViewItemButton } from "@/components/human-labelling/unsavedCloseGuard";
import {
  MetadataFieldsEditor,
  metadataRowErrors,
  type MetadataRow,
  rowsToMetadata,
} from "@/components/human-labelling/MetadataFieldsEditor";
import { TestTypePicker, type TestTab } from "./TestTypePicker";
import { isDefaultEvaluator, isOwnedEvaluator } from "@/lib/evaluatorApi";
import {
  ToolPicker,
  AvailableTool,
  getToolParams,
} from "@/components/ToolPicker";
import { OpenToolButton } from "@/components/tools/OpenToolButton";
import { applyToolEditToMessages } from "@/lib/toolEditsInForm";
import { CreateToolFlow } from "@/components/tools/CreateToolFlow";
import { evaluatorFitsItem } from "@/lib/labellingItem";
import {
  ACTUAL_CALL_ID_PREFIX,
  DEFAULT_STRUCTURED_RESPONSE,
  DEFAULT_WEBHOOK_RESPONSE,
  EXPECTED_TOOL_CALLS_HELP,
  actualToolCallsStart,
  argumentRows,
  hasArgumentGroups,
  gradedAnswerStart,
  paramsToArgs,
  typeArguments,
} from "@/components/human-labelling/itemConversation";
import {
  ToolCallExpectationsEditor,
  selectedToolsHaveInvalidParams,
  selectedToolsToCalls,
  toolCallsToSelectedTools,
  useToolCallExpectations,
  type ExpectedToolCall,
} from "@/components/ToolCallExpectationsEditor";
import { attachToolsToAgent } from "@/lib/agentTools";
import { toast } from "sonner";
import { INBUILT_TOOLS } from "@/constants/inbuilt-tools";
import { useHideFloatingButton } from "@/components/AppLayout";
import {
  formatTurnTimestamp,
  ResizeHandle,
} from "@/components/test-results/shared";
import { useSavedColumnWidth } from "@/hooks/useSavedColumnWidth";
import { MessageFile } from "@/components/MessageFile";
import {
  filePlaceholder,
  readTurnExtras,
  type TurnFile,
} from "@/lib/messageVersions";
import {
  CustomFieldsEditor,
  deriveInputs,
  seedInputRows,
  type InputRow,
  type InputFieldType,
} from "@/components/CustomFieldsEditor";
import { RobotIcon, ToolIcon } from "@/components/icons";
import { CloseIcon } from "@/components/icons";
import {
  ConfirmCancel,
  TAKEN_MESSAGE,
} from "@/components/human-labelling/TextVersionsEditor";
import { CreateEvaluatorFlow } from "@/components/evaluators/CreateEvaluatorFlow";
import { sampleTest } from "@/lib/testSamples";
import { EvaluatorPreviewModal } from "@/components/evaluators/EvaluatorPreviewModal";
import { CheckboxInput } from "@/components/ui/SelectCheckbox";
import {
  AttachedFile,
  AttachFileButton,
  AttachFileError,
  UploadingFile,
  type UploadItemFile,
} from "@/components/human-labelling/ItemFileControls";
import { itemFileProblem, uploadFailedMessage } from "@/lib/itemFiles";

const RESPONSE_PLACEHOLDER = `// any valid JSON value\n${DEFAULT_WEBHOOK_RESPONSE}`;

type ChatTurn = { id: string; role: string };
const chatCallId = (m: ChatTurn) => (m.role === "tool_call" ? m.id : undefined);
const isChatResponse = (m: ChatTurn) => m.role === "tool_response";

// The same rule the labelling item save uses to pick `actual_tool_calls`.
const chatActualCallsStart = (messages: ChatTurn[]) =>
  actualToolCallsStart(messages, chatCallId, isChatResponse);

let newCallCounter = 0;

// A file stands on its own, but versions are other forms of a text, so a
// message with versions still needs one.
const needsText = (m: {
  content: string;
  file?: TurnFile;
  versions?: Record<string, string>;
}) => !m.content.trim() && (!m.file || !!m.versions);

export type TestConfig = {
  /** Absent for a general test — see `input` below instead. */
  history?: Array<{
    role: "assistant" | "user" | "tool";
    content?: string;
    tool_calls?: Array<{
      id: string;
      function: {
        name: string;
        arguments: string;
      };
      type: "function";
    }>;
    tool_call_id?: string;
    /** Optional per-turn timestamp. Round-tripped opaquely through the
     * dialog so bulk-uploaded labelling items don't lose timestamps when
     * edited. The dialog never asks the user to set this. */
    created_at?: string;
    /** Display name for this turn's text, shown in place of the role name. */
    label?: string;
    /** Other forms of the same text, keyed by the name shown above each. */
    versions?: Record<string, string>;
    /** The image, video or voice note sent with this turn. */
    file?: TurnFile;
  }>;
  /** A general test has no conversation history — just this plain input string. */
  input?: string;
  evaluation: {
    type: "tool_call" | "response" | "conversation" | "general";
    tool_calls?: ExpectedToolCall[];
    criteria?: string;
  };
  inputs?: Record<string, unknown>;
};

// Evaluator type for the conversation tab — picker is filtered to this.
const CONVERSATION_EVALUATOR_TYPE = "conversation";

export type EvaluatorVariableDef = {
  name: string;
  description?: string;
  default?: string;
};

// Hydrated evaluator row as returned by GET /tests/{uuid}.evaluators[]
// (`uuid` is the evaluator's id; we expose it as `evaluator_uuid` to match the
// write-side EvaluatorRef shape on POST/PUT bodies)
export type AttachedEvaluatorInit = {
  evaluator_uuid: string;
  name: string;
  description?: string | null;
  slug: string | null;
  variables: EvaluatorVariableDef[];
  variable_values?: Record<string, string> | null;
  evaluator_type?: string;
};

export type EvaluatorRefPayload = {
  evaluator_uuid: string;
  variable_values?: Record<string, string>;
};

type AttachedEvaluator = {
  evaluator_uuid: string;
  name: string;
  description?: string;
  slug: string | null;
  variables: EvaluatorVariableDef[];
  variable_values: Record<string, string>;
  evaluator_type?: string;
};

type LLMEvaluatorOption = {
  uuid: string;
  name: string;
  description?: string;
  slug: string | null;
  /** Origin slug of a per-org default fork (forks null out `slug`). */
  source_default_slug?: string | null;
  /** True for org default (forked seed) evaluators — the default/custom marker. */
  is_default?: boolean;
  variables: EvaluatorVariableDef[];
  /** "llm" for next-reply tab, "conversation" for conversation tab. */
  evaluator_type?: string;
};

type AddTestDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  isEditing: boolean;
  isLoading: boolean;
  isCreating: boolean;
  createError: string | null;
  /** Duplicate-name 409 message rendered inline next to the name input. */
  nameError?: string | null;
  testName: string;
  setTestName: (name: string) => void;
  /**
   * Optional free-form description for a labelling item. Shown only when
   * `mode === "labelItem"` (LLM / simulation item creation & edit).
   */
  itemDescription?: string;
  setItemDescription?: (description: string) => void;
  itemMetadata?: MetadataRow[];
  setItemMetadata?: (rows: MetadataRow[]) => void;
  validationAttempted: boolean;
  onSubmit: (
    config: TestConfig,
    evaluators: EvaluatorRefPayload[],
    options?: { runAfterSave?: boolean },
  ) => void;
  initialTab?: "next-reply" | "tool-invocation" | "conversation";
  /** The agent these tests belong to, when the dialog was opened from its
   * own Tests tab. A tool written here is added to that agent as well as to
   * the workspace. Absent on the standalone tests page, where there is no
   * one agent to add it to. */
  agentUuid?: string;
  initialConfig?: TestConfig;
  initialEvaluators?: AttachedEvaluatorInit[];
  /**
   * UUIDs of the evaluators currently attached to this agent. Used to seed a
   * NEW test's evaluators from the agent's connected evaluators (filtered to
   * the tab's type: `llm` for next-reply, `conversation` for conversation).
   * Ignored when editing.
   */
  agentEvaluatorUuids?: string[];
  /**
   * The connected agent's custom fields (`config.default_inputs`). When set,
   * the "Custom inputs" section shows those fields with their defaults so the
   * user can override a value for this test case only. Leave unset (e.g. the
   * standalone Tests page, or a build agent) to hide the section entirely.
   */
  agentDefaultInputs?: Record<string, unknown>;
  /**
   * Field-type map for the agent's custom fields (`config.default_input_types`).
   * Lets a number field with an empty default still validate as a number when
   * overridden per test case.
   */
  agentDefaultInputTypes?: Record<string, InputFieldType>;
  /**
   * True while the parent is still loading `agentEvaluatorUuids`. When set, a
   * new test's evaluator seeding waits for the list rather than seeding off an
   * empty one. Callers with no agent context leave this unset.
   */
  agentEvaluatorsPending?: boolean;
  /**
   * "test" (default) — original behaviour with Next reply / Tool invocation
   * tabs and "Test" labels.
   * "labelItem" — used by the human-alignment task page. Hides the tabs
   * (always next-reply view), and rewords any user-visible "Test" copy to
   * "Item". The caller is responsible for hooking onSubmit up to the
   * labelling-items API.
   */
  mode?: "test" | "labelItem";
  /**
   * If true, the last message in the conversation is allowed to be from the
   * agent (or a tool call). Used for simulation labelling items, where the
   * conversation is a static transcript rather than a prompt awaiting a reply.
   */
  allowAgentLastMessage?: boolean;
  /**
   * If true, REQUIRE the last message to be from the agent (assistant).
   * Used for LLM labelling items, where the trailing assistant turn is the
   * `agent_response` being judged. Takes precedence over `allowAgentLastMessage`.
   */
  requireAssistantLastMessage?: boolean;
  /** The item being edited stores an empty tool call list, which keeps it a
   * tool-call item on save. */
  storesEmptyToolCallList?: boolean;
  /**
   * When true, the footer shows an extra "Run test" button next to the
   * primary Save action. Only offered in the default `mode === "test"` flow.
   * Set by the agent Tests tab (runs against that agent) and the standalone
   * tests page (which opens an agent picker first); labelling-item callers
   * leave it unset.
   *
   * Run semantics (Save and Run stay separate actions):
   * - Editing with NO unsaved edits → runs the already-saved test directly
   *   via `onRun` (no save).
   * - Editing WITH unsaved edits → prompts: "Save and run" (saves via
   *   `onSubmit({ runAfterSave: true })` then runs) or "Discard and run"
   *   (runs the saved version via `onRun`, dropping the edits).
   * - Creating → there's no saved version, so it always creates and runs via
   *   `onSubmit({ runAfterSave: true })`.
   */
  showRunAfterSave?: boolean;
  /**
   * Runs the currently-saved test without saving the form. Used for the
   * "run directly" and "discard and run" paths above. The parent is
   * responsible for closing this dialog and opening its runner. Required
   * (alongside `showRunAfterSave`) for the run button to fully work when
   * editing; create-only contexts may omit it.
   */
  onRun?: () => void;
  /**
   * The connected agent's nature: "conversation" (default, has an ongoing
   * back-and-forth) or "general" (takes one input, produces one output — no
   * conversation, so the Conversation test type is hidden; the "LLM
   * response" type stays, with a plain-input screen instead of the
   * conversation builder).
   */
  agentNature?: "conversation" | "general";
  /**
   * Step to the previous / next test in the list behind this dialog. Given
   * together with `position`, they draw the arrows and the "3 of 41" count
   * at the top of the dialog. Unsaved edits are guarded the same way closing
   * is: the discard prompt comes first, and the step only happens on Discard.
   */
  onPrev?: () => void;
  onNext?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  position?: { index: number; total: number };
  /** Opens the same item in the item view window, behind the same discard
   * prompt. No button when left out. */
  onView?: () => void;
  /** Stores a file picked for a message. Given only by the labelling task
   * page; without it a message's file can be seen but not added or removed. */
  uploadFile?: UploadItemFile;
};

export function AddTestDialog({
  isOpen,
  onClose,
  isEditing,
  isLoading,
  isCreating,
  createError,
  nameError,
  testName,
  setTestName,
  itemDescription,
  setItemDescription,
  itemMetadata,
  setItemMetadata,
  validationAttempted,
  onSubmit,
  initialTab,
  agentUuid,
  initialConfig,
  initialEvaluators,
  agentEvaluatorUuids,
  agentDefaultInputs,
  agentDefaultInputTypes,
  agentEvaluatorsPending,
  mode = "test",
  allowAgentLastMessage = false,
  requireAssistantLastMessage = false,
  storesEmptyToolCallList = false,
  showRunAfterSave = false,
  onRun,
  agentNature = "conversation",
  onPrev,
  onNext,
  hasPrev,
  hasNext,
  position,
  onView,
  uploadFile,
}: AddTestDialogProps) {
  // Hide the floating "Talk to Us" button when this dialog is open
  useHideFloatingButton(isOpen);

  const isLabelItem = mode === "labelItem";
  // The form on the left and the evaluators or custom inputs on the right can
  // be dragged wider or narrower; the conversation takes what is left. Saved
  // per kind of form, so a test and a labelling item keep their own widths.
  const widthKey = isLabelItem ? "calibrate:label-item-form" : "calibrate:test-form";
  const leftColumn = useSavedColumnWidth(
    `${widthKey}-left-width`,
    isLabelItem ? 35 : 45,
    20,
    50,
    "left",
  );
  const rightColumn = useSavedColumnWidth(
    `${widthKey}-right-width`,
    25,
    15,
    40,
  );
  // The conversation keeps at least a quarter of the row.
  const sideColumnPercent = Math.min(
    rightColumn.percent,
    75 - leftColumn.percent,
  );
  // Only an llm item is judged on a tool call, so only it has an answer key.
  const showsExpectedToolCalls = isLabelItem && requireAssistantLastMessage;
  const itemNoun = isLabelItem ? "item" : "test";
  const ItemNoun = isLabelItem ? "Item" : "Test";

  const backendAccessToken = useAccessToken();
  // A general agent has no conversation test type, so a tab of "conversation"
  // is never valid for one — fall back to "next-reply" instead.
  const resolveTab = useCallback(
    (tab: TestTab | undefined): TestTab => {
      if (tab === "conversation" && agentNature === "general")
        return "next-reply";
      return tab || "next-reply";
    },
    [agentNature],
  );
  // A general agent's next-reply test is judged by output-type evaluators
  // (llm-general) instead of the conversational reply evaluator (llm).
  // A test already saved as `general` stays general however it was opened —
  // the standalone /tests page has no agent, so it cannot pass agentNature,
  // and without this an existing general test would open in the conversation
  // editor and be saved back as a `response` test.
  const isGeneralTest =
    agentNature === "general" ||
    initialConfig?.evaluation?.type === "general" ||
    typeof initialConfig?.input === "string";
  const nextReplyEvaluatorType = isGeneralTest ? "llm-general" : "llm";
  const [activeTab, setActiveTab] = useState<TestTab>(
    isLabelItem ? "next-reply" : resolveTab(initialTab),
  );
  // Tabs that pair the conversation history with attached evaluators (vs. the
  // tool-invocation tab, which uses a tool picker instead). Used to gate the
  // shared evaluator-related UI and validation paths below.
  const isEvaluatorTab =
    activeTab === "next-reply" || activeTab === "conversation";
  // A general agent's "Agent Response" tab has no conversation history — it's
  // a single plain-text input instead of the multi-turn message builder.
  const isGeneralOutputTab = isGeneralTest && activeTab === "next-reply";
  // A general agent has no conversation on EITHER authoring tab: both the
  // "Agent Response" and "Tool call" tests are written as one plain input.
  // The test type is unaffected — a tool call test stays `tool_call`, it
  // just stores `input` instead of `history`.
  const usesPlainInput =
    isGeneralTest &&
    (activeTab === "next-reply" || activeTab === "tool-invocation");

  // Two-phase create flow: when creating a brand-new test we first show a
  // centred type picker (the same three boxes as the bulk-upload modal),
  // then animate into the full editor. Editing (type is immutable),
  // labelItem mode, and duplicating (the type is inherited via `initialTab`)
  // all skip the intro entirely. `typeChosen` gates which phase renders;
  // `editorEntered` drives the entrance transition once chosen.
  const showTypeIntroFlow = !isLabelItem && !isEditing && !initialTab;
  const [typeChosen, setTypeChosen] = useState<boolean>(!showTypeIntroFlow);
  const [editorEntered, setEditorEntered] =
    useState<boolean>(!showTypeIntroFlow);

  // Reset the phase whenever the dialog (re)opens so a fresh create always
  // starts on the picker and an edit always lands straight in the editor.
  useEffect(() => {
    if (!isOpen) return;
    const skipIntro = isLabelItem || isEditing || !!initialTab;
    setTypeChosen(skipIntro);
    setEditorEntered(skipIntro);
  }, [isOpen, isLabelItem, isEditing, initialTab]);

  // Drive the editor's scale/opacity entrance on the frame after the type is
  // chosen, so the swap from the intro picker reads as an animation.
  useEffect(() => {
    if (!typeChosen) {
      setEditorEntered(false);
      return;
    }
    if (editorEntered) return;
    const raf = requestAnimationFrame(() => setEditorEntered(true));
    return () => cancelAnimationFrame(raf);
  }, [typeChosen, editorEntered]);

  // Pick a type from the intro picker and slide into the full editor.
  const chooseTestType = (tab: TestTab) => {
    setActiveTab(tab);
    setTypeChosen(true);
  };

  // A test written from scratch opens with a worked example already in the
  // boxes — the same clinic example the type picker just showed — so the
  // reader edits one rather than filling an empty form. Editing, duplicating
  // and labelling items all bring their own content, so they are left alone,
  // and so is any caller that asked for a transcript of its own shape.
  const prefillsSample =
    !isLabelItem &&
    !isEditing &&
    !initialConfig &&
    !allowAgentLastMessage &&
    !requireAssistantLastMessage;

  // Available tools state - declared early so it's available for initialConfig parsing
  const [createToolOpen, setCreateToolOpen] = useState(false);
  // Same flow, opened from "Agent tool call" in the conversation history's
  // add-message menu instead of the "Tools to test" header.
  const [createConversationToolOpen, setCreateConversationToolOpen] =
    useState(false);
  const [availableTools, setAvailableTools] = useState<AvailableTool[]>([]);
  const [availableToolsLoading, setAvailableToolsLoading] = useState(false);
  const toolExpectations = useToolCallExpectations();
  const { selectedTools, setSelectedTools, addToolFromSelection } =
    toolExpectations;

  // Optional per-test custom inputs that override the agent's default_inputs.
  // Rows are seeded from the agent's fields (locked name/type); the user edits
  // the value or deletes a row to drop an override.
  const [inputRows, setInputRows] = useState<InputRow[]>([]);
  const { inputs: validInputs, errors: inputErrors } = useMemo(
    () => deriveInputs(inputRows),
    [inputRows],
  );
  // Only the values that actually differ from the agent's default count as an
  // override; unchanged fields are not written to config.inputs.
  const overrideInputs = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(validInputs)) {
      if (JSON.stringify(value) !== JSON.stringify(agentDefaultInputs?.[key])) {
        out[key] = value;
      }
    }
    return out;
  }, [validInputs, agentDefaultInputs]);
  // When the agent has custom fields, the dialog grows a dedicated third
  // column for them so they are not crammed under the form.
  const hasCustomInputs = inputRows.length > 0;

  // Update active tab when initialTab changes (when opening an existing test)
  useEffect(() => {
    if (initialTab) {
      setActiveTab(resolveTab(initialTab));
    }
  }, [initialTab, resolveTab]);

  // Track if tools have been fetched (even if the result is empty)
  const [toolsFetched, setToolsFetched] = useState(false);

  // Latest agent-default props, read through refs so their object identity
  // changing on a parent re-render never re-triggers the seed effect below
  // (which would wipe a user's in-progress overrides).
  const agentDefaultInputsRef = useRef(agentDefaultInputs);
  const agentDefaultInputTypesRef = useRef(agentDefaultInputTypes);
  useEffect(() => {
    agentDefaultInputsRef.current = agentDefaultInputs;
    agentDefaultInputTypesRef.current = agentDefaultInputTypes;
  }, [agentDefaultInputs, agentDefaultInputTypes]);

  // Seed custom-input rows when the dialog opens, and again if the edited
  // test's config loads in afterwards (the parent opens first, then fetches).
  // Only these two triggers re-seed; the agent-default identities do not, so a
  // parent re-render cannot reset edits mid-entry.
  useEffect(() => {
    if (!isOpen) return;
    setInputRows(
      seedInputRows(
        {
          ...(agentDefaultInputsRef.current ?? {}),
          ...(initialConfig?.inputs ?? {}),
        },
        agentDefaultInputTypesRef.current,
      ),
    );
  }, [isOpen, initialConfig]);

  // The fill below reads the tool list through this, so saving or creating a
  // tool (which replaces the list) does not refill the form and wipe edits.
  const availableToolsRef = useRef(availableTools);
  useEffect(() => {
    availableToolsRef.current = availableTools;
  }, [availableTools]);

  // Populate fields from initialConfig when editing an existing test
  // Wait for tools fetch to complete so we can properly determine tool types
  useEffect(() => {
    if (initialConfig && toolsFetched) {
      const availableTools = availableToolsRef.current;
      // Parse history and convert to chatMessages format
      if (initialConfig.history && initialConfig.history.length > 0) {
        const messages: Array<{
          id: string;
          role: "agent" | "user" | "tool_call" | "tool_response";
          content: string;
          toolName?: string;
          toolId?: string;
          toolParams?: Array<{ name: string; value: string; group?: string }>;
          isWebhook?: boolean;
          isInbuilt?: boolean;
          isStored?: boolean;
          linkedToolCallId?: string;
          createdAt?: string;
          label?: string;
          versions?: Record<string, string>;
          file?: TurnFile;
        }> = [];

        // Track tool call IDs for linking tool responses
        const toolCallIds: string[] = [];

        initialConfig.history.forEach((historyItem, index) => {
          const createdAt =
            typeof historyItem.created_at === "string"
              ? historyItem.created_at
              : undefined;
          if (historyItem.role === "assistant") {
            if (historyItem.tool_calls && historyItem.tool_calls.length > 0) {
              // This is a tool call message
              const toolCall = historyItem.tool_calls[0];
              let parsedArgs: Record<string, any> = {};
              try {
                parsedArgs = JSON.parse(toolCall.function.arguments);
              } catch {
                parsedArgs = {};
              }

              const toolCallId = toolCall.id || `tool-${index}`;
              toolCallIds.push(toolCallId);

              // Look up the tool by name to check its actual config type
              const tool = availableTools.find(
                (t) => t.name === toolCall.function.name,
              );
              // An item's saved call is laid out the way restoreToolCalls
              // reads it back, even when its tool is gone from the workspace.
              const isWebhook =
                tool?.config?.type === "webhook" ||
                (isLabelItem && hasArgumentGroups(parsedArgs));
              const isInbuilt = !!INBUILT_TOOLS.find(
                (t) =>
                  t.id === toolCall.function.name ||
                  t.name === toolCall.function.name,
              );

              const toolParams = argumentRows(parsedArgs, isWebhook);

              messages.push({
                id: toolCallId,
                role: "tool_call",
                content: "",
                toolId: toolCall.id,
                toolName: toolCall.function.name,
                toolParams,
                isWebhook,
                isInbuilt,
                isStored: true,
                ...(createdAt ? { createdAt } : {}),
              });
            } else {
              // Regular assistant message
              messages.push({
                id: `msg-${index}`,
                role: "agent",
                content: historyItem.content || "",
                ...(createdAt ? { createdAt } : {}),
                ...readTurnExtras(historyItem),
              });
            }
          } else if (historyItem.role === "user") {
            messages.push({
              id: `msg-${index}`,
              role: "user",
              content: historyItem.content || "",
              ...(createdAt ? { createdAt } : {}),
              ...readTurnExtras(historyItem),
            });
          } else if (historyItem.role === "tool" && historyItem.content) {
            // Tool response message - link to the tool call
            const linkedToolCallId =
              historyItem.tool_call_id ||
              toolCallIds[toolCallIds.length - 1] ||
              "";
            // Find the linked tool call to get its name
            const linkedToolCall = messages.find(
              (m) =>
                m.role === "tool_call" &&
                (m.toolId === linkedToolCallId || m.id === linkedToolCallId),
            );
            messages.push({
              id: `tool-response-${index}`,
              role: "tool_response",
              content: historyItem.content,
              linkedToolCallId,
              toolName: linkedToolCall?.toolName || "",
              isWebhook: linkedToolCall?.isWebhook,
              ...(createdAt ? { createdAt } : {}),
            });
          }
        });

        // Ensure every tool_call has a paired tool_response immediately after
        // it. Webhook tools already get one from backend history; structured-
        // output tools usually don't, so synthesise an empty response box.
        const withResponses: typeof messages = [];
        messages.forEach((msg, idx) => {
          withResponses.push(msg);
          if (msg.role === "tool_call" && !msg.isInbuilt) {
            const next = messages[idx + 1];
            const alreadyHasResponse =
              next?.role === "tool_response" &&
              (next.linkedToolCallId === msg.toolId ||
                next.linkedToolCallId === msg.id);
            if (!alreadyHasResponse) {
              // Webhook tools get the standard success body; structured-
              // output tools default to a minimal `{"status": "received"}`
              // placeholder so existing tests show a sensible response
              // instead of an empty box.
              const defaultContent = msg.isWebhook
                ? DEFAULT_WEBHOOK_RESPONSE
                : DEFAULT_STRUCTURED_RESPONSE;
              withResponses.push({
                id: `tool-response-synth-${msg.id}`,
                role: "tool_response",
                content: defaultContent,
                linkedToolCallId: msg.toolId || msg.id,
                toolName: msg.toolName || "",
                isWebhook: msg.isWebhook,
              });
            }
          }
        });

        if (withResponses.length > 0) {
          setChatMessages(withResponses);
        }
      } else if (typeof initialConfig.input === "string") {
        // A general test has no conversation history, just a single input.
        setGeneralInput(initialConfig.input);
      }

      // Populate evaluation fields. Note: response-type tests no longer keep a
      // free-text `criteria` on the config — the value lives in the attached
      // correctness evaluator's `variable_values.criteria` (handled separately
      // in the attached-evaluators initialization effect below).
      if (initialConfig.evaluation) {
        if (
          initialConfig.evaluation.type === "tool_call" ||
          showsExpectedToolCalls
        ) {
          setSelectedTools(
            toolCallsToSelectedTools(
              initialConfig.evaluation.tool_calls,
              availableTools,
              isLabelItem,
            ),
          );
        }
      }
    }
  }, [
    initialConfig,
    toolsFetched,
    showsExpectedToolCalls,
    isLabelItem,
    setSelectedTools,
  ]);


  // Evaluators attached to this test (next-reply tab only).
  const [attachedEvaluators, setAttachedEvaluators] = useState<
    AttachedEvaluator[]
  >([]);
  // Tracks whether the initial population (from initialEvaluators / legacy
  // criteria / default-correctness auto-attach) has run. Without this we'd
  // re-stomp the user's edits every time props update.
  const [attachedEvaluatorsInitialized, setAttachedEvaluatorsInitialized] =
    useState(false);
  // All available LLM evaluators (defaults + user-owned), used by the picker
  // and for resolving the default-correctness evaluator on init.
  // Making an evaluator without leaving the test being written. What it is
  // offered for follows the tab, so the flow skips the "what is this for?" step.
  const [createEvaluatorOpen, setCreateEvaluatorOpen] = useState(false);
  const [availableLLMEvaluators, setAvailableLLMEvaluators] = useState<
    LLMEvaluatorOption[]
  >([]);
  const [evaluatorsLoading, setEvaluatorsLoading] = useState(false);
  const [evaluatorsFetched, setEvaluatorsFetched] = useState(false);
  const [evaluatorPickerOpen, setEvaluatorPickerOpen] = useState(false);
  const [evaluatorPickerSearch, setEvaluatorPickerSearch] = useState("");
  const [evaluatorPickerSelectedIds, setEvaluatorPickerSelectedIds] = useState<
    Set<string>
  >(new Set());
  const [scrollToEvaluatorUuid, setScrollToEvaluatorUuid] = useState<
    string | null
  >(null);
  // The evaluator whose prompt is on show, from either the attached-card list
  // or the "Add evaluator" dropdown. Null until a name is clicked.
  const [previewEvaluator, setPreviewEvaluator] = useState<{
    uuid: string;
    name: string;
  } | null>(null);
  const evaluatorsContainerRef = useRef<HTMLDivElement>(null);

  const [localValidationAttempted, setLocalValidationAttempted] =
    useState(false);
  // Which footer action fired the in-flight save, so the spinner shows on the
  // button the user actually clicked ("Save" vs. "Save and run"). Reset once
  // the save settles (the dialog either closes or surfaces an error).
  const [submitRunAfterSave, setSubmitRunAfterSave] = useState(false);
  // Dialog-level message for failed tool-call validation (e.g. an unset boolean
  // or an incomplete parameter). Shown in the footer; cleared on each attempt.
  const [toolValidationError, setToolValidationError] = useState<string | null>(
    null,
  );
  // Plain-text input for a general agent's Output tab (replaces chatMessages
  // for that case — a general test has no conversation history).
  const [generalInput, setGeneralInput] = useState("");
  const [chatMessages, setChatMessages] = useState<
    Array<{
      id: string;
      role: "agent" | "user" | "tool_call" | "tool_response";
      content: string;
      toolName?: string;
      toolId?: string;
      toolParams?: Array<{ name: string; value: string; group?: string }>;
      isWebhook?: boolean;
      isInbuilt?: boolean;
      isStored?: boolean;
      linkedToolCallId?: string; // For tool_response to link back to tool_call
      createdAt?: string;
      label?: string;
      versions?: Record<string, string>;
      file?: TurnFile;
    }>
  >(() => {
    const u = (id: string) => ({
      id,
      role: "user" as const,
      content: "",
    });
    const a = (id: string) => ({
      id,
      role: "agent" as const,
      content: "",
    });
    if (requireAssistantLastMessage) {
      // LLM task add-item: conversation must end with the agent's reply,
      // since that's the message being graded.
      return [u("1"), a("2")];
    }
    if (allowAgentLastMessage) {
      // Simulation add-item: a short but complete conversation transcript
      // (any role can be last).
      return [u("1"), a("2"), u("3"), a("4"), u("5"), a("6")];
    }
    // Default test (next-reply AND conversation): user → agent → user. The
    // final user turn is what the agent will reply to when the test runs —
    // conversation tests also generate the agent's next reply live, then
    // judge the full conversation, so they must end on a user turn too.
    return [u("1"), a("2"), u("3")];
  });

  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);

  // Fill the example into the name and the conversation (or the single input)
  // once, as soon as the reader has picked a test type. Runs only for a test
  // written from scratch — see `prefillsSample` above.
  const samplePrefilled = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      samplePrefilled.current = false;
      return;
    }
    if (!prefillsSample || !typeChosen || samplePrefilled.current) return;
    samplePrefilled.current = true;
    const sample = sampleTest(activeTab, isGeneralTest);
    setTestName(sample.name);
    if (usesPlainInput) {
      setGeneralInput(sample.input);
    } else {
      setChatMessages(
        sample.history.map((m, i) => ({
          // Not the "1", "2", "3" the empty boxes already carry: a reused id
          // keeps the same box on screen, and a box only grows to fit its
          // text when it is first drawn, so the example would sit clipped to
          // one line until it was clicked.
          id: `sample-${i + 1}`,
          role: m.role,
          content: m.content,
        })),
      );
    }
    // setTestName comes from the parent and is not memoised there, so it is
    // left out: this must run once per open, not on every parent render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isOpen,
    prefillsSample,
    typeChosen,
    activeTab,
    isGeneralTest,
    usesPlainInput,
  ]);

  const addChatMessage = (role: "agent" | "user") => {
    const id = Date.now().toString();
    const sameRole = isLabelItem
      ? chatMessages.filter((m) => m.role === role)
      : [];
    const label = sameRole.find((m) => m.label)?.label;
    const names = [
      ...new Set(sameRole.flatMap((m) => Object.keys(m.versions ?? {}))),
    ];
    setChatMessages([
      ...chatMessages,
      {
        id,
        role,
        content: "",
        ...(label ? { label } : {}),
        ...(names.length > 0
          ? { versions: Object.fromEntries(names.map((n) => [n, ""])) }
          : {}),
      },
    ]);
    setPendingFocusId(id);
  };

  const addToolCallMessage = (
    toolId: string,
    toolName: string,
    params: Array<{ name: string; value: string; group?: string }>,
    isWebhook: boolean = false,
    isInbuilt: boolean = false,
  ) => {
    const toolCallId = `${ACTUAL_CALL_ID_PREFIX}new-${++newCallCounter}`;
    const newMessages: typeof chatMessages = [
      ...chatMessages,
      {
        id: toolCallId,
        role: "tool_call",
        content: "",
        toolId,
        toolName,
        toolParams: params,
        isWebhook,
        isInbuilt,
      },
    ];

    // Add a tool response message after the tool call for workspace tools.
    // Webhook tools get a pre-filled JSON body (required); structured-output
    // tools get an empty optional box. Inbuilt tools (e.g. "End conversation")
    // don't have a meaningful response — they're side-effects — so we skip
    // the box entirely for them.
    if (!isInbuilt) {
      newMessages.push({
        id: (Date.now() + 1).toString(),
        role: "tool_response",
        content: isWebhook ? DEFAULT_WEBHOOK_RESPONSE : "",
        linkedToolCallId: toolCallId,
        toolName,
        isWebhook,
      });
    }

    setChatMessages(newMessages);
    setToolCallDropdownOpen(false);
    setPendingToolCall(null);
    if (params.length > 0) {
      setPendingFocusId(toolCallId);
    }
  };

  const updateChatMessage = (id: string, content: string) => {
    setChatMessages(
      chatMessages.map((msg) => (msg.id === id ? { ...msg, content } : msg)),
    );
  };

  type ChatMessage = (typeof chatMessages)[number];

  // Files can be added only to a labelling item, and only when the page can
  // store them. Per message: the name of the file on its way, and why the
  // last one could not be added. Same steps as `useAttachFile`, kept here
  // because a hook cannot be called once per message.
  const canAttachFiles = isLabelItem && !!uploadFile;
  type FileUpload = { uploading?: string; error?: string | null };
  const [fileUploads, setFileUploads] = useState<Record<string, FileUpload>>(
    {},
  );
  // Counts closes, so an upload still on its way when the dialog closes is
  // dropped rather than landing on the next item opened in it.
  const fileRound = useRef(0);
  useEffect(() => {
    if (!isOpen) {
      fileRound.current += 1;
      setFileUploads({});
    }
  }, [isOpen]);
  const setFileUpload = (id: string, patch: FileUpload) =>
    setFileUploads((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  const anyFileUploading = Object.values(fileUploads).some((u) => u.uploading);
  const setMessageFile = (id: string, file: TurnFile | undefined) =>
    setChatMessages((prev) =>
      prev.map((m) => (m.id === id ? { ...m, file } : m)),
    );
  const attachFile = async (id: string, file: File) => {
    const problem = itemFileProblem(file);
    setFileUpload(id, { error: problem });
    if (problem || !uploadFile) return;
    const round = fileRound.current;
    setFileUpload(id, { uploading: file.name });
    try {
      const stored = await uploadFile(file);
      if (round === fileRound.current) setMessageFile(id, stored);
    } catch {
      if (round === fileRound.current)
        setFileUpload(id, { error: uploadFailedMessage(file.name) });
    } finally {
      if (round === fileRound.current)
        setFileUpload(id, { uploading: undefined });
    }
  };
  // The paperclip goes under the message's remove button, and only on a
  // message with no file yet: one file per message.
  const attachButton = (message: ChatMessage) =>
    canAttachFiles &&
    (message.role === "user" || message.role === "agent") &&
    !message.file ? (
      <AttachFileButton
        disabled={!!fileUploads[message.id]?.uploading}
        onPick={(file) => attachFile(message.id, file)}
      />
    ) : null;

  type MessageRole = "agent" | "user";
  const isTextRole = (
    m: ChatMessage,
  ): m is ChatMessage & { role: MessageRole } =>
    m.role === "agent" || m.role === "user";

  const versionsOf = (m: ChatMessage, next: Record<string, string>) =>
    Object.keys(next).length > 0
      ? { ...m, versions: next }
      : { ...m, versions: undefined };

  const setMessageVersions = (
    id: string,
    next: (versions: Record<string, string>) => Record<string, string>,
  ) =>
    setChatMessages(
      chatMessages.map((m) =>
        m.id === id ? versionsOf(m, next(m.versions ?? {})) : m,
      ),
    );

  const patchRole = (
    role: MessageRole,
    patch: (msg: ChatMessage) => ChatMessage,
  ) => setChatMessages(chatMessages.map((m) => (m.role === role ? patch(m) : m)));

  // Each heading and version name keeps its own draft, applied only by its
  // tick or Enter, so editing one field never touches another's.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  // A heading box just filled with its default, to select once it is drawn,
  // so typing replaces the default rather than adding to it.
  const selectOnDraw = useRef<HTMLInputElement | null>(null);
  useLayoutEffect(() => {
    selectOnDraw.current?.select();
    selectOnDraw.current = null;
  }, [drafts]);
  const headingKey = (id: string) => `heading:${id}`;
  const versionKey = (id: string, name: string) => `version:${id}:${name}`;
  const setDraft = (key: string, value: string) =>
    setDrafts((d) => ({ ...d, [key]: value }));
  const dropDrafts = (keep: (key: string) => boolean) =>
    setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => keep(k))));

  // Headings and version names are the same on every message of a role, so
  // a change asks once and then applies to all of them, or to none.
  const [roleChange, setRoleChange] = useState<
    | { kind: "heading"; role: MessageRole; to: string }
    | { kind: "rename"; role: MessageRole; from: string; to: string }
    | { kind: "remove"; role: MessageRole; name: string }
    | null
  >(null);

  const headingUnchanged = (message: ChatMessage, to: string, placeholder: string) => {
    const from = message.label ?? "";
    return to === from || (!from && to === placeholder);
  };

  const versionNameTaken = (message: ChatMessage, from: string, to: string) =>
    to !== from &&
    chatMessages.some(
      (m) =>
        m.role === message.role &&
        (Object.hasOwn(m.versions ?? {}, to) || (!!to && m.label === to)),
    );

  const headingTaken = (message: ChatMessage, to: string) =>
    !!to &&
    chatMessages.some(
      (m) => m.role === message.role && Object.hasOwn(m.versions ?? {}, to),
    );

  const applyHeading = (role: MessageRole, to: string) =>
    patchRole(role, (m) => ({ ...m, label: to || undefined }));

  const applyRename = (role: MessageRole, from: string, to: string) => {
    patchRole(role, (m) => {
      const v = m.versions ?? {};
      return Object.hasOwn(v, from)
        ? versionsOf(
            m,
            Object.fromEntries(
              Object.entries(v).map(([k, text]) => [k === from ? to : k, text]),
            ),
          )
        : m;
    });
    dropDrafts((k) => !(k.startsWith("version:") && k.endsWith(`:${from}`)));
  };

  const applyRemove = (role: MessageRole, name: string) => {
    patchRole(role, (m) =>
      versionsOf(
        m,
        Object.fromEntries(
          Object.entries(m.versions ?? {}).filter(([k]) => k !== name),
        ),
      ),
    );
    dropDrafts((k) => !(k.startsWith("version:") && k.endsWith(`:${name}`)));
  };

  const confirmHeading = (message: ChatMessage, placeholder: string) => {
    const key = headingKey(message.id);
    const draft = drafts[key];
    if (draft === undefined || !isTextRole(message)) return;
    const to = draft.trim();
    if (headingTaken(message, to)) return;
    dropDrafts((k) => k !== key);
    if (headingUnchanged(message, to, placeholder)) return;
    const othersDiffer = chatMessages.some(
      (m) =>
        m.role === message.role && m.id !== message.id && (m.label ?? "") !== to,
    );
    if (othersDiffer) setRoleChange({ kind: "heading", role: message.role, to });
    else applyHeading(message.role, to);
  };

  const confirmVersionName = (message: ChatMessage, from: string) => {
    const key = versionKey(message.id, from);
    const draft = drafts[key];
    if (draft === undefined || !isTextRole(message)) return;
    const to = draft.trim();
    if (versionNameTaken(message, from, to)) return;
    dropDrafts((k) => k !== key);
    if (!to || to === from) return;
    const othersHaveIt = chatMessages.some(
      (m) =>
        m.role === message.role &&
        m.id !== message.id &&
        Object.hasOwn(m.versions ?? {}, from),
    );
    if (othersHaveIt) setRoleChange({ kind: "rename", role: message.role, from, to });
    else applyRename(message.role, from, to);
  };

  const applyRoleChange = () => {
    if (!roleChange) return;
    if (roleChange.kind === "heading") applyHeading(roleChange.role, roleChange.to);
    if (roleChange.kind === "rename")
      applyRename(roleChange.role, roleChange.from, roleChange.to);
    if (roleChange.kind === "remove") applyRemove(roleChange.role, roleChange.name);
    setRoleChange(null);
  };

  const updateToolCallParam = (
    messageId: string,
    paramName: string,
    value: string,
    group?: string,
  ) => {
    setChatMessages(
      chatMessages.map((msg) =>
        msg.id === messageId && msg.toolParams
          ? {
              ...msg,
              toolParams: msg.toolParams.map((p) =>
                p.name === paramName && p.group === group ? { ...p, value } : p,
              ),
            }
          : msg,
      ),
    );
  };

  const removeChatMessage = (id: string) => {
    const messageToRemove = chatMessages.find((msg) => msg.id === id);

    // If removing a tool_call, also remove its linked tool_response (every
    // tool_call has one now — empty for structured-output, JSON for webhook).
    if (messageToRemove?.role === "tool_call") {
      setChatMessages(
        chatMessages.filter(
          (msg) => msg.id !== id && msg.linkedToolCallId !== id,
        ),
      );
    } else {
      setChatMessages(chatMessages.filter((msg) => msg.id !== id));
    }
  };

  const [addMessageDropdownOpen, setAddMessageDropdownOpen] = useState(false);
  const [toolCallDropdownOpen, setToolCallDropdownOpen] = useState(false);
  const [pendingToolCall, setPendingToolCall] = useState<{
    toolId: string;
    toolName: string;
    params: Array<{ name: string; value: string }>;
  } | null>(null);
  const [showCloseConfirmation, setShowCloseConfirmation] = useState(false);
  // What the "Discard changes?" prompt on screen is guarding: closing the
  // dialog, or stepping to another test.
  const discardActionRef = useRef<(() => void) | null>(null);
  // Shown when the user hits "Run test" while editing with unsaved edits:
  // asks whether to save-then-run or discard-and-run the saved version.
  const [showRunUnsavedConfirm, setShowRunUnsavedConfirm] = useState(false);

  // Discard-guard baseline. `baselineRef` holds a serialized snapshot of the
  // form's canonical (would-be-saved) content, captured once the dialog has
  // finished its async initialization. A backdrop click only raises the
  // "Discard changes?" prompt when the current form differs from this
  // baseline — so clicking outside a pristine (just-opened, unedited) dialog
  // closes immediately. `baselineArmed` defers the capture by one render so
  // the populate effects' state updates are reflected first.
  const baselineRef = useRef<string | null>(null);
  const [baselineArmed, setBaselineArmed] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // The tool-call dropdown is anchored to the "Add message" button but its
  // panel is rendered in a portal with fixed positioning so it escapes the
  // scrollable chat container's clipping (otherwise it hides beneath the
  // dialog's sticky header). Track the trigger's viewport rect to place it.
  const toolCallAnchorRef = useRef<HTMLDivElement>(null);
  const menuPosition = (
    r: { left: number; right: number; top: number; bottom: number } | null,
    estHeight: number,
    alignRight: boolean,
  ): React.CSSProperties => {
    if (!r) return { left: -9999, top: 0 };
    const margin = 8;
    const spaceBelow = window.innerHeight - r.bottom - margin;
    const openAbove = spaceBelow < estHeight && r.top > spaceBelow;
    return {
      ...(openAbove
        ? { bottom: window.innerHeight - r.top + margin }
        : { top: r.bottom + margin }),
      ...(alignRight ? { right: window.innerWidth - r.right } : { left: r.left }),
    };
  };
  const [toolCallAnchorRect, setToolCallAnchorRect] = useState<{
    left: number;
    right: number;
    top: number;
    bottom: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!toolCallDropdownOpen && !addMessageDropdownOpen) return;
    const update = () => {
      const el = toolCallAnchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setToolCallAnchorRect({
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
      });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [toolCallDropdownOpen, addMessageDropdownOpen]);

  // Scroll to bottom when new messages are added
  useEffect(() => {
    if (chatMessages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages.length]);

  // After a new chat message is added, focus its textarea so the user
  // can start typing immediately. For a tool call, focus the first
  // param input instead. We pass preventScroll so the browser doesn't
  // bring the input into view at the top of the visible area — that
  // would push the trailing + / delete buttons off-screen. Instead we
  // explicitly scroll the chat sentinel into view so the action row
  // below the new bubble stays visible.
  useEffect(() => {
    if (!pendingFocusId) return;
    let focused: HTMLElement | null = null;
    const textArea = document.querySelector(
      `textarea[data-msg-id="${pendingFocusId}"]`,
    );
    if (textArea instanceof HTMLTextAreaElement) {
      focused = textArea;
    } else {
      const firstParam = document.querySelector(
        `input[data-tool-call-id="${pendingFocusId}"]`,
      );
      if (firstParam instanceof HTMLInputElement) focused = firstParam;
    }
    if (!focused) return;
    focused.focus({ preventScroll: true });
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    setPendingFocusId(null);
  }, [pendingFocusId, chatMessages]);

  // After the user adds evaluator(s), scroll the evaluators list pane so the
  // bottom-most new card is visible.
  const scrollNewEvaluatorIntoView = useCallback(() => {
    const container = evaluatorsContainerRef.current;
    if (!container) return false;
    container.scrollTop = container.scrollHeight;
    return true;
  }, []);

  useLayoutEffect(() => {
    if (!scrollToEvaluatorUuid) return;
    if (
      !attachedEvaluators.some(
        (e) => e.evaluator_uuid === scrollToEvaluatorUuid,
      )
    ) {
      return;
    }

    let cancelled = false;
    const attemptScroll = () => {
      if (!cancelled) scrollNewEvaluatorIntoView();
    };

    attemptScroll();
    const raf = requestAnimationFrame(attemptScroll);
    const retry1 = window.setTimeout(attemptScroll, 100);
    const retry2 = window.setTimeout(attemptScroll, 250);
    const finish = window.setTimeout(() => {
      if (!cancelled) setScrollToEvaluatorUuid(null);
    }, 300);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.clearTimeout(retry1);
      window.clearTimeout(retry2);
      window.clearTimeout(finish);
    };
  }, [scrollToEvaluatorUuid, attachedEvaluators, scrollNewEvaluatorIntoView]);

  // Stable ref callback for auto-resizing textareas on mount. Inline
  // ref callbacks re-run on every parent re-render (toggling unrelated
  // state like the add-message dropdown), which would reset every
  // textarea's height to `auto` and back, causing the scroll container
  // to thrash and jump to the top. A useCallback-memoised callback
  // only runs on actual mount.
  const autoSizeOnMount = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);

  // Fetch available tools when dialog opens
  useEffect(() => {
    const fetchTools = async () => {
      if (!isOpen || !backendAccessToken) return;

      try {
        setAvailableToolsLoading(true);
        const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
        if (!backendUrl) {
          throw new Error("BACKEND_URL environment variable is not set");
        }

        const response = await fetch(`${backendUrl}/tools`, {
          method: "GET",
          headers: getDefaultHeaders(backendAccessToken),
        });

        if (response.status === 401) {
          await signOut({ callbackUrl: loginPathAfterSignOut() });
          return;
        }

        if (!response.ok) {
          throw new Error("Failed to fetch tools");
        }

        const data: AvailableTool[] = await response.json();
        setAvailableTools(data);
      } catch (err) {
        reportError("Error fetching tools:", err);
      } finally {
        setAvailableToolsLoading(false);
        setToolsFetched(true);
      }
    };

    fetchTools();
  }, [isOpen, backendAccessToken]);

  // Fetch the selectable evaluator list (defaults + owned, filtered to the
  // llm / conversation types the picker supports).
  const loadLLMEvaluators = useCallback(async (): Promise<
    LLMEvaluatorOption[]
  > => {
    if (!isOpen || !backendAccessToken) return [];
    try {
      setEvaluatorsLoading(true);
      const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;
      if (!backendUrl) {
        throw new Error("BACKEND_URL environment variable is not set");
      }

      const response = await fetch(
        `${backendUrl}/evaluators?include_defaults=true`,
        {
          method: "GET",
          headers: getDefaultHeaders(backendAccessToken),
        },
      );

      if (response.status === 401) {
        await signOut({ callbackUrl: loginPathAfterSignOut() });
        return [];
      }

      if (!response.ok) {
        throw new Error("Failed to fetch evaluators");
      }

      const raw = unwrapList<{
        uuid: string;
        name: string;
        description?: string;
        slug: string | null;
        source_default_slug?: string | null;
        is_default?: boolean;
        evaluator_type?: string;
        live_version?: { variables?: EvaluatorVariableDef[] | null } | null;
      }>(await response.json());

      const llm: LLMEvaluatorOption[] = raw
        .filter(
          (e) =>
            e.evaluator_type === "llm" ||
            e.evaluator_type === "llm-general" ||
            e.evaluator_type === CONVERSATION_EVALUATOR_TYPE,
        )
        .map((e) => ({
          uuid: e.uuid,
          name: e.name,
          description: e.description,
          slug: e.slug,
          source_default_slug: e.source_default_slug,
          is_default: e.is_default,
          evaluator_type: e.evaluator_type,
          variables: Array.isArray(e.live_version?.variables)
            ? (e.live_version!.variables as EvaluatorVariableDef[])
            : [],
        }));
      setAvailableLLMEvaluators(llm);
      return llm;
    } catch (err) {
      reportError("Error fetching evaluators:", err);
      return [];
    } finally {
      setEvaluatorsLoading(false);
      setEvaluatorsFetched(true);
    }
  }, [isOpen, backendAccessToken]);

  useEffect(() => {
    loadLLMEvaluators();
  }, [loadLLMEvaluators]);

  // Build initial variable_values for a freshly-attached evaluator: prefer
  // explicit values, then variable defaults, then empty string.
  const buildInitialVariableValues = (
    variables: EvaluatorVariableDef[],
    explicit?: Record<string, string> | null,
  ): Record<string, string> => {
    const values: Record<string, string> = {};
    for (const v of variables) {
      if (explicit && typeof explicit[v.name] === "string") {
        values[v.name] = explicit[v.name];
      } else if (typeof v.default === "string") {
        values[v.name] = v.default;
      } else {
        values[v.name] = "";
      }
    }
    return values;
  };

  // Default attached-evaluators for a NEW test on the given tab: the agent's
  // connected evaluators of the matching type (`llm` for next-reply,
  // `conversation` for the conversation tab), falling back to the seeded
  // default-correctness evaluator on next-reply when the agent has none.
  // The two judges that ship with the product, either of which a new test can
  // be seeded with. Only these get the example's criteria.
  const isBuiltInJudge = (o: LLMEvaluatorOption) =>
    isDefaultLLMNextReplyEvaluator(o) ||
    matchesDefaultSlug(o, DEFAULT_LLM_GENERAL_SLUG);

  const buildDefaultAttachedForTab = useCallback(
    (tab: TestTab): AttachedEvaluator[] => {
      const isGeneralNextReply = isGeneralTest && tab === "next-reply";
      const wantedType = isGeneralNextReply
        ? "llm-general"
        : tab === "conversation"
          ? CONVERSATION_EVALUATOR_TYPE
          : "llm";
      const toAttached = (o: LLMEvaluatorOption): AttachedEvaluator => ({
        evaluator_uuid: o.uuid,
        name: o.name,
        description: o.description,
        slug: o.slug,
        variables: o.variables,
        variable_values: buildInitialVariableValues(
          o.variables,
          // The example's criteria goes into the built-in correctness
          // evaluator wherever it is seeded from: the agent's own list or
          // the fallback below. An evaluator someone wrote themselves is
          // left as they wrote it.
          prefillsSample && isBuiltInJudge(o)
            ? { criteria: sampleTest(tab, isGeneralTest).criteria }
            : undefined,
        ),
      });
      const agentSet = new Set(agentEvaluatorUuids ?? []);
      const agentMatches = availableLLMEvaluators.filter(
        (o) => agentSet.has(o.uuid) && o.evaluator_type === wantedType,
      );
      if (isGeneralNextReply)
        return agentMatches.length > 0 ? agentMatches.map(toAttached) : [];
      if (agentMatches.length > 0) return agentMatches.map(toAttached);
      if (tab === "next-reply") {
        const correctness = availableLLMEvaluators.find((o) =>
          isDefaultLLMNextReplyEvaluator(o),
        );
        if (correctness) return [toAttached(correctness)];
      }
      return [];
    },
    [
      agentEvaluatorUuids,
      availableLLMEvaluators,
      isGeneralTest,
      prefillsSample,
    ],
  );

  // Initialize attached evaluators once props + evaluator list have settled.
  // Three cases:
  //   1. Edit with hydrated evaluators[] → use as-is.
  //   2. Edit on a legacy test (no evaluators[] but config.evaluation.criteria
  //      is a string) → auto-attach default-correctness with that criteria
  //      pre-filled into its `criteria` variable.
  //   3. New test → auto-attach default-correctness with empty values.
  // Re-runs only until initialized; the user's subsequent edits are preserved.
  useEffect(() => {
    if (attachedEvaluatorsInitialized) return;
    if (!evaluatorsFetched) return;
    // For edit, also wait for the parent's GET to finish so initialConfig /
    // initialEvaluators are settled.
    if (isEditing && isLoading) return;

    if (initialEvaluators && initialEvaluators.length > 0) {
      setAttachedEvaluators(
        initialEvaluators.map((e) => ({
          evaluator_uuid: e.evaluator_uuid,
          name: e.name,
          description: e.description ?? undefined,
          slug: e.slug,
          variables: e.variables ?? [],
          variable_values: buildInitialVariableValues(
            e.variables ?? [],
            e.variable_values ?? undefined,
          ),
          evaluator_type: e.evaluator_type,
        })),
      );
      setAttachedEvaluatorsInitialized(true);
      return;
    }

    const correctness = availableLLMEvaluators.find((e) =>
      isDefaultLLMNextReplyEvaluator(e),
    );

    // Legacy edit/duplicate: pre-fill criteria from the old free-text field.
    // Guarded by the presence of criteria text, so it only fires for tests
    // that actually carry it (never for a from-scratch create).
    if (
      initialConfig?.evaluation?.type === "response" &&
      typeof initialConfig.evaluation.criteria === "string" &&
      initialConfig.evaluation.criteria.length > 0 &&
      correctness
    ) {
      setAttachedEvaluators([
        {
          evaluator_uuid: correctness.uuid,
          name: correctness.name,
          description: correctness.description,
          slug: correctness.slug,
          variables: correctness.variables,
          variable_values: buildInitialVariableValues(correctness.variables, {
            criteria: initialConfig.evaluation.criteria,
          }),
        },
      ]);
      setAttachedEvaluatorsInitialized(true);
      return;
    }

    // New test seeding reads the agent's evaluator list. While the parent is
    // still loading it (`agentEvaluatorsPending`), wait — don't mark
    // initialized — so this effect re-runs once the list arrives rather than
    // seeding off an empty list and locking in the wrong default. Callers with
    // no agent context (standalone tests page, labelling) never set the flag,
    // so they seed immediately as before.
    if (!isEditing && isEvaluatorTab && agentEvaluatorsPending) {
      return;
    }

    // New test (or edit with no usable initial state): seed the agent's
    // connected evaluators of the matching type (falling back to the default
    // correctness evaluator on next-reply). Tool-invocation tests aren't an
    // evaluator tab and stay empty.
    if (!isEditing && isEvaluatorTab) {
      const seed = buildDefaultAttachedForTab(activeTab);
      if (seed.length > 0) setAttachedEvaluators(seed);
      setAttachedEvaluatorsInitialized(true);
      return;
    }

    // Nothing to attach; mark initialized so manual adds can proceed.
    setAttachedEvaluatorsInitialized(true);
  }, [
    attachedEvaluatorsInitialized,
    evaluatorsFetched,
    availableLLMEvaluators,
    initialEvaluators,
    initialConfig,
    isEditing,
    isLoading,
    activeTab,
    isEvaluatorTab,
    agentEvaluatorsPending,
    buildDefaultAttachedForTab,
  ]);

  // Discard-guard baseline capture (paired with `baselineRef`).
  //
  // Reset on close so the next open re-captures from scratch.
  useEffect(() => {
    if (!isOpen) {
      baselineRef.current = null;
      setBaselineArmed(false);
    }
  }, [isOpen]);

  // Phase 1 — arm once the editor is shown and async init has settled:
  // a type is chosen, evaluators are initialized, and (when editing/
  // duplicating) the initialConfig-driven history/tools have populated.
  useEffect(() => {
    if (!isOpen || baselineArmed || baselineRef.current !== null) return;
    const initSettled =
      typeChosen &&
      attachedEvaluatorsInitialized &&
      (!initialConfig || toolsFetched);
    if (initSettled) setBaselineArmed(true);
  }, [
    isOpen,
    baselineArmed,
    typeChosen,
    attachedEvaluatorsInitialized,
    initialConfig,
    toolsFetched,
  ]);

  // Phase 2 — capture one render after arming, by which point the populate
  // effects' state updates are reflected in the form.
  useEffect(() => {
    if (baselineArmed && baselineRef.current === null) {
      baselineRef.current = serializeFormState();
    }
    // serializeFormState is intentionally omitted: the baseline must be taken
    // exactly once, at the moment of arming, not re-derived on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baselineArmed]);

  // Create-mode only: when the user switches between the evaluator-based
  // tabs (next-reply ↔ conversation), drop every attached evaluator that
  // doesn't belong to the newly selected type. This removes the auto-seeded
  // next-reply "Correctness" evaluator (an `llm` evaluator) when moving to
  // the conversation tab — conversation tests only accept `simulation`
  // evaluators, and the backend rejects a mismatch — and symmetrically
  // clears any simulation evaluators when moving back. Editing is left
  // untouched (the type is immutable there). Only fires on an actual tab
  // change, so the next-reply default seeded on first load survives.
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    const prev = prevTabRef.current;
    prevTabRef.current = activeTab;
    if (prev === activeTab) return;
    if (isEditing) return;
    if (!isEvaluatorTab) return;
    // Same guard as the initial seed: while the agent's evaluator list is
    // still loading, don't re-seed off an empty list. The initial-seed effect
    // fires for the current tab once the list arrives, so the switched-to tab
    // still gets the right defaults.
    if (agentEvaluatorsPending) return;
    // The next-reply and conversation evaluator types are mutually exclusive,
    // so nothing the user had for the old type carries over. Re-seed the
    // agent's default evaluators for the newly selected type (this also drops
    // the auto-seeded next-reply correctness evaluator when moving to the
    // conversation tab, which the backend would otherwise reject).
    setAttachedEvaluators(buildDefaultAttachedForTab(activeTab));
  }, [
    activeTab,
    isEditing,
    isEvaluatorTab,
    agentEvaluatorsPending,
    buildDefaultAttachedForTab,
  ]);

  const updateEvaluatorVariableValue = (
    evaluatorUuid: string,
    variableName: string,
    value: string,
  ) => {
    setAttachedEvaluators((prev) =>
      prev.map((e) =>
        e.evaluator_uuid === evaluatorUuid
          ? {
              ...e,
              variable_values: { ...e.variable_values, [variableName]: value },
            }
          : e,
      ),
    );
  };

  const removeAttachedEvaluator = (evaluatorUuid: string) => {
    setAttachedEvaluators((prev) =>
      prev.filter((e) => e.evaluator_uuid !== evaluatorUuid),
    );
  };

  const closeEvaluatorPicker = () => {
    setEvaluatorPickerOpen(false);
    setEvaluatorPickerSearch("");
    setEvaluatorPickerSelectedIds(new Set());
  };

  const toggleEvaluatorPickerSelection = (uuid: string) => {
    setEvaluatorPickerSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) next.delete(uuid);
      else next.add(uuid);
      return next;
    });
  };

  const attachEvaluatorsFromOptions = (options: LLMEvaluatorOption[]) => {
    if (options.length === 0) return;
    // Compute the newly-added ids synchronously from current state. Deriving
    // the scroll target *inside* the setState updater and reading it back on
    // the next line is unreliable — the updater runs after this function
    // returns, so the target was often still null and the scroll never fired.
    const existing = new Set(attachedEvaluators.map((e) => e.evaluator_uuid));
    const toAdd = options.filter((option) => !existing.has(option.uuid));
    if (toAdd.length === 0) {
      closeEvaluatorPicker();
      return;
    }
    setAttachedEvaluators((prev) => {
      const prevExisting = new Set(prev.map((e) => e.evaluator_uuid));
      const rows = toAdd
        .filter((option) => !prevExisting.has(option.uuid))
        .map((option) => ({
          evaluator_uuid: option.uuid,
          name: option.name,
          description: option.description,
          slug: option.slug,
          variables: option.variables,
          variable_values: buildInitialVariableValues(option.variables),
        }));
      return [...prev, ...rows];
    });
    setScrollToEvaluatorUuid(toAdd[toAdd.length - 1].uuid);
    closeEvaluatorPicker();
  };

  const getAvailablePickerEvaluators = (): LLMEvaluatorOption[] => {
    const remaining = availableLLMEvaluators.filter(
      (o) =>
        !attachedEvaluators.some((a) => a.evaluator_uuid === o.uuid) &&
        (activeTab === "conversation"
          ? o.evaluator_type === CONVERSATION_EVALUATOR_TYPE
          : o.evaluator_type === nextReplyEvaluatorType),
    );
    const query = evaluatorPickerSearch.trim().toLowerCase();
    if (!query) return remaining;
    return remaining.filter((o) => {
      const name = o.name.toLowerCase();
      const desc = (o.description ?? "").toLowerCase();
      return name.includes(query) || desc.includes(query);
    });
  };

  // The workspace tool a tool call in this form refers to. A tool picked here
  // carries its uuid; one loaded from a saved test carries only its name.
  const findFormTool = (id?: string, name?: string) =>
    availableTools.find((t) => t.uuid === id || t.name === name);

  // A tool opened from a picker or a tool call card was saved: refresh the
  // list, and carry its new name and inputs onto the copies of it this form
  // already holds, keeping what was typed into inputs that still exist.
  const handleToolSaved = (
    tool: AvailableTool,
    previousName: string,
    allTools: AvailableTool[],
  ) => {
    setAvailableTools(allTools);
    toolExpectations.applyToolSaved(tool, previousName);
    setChatMessages((prev) =>
      applyToolEditToMessages(
        prev,
        { uuid: tool.uuid, previousName, name: tool.name },
        getToolParams(tool),
      ),
    );
  };

  // Generate a UUID for tool calls
  const generateUUID = () => {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };


  // Build the config object for API submission
  const buildConfig = (): TestConfig => {
    const history: TestConfig["history"] = [];
    // An llm item's own tool calls keep their ids so the save can tell them
    // apart from calls earlier in the conversation.
    const actualStart = showsExpectedToolCalls
      ? chatActualCallsStart(chatMessages)
      : -1;
    const keptCallIds = new Set(
      actualStart >= 0 ? chatMessages.slice(actualStart).map((m) => m.id) : [],
    );

    // Convert chat messages to the API format
    for (const message of chatMessages) {
      const ts = message.createdAt ? { created_at: message.createdAt } : {};
      const label = message.label?.trim();
      const versions = Object.fromEntries(
        Object.entries(message.versions ?? {})
          .map(([name, text]) => [name.trim(), text])
          .filter(([name]) => name),
      );
      const extras = {
        ...(label ? { label } : {}),
        ...(Object.keys(versions).length > 0 ? { versions } : {}),
        ...(message.file ? { file: message.file } : {}),
      };
      if (message.role === "agent") {
        history.push({
          role: "assistant",
          content: message.content,
          ...ts,
          ...extras,
        });
      } else if (message.role === "user") {
        history.push({
          role: "user",
          content: message.content,
          ...ts,
          ...extras,
        });
      } else if (message.role === "tool_call") {
        const toolCallId = keptCallIds.has(message.id)
          ? message.id
          : generateUUID();

        const argsObj = paramsToArgs(message.toolParams ?? []);

        const args = isLabelItem
          ? typeArguments(argsObj, findFormTool(message.toolId, message.toolName))
          : argsObj;

        // Add the assistant message with tool_calls
        history.push({
          role: "assistant",
          tool_calls: [
            {
              id: toolCallId,
              function: {
                name: message.toolName || "",
                arguments: JSON.stringify(args),
              },
              type: "function",
            },
          ],
          ...ts,
        });

        // Find the linked tool_response message and add it to history if it
        // has content. Webhook tools always have a body; structured-output
        // tools may leave the box empty, in which case we skip emitting a
        // tool message.
        const linkedResponse = chatMessages.find(
          (m) =>
            m.role === "tool_response" && m.linkedToolCallId === message.id,
        );
        // An item's call that stored no response keeps none: the dialog's
        // default stands in for it only on screen.
        const isUnchangedDefault =
          isLabelItem &&
          linkedResponse?.id === `tool-response-synth-${message.id}` &&
          (linkedResponse.content === DEFAULT_WEBHOOK_RESPONSE ||
            linkedResponse.content === DEFAULT_STRUCTURED_RESPONSE);
        if (
          linkedResponse &&
          linkedResponse.content.trim() &&
          !isUnchangedDefault
        ) {
          history.push({
            role: "tool",
            content: linkedResponse.content,
            tool_call_id: toolCallId,
            ...(linkedResponse.createdAt
              ? { created_at: linkedResponse.createdAt }
              : {}),
          });
        }
      }
      // Skip tool_response messages as they're handled with their linked tool_call
    }

    // Build the evaluation object based on the active tab
    let evaluation: TestConfig["evaluation"];

    if (activeTab === "tool-invocation") {
      if (selectedTools.length > 0) {
        evaluation = {
          type: "tool_call",
          tool_calls: selectedToolsToCalls(selectedTools),
        };
      } else {
        // No tool selected - test that no tool is called
        evaluation = {
          type: "tool_call",
          tool_calls: [],
        };
      }
    } else if (isGeneralOutputTab) {
      evaluation = { type: "general" };
    } else {
      // Evaluator-based tests (next-reply or conversation). The legacy
      // free-text `criteria` field is no longer sent — the user-supplied
      // criteria now lives on the attached evaluator's `variable_values`
      // (sent separately on the POST/PUT body's `evaluators` array).
      evaluation = {
        type: activeTab === "conversation" ? "conversation" : "response",
        ...(showsExpectedToolCalls && selectedTools.length > 0
          ? { tool_calls: selectedToolsToCalls(selectedTools) }
          : {}),
      };
    }

    if (usesPlainInput) {
      return {
        input: generalInput,
        evaluation,
        ...(Object.keys(overrideInputs).length > 0 && {
          inputs: overrideInputs,
        }),
      };
    }

    return {
      history,
      evaluation,
      ...(Object.keys(overrideInputs).length > 0 && { inputs: overrideInputs }),
    };
  };

  // Build the EvaluatorRef[] payload sent alongside `config` on POST/PUT
  // /tests. Relevant for both next-reply and conversation tests. We omit
  // `variable_values` entirely when the evaluator has no variables to keep
  // the payload lean.
  const buildEvaluatorsPayload = (): EvaluatorRefPayload[] => {
    if (!isEvaluatorTab) return [];
    return attachedEvaluators.map((e) => {
      const ref: EvaluatorRefPayload = { evaluator_uuid: e.evaluator_uuid };
      if (e.variables.length > 0) {
        ref.variable_values = { ...e.variable_values };
      }
      return ref;
    });
  };

  // Serialize the form's canonical (would-be-saved) content for the discard
  // guard. Built from the same buildConfig()/buildEvaluatorsPayload() output
  // that submission uses, so it's dirty iff what would be saved differs from
  // the captured baseline. buildConfig() gives every tool call except the
  // agent's own calls at the end a new id each time, so ids are stripped.
  const serializeFormState = (): string => {
    const config = buildConfig();
    const history = (config.history ?? []).map((item) => {
      const next: Record<string, unknown> = { ...item };
      if (Array.isArray(next.tool_calls)) {
        next.tool_calls = (
          next.tool_calls as Array<{ function: unknown; type: unknown }>
        ).map((tc) => ({ function: tc.function, type: tc.type }));
      }
      delete next.tool_call_id;
      return next;
    });
    return JSON.stringify({
      name: testName,
      description: itemDescription ?? "",
      metadata: rowsToMetadata(itemMetadata ?? []),
      history,
      input: config.input ?? "",
      evaluation: config.evaluation,
      evaluators: buildEvaluatorsPayload(),
      inputs: config.inputs ?? {},
    });
  };

  // Returns true if any attached evaluator has at least one variable whose
  // value is empty (after trim). Used to gate the Save button.
  const hasUnfilledEvaluatorVariables = () => {
    if (!isEvaluatorTab) return false;
    for (const e of attachedEvaluators) {
      if (!evaluatorFits(e)) continue;
      for (const v of e.variables) {
        const value = e.variable_values[v.name];
        if (typeof value !== "string" || value.trim().length === 0) {
          return true;
        }
      }
    }
    return false;
  };

  // A call the agent really made can carry an empty argument, so the tool
  // calls an item already stores are not required to fill every argument.
  const mustFillArgs = (m: { isStored?: boolean }) =>
    !(isLabelItem && m.isStored);

  // Helper to check if tool call messages have empty params
  const hasEmptyToolCallParams = () => {
    const toolCallMessages = chatMessages.filter(
      (m) => m.role === "tool_call" && mustFillArgs(m),
    );
    for (const msg of toolCallMessages) {
      if (msg.toolParams && msg.toolParams.length > 0) {
        const hasEmpty = msg.toolParams.some((p) => !p.value.trim());
        if (hasEmpty) return true;
      }
    }
    return false;
  };

  // For each tool that should be called with specific params, every kept
  // parameter (required ones, plus any optional/custom rows the user filled
  // in) must be complete.
  const selectedToolsInvalid = () => {
    const invalid =
      selectedToolsHaveInvalidParams(selectedTools) ||
      toolExpectations.hasUnreadableJson;
    if (invalid) {
      toolExpectations.revealInvalidFields(() =>
        setToolValidationError(
          "Some expected tool call values are missing or invalid",
        ),
      );
    }
    return invalid;
  };

  // Handle form submission. `runAfterSave` is set by the "Save and run" /
  // "Create and run" footer button; it's forwarded to the parent so it can
  // open the test runner once the save persists.
  const handleSubmit = (runAfterSave = false) => {
    setSubmitRunAfterSave(runAfterSave);
    setLocalValidationAttempted(true);
    setToolValidationError(null);

    // Validate tool call params in conversation history (for both test types)
    if (hasEmptyToolCallParams()) {
      return; // Don't submit if any tool call has empty params
    }

    // A general agent's tabs have no conversation history to validate — the
    // "empty input" check below runs instead.
    if (!usesPlainInput) {
      // Every user/agent message must have text or a file.
      const hasEmptyChatMessage = chatMessages.some(
        (m) => (m.role === "user" || m.role === "agent") && needsText(m),
      );
      if (hasEmptyChatMessage) {
        return;
      }
      const hasEmptyVersion =
        isLabelItem &&
        chatMessages.some((m) =>
          Object.values(m.versions ?? {}).some((text) => !text.trim()),
        );
      if (hasEmptyVersion) {
        return;
      }

      // Webhook tool responses are required — the asterisk on the label means
      // it. Structured-output responses are optional and may stay blank.
      const hasEmptyWebhookResponse = chatMessages.some(
        (m) => m.role === "tool_response" && m.isWebhook && !m.content.trim(),
      );
      if (hasEmptyWebhookResponse) {
        return;
      }
    }

    // A general test's single input box must not be blank, on either tab.
    if (usesPlainInput && !generalInput.trim()) {
      return;
    }

    // Validate required fields based on test type
    if (isEvaluatorTab) {
      if (!testName.trim()) {
        return; // Don't submit if validation fails
      }
      if (
        isLabelItem &&
        Object.keys(metadataRowErrors(itemMetadata ?? [])).length > 0
      ) {
        const bad = document.querySelector<HTMLInputElement>("[data-metadata-error]");
        bad?.scrollIntoView?.({ block: "center", behavior: "smooth" });
        bad?.focus();
        return;
      }
      // At least one evaluator and every variable on every attached evaluator
      // must have a non-empty value.
      if (attachedEvaluators.length === 0) {
        return;
      }
      if (hasUnfilledEvaluatorVariables()) {
        setToolValidationError(
          "Fill in every value under Evaluators before saving.",
        );
        return;
      }
      if (showsExpectedToolCalls && selectedToolsInvalid()) return;
      // Tool response content is sent as a plain string to the backend's
      // `content` field — any text (JSON object, JSON array, or raw string)
      // is acceptable, so no validation is needed here.
    } else {
      // tool-invocation - name and at least one tool are required
      if (!testName.trim() || selectedTools.length === 0) {
        return;
      }
      if (selectedToolsInvalid()) return;
    }

    const config = buildConfig();
    const evaluators = buildEvaluatorsPayload();
    onSubmit(config, evaluators, { runAfterSave });
  };

  // True when the form differs from the post-load baseline (i.e. there are
  // unsaved edits). A just-loaded, untouched form is NOT changed: until the
  // baseline is captured there can't be user edits yet (the Run button is
  // disabled while the test is still loading), so a null baseline counts as
  // clean rather than prompting spuriously.
  const hasUnsavedEdits = () =>
    baselineRef.current !== null &&
    serializeFormState() !== baselineRef.current;

  // "Run test" button. Save and Run stay separate: this never force-saves a
  // clean form. Creating always creates-and-runs (no saved version exists);
  // editing runs the saved test directly when clean, and prompts when dirty.
  const handleRunClick = () => {
    if (!isEditing) {
      handleSubmit(true);
      return;
    }
    if (hasUnsavedEdits()) {
      setShowRunUnsavedConfirm(true);
      return;
    }
    // Clean edit: run the already-saved test without a save round-trip.
    if (onRun) onRun();
    else handleSubmit(true);
  };

  const handleSaveAndRunFromPrompt = () => {
    setShowRunUnsavedConfirm(false);
    handleSubmit(true);
  };

  const handleDiscardAndRunFromPrompt = () => {
    setShowRunUnsavedConfirm(false);
    if (onRun) onRun();
    else handleSubmit(true);
  };

  // Run `action`, but ask first when the form has edits that would be lost.
  // Skip the discard prompt when the form is unchanged from the baseline
  // captured after load (pristine open, or edits reverted). When the
  // baseline hasn't been captured yet — e.g. an existing test is still
  // loading — keep the prompt to err on the side of not losing edits.
  const confirmDiscard = (action: () => void) => {
    // The prompt on screen belongs to whatever raised it. Asking again while
    // it is up would swap that action out, so Discard would do something the
    // reader never asked for: press an arrow key behind the prompt raised by
    // closing the window, and Discard stepped to the next test instead of
    // closing.
    if (showCloseConfirmation) return;
    if (
      baselineRef.current !== null &&
      serializeFormState() === baselineRef.current &&
      Object.keys(drafts).length === 0
    ) {
      action();
      return;
    }
    discardActionRef.current = action;
    setShowCloseConfirmation(true);
  };

  const handleBackdropClick = () => confirmDiscard(onClose);

  const handleConfirmClose = () => {
    setShowCloseConfirmation(false);
    const action = discardActionRef.current ?? onClose;
    discardActionRef.current = null;
    action();
  };

  const handleCancelClose = () => {
    setShowCloseConfirmation(false);
    discardActionRef.current = null;
  };

  // Stepping to another test throws away unsaved edits just like closing
  // does, so both go through the same prompt.
  const navPrev = onPrev ? () => confirmDiscard(onPrev) : undefined;
  const navNext = onNext ? () => confirmDiscard(onNext) : undefined;
  const navView = onView ? () => confirmDiscard(onView) : undefined;

  // Whether the stepping row is drawn, which is what the close button above
  // it is centred on. The row itself is desktop only, so below that width the
  // close button keeps lining up with the banner that is the first row there.
  const stepsBetweenTests = showsDialogNav({
    onPrev: navPrev,
    onNext: navNext,
    position,
  });
  // Preview needs the top row too. With nothing to step through it would
  // otherwise float over the first row of columns and cover the Evaluators
  // heading on a narrow screen.
  const hasTopRow = stepsBetweenTests || !!navView;

  // The left and right arrow keys step too, the same as the buttons. No
  // Escape: this window holds edits that have not been saved, and a stray
  // press would throw them away.
  // The save-or-discard prompt for running a test, and the question about
  // changing every message of a role, can also be on top of this window.
  // Neither is the discard question, so `confirmDiscard` does not know about
  // them, and a key press behind one would step away or raise a second
  // prompt underneath it.
  useDialogNavKeys({
    isOpen,
    hasPrev,
    onPrev: showRunUnsavedConfirm || roleChange ? undefined : navPrev,
    hasNext,
    onNext: showRunUnsavedConfirm || roleChange ? undefined : navNext,
  });

  // Only tool-call evaluators score a tool-call item, and only the others score the rest.
  const isToolCallItem =
    showsExpectedToolCalls &&
    (storesEmptyToolCallList ||
      chatActualCallsStart(chatMessages) >= 0 ||
      selectedTools.length > 0);
  const evaluatorFits = (e: { evaluator_type?: string }) =>
    !showsExpectedToolCalls ||
    evaluatorFitsItem(e.evaluator_type, isToolCallItem);

  const evalTargetStart = gradedAnswerStart(
    chatMessages,
    chatCallId,
    isChatResponse,
    (m) => m.role === "agent",
  );

  const evalTargetPill = (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wide bg-blue-500/10 text-blue-600 dark:text-blue-400">
      Evaluation target
    </span>
  );

  const renderHeadingInput = (
    message: ChatMessage,
    placeholder: "Agent" | "User",
  ) => {
    const key = headingKey(message.id);
    const draft = drafts[key];
    const current = message.label ?? "";
    const shown = draft ?? current;
    const dirty =
      draft !== undefined && !headingUnchanged(message, draft, placeholder);
    const taken = dirty && headingTaken(message, draft.trim());
    const isUser = message.role === "user";
    return (
      <div className={`flex flex-col ${isUser ? "w-full" : ""}`}>
        <div
          className={`flex items-center gap-1 ${
            isUser ? "w-full flex-row-reverse" : ""
          }`}
        >
          <div className={`grid ${isUser ? "flex-1 min-w-0" : "max-w-64"}`}>
            <input
              type="text"
              size={1}
              value={shown}
              placeholder={placeholder}
              aria-label={`Heading for this ${placeholder.toLowerCase()} message`}
              onFocus={(e) => {
                if (draft !== undefined) return;
                setDraft(key, current || placeholder);
                if (!current) selectOnDraw.current = e.currentTarget;
              }}
              onChange={(e) => setDraft(key, e.target.value)}
              onBlur={() => {
                if (draft !== undefined && !dirty) dropDrafts((k) => k !== key);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter") confirmHeading(message, placeholder);
                if (e.key === "Escape") dropDrafts((k) => k !== key);
              }}
              className={`[grid-area:1/1/2/2] w-full min-w-0 h-7 rounded-md text-sm font-medium text-foreground bg-transparent border border-transparent hover:border-border focus:border-border focus:outline-none focus:ring-1 focus:ring-accent placeholder:text-muted-foreground ${
                isUser ? "pl-2 pr-4 text-right" : "pl-4 pr-2"
              }`}
            />
            <span
              aria-hidden="true"
              className={`[grid-area:1/1/2/2] invisible h-7 border whitespace-pre text-sm font-medium overflow-hidden ${
                isUser ? "pl-2 pr-4" : "pl-4 pr-2"
              }`}
            >
              {shown || placeholder}
            </span>
          </div>
          {dirty &&
            <ConfirmCancel
              what="heading"
              onConfirm={() => confirmHeading(message, placeholder)}
              onCancel={() => dropDrafts((k) => k !== key)}
              canConfirm={!taken}
            />}
        </div>
        {taken && (
          <p
            className={`text-xs text-red-500 px-4 mt-1 ${
              isUser ? "text-right" : ""
            }`}
          >
            {TAKEN_MESSAGE}
          </p>
        )}
      </div>
    );
  };

  const renderVersions = (message: ChatMessage) =>
    isLabelItem && message.versions ? (
      <div className="my-3 flex flex-col gap-3 w-full">
        {Object.entries(message.versions).map(([name, text], i) => {
          const key = versionKey(message.id, name);
          const draft = drafts[key];
          const dirty = draft !== undefined && draft !== name;
          const taken = dirty && versionNameTaken(message, name, draft.trim());
          const isUser = message.role === "user";
          return (
            <div key={i} className="flex flex-col w-full">
              <div
                className={`flex items-center gap-1 w-full ${
                  isUser ? "flex-row-reverse" : ""
                }`}
              >
                <input
                  type="text"
                  value={draft ?? name}
                  aria-label="Version name"
                  onChange={(e) => setDraft(key, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === "Enter") confirmVersionName(message, name);
                    if (e.key === "Escape") dropDrafts((k) => k !== key);
                  }}
                  className={`h-7 px-4 rounded-md text-xs text-muted-foreground bg-transparent border border-transparent hover:border-border focus:border-border focus:outline-none focus:ring-1 focus:ring-accent placeholder:text-muted-foreground ${
                    isUser ? "flex-1 min-w-0 text-right" : ""
                  }`}
                />
                {dirty &&
                  <ConfirmCancel
                    what="version name"
                    onConfirm={() => confirmVersionName(message, name)}
                    onCancel={() => dropDrafts((k) => k !== key)}
                    canConfirm={!taken}
                  />}
              </div>
              {taken && (
                <p
                  className={`text-xs text-red-500 px-4 mb-1 ${
                    isUser ? "text-right" : ""
                  }`}
                >
                  {TAKEN_MESSAGE}
                </p>
              )}
              <div
                className={`flex items-start gap-2 ${
                  message.role === "user" ? "flex-row-reverse" : ""
                }`}
              >
                <div className="flex flex-col flex-1 min-w-0">
                  <div className="grid w-full">
                    <textarea
                      value={text}
                      aria-label="Version text"
                      rows={1}
                      onChange={(e) =>
                        setMessageVersions(message.id, (v) => ({
                          ...v,
                          [name]: e.target.value,
                        }))
                      }
                      placeholder="Enter this version"
                      className={`[grid-area:1/1/2/2] w-full px-4 py-2 rounded-xl text-sm text-foreground border focus:outline-none focus:ring-1 resize-none overflow-hidden placeholder:text-muted-foreground border-dashed bg-muted/30 ${
                        localValidationAttempted && !text.trim()
                          ? "border-red-500 focus:ring-red-500"
                          : "border-border focus:ring-accent"
                      }`}
                    />
                    <div
                      aria-hidden="true"
                      className="[grid-area:1/1/2/2] invisible px-4 py-2 text-sm border whitespace-pre-wrap break-words"
                    >
                      {text || "Enter this version"}{" "}
                    </div>
                  </div>
                  {localValidationAttempted && !text.trim() && (
                    <p className="text-xs text-red-500 mt-1">
                      Version cannot be empty
                    </p>
                  )}
                </div>
                <Tooltip content="Remove version" position="top">
                  <button
                    type="button"
                    aria-label="Remove version"
                    onClick={() =>
                      isTextRole(message) &&
                      setRoleChange({ kind: "remove", role: message.role, name })
                    }
                    className="w-7 h-7 mt-1 flex-shrink-0 rounded-md flex items-center justify-center cursor-pointer text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
                  >
                    <CloseIcon className="w-4 h-4" />
                  </button>
                </Tooltip>
              </div>
            </div>
          );
        })}
      </div>
    ) : null;

  // Shown in its own right-hand column for a labelling item, in the left
  // column otherwise.
  const renderEvaluatorsSection = () => (
    <div className="relative flex flex-col flex-1 min-h-0 min-w-0">
      <div className="flex items-center justify-between mb-2 shrink-0">
        <label className="text-base font-medium text-foreground">
          Evaluators
        </label>
        {!isLabelItem && (
          <button
            onClick={() => {
              if (evaluatorPickerOpen) {
                closeEvaluatorPicker();
              } else {
                setEvaluatorPickerSelectedIds(new Set());
                setEvaluatorPickerOpen(true);
              }
            }}
            // Not disabled when the pool is empty: the
            // dropdown explains what to do about it,
            // which a greyed-out button cannot.
            disabled={evaluatorsLoading || isLoading}
            // Tinted violet so the action stands out from
            // the neutral form chrome around it. Validation
            // error state overrides border/text to red.
            className={`px-3 py-1.5 text-sm font-medium rounded-lg border cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed bg-violet-500/12 border-violet-500/45 text-violet-950 dark:text-violet-100 hover:bg-violet-500/22 dark:hover:bg-violet-500/18 ${
              localValidationAttempted &&
              isEvaluatorTab &&
              attachedEvaluators.length === 0
                ? "!border-red-500 !text-red-500 !bg-red-500/10"
                : ""
            }`}
          >
            Add evaluator
          </button>
        )}
      </div>

      {/* Evaluator picker dropdown */}
      {evaluatorPickerOpen && (
        <>
          <div
            className="fixed inset-0 z-[99]"
            onClick={closeEvaluatorPicker}
          />
          <div className="absolute right-0 top-9 mt-1 w-[26rem] max-w-[calc(100vw-2rem)] max-h-80 flex flex-col bg-background border border-border rounded-xl shadow-2xl z-[100] overflow-hidden">
            {/* Sticky search bar */}
            <div className="p-2 border-b border-border bg-background">
              <input
                type="text"
                value={evaluatorPickerSearch}
                onChange={(e) =>
                  setEvaluatorPickerSearch(e.target.value)
                }
                placeholder="Search evaluators"
                autoFocus
                className="w-full h-9 px-3 rounded-md text-sm bg-background text-foreground placeholder:text-muted-foreground border border-border focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>
            <div className="flex-1 overflow-y-auto">
              {(() => {
                const remaining = availableLLMEvaluators.filter(
                  (o) =>
                    !attachedEvaluators.some(
                      (a) => a.evaluator_uuid === o.uuid,
                    ) &&
                    (activeTab === "conversation"
                      ? o.evaluator_type ===
                        CONVERSATION_EVALUATOR_TYPE
                      : o.evaluator_type ===
                        nextReplyEvaluatorType),
                );
                if (remaining.length === 0) {
                  const wantedType =
                    activeTab === "conversation"
                      ? CONVERSATION_EVALUATOR_TYPE
                      : nextReplyEvaluatorType;
                  const anyOfType = availableLLMEvaluators.some(
                    (o) => o.evaluator_type === wantedType,
                  );
                  return (
                    <div className="px-4 py-6 text-sm text-muted-foreground text-center">
                      {anyOfType
                        ? "Every evaluator of this type is already added to this test."
                        : "No evaluators of this type yet. Create one on the agent's Evaluators tab, then come back here."}
                    </div>
                  );
                }
                const matches = getAvailablePickerEvaluators();
                if (matches.length === 0) {
                  return (
                    <div className="px-4 py-6 text-sm text-muted-foreground text-center">
                      No evaluators match &ldquo;
                      {evaluatorPickerSearch}&rdquo;.
                    </div>
                  );
                }
                const defaults =
                  matches.filter(isDefaultEvaluator);
                const mine = matches.filter(isOwnedEvaluator);
                const showSections =
                  defaults.length > 0 && mine.length > 0;
                const renderRow = (o: LLMEvaluatorOption) => {
                  const checked =
                    evaluatorPickerSelectedIds.has(o.uuid);
                  return (
                    <div
                      key={o.uuid}
                      className="flex items-start gap-3 px-4 py-2.5 hover:bg-muted/30 transition-colors"
                    >
                      <CheckboxInput
                        aria-label={`Select ${o.name}`}
                        checked={checked}
                        onChange={() =>
                          toggleEvaluatorPickerSelection(
                            o.uuid,
                          )
                        }
                      />
                      {/* Opens the prompt on top rather than
                          ticking the box, so an evaluator can
                          be read before it is added. */}
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewEvaluator({
                            uuid: o.uuid,
                            name: o.name,
                          })
                        }
                        className="min-w-0 flex-1 text-left cursor-pointer focus:outline-none"
                      >
                        <div className="text-sm font-medium text-foreground">
                          {o.name}
                        </div>
                        {o.description && (
                          <div className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                            {o.description}
                          </div>
                        )}
                      </button>
                    </div>
                  );
                };
                const renderSection = (
                  label: string,
                  options: LLMEvaluatorOption[],
                ) => (
                  <div>
                    {showSections && (
                      <div className="px-4 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {label}
                      </div>
                    )}
                    {options.map(renderRow)}
                  </div>
                );
                return (
                  <>
                    {mine.length > 0 &&
                      renderSection("My evaluators", mine)}
                    {defaults.length > 0 &&
                      renderSection("Default", defaults)}
                  </>
                );
              })()}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border p-2 bg-background">
              <button
                type="button"
                onClick={() => {
                  closeEvaluatorPicker();
                  setCreateEvaluatorOpen(true);
                }}
                className="h-8 px-3 rounded-md text-sm font-medium border cursor-pointer transition-colors bg-emerald-500/12 border-emerald-500/45 text-emerald-950 dark:text-emerald-100 hover:bg-emerald-500/22 dark:hover:bg-emerald-500/18"
              >
                Create evaluator
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected =
                    getAvailablePickerEvaluators().filter((o) =>
                      evaluatorPickerSelectedIds.has(o.uuid),
                    );
                  attachEvaluatorsFromOptions(selected);
                }}
                disabled={evaluatorPickerSelectedIds.size === 0}
                className="h-8 px-3 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {evaluatorPickerSelectedIds.size > 0
                  ? `Add (${evaluatorPickerSelectedIds.size})`
                  : "Add"}
              </button>
            </div>
          </div>
        </>
      )}

      {/* Empty / loading state */}
      {evaluatorsLoading && attachedEvaluators.length === 0 && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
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
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          Loading evaluators
        </div>
      )}
      {!evaluatorsLoading &&
        attachedEvaluators.length === 0 && (
          <div
            className={`text-sm py-4 ${
              localValidationAttempted && isEvaluatorTab
                ? "text-red-500"
                : "text-muted-foreground"
            }`}
          >
            {activeTab === "conversation"
              ? "Add at least one evaluator to grade the full conversation"
              : "Add at least one evaluator to grade the agent's next reply"}
          </div>
        )}

      {/* Attached evaluator cards */}
      <div
        ref={evaluatorsContainerRef}
        data-tour="test-evaluators-area"
        className="flex-1 min-h-0 overflow-y-auto space-y-4 pr-1"
      >
        {/* Only the evaluators that score this item: a tool call item is
            scored only by tool call evaluators, any other item only by the rest. */}
        {showsExpectedToolCalls &&
          isToolCallItem &&
          !attachedEvaluators.some(evaluatorFits) && (
            <PendingToolCallEvaluatorCard />
          )}
        {attachedEvaluators.filter(evaluatorFits).map((ev) => (
          <div
            key={ev.evaluator_uuid}
            className="border border-border rounded-lg p-4 bg-background"
          >
            {/* The gap below only separates the name from the
                variable fields, so a card with no variables
                does not carry it. */}
            <div
              className={`flex items-start justify-between gap-2 ${
                ev.variables.length > 0 ? "mb-3" : ""
              }`}
            >
              {/* Opens the prompt on top, so how this
                  evaluator judges can be read without leaving
                  the test. */}
              <button
                type="button"
                onClick={() =>
                  setPreviewEvaluator({
                    uuid: ev.evaluator_uuid,
                    name: ev.name,
                  })
                }
                className="min-w-0 flex-1 text-left cursor-pointer focus:outline-none"
              >
                <div className="text-sm font-semibold text-foreground">
                  {ev.name}
                </div>
                {ev.description && (
                  <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                    {ev.description}
                  </div>
                )}
              </button>
              {!isLabelItem && (
                <button
                  onClick={() =>
                    removeAttachedEvaluator(ev.evaluator_uuid)
                  }
                  className="text-muted-foreground hover:text-red-500 transition-colors cursor-pointer"
                  aria-label={`Remove ${ev.name}`}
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
              )}
            </div>

            {ev.variables.length > 0 && (
              <div className="space-y-3">
                {ev.variables.map((v) => {
                  // Uniform rendering for every evaluator variable:
                  // a small `{{name}}` monospace hint + textarea
                  // whose placeholder is the variable's
                  // `description` (falling back to `default`, then
                  // a generic prompt). No special-case label —
                  // the description carries the user-facing copy.
                  const placeholder =
                    v.description && v.description.length > 0
                      ? v.description
                      : v.default && v.default.length > 0
                        ? v.default
                        : `Enter value for {{${v.name}}}`;
                  const value =
                    ev.variable_values[v.name] ?? "";
                  const isMissing =
                    localValidationAttempted &&
                    isEvaluatorTab &&
                    value.trim().length === 0;
                  return (
                    <div key={v.name}>
                      <div className="text-xs text-muted-foreground mb-1.5">
                        <code className="font-mono">{`{{${v.name}}}`}</code>
                      </div>
                      <textarea
                        value={value}
                        onChange={(e) =>
                          updateEvaluatorVariableValue(
                            ev.evaluator_uuid,
                            v.name,
                            e.target.value,
                          )
                        }
                        placeholder={placeholder}
                        rows={4}
                        className={`w-full px-4 py-3 rounded-lg text-base bg-background text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent resize-none ${
                          isMissing
                            ? "border-red-500"
                            : "border-border"
                        }`}
                      />
                      {isMissing && (
                        <p className="text-xs text-red-500 mt-1">
                          Value cannot be empty
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  if (!isOpen) return null;

  // During the intro picker nothing has been entered yet, so a backdrop
  // click can close immediately without the "discard changes?" guard.
  const handleBackdropDismiss = typeChosen ? handleBackdropClick : onClose;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        onClick={handleBackdropDismiss}
      />

      {/* Create-phase intro: pick what to test, preview an example of that
          kind of test, then continue. Once confirmed, the type is locked for
          this test — same as an existing test's type cannot be changed. */}
      {!typeChosen && (
        <TestTypePicker
          title="Create a test"
          agentNature={agentNature}
          onNext={chooseTestType}
          onClose={onClose}
        />
      )}

      {/* Close Confirmation Dialog */}
      {showCloseConfirmation && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={handleCancelClose}
          />
          <div className="relative bg-background rounded-xl shadow-2xl border border-border p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-semibold text-foreground mb-2">
              Discard changes?
            </h3>
            <p className="text-sm text-muted-foreground mb-6">
              You have unsaved changes. Are you sure you want to close this
              dialog? Your changes will be lost.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                onClick={handleCancelClose}
                className="h-10 px-4 rounded-lg text-sm font-medium bg-background text-foreground hover:bg-muted transition-colors cursor-pointer border border-border"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmClose}
                className="h-10 px-4 rounded-lg text-sm font-medium bg-red-500 text-white hover:bg-red-600 transition-colors cursor-pointer"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}

      {roleChange && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div className="absolute inset-0 bg-black/30" onClick={() => setRoleChange(null)} />
          <div className="relative bg-background rounded-xl shadow-2xl border border-border p-6 max-w-sm w-full mx-4">
            <h3 className="text-lg font-semibold text-foreground mb-2">
              {roleChange.kind === "heading"
                ? roleChange.to
                  ? `Use "${roleChange.to}" on all ${roleChange.role} messages?`
                  : `Clear the heading on all ${roleChange.role} messages?`
                : roleChange.kind === "rename"
                  ? `Rename "${roleChange.from}" to "${roleChange.to}" on all ${roleChange.role} messages?`
                  : `Remove "${roleChange.name}" from all ${roleChange.role} messages?`}
            </h3>
            <p className="text-sm text-muted-foreground mb-6">
              {`This applies to every ${roleChange.role} message`}
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setRoleChange(null)}
                className="h-10 px-4 rounded-lg text-sm font-medium bg-background text-foreground hover:bg-muted transition-colors cursor-pointer border border-border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyRoleChange}
                className={`h-10 px-4 rounded-lg text-sm font-medium cursor-pointer ${
                  roleChange.kind === "remove"
                    ? "bg-red-500 text-white hover:bg-red-600 transition-colors"
                    : "bg-foreground text-background hover:opacity-90 transition-opacity"
                }`}
              >
                {roleChange.kind === "heading"
                  ? "Update all"
                  : roleChange.kind === "rename"
                    ? "Rename all"
                    : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Run-with-unsaved-changes confirmation. Only reachable while editing
          with unsaved edits; offers save-then-run or discard-and-run. */}
      {showRunUnsavedConfirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setShowRunUnsavedConfirm(false)}
          />
          <div className="relative bg-background rounded-2xl shadow-2xl border border-border p-6 max-w-lg w-full mx-4">
            <button
              onClick={() => setShowRunUnsavedConfirm(false)}
              className="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              aria-label="Cancel"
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
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
            <h3 className="text-lg font-semibold text-foreground mb-1 pr-8">
              Unsaved changes
            </h3>
            <p className="text-sm text-muted-foreground mb-6">
              Do you want to discard your changes and run the test with the last
              saved version?
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                onClick={handleDiscardAndRunFromPrompt}
                className="h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap bg-background text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer border border-red-500/40"
              >
                Discard and run
              </button>
              <button
                onClick={handleSaveAndRunFromPrompt}
                className="h-10 px-4 rounded-lg text-sm font-medium whitespace-nowrap bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer"
              >
                Save and run
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dialog */}
      {typeChosen && (
        <div
          className={`relative w-full max-w-[90rem] h-[95vh] md:h-[85vh] mx-2 md:mx-4 bg-background rounded-xl md:rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-border transition-all duration-300 ease-out ${
            editorEntered ? "opacity-100 scale-100" : "opacity-0 scale-95"
          }`}
        >
          {/* Close — floats in the dialog's top-right, vertically centred
              on the first row instead of taking a whole row of its own. That
              row is the stepping row when there is one (48px tall, so 8px of
              space above a 32px button), and the type header / info banner
              otherwise. */}
          <button
            onClick={() => (isLabelItem ? confirmDiscard(onClose) : onClose())}
            disabled={isCreating || isLoading}
            className={`absolute ${
              hasTopRow ? "top-2.5 md:top-2" : "top-2.5 md:top-3"
            } right-3 z-20 w-8 h-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
            aria-label="Close"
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
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>

          {navView && (
            <div
              className={`absolute ${
                hasTopRow ? "top-2.5 md:top-2" : "top-2.5 md:top-3"
              } right-12 z-20`}
            >
              <ViewItemButton
                onClick={navView}
                disabled={isCreating || isLoading}
              />
            </div>
          )}

          {/* Previous / next test: a thin row of its own across the top, so
              nothing sits on the information banner below it. The close
              button floats in this row's right-hand end. */}
          <DialogNavRow
            noun={itemNoun}
            onPrev={navPrev}
            onNext={navNext}
            hasPrev={hasPrev}
            hasNext={hasNext}
            position={position}
          />
          {navView && !stepsBetweenTests && (
            <div
              className="shrink-0 h-12 border-b border-border hidden md:block"
              data-testid="preview-row"
            />
          )}

          {/* Columns — row on desktop, stacked on mobile. The footer below
              sits outside this row so it spans the dialog's full width. */}
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            {/* Left Column - Form */}
            <div
              style={
                {
                  "--form-column-width": `${leftColumn.percent}%`,
                } as React.CSSProperties
              }
              className="w-full md:w-[var(--form-column-width)] md:shrink-0 flex flex-col min-h-0 border-b md:border-b-0 border-border"
            >
              {/* Content */}
              <div
                className={`flex-1 min-h-0 overflow-x-visible p-4 md:p-6 ${
                  isEvaluatorTab && !isLoading && !isLabelItem
                    ? "flex flex-col overflow-hidden"
                    : "overflow-y-auto"
                }`}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center py-12">
                    <svg
                      className="w-6 h-6 animate-spin text-foreground"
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
                  </div>
                ) : isEvaluatorTab ? (
                  <div className="flex flex-col flex-1 min-h-0 gap-6">
                    {/* Name */}
                    <div className="shrink-0">
                      <label className="block text-base font-medium text-foreground mb-2">
                        {ItemNoun} name
                      </label>
                      <input
                        type="text"
                        value={testName}
                        onChange={(e) => setTestName(e.target.value)}
                        placeholder={`Your ${itemNoun} name`}
                        className={`w-full h-11 px-4 rounded-lg text-base bg-background text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                          nameError ||
                          (localValidationAttempted &&
                            isEvaluatorTab &&
                            !testName.trim())
                            ? "border-red-500"
                            : "border-border"
                        }`}
                      />
                      {nameError ? (
                        <p className="text-xs text-red-500 mt-1">{nameError}</p>
                      ) : (
                        localValidationAttempted &&
                        isEvaluatorTab &&
                        !testName.trim() && (
                          <p className="text-xs text-red-500 mt-1">
                            {ItemNoun} name cannot be empty
                          </p>
                        )
                      )}
                    </div>

                    {/* Description (labelling items only) */}
                    {isLabelItem && setItemDescription && (
                      <div className="shrink-0">
                        <label className="block text-base font-medium text-foreground">
                          Description
                        </label>
                        <p className="text-xs text-muted-foreground mt-1 mb-2">
                          Any details about this item to help annotators while labelling
                        </p>
                        <textarea
                          value={itemDescription ?? ""}
                          onChange={(e) => setItemDescription(e.target.value)}
                          placeholder="Mother asks when her baby's next vaccine is due"
                          rows={3}
                          className="w-full px-4 py-2.5 rounded-lg text-base bg-background text-foreground placeholder:text-muted-foreground border border-border focus:outline-none focus:ring-2 focus:ring-accent resize-y"
                        />
                      </div>
                    )}

                    {isLabelItem && setItemMetadata && (
                      <div className="shrink-0">
                        <MetadataFieldsEditor
                          rows={itemMetadata ?? []}
                          onRowsChange={setItemMetadata}
                        />
                      </div>
                    )}

                    {showsExpectedToolCalls && (
                      <div className="shrink-0">
                        <ToolCallExpectationsEditor
                          editor={toolExpectations}
                          heading="Expected tool calls"
                          emptyText={EXPECTED_TOOL_CALLS_HELP}
                          availableTools={availableTools}
                          availableToolsLoading={availableToolsLoading}
                          accessToken={backendAccessToken ?? undefined}
                          onToolSaved={handleToolSaved}
                          onCreateTool={() => setCreateToolOpen(true)}
                          showErrors={localValidationAttempted}
                        />
                      </div>
                    )}

                    {!isLabelItem && renderEvaluatorsSection()}
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Test Name */}
                    <div>
                      <label className="block text-base font-medium text-foreground mb-2">
                        Test name
                      </label>
                      <input
                        type="text"
                        value={testName}
                        onChange={(e) => setTestName(e.target.value)}
                        placeholder="Your test name"
                        className={`w-full h-11 px-4 rounded-lg text-base bg-background text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                          nameError ||
                          (localValidationAttempted &&
                            activeTab === "tool-invocation" &&
                            !testName.trim())
                            ? "border-red-500"
                            : "border-border"
                        }`}
                      />
                      {nameError && (
                        <p className="text-xs text-red-500 mt-1">{nameError}</p>
                      )}
                    </div>

                    <ToolCallExpectationsEditor
                      editor={toolExpectations}
                      heading="Tools to test"
                      emptyText="Select which tools should be called and the expected parameters. If the agent does not call the right tools or calls them with the wrong parameters, the test will fail."
                      availableTools={availableTools}
                      availableToolsLoading={availableToolsLoading}
                      accessToken={backendAccessToken ?? undefined}
                      onToolSaved={handleToolSaved}
                      onCreateTool={() => setCreateToolOpen(true)}
                      showErrors={
                        localValidationAttempted &&
                        activeTab === "tool-invocation"
                      }
                      requireAtLeastOne
                    />
                  </div>
                )}
              </div>
            </div>

            <ResizeHandle
              onMouseDown={leftColumn.startDrag}
              label="Resize the form column"
            />

            {/* Middle Column - Chat Messages */}
            <div className="w-full md:flex-1 md:min-w-0 flex flex-col min-h-0 bg-muted/30 overflow-visible">
              {/* Info banner */}
              <div className="pl-4 md:pl-6 pr-12 py-3 md:py-4 border-b border-border bg-blue-500/5">
                <div className="flex items-start gap-3">
                  <svg
                    className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
                    />
                  </svg>
                  <p className="text-sm text-foreground leading-relaxed">
                    {requireAssistantLastMessage
                      ? "Your evaluators read this whole conversation and score only the agent's final answer, highlighted below. That is the agent's last message, together with any tool calls it made at the end."
                      : activeTab === "conversation"
                        ? "Given the conversation history, the agent's response is added to the conversation and the full updated conversation is graded using the evaluators added to the test"
                        : activeTab === "tool-invocation"
                          ? isGeneralTest
                            ? "Given the input, check whether the agent calls the right tools with the expected parameters"
                            : "Given the conversation history, check whether the agent calls the right tools with the expected parameters"
                          : isGeneralTest
                            ? "The agent's output is graded using the evaluators added to the test"
                            : "Given the conversation history, the agent's response is graded using the evaluators added to the test"}
                  </p>
                </div>
              </div>
              {/* Chat Messages Area */}
              <div
                data-tour="test-conversation"
                className="flex-1 min-h-0 overflow-y-auto overflow-x-visible p-4 md:p-6"
              >
                {usesPlainInput ? (
                  /* General agent: a single plain-text input, no conversation. */
                  <div className="h-full flex flex-col">
                    <label className="block text-base font-medium text-foreground mb-2">
                      Input
                    </label>
                    <textarea
                      value={generalInput}
                      onChange={(e) => setGeneralInput(e.target.value)}
                      placeholder="Enter the input given to the agent"
                      rows={10}
                      className="w-full flex-1 px-4 py-2.5 rounded-lg text-base bg-background text-foreground placeholder:text-muted-foreground border border-border focus:outline-none focus:ring-2 focus:ring-accent resize-y"
                    />
                    {localValidationAttempted && !generalInput.trim() && (
                      <p className="text-xs text-red-500 mt-1">
                        Input cannot be empty
                      </p>
                    )}
                  </div>
                ) : chatMessages.length === 0 ? (
                  /* Empty State Placeholder */
                  <div className="h-full flex flex-col items-center justify-center text-center px-8">
                    {/* Globe with chat icon */}
                    <div className="mb-6">
                      <svg
                        className="w-24 h-24 text-muted-foreground"
                        viewBox="0 0 100 100"
                        fill="none"
                      >
                        {/* Globe */}
                        <circle
                          cx="45"
                          cy="50"
                          r="30"
                          stroke="currentColor"
                          strokeWidth="2"
                          fill="none"
                        />
                        <ellipse
                          cx="45"
                          cy="50"
                          rx="12"
                          ry="30"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          fill="none"
                        />
                        <path
                          d="M15 50 Q45 35 75 50"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          fill="none"
                        />
                        <path
                          d="M15 50 Q45 65 75 50"
                          stroke="currentColor"
                          strokeWidth="1.5"
                          fill="none"
                        />
                        {/* Chat bubbles */}
                        <circle
                          cx="70"
                          cy="30"
                          r="12"
                          className="fill-muted"
                          stroke="currentColor"
                          strokeWidth="2"
                        />
                        <circle cx="66" cy="30" r="1.5" fill="currentColor" />
                        <circle cx="70" cy="30" r="1.5" fill="currentColor" />
                        <circle cx="74" cy="30" r="1.5" fill="currentColor" />
                        {/* Shadow */}
                        <ellipse
                          cx="45"
                          cy="88"
                          rx="18"
                          ry="4"
                          fill="currentColor"
                          opacity="0.2"
                        />
                      </svg>
                    </div>

                    <h3 className="text-xl font-semibold text-foreground mb-3">
                      No conversation context
                    </h3>

                    <p className="text-muted-foreground text-sm mb-6 max-w-md leading-relaxed">
                      The agent&apos;s response to the last user message will be
                      evaluated against the success criteria using examples
                      provided. Previous messages will be passed as context.
                    </p>

                    <p className="text-muted-foreground text-sm mb-4">
                      Create conversation context starting with
                    </p>

                    {/* Conversation starter buttons. Semantic tint per role so
                    they match the per-row +-menu items below — agent = sky,
                    user = amber. */}
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => addChatMessage("agent")}
                        className="px-4 py-2.5 rounded-xl border cursor-pointer transition-colors flex items-center gap-2 bg-sky-500/12 border-sky-500/45 text-sky-950 dark:text-sky-100 hover:bg-sky-500/22 dark:hover:bg-sky-500/18"
                      >
                        <svg
                          className="w-5 h-5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={1.5}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25zm.75-12h9v9h-9v-9z"
                          />
                        </svg>
                        <span className="text-sm font-medium">
                          Agent message
                        </span>
                      </button>
                      <button
                        onClick={() => addChatMessage("user")}
                        className="px-4 py-2.5 rounded-xl border cursor-pointer transition-colors flex items-center gap-2 bg-amber-500/12 border-amber-500/45 text-amber-950 dark:text-amber-100 hover:bg-amber-500/22 dark:hover:bg-amber-500/18"
                      >
                        <svg
                          className="w-5 h-5"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={1.5}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"
                          />
                        </svg>
                        <span className="text-sm font-medium">
                          User message
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {chatMessages.map((message, index) => {
                      const mustFill = mustFillArgs(message);
                      const isEvalTarget =
                        requireAssistantLastMessage &&
                        evalTargetStart >= 0 &&
                        index >= evalTargetStart;
                      const lastNonToolResponseIndex =
                        chatMessages.length -
                        1 -
                        (chatMessages[chatMessages.length - 1]?.role ===
                        "tool_response"
                          ? 1
                          : 0);
                      const isLastNonToolResponse =
                        index === lastNonToolResponseIndex;
                      const showInlineDelete =
                        message.role !== "tool_response" &&
                        !isLastNonToolResponse;
                      const turnTimestamp = formatTurnTimestamp(
                        message.createdAt,
                      );
                      return (
                        <div
                          key={message.id}
                          className={`space-y-2 ${
                            message.role === "user"
                              ? "flex flex-col items-end"
                              : ""
                          } ${
                            isEvalTarget
                              ? "border-l-2 border-blue-500 pl-4 -ml-4"
                              : ""
                          }`}
                        >
                          {/* Message Header - show for agent messages and tool calls */}
                          {((message.role === "agent" && !isLabelItem) ||
                            message.role === "tool_call") && (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-medium text-foreground">
                                {message.role === "tool_call"
                                  ? "Agent Tool Call"
                                  : "Agent"}
                              </span>
                              {isEvalTarget && evalTargetPill}
                            </div>
                          )}

                          {/* Message Bubble - for agent and user messages */}
                          {(message.role === "agent" ||
                            message.role === "user") &&
                            (() => {
                              const isEmpty =
                                localValidationAttempted && needsText(message);
                              const inlineDeleteBtn = showInlineDelete ? (
                                <Tooltip
                                  content="Remove message"
                                  position="top"
                                >
                                  <button
                                    aria-label="Remove message"
                                    onClick={() =>
                                      removeChatMessage(message.id)
                                    }
                                    className="w-8 h-8 flex-shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-red-500/10 border-red-500/40 text-red-500 hover:bg-red-500/20 hover:border-red-500/60"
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
                                        d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                                      />
                                    </svg>
                                  </button>
                                </Tooltip>
                              ) : null;
                              return (
                                <div
                                  className={`flex w-full items-start gap-2 ${
                                    message.role === "user"
                                      ? "flex-row-reverse"
                                      : ""
                                  }`}
                                >
                                  {inlineDeleteBtn && (
                                    <div className="flex flex-col gap-2 flex-shrink-0">
                                      {inlineDeleteBtn}
                                      {attachButton(message)}
                                    </div>
                                  )}
                                  <div className="w-fit max-w-[50%] min-w-[180px] flex flex-col">
                                    {message.role === "user" &&
                                      isLabelItem && (
                                        renderHeadingInput(message, "User")
                                      )}
                                    {message.role === "agent" &&
                                      isLabelItem && (
                                        <div className="flex items-center gap-2 mb-1 w-max">
                                          {renderHeadingInput(message, "Agent")}
                                          {isEvalTarget && evalTargetPill}
                                        </div>
                                      )}
                                    {fileUploads[message.id]?.uploading ? (
                                      <div className="mb-2">
                                        <UploadingFile
                                          name={
                                            fileUploads[message.id].uploading!
                                          }
                                        />
                                      </div>
                                    ) : (
                                      message.file && (
                                        <div className="mb-2">
                                          {canAttachFiles ? (
                                            <AttachedFile
                                              file={message.file}
                                              onRemove={() =>
                                                setMessageFile(
                                                  message.id,
                                                  undefined,
                                                )
                                              }
                                            />
                                          ) : (
                                            <MessageFile file={message.file} />
                                          )}
                                        </div>
                                      )
                                    )}
                                    <textarea
                                      value={message.content}
                                      placeholder={
                                        message.file
                                          ? filePlaceholder(message.file)
                                          : message.role === "agent"
                                            ? "Enter agent message"
                                            : "Enter user message"
                                      }
                                      onChange={(e) => {
                                        updateChatMessage(
                                          message.id,
                                          e.target.value,
                                        );
                                        // Auto-resize textarea
                                        e.target.style.height = "auto";
                                        e.target.style.height = `${e.target.scrollHeight}px`;
                                      }}
                                      onInput={(e) => {
                                        // Auto-resize on initial render and paste
                                        const target =
                                          e.target as HTMLTextAreaElement;
                                        target.style.height = "auto";
                                        target.style.height = `${target.scrollHeight}px`;
                                      }}
                                      ref={autoSizeOnMount}
                                      data-msg-id={message.id}
                                      rows={1}
                                      className={`[field-sizing:content] min-w-[180px] max-w-full px-4 py-2 rounded-xl text-sm text-foreground border focus:outline-none focus:ring-1 resize-none overflow-hidden placeholder:text-muted-foreground ${
                                        isEmpty
                                          ? "border-red-500 focus:ring-red-500"
                                          : "focus:ring-accent " +
                                            (message.role === "agent"
                                              ? "bg-background border-border"
                                              : "bg-accent border-border")
                                      }`}
                                    />
                                    {isEmpty && (
                                      <p className="text-xs text-red-500 mt-1">
                                        Message cannot be empty
                                      </p>
                                    )}
                                    <AttachFileError
                                      message={
                                        fileUploads[message.id]?.error ?? null
                                      }
                                    />
                                    {turnTimestamp && (
                                      <span
                                        className={`text-[11px] text-muted-foreground tabular-nums mt-1 ${
                                          message.role === "user"
                                            ? "self-start"
                                            : "self-end"
                                        }`}
                                      >
                                        {turnTimestamp}
                                      </span>
                                    )}
                                    {renderVersions(message)}
                                  </div>
                                </div>
                              );
                            })()}

                          {/* Tool Call Display */}
                          {message.role === "tool_call" && (
                            <div className="flex w-full items-start gap-2">
                              {/* Delete button on the LEFT of the tool-call card
                              so it aligns with how previous agent message
                              rows place it (tool calls are always an agent
                              action, never a user one). Rendered first in
                              source order so flexbox lays it out at the
                              start of the row. */}
                              {showInlineDelete && (
                                <Tooltip
                                  content="Remove message"
                                  position="top"
                                >
                                  <button
                                    aria-label="Remove message"
                                    onClick={() =>
                                      removeChatMessage(message.id)
                                    }
                                    className="w-8 h-8 flex-shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-red-500/10 border-red-500/40 text-red-500 hover:bg-red-500/20 hover:border-red-500/60"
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
                                        d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                                      />
                                    </svg>
                                  </button>
                                </Tooltip>
                              )}
                              <div className="w-1/2 flex flex-col">
                                <div className="bg-muted border border-border rounded-2xl p-4">
                                  <div className="flex items-center gap-2 mb-1.5">
                                    <svg
                                      className="w-4 h-4 text-muted-foreground"
                                      fill="none"
                                      viewBox="0 0 24 24"
                                      stroke="currentColor"
                                      strokeWidth={1.5}
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z"
                                      />
                                    </svg>
                                    <span className="text-sm font-medium text-foreground">
                                      {message.toolName}
                                    </span>
                                    {message.isWebhook && (
                                      <span className="text-xs text-muted-foreground bg-background px-2 py-0.5 rounded">
                                        Webhook
                                      </span>
                                    )}
                                    {(() => {
                                      const tool = message.isInbuilt
                                        ? undefined
                                        : findFormTool(
                                            message.toolId,
                                            message.toolName,
                                          );
                                      return tool ? (
                                        <span className="ml-auto">
                                          <OpenToolButton
                                            tool={tool}
                                            accessToken={
                                              backendAccessToken ?? undefined
                                            }
                                            onToolSaved={handleToolSaved}
                                          />
                                        </span>
                                      ) : null;
                                    })()}
                                  </div>
                                  {message.toolParams &&
                                    message.toolParams.length > 0 && (
                                      <div className="space-y-3 mt-3">
                                        {/* Group parameters by type for webhook tools */}
                                        {message.toolParams.some(
                                          (p) => p.group,
                                        ) ? (
                                          <>
                                            {/* Query Parameters */}
                                            {message.toolParams.filter(
                                              (p) => p.group === "query",
                                            ).length > 0 && (
                                              <div className="bg-background border border-border rounded-xl p-3">
                                                <h5 className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wide">
                                                  Query
                                                </h5>
                                                <div className="space-y-3">
                                                  {message.toolParams
                                                    .filter(
                                                      (p) =>
                                                        p.group === "query",
                                                    )
                                                    .map((param, idx) => {
                                                      const isEmpty =
                                                        !param.value.trim();
                                                      const showError =
                                                        localValidationAttempted &&
                                                        isEmpty &&
                                                        mustFill;
                                                      return (
                                                        <div key={idx}>
                                                          <label className="block text-sm font-medium text-foreground mb-1.5">
                                                            {param.name}
                                                          </label>
                                                          <input
                                                            type="text"
                                                            value={param.value}
                                                            onChange={(e) =>
                                                              updateToolCallParam(
                                                                message.id,
                                                                param.name,
                                                                e.target.value,
                                                                param.group,
                                                              )
                                                            }
                                                            placeholder={`Enter ${param.name}`}
                                                            data-tool-call-id={
                                                              message.id
                                                            }
                                                            className={`w-full h-10 px-3 rounded-lg text-sm bg-muted text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                                                              showError
                                                                ? "border-red-500"
                                                                : "border-border"
                                                            }`}
                                                          />
                                                          {showError && (
                                                            <p className="text-xs text-red-500 mt-1">
                                                              This field cannot
                                                              be empty
                                                            </p>
                                                          )}
                                                        </div>
                                                      );
                                                    })}
                                                </div>
                                              </div>
                                            )}
                                            {/* Body Parameters */}
                                            {message.toolParams.filter(
                                              (p) => p.group === "body",
                                            ).length > 0 && (
                                              <div className="bg-background border border-border rounded-xl p-3">
                                                <h5 className="text-xs font-medium text-muted-foreground mb-3 uppercase tracking-wide">
                                                  Body
                                                </h5>
                                                <div className="space-y-3">
                                                  {message.toolParams
                                                    .filter(
                                                      (p) => p.group === "body",
                                                    )
                                                    .map((param, idx) => {
                                                      const isEmpty =
                                                        !param.value.trim();
                                                      const showError =
                                                        localValidationAttempted &&
                                                        isEmpty &&
                                                        mustFill;
                                                      return (
                                                        <div key={idx}>
                                                          <label className="block text-sm font-medium text-foreground mb-1.5">
                                                            {param.name}
                                                          </label>
                                                          <input
                                                            type="text"
                                                            value={param.value}
                                                            onChange={(e) =>
                                                              updateToolCallParam(
                                                                message.id,
                                                                param.name,
                                                                e.target.value,
                                                                param.group,
                                                              )
                                                            }
                                                            placeholder={`Enter ${param.name}`}
                                                            data-tool-call-id={
                                                              message.id
                                                            }
                                                            className={`w-full h-10 px-3 rounded-lg text-sm bg-muted text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                                                              showError
                                                                ? "border-red-500"
                                                                : "border-border"
                                                            }`}
                                                          />
                                                          {showError && (
                                                            <p className="text-xs text-red-500 mt-1">
                                                              This field cannot
                                                              be empty
                                                            </p>
                                                          )}
                                                        </div>
                                                      );
                                                    })}
                                                </div>
                                              </div>
                                            )}
                                          </>
                                        ) : (
                                          /* Regular tool parameters */
                                          <div className="space-y-3">
                                            {message.toolParams.map(
                                              (param, idx) => {
                                                const isEmpty =
                                                  !param.value.trim();
                                                const showError =
                                                  localValidationAttempted &&
                                                  isEmpty &&
                                                  mustFill;
                                                return (
                                                  <div key={idx}>
                                                    <label className="block text-sm font-medium text-foreground mb-1.5">
                                                      {param.name}
                                                    </label>
                                                    <input
                                                      type="text"
                                                      value={param.value}
                                                      onChange={(e) =>
                                                        updateToolCallParam(
                                                          message.id,
                                                          param.name,
                                                          e.target.value,
                                                          param.group,
                                                        )
                                                      }
                                                      placeholder={`Enter ${param.name}`}
                                                      className={`w-full h-10 px-4 rounded-lg text-sm bg-background text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                                                        showError
                                                          ? "border-red-500"
                                                          : "border-border"
                                                      }`}
                                                    />
                                                    {showError && (
                                                      <p className="text-xs text-red-500 mt-1">
                                                        This field cannot be
                                                        empty
                                                      </p>
                                                    )}
                                                  </div>
                                                );
                                              },
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    )}
                                </div>
                                {turnTimestamp && (
                                  <span className="self-end text-[11px] text-muted-foreground tabular-nums mt-1">
                                    {turnTimestamp}
                                  </span>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Tool Response Display. Shown for every tool_call —
                           webhook tools default to a pre-filled JSON body and
                           require it; structured-output tools render an empty
                           optional box. */}
                          {message.role === "tool_response" && (
                            <div className="w-1/2">
                              <div className="bg-muted border border-border rounded-2xl p-4">
                                <div className="flex items-center gap-2 mb-1.5">
                                  <svg
                                    className="w-4 h-4 text-muted-foreground"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    stroke="currentColor"
                                    strokeWidth={1.5}
                                  >
                                    <path
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                                    />
                                  </svg>
                                  <span className="text-sm font-medium text-foreground">
                                    Tool Response
                                  </span>
                                  {message.isWebhook ? (
                                    <span className="text-red-500 text-xs">
                                      *
                                    </span>
                                  ) : (
                                    <span className="text-xs text-muted-foreground/70">
                                      (optional)
                                    </span>
                                  )}
                                </div>
                                <div className="mt-2">
                                  <textarea
                                    value={message.content}
                                    onChange={(e) =>
                                      updateChatMessage(
                                        message.id,
                                        e.target.value,
                                      )
                                    }
                                    placeholder={RESPONSE_PLACEHOLDER}
                                    rows={5}
                                    className={`w-full px-3 py-2 rounded-lg text-sm font-mono bg-background text-foreground placeholder:text-muted-foreground border focus:outline-none focus:ring-2 focus:ring-accent ${
                                      message.isWebhook &&
                                      localValidationAttempted &&
                                      !message.content.trim()
                                        ? "border-red-500"
                                        : "border-border"
                                    }`}
                                  />
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Message Actions — Delete + Add on the last non-tool-response message only.
                           Earlier messages get an inline delete button beside the bubble. */}
                          <div className="flex items-center gap-2 relative">
                            {message.role !== "tool_response" &&
                              isLastNonToolResponse && (
                                <Tooltip
                                  content="Remove message"
                                  position="top"
                                >
                                  <button
                                    aria-label="Remove message"
                                    onClick={() =>
                                      removeChatMessage(message.id)
                                    }
                                    className="w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-red-500/10 border-red-500/40 text-red-500 hover:bg-red-500/20 hover:border-red-500/60"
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
                                        d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                                      />
                                    </svg>
                                  </button>
                                </Tooltip>
                              )}
                            {isLastNonToolResponse && attachButton(message)}
                            {message.role !== "tool_response" &&
                              index ===
                                chatMessages.length -
                                  1 -
                                  (chatMessages[chatMessages.length - 1]
                                    ?.role === "tool_response"
                                    ? 1
                                    : 0) && (
                                <>
                                  <div
                                    className="relative"
                                    ref={toolCallAnchorRef}
                                  >
                                    <Tooltip
                                      content="Add message"
                                      position="top"
                                    >
                                      <button
                                        aria-label="Add message"
                                        onClick={() =>
                                          setAddMessageDropdownOpen(
                                            !addMessageDropdownOpen,
                                          )
                                        }
                                        className="w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-emerald-500/12 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/22 dark:hover:bg-emerald-500/18"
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
                                            d="M12 4.5v15m7.5-7.5h-15"
                                          />
                                        </svg>
                                      </button>
                                    </Tooltip>

                                    {/* Dropdown Menu */}
                                    {addMessageDropdownOpen &&
                                      typeof window !== "undefined" &&
                                      createPortal(
                                        <>
                                          <div
                                            className="fixed inset-0 z-[150]"
                                            onClick={() =>
                                              setAddMessageDropdownOpen(false)
                                            }
                                          />
                                          <div
                                            style={menuPosition(
                                              toolCallAnchorRect,
                                              160,
                                              message.role === "user",
                                            )}
                                            className="fixed bg-background border border-border rounded-lg shadow-xl z-[200] overflow-hidden whitespace-nowrap"
                                          >
                                          {/* Neutral rows (no bright fills) —
                                          the three options stay visually
                                          distinct via their icons (person /
                                          chip / crossed tools) and labels
                                          rather than colour. */}
                                          <button
                                            onClick={() => {
                                              addChatMessage("user");
                                              setAddMessageDropdownOpen(false);
                                            }}
                                            className="w-full px-3 py-1.5 flex items-center gap-2 transition-colors cursor-pointer text-foreground hover:bg-muted"
                                          >
                                            <svg
                                              className="w-4 h-4 text-muted-foreground"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                              strokeWidth={1.5}
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z"
                                              />
                                            </svg>
                                            <span className="text-sm">
                                              User message
                                            </span>
                                          </button>
                                          <button
                                            onClick={() => {
                                              addChatMessage("agent");
                                              setAddMessageDropdownOpen(false);
                                            }}
                                            className="w-full px-3 py-1.5 flex items-center gap-2 transition-colors cursor-pointer text-foreground hover:bg-muted"
                                          >
                                            <svg
                                              className="w-4 h-4 text-muted-foreground"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                              strokeWidth={1.5}
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M8.25 3v1.5M4.5 8.25H3m18 0h-1.5M4.5 12H3m18 0h-1.5m-15 3.75H3m18 0h-1.5M8.25 19.5V21M12 3v1.5m0 15V21m3.75-18v1.5m0 15V21m-9-1.5h10.5a2.25 2.25 0 002.25-2.25V6.75a2.25 2.25 0 00-2.25-2.25H6.75A2.25 2.25 0 004.5 6.75v10.5a2.25 2.25 0 002.25 2.25zm.75-12h9v9h-9v-9z"
                                              />
                                            </svg>
                                            <span className="text-sm">
                                              Agent message
                                            </span>
                                          </button>
                                          <button
                                            onClick={() => {
                                              setAddMessageDropdownOpen(false);
                                              setToolCallDropdownOpen(true);
                                            }}
                                            className="w-full px-3 py-1.5 flex items-center gap-2 transition-colors cursor-pointer text-foreground hover:bg-muted"
                                          >
                                            <svg
                                              className="w-4 h-4 text-muted-foreground"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                              strokeWidth={1.5}
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437l1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008z"
                                              />
                                            </svg>
                                            <span className="text-sm">
                                              Agent tool call
                                            </span>
                                          </button>
                                          <button
                                            onClick={() => {
                                              setAddMessageDropdownOpen(false);
                                              setCreateConversationToolOpen(
                                                true,
                                              );
                                            }}
                                            className="w-full px-3 py-1.5 flex items-center gap-2 transition-colors cursor-pointer text-foreground hover:bg-muted"
                                          >
                                            <svg
                                              className="w-4 h-4 text-muted-foreground"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                              strokeWidth={1.5}
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                d="M12 4.5v15m7.5-7.5h-15"
                                              />
                                            </svg>
                                            <span className="text-sm">
                                              Create tool
                                            </span>
                                          </button>
                                        </div>
                                      </>,
                                      document.body,
                                    )}

                                    {/* Tool Call Selection Dropdown — rendered in a portal with
                                      fixed positioning so it escapes the scrollable chat container
                                      instead of being clipped beneath the sticky header. */}
                                    {toolCallDropdownOpen &&
                                      typeof window !== "undefined" &&
                                      createPortal(
                                        <>
                                          <div
                                            className="fixed inset-0 z-[150]"
                                            onClick={() => {
                                              setToolCallDropdownOpen(false);
                                              setPendingToolCall(null);
                                            }}
                                          />
                                          <div
                                            style={menuPosition(
                                              toolCallAnchorRect,
                                              360,
                                              message.role === "user",
                                            )}
                                            className="fixed bg-background border border-border rounded-xl shadow-xl z-[200] overflow-hidden min-w-[320px]"
                                          >
                                            {!pendingToolCall ? (
                                              <ToolPicker
                                                availableTools={availableTools}
                                                isLoading={
                                                  availableToolsLoading
                                                }
                                                onSelectInbuiltTool={(
                                                  toolId,
                                                  toolName,
                                                ) => {
                                                  addToolCallMessage(
                                                    toolId,
                                                    toolName,
                                                    [],
                                                    false,
                                                    true,
                                                  );
                                                }}
                                                onSelectCustomTool={(tool) => {
                                                  addToolCallMessage(
                                                    tool.uuid,
                                                    tool.name,
                                                    getToolParams(tool),
                                                    tool.config?.type ===
                                                      "webhook",
                                                  );
                                                }}
                                                accessToken={
                                                  backendAccessToken ??
                                                  undefined
                                                }
                                                onToolSaved={handleToolSaved}
                                              />
                                            ) : (
                                              <div className="p-4">
                                                <div className="flex items-center gap-2 mb-4">
                                                  <button
                                                    onClick={() =>
                                                      setPendingToolCall(null)
                                                    }
                                                    className="text-muted-foreground hover:text-foreground transition-colors"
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
                                                        d="M15.75 19.5L8.25 12l7.5-7.5"
                                                      />
                                                    </svg>
                                                  </button>
                                                  <h4 className="text-sm font-medium text-foreground">
                                                    {pendingToolCall.toolName}
                                                  </h4>
                                                </div>
                                                <p className="text-xs text-muted-foreground mb-3">
                                                  Enter values for parameters:
                                                </p>
                                                <div className="space-y-2 max-h-[200px] overflow-y-auto">
                                                  {pendingToolCall.params.map(
                                                    (param, idx) => (
                                                      <div key={idx}>
                                                        <label className="block text-xs text-muted-foreground mb-1">
                                                          {param.name}
                                                        </label>
                                                        <input
                                                          type="text"
                                                          value={param.value}
                                                          onChange={(e) => {
                                                            const newParams = [
                                                              ...pendingToolCall.params,
                                                            ];
                                                            newParams[
                                                              idx
                                                            ].value =
                                                              e.target.value;
                                                            setPendingToolCall({
                                                              ...pendingToolCall,
                                                              params: newParams,
                                                            });
                                                          }}
                                                          placeholder={`Enter ${param.name}`}
                                                          className="w-full h-9 px-3 rounded-lg text-sm bg-background text-foreground placeholder:text-muted-foreground border border-border focus:outline-none focus:ring-1 focus:ring-accent"
                                                        />
                                                      </div>
                                                    ),
                                                  )}
                                                </div>
                                                <button
                                                  onClick={() =>
                                                    addToolCallMessage(
                                                      pendingToolCall.toolId,
                                                      pendingToolCall.toolName,
                                                      pendingToolCall.params,
                                                    )
                                                  }
                                                  className="w-full mt-4 h-9 px-4 rounded-lg text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer"
                                                >
                                                  Add tool call
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </>,
                                        document.body,
                                      )}
                                  </div>
                                </>
                              )}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={chatEndRef} />
                  </div>
                )}
              </div>
            </div>

            {(isLabelItem || hasCustomInputs) && (
              <ResizeHandle
                onMouseDown={rightColumn.startDrag}
                label="Resize the right column"
              />
            )}

            {isLabelItem && (
              <div
                data-testid="label-item-evaluators-column"
                style={
                  {
                    "--side-column-width": `${sideColumnPercent}%`,
                  } as React.CSSProperties
                }
                className="w-full md:w-[var(--side-column-width)] md:shrink-0 flex flex-col min-h-0 overflow-y-auto border-t md:border-t-0 border-border p-4 md:p-6"
              >
                {!isLoading && renderEvaluatorsSection()}
              </div>
            )}

            {/* Right Column - Custom inputs (only when the agent has fields) */}
            {hasCustomInputs && (
              <div
                style={
                  {
                    "--side-column-width": `${sideColumnPercent}%`,
                  } as React.CSSProperties
                }
                className="w-full md:w-[var(--side-column-width)] md:shrink-0 flex flex-col min-h-0 overflow-y-auto border-t md:border-t-0 border-border p-4 md:p-6"
              >
                <div className="mb-2 shrink-0">
                  <label className="text-base font-medium text-foreground">
                    Custom inputs
                  </label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Set the fields that are sent as inputs for this test case
                    along with the conversation history
                  </p>
                </div>
                <CustomFieldsEditor
                  rows={inputRows}
                  errors={inputErrors}
                  onRowsChange={setInputRows}
                  disabled={isCreating}
                  lockFields
                />
              </div>
            )}
          </div>

          {/* Footer — spans the full dialog width, below all columns.
              Close moved to the top-right icon, so this only holds the
              run/create actions now. */}
          <div className="shrink-0 px-4 md:px-6 py-3 md:py-4 bg-background border-t border-border">
            {createError && (
              <p className="text-sm text-red-500 mb-3">{createError}</p>
            )}
            {toolValidationError && (
              <p className="text-sm text-red-500 mb-3">{toolValidationError}</p>
            )}
            <div className="flex items-center justify-end gap-2">
              {(() => {
                const lastMessage = chatMessages[chatMessages.length - 1];
                const isEmpty = chatMessages.length === 0;
                let isLastMessageInvalid: boolean;
                if (usesPlainInput) {
                  // A general test has no conversation history to check —
                  // its own "empty input" validation runs on submit instead.
                  isLastMessageInvalid = false;
                } else if (requireAssistantLastMessage) {
                  // A tool-call item may have no answer to end on: its agent
                  // can have done nothing, which its expected calls grade.
                  isLastMessageInvalid = evalTargetStart < 0 && !isToolCallItem;
                } else if (allowAgentLastMessage) {
                  isLastMessageInvalid = isEmpty;
                } else {
                  // Next-reply AND conversation tests run the agent against
                  // the trailing user turn, so the history must end on a
                  // user message, not an agent one.
                  isLastMessageInvalid =
                    isEmpty || lastMessage?.role === "agent";
                }
                const isLastMessageAgent = isLastMessageInvalid;
                const tooltipMessage = requireAssistantLastMessage
                  ? "Add the agent's answer at the end of the conversation: a reply, or the tool calls the agent made. Tool calls earlier in the conversation do not count as the agent's answer."
                  : `The conversation history should end with a user message, not an agent message`;
                const isButtonDisabled =
                  isCreating ||
                  isLoading ||
                  isLastMessageInvalid ||
                  anyFileUploading;
                // The "Save and run" shortcut is only offered in the default
                // test flow (not labelling items) when the parent can run.
                const canRunAfterSave = showRunAfterSave && !isLabelItem;
                const spinner = (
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
                );

                return (
                  <Tooltip
                    content={
                      isLastMessageAgent &&
                      !isCreating &&
                      !isLoading &&
                      tooltipMessage
                    }
                    alignEnd
                    className="flex items-center gap-2"
                  >
                    {canRunAfterSave && (
                      <button
                        onClick={handleRunClick}
                        disabled={isButtonDisabled}
                        className="h-9 md:h-10 px-3 md:px-4 rounded-lg text-sm md:text-base font-medium border transition-colors flex items-center gap-2 bg-sky-500/12 border-sky-500/45 text-sky-950 dark:text-sky-100 hover:bg-sky-500/22 dark:hover:bg-sky-500/18 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isCreating && submitRunAfterSave ? (
                          spinner
                        ) : (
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
                              d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z"
                            />
                          </svg>
                        )}
                        Run test
                      </button>
                    )}
                    <button
                      onClick={() => handleSubmit(false)}
                      disabled={isButtonDisabled}
                      className="h-9 md:h-10 px-4 md:px-5 rounded-lg text-sm md:text-base font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                    >
                      {isCreating && !submitRunAfterSave ? (
                        <>
                          {spinner}
                          {isEditing ? "Saving..." : "Creating..."}
                        </>
                      ) : isEditing ? (
                        "Save"
                      ) : (
                        "Create"
                      )}
                    </button>
                  </Tooltip>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Making an evaluator from inside the test: the new one is attached to
          the test straight away, so the reader is back where they were. */}
      <CreateEvaluatorFlow
        open={createEvaluatorOpen}
        onClose={() => setCreateEvaluatorOpen(false)}
        existingEvaluators={availableLLMEvaluators}
        useCaseTypes={[
          activeTab === "conversation"
            ? CONVERSATION_EVALUATOR_TYPE
            : nextReplyEvaluatorType,
        ]}
        onCreated={(created) => {
          setCreateEvaluatorOpen(false);
          const option: LLMEvaluatorOption = {
            uuid: created.uuid,
            name: created.name,
            description: created.description ?? undefined,
            slug: created.slug ?? null,
            is_default: created.is_default ?? false,
            variables: created.live_version?.variables ?? [],
            evaluator_type: created.evaluator_type,
          };
          setAvailableLLMEvaluators((prev) => [...prev, option]);
          attachEvaluatorsFromOptions([option]);
        }}
      />

      <EvaluatorPreviewModal
        evaluatorUuid={previewEvaluator?.uuid ?? null}
        evaluatorName={previewEvaluator?.name}
        onClose={() => setPreviewEvaluator(null)}
      />

      {/* Making a tool from inside the test, the same way. It goes into the
          workspace, into this test, and onto the agent when the dialog was
          opened from that agent's own Tests tab. */}
      <CreateToolFlow
        isOpen={createToolOpen}
        onClose={() => setCreateToolOpen(false)}
        accessToken={backendAccessToken ?? undefined}
        knownTools={availableTools}
        onCreated={async (tool, allTools) => {
          setCreateToolOpen(false);
          setAvailableTools(allTools);
          addToolFromSelection(tool);
          if (!agentUuid) return;
          try {
            await attachToolsToAgent(
              agentUuid,
              [tool.uuid],
              backendAccessToken ?? undefined,
            );
          } catch (err) {
            reportError("Error adding the new tool to the agent", err);
            toast.error(
              `"${tool.name}" was created but could not be added to this agent.`,
            );
          }
        }}
      />

      {/* Making a tool for "Agent tool call" in the conversation history, the
          same way — the history's own picker only offered existing tools. */}
      <CreateToolFlow
        isOpen={createConversationToolOpen}
        onClose={() => setCreateConversationToolOpen(false)}
        accessToken={backendAccessToken ?? undefined}
        knownTools={availableTools}
        onCreated={async (tool, allTools) => {
          setCreateConversationToolOpen(false);
          setAvailableTools(allTools);
          addToolCallMessage(
            tool.uuid,
            tool.name,
            getToolParams(tool),
            tool.config?.type === "webhook",
          );
          if (!agentUuid) return;
          try {
            await attachToolsToAgent(
              agentUuid,
              [tool.uuid],
              backendAccessToken ?? undefined,
            );
          } catch (err) {
            reportError("Error adding the new tool to the agent", err);
            toast.error(
              `"${tool.name}" was created but could not be added to this agent.`,
            );
          }
        }}
      />
    </div>
  );
}
