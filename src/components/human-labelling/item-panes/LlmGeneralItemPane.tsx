import {
  ToolCallCard,
  normalizeToolCall,
} from "@/components/test-results/shared";
import { MessageContent } from "@/components/MessageFile";
import { VersionRows } from "@/components/VersionTags";
import {
  hasTextOrFile,
  readTextField,
  versionTags,
  type TextField,
} from "@/lib/messageVersions";
import { ExpectedToolCalls } from "./ExpectedToolCalls";
import { agentToolCalls, isToolCallContent } from "@/lib/labellingItem";
import { Section } from "./shared";
import { JudgedTogetherNote, NO_TOOL_CALL } from "./ToolCallItemPane";

/** The input or the output: its text, its other versions, then anything else. */
function TextBox({
  title,
  field,
  tags,
  markEvaluatorText,
  children,
}: {
  title: string;
  field: TextField | null;
  tags: Map<string, string>;
  markEvaluatorText?: boolean;
  children?: React.ReactNode;
}) {
  const extra = children && (
    <div className="text-sm text-muted-foreground">{children}</div>
  );
  const hasVersions = !!field?.versions;
  return (
    <div className="rounded-xl border border-border">
      <div className="space-y-2 p-4">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          {field?.label && (
            <p className="mt-1 text-sm text-foreground">{field.label}</p>
          )}
        </div>
        {hasTextOrFile(field) && (
          <MessageContent
            file={field.file}
            text={field.content}
            readByEvaluator={hasVersions && markEvaluatorText}
          />
        )}
        {!hasVersions && extra}
      </div>
      <VersionRows
        versions={field?.versions}
        tags={tags}
        className="px-4 py-3"
      />
      {hasVersions && extra && (
        <div className="border-t border-border p-4">{extra}</div>
      )}
    </div>
  );
}

/**
 * Renders a general (non-conversational) "llm-general" evaluation item.
 *
 * The agent's calls are in `actual_tool_calls`, or in `tool_calls` when there is no reply.
 * `input` and `output` are a string or `{ content, label?, versions?, file? }`.
 * The calls are drawn the same way the run results screen draws them, and a
 * raw JSON dump is shown only when there is no input, output or call.
 */
export function LlmGeneralItemPane({
  payload,
  markEvaluatorText,
}: {
  payload: Record<string, unknown>;
  markEvaluatorText?: boolean;
}) {
  const inputField = readTextField(payload.input);
  const outputField = readTextField(payload.output);
  const input = hasTextOrFile(inputField);
  const output = hasTextOrFile(outputField);
  const toolCalls = agentToolCalls(payload);
  const tags = versionTags([inputField, outputField]);

  if (!input && !output && toolCalls.length === 0) {
    return (
      <div className="space-y-2">
        <Section title="Item payload">
          <pre className="text-xs font-mono whitespace-pre-wrap break-words text-muted-foreground">
            {JSON.stringify(payload, null, 2)}
          </pre>
        </Section>
        <div className="pl-4">
          <ExpectedToolCalls payload={payload} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 items-start gap-4">
        <TextBox
          title="Input"
          field={inputField}
          tags={tags}
          markEvaluatorText={markEvaluatorText}
        >
          {!input && "—"}
        </TextBox>
        <TextBox
          title="Output"
          field={outputField}
          tags={tags}
          markEvaluatorText={markEvaluatorText}
        >
          {toolCalls.length > 0 ? (
            <div className="space-y-3">
              {toolCalls.map((toolCall, index) => {
                const {
                  toolName,
                  args,
                  output: toolOutput,
                } = normalizeToolCall(toolCall);
                return (
                  <ToolCallCard
                    key={index}
                    toolName={toolName}
                    args={args}
                    output={toolOutput}
                  />
                );
              })}
            </div>
          ) : (
            !output && (isToolCallContent(payload) ? NO_TOOL_CALL : "—")
          )}
        </TextBox>
      </div>
      {output && toolCalls.length > 0 && <JudgedTogetherNote />}
      <div className="pl-4">
        <ExpectedToolCalls payload={payload} />
      </div>
    </div>
  );
}
